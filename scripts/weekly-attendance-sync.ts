#!/usr/bin/env -S npx tsx
// Weekly attendance sync (ADR-0021, "Live-browser automation"): attaches to the
// always-open attendance Chrome (scripts/attendance-chrome.sh), exports last
// Sunday's Check-In CSV for each of the 3 tracked series, and imports it
// through POST /api/attendance/import. launchd runs it Mondays at noon (see
// scripts/install-attendance-sync.sh).
//
// Re-running is always safe: the import upserts.
//
// Usage:
//   npm run sync:weekly                          # last Sunday, all 3 series
//   npm run sync:weekly -- --dry-run             # export and parse only
//   npm run sync:weekly -- --date 2026-11-22     # a specific Sunday
//   npm run sync:weekly -- --series liturgy      # one series (slug or id)
//
// Settings come from ~/Library/Application Support/stsa-attendance-sync/env
// (not .env.local, which points local development at its own targets):
//   APP_BASE_URL             e.g. https://directory.example.org
//   ATTENDANCE_IMPORT_TOKEN  same value as the app's ATTENDANCE_IMPORT_TOKEN

import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { chromium, type Browser, type Page } from "playwright-core";
import { parseSubsplashCheckInsCsv } from "../lib/subsplashExportCsv";
import type { AttendanceImportAttendee, AttendanceImportOccurrence } from "../lib/validation/attendance";
import { isSundayDate, isZip, lastSundayBefore, WEEKLY_SERIES } from "../lib/weeklyAttendanceSync";
import { postOccurrence } from "./lib/importClient";
import { exportOccurrence, listOccurrences, SignedOutError } from "./lib/subsplashDashboard";

type Series = (typeof WEEKLY_SERIES)[number];

const DATA_DIR = join(homedir(), "Library", "Application Support", "stsa-attendance-sync");
const ENV_FILE = join(DATA_DIR, "env");
const CDP_URL = `http://127.0.0.1:${process.env.ATTENDANCE_CHROME_PORT ?? "9222"}`;
const RUN_TIMEOUT_MS = 15 * 60_000;
const POST_ATTEMPTS = 3;
const TITLE = "Attendance sync";

function notify(message: string): void {
  console.log(`[notify] ${message}`);
  try {
    // Passed as arguments, never spliced into the AppleScript source.
    execFileSync("/usr/bin/osascript", [
      "-e", "on run argv",
      "-e", 'display notification (item 1 of argv) with title (item 2 of argv) sound name "Glass"',
      "-e", "end run",
      message,
      TITLE,
    ]);
  } catch (err) {
    console.error(`Couldn't post a notification: ${err instanceof Error ? err.message : err}`);
  }
}

function fail(message: string): never {
  notify(message);
  process.exit(1);
}

interface Args {
  dryRun: boolean;
  date: string;
  series: readonly Series[];
  baseUrl: string;
  token: string;
  timeZone: string;
}

function parseArgs(argv: string[]): Args {
  const get = (flag: string): string | undefined => {
    const i = argv.indexOf(flag);
    return i !== -1 ? (argv[i + 1] ?? "") : undefined;
  };

  const known = ["--dry-run", "--date", "--series"];
  const unknown = argv.filter((a) => a.startsWith("--") && !known.includes(a));
  const dryRun = argv.includes("--dry-run");
  const timeZone = process.env.ORG_TIMEZONE ?? "America/New_York";
  const date = get("--date") ?? lastSundayBefore(new Date(), timeZone);
  const wanted = get("--series");
  const series = wanted === undefined ? WEEKLY_SERIES : WEEKLY_SERIES.filter((s) => s.slug === wanted || s.seriesId === wanted);
  const baseUrl = process.env.APP_BASE_URL ?? "";
  const token = process.env.ATTENDANCE_IMPORT_TOKEN ?? "";

  const problems: string[] = [];
  if (unknown.length > 0) problems.push(`unknown option(s): ${unknown.join(", ")}`);
  if (!isSundayDate(date)) problems.push("--date must be a Sunday, as YYYY-MM-DD");
  if (series.length === 0) problems.push(`--series must be one of: ${WEEKLY_SERIES.map((s) => s.slug).join(", ")}`);
  if (!dryRun) {
    if (!baseUrl) problems.push(`APP_BASE_URL is not set (add it to ${ENV_FILE})`);
    if (!token) problems.push(`ATTENDANCE_IMPORT_TOKEN is not set (add it to ${ENV_FILE})`);
    if (baseUrl && !/^(https:\/\/|http:\/\/(localhost|127\.0\.0\.1)[:/])/.test(baseUrl)) {
      problems.push("APP_BASE_URL must use https, so the import token is never sent in the clear");
    }
  }
  if (problems.length > 0) {
    console.error("Usage error:\n" + problems.map((p) => `  - ${p}`).join("\n"));
    fail(`Not run: ${problems[0]}`);
  }

  return { dryRun, date, series, baseUrl, token, timeZone };
}

// Reads one downloaded export, unpacking it first if the dashboard zipped it.
function readCsv(path: string): string {
  const bytes = readFileSync(path);
  if (!isZip(bytes)) return bytes.toString("utf-8");
  const entries = execFileSync("/usr/bin/unzip", ["-Z1", path], { encoding: "utf-8" }).split("\n").filter(Boolean);
  if (entries.length !== 1 || !entries[0].toLowerCase().endsWith(".csv")) {
    throw new Error(`Expected one CSV inside the exported ZIP, found: ${entries.join(", ") || "nothing"}`);
  }
  return execFileSync("/usr/bin/unzip", ["-p", path], { encoding: "utf-8", maxBuffer: 64 * 1024 * 1024 });
}

// Exports every occurrence of one series on the date and combines them, so the
// import's per-date run record covers the whole day. Null means nobody checked in.
async function collectAttendance(page: Page, series: Series, args: Args): Promise<AttendanceImportOccurrence | null> {
  const occurrences = await listOccurrences(page, series.seriesId, args.date);
  if (occurrences.length === 0) {
    throw new Error(`The series report lists no occurrence on ${args.date}`);
  }

  // Exports hold children's names and contacts: keep them readable by this user only.
  const exportDir = join(DATA_DIR, "exports", args.date);
  mkdirSync(exportDir, { recursive: true, mode: 0o700 });

  const attendees: AttendanceImportAttendee[] = [];
  const withCheckIns = occurrences.filter((o) => o.total > 0);
  for (let i = 0; i < withCheckIns.length; i++) {
    const occurrence = withCheckIns[i];
    const download = await exportOccurrence(page, occurrence);
    const extension = download.suggestedFilename().toLowerCase().endsWith(".zip") ? "zip" : "csv";
    const path = join(exportDir, `${series.slug}${withCheckIns.length > 1 ? `-${i + 1}` : ""}.${extension}`);
    await download.saveAs(path);
    chmodSync(path, 0o600);

    const parsed = parseSubsplashCheckInsCsv(readCsv(path), {
      timeZone: args.timeZone,
      subsplashEventId: series.seriesId,
    });
    for (const s of parsed.skipped) console.warn(`  row ${s.rowNumber} skipped: ${s.reason}`);

    // Refuse to import a file that isn't the Sunday we asked for.
    const wrong = parsed.occurrences.filter((o) => o.occurrenceDate !== args.date);
    if (wrong.length > 0) {
      throw new Error(`The export is for ${wrong.map((o) => o.occurrenceDate).join(", ")}, not ${args.date}`);
    }
    const rows = parsed.occurrences.flatMap((o) => o.attendees);
    if (rows.length === 0) {
      throw new Error(`The dashboard shows ${occurrence.total} check-ins but the export had no readable rows`);
    }
    console.log(`  exported ${rows.length} row(s) (dashboard total ${occurrence.total}) to ${path}`);
    attendees.push(...rows);
  }

  if (attendees.length === 0) return null;
  return { occurrenceDate: args.date, subsplashEventId: series.seriesId, attendees };
}

// Retries cover a network that isn't back yet after the Mac wakes. The import
// upserts, so repeating a POST that did land is harmless.
async function importWithRetry(args: Args, occurrence: AttendanceImportOccurrence) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await postOccurrence(args.baseUrl, args.token, occurrence);
    } catch (err) {
      if (attempt >= POST_ATTEMPTS) throw err;
      console.warn(`  import attempt ${attempt} failed, retrying in 30s`);
      await new Promise((resolve) => setTimeout(resolve, 30_000));
    }
  }
}

function describe(err: unknown): string {
  const parts: string[] = [];
  for (let e: unknown = err; e instanceof Error; e = e.cause) parts.push(e.message);
  return parts.join(" → ") || String(err);
}

async function main() {
  if (existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE);
  const args = parseArgs(process.argv.slice(2));
  console.log(`\n${new Date().toISOString()} syncing ${args.date}${args.dryRun ? " (dry run)" : ""}`);

  setTimeout(() => fail("Stopped: the run took longer than 15 minutes"), RUN_TIMEOUT_MS).unref();

  let browser: Browser;
  try {
    browser = await chromium.connectOverCDP(CDP_URL, { timeout: 30_000 });
  } catch (err) {
    console.error(describe(err));
    fail("The attendance Chrome isn't running. Run scripts/attendance-chrome.sh, sign in, then npm run sync:weekly.");
  }

  const context = browser.contexts()[0];
  // Reuse the signed-in tab; closing it could end the Subsplash session.
  const page =
    context.pages().find((p) => p.url().startsWith("https://dashboard.subsplash.com/")) ?? (await context.newPage());

  const summary: string[] = [];
  let failed = false;
  try {
    for (const series of args.series) {
      console.log(series.label);
      try {
        const occurrence = await collectAttendance(page, series, args);
        if (!occurrence) {
          summary.push(`${series.slug}: no check-ins`);
        } else if (args.dryRun) {
          summary.push(`${series.slug}: ${occurrence.attendees.length} exported`);
        } else {
          const result = await importWithRetry(args, occurrence);
          if (result.error) throw new Error(result.error);
          if (result.unmatched > 0) console.log(`  unmatched: ${result.unmatchedNames.join(", ")}`);
          summary.push(`${series.slug}: ${result.matched} matched, ${result.unmatched} unmatched`);
        }
        console.log(`  ${summary[summary.length - 1]}`);
      } catch (err) {
        if (err instanceof SignedOutError) throw err;
        failed = true;
        console.error(`  ${describe(err)}`);
        summary.push(`${series.slug} FAILED: ${describe(err)}`);
      }
    }
  } catch (err) {
    if (!(err instanceof SignedOutError)) throw err;
    await browser.close(); // disconnects only; the window stays open
    fail("Sign in to Subsplash in the attendance Chrome window, then run: npm run sync:weekly");
  }

  await browser.close(); // disconnects only; the window stays open
  const prefix = failed ? "Finished with errors" : args.dryRun ? "Dry run OK" : "Done";
  notify(`${prefix} (${args.date}). ${summary.join(" · ")}`);
  process.exit(failed ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  fail(`Failed: ${describe(err)}`);
});
