// Drives the Subsplash dashboard in an already-signed-in Chrome (ADR-0021,
// "Live-browser automation"). It only reads and exports; it never types
// credentials or changes anything in Subsplash.
//
// Every selector here depends on dashboard markup Subsplash can change without
// notice. Each failure names the step that broke.

import type { Download, Page } from "playwright-core";
import { dashboardDateLabel, parseAttendanceTotal } from "../../lib/weeklyAttendanceSync";

const HOME_URL = "https://dashboard.subsplash.com/home";
const STEP_TIMEOUT_MS = 60_000;

export class SignedOutError extends Error {
  constructor() {
    super("Signed out of Subsplash");
    this.name = "SignedOutError";
  }
}

async function step<T>(name: string, work: Promise<T>): Promise<T> {
  try {
    return await work;
  } catch (err) {
    const detail = err instanceof Error ? err.message.split("\n")[0] : String(err);
    throw new Error(`${name} failed: ${detail}`);
  }
}

function looksSignedOut(url: string): boolean {
  const { hostname, pathname, hash } = new URL(url);
  return hostname !== "dashboard.subsplash.com" || /log-?(in|out)|sign-?in|\/auth\b/i.test(pathname + hash);
}

// Boots a fresh copy of the dashboard app and moves it to a hash route. Two
// things are deliberate (ADR-0021): a top-level load of a deep link bounces
// through /auth/logout, so we load Home and click through; and starting fresh
// each time means a tab left open all week never shows last week's data.
async function openRoute(page: Page, hash: string): Promise<void> {
  await step("Loading the Subsplash dashboard", page.goto(HOME_URL, { waitUntil: "domcontentloaded" }));

  const eventsLink = page.getByRole("link", { name: "All Events" }).first();
  const passwordField = page.locator('input[type="password"]').first();
  try {
    await eventsLink.or(passwordField).first().waitFor({ state: "visible", timeout: STEP_TIMEOUT_MS });
  } catch {
    if (looksSignedOut(page.url())) throw new SignedOutError();
    throw new Error("Loading the Subsplash dashboard failed: the Home page never showed its menu");
  }
  if (!(await eventsLink.isVisible())) throw new SignedOutError();

  await step("Opening Events", eventsLink.click());
  await step("Opening Events", page.waitForURL(/\/-d\//, { timeout: STEP_TIMEOUT_MS }));
  await page.waitForTimeout(5_000); // let the app finish booting before routing it
  await page.evaluate((h) => {
    window.location.hash = h;
  }, hash);
}

export interface DashboardOccurrence {
  eventId: string;
  total: number;
}

// Every occurrence of a series on one date (a series can meet more than once
// in a day), with the attendance total the dashboard shows for each.
export async function listOccurrences(page: Page, seriesId: string, isoDate: string): Promise<DashboardOccurrence[]> {
  await openRoute(page, `#/library/repeating-events/${seriesId}/check-in-report`);

  await step(
    "Opening the series report",
    page.locator(`a[href$="/library/repeating-events/edit/${seriesId}"]`).first().waitFor({ timeout: STEP_TIMEOUT_MS })
  );
  const rows = page.locator("tr").filter({ has: page.locator('a[href*="/library/events/events/edit/"]') });
  await step("Reading the series report table", rows.first().waitFor({ timeout: STEP_TIMEOUT_MS }));
  await page.waitForTimeout(3_000);

  const matches = rows.filter({ hasText: dashboardDateLabel(isoDate) });
  const occurrences: DashboardOccurrence[] = [];
  for (const row of await matches.all()) {
    const href = await row.locator('a[href*="/library/events/events/edit/"]').first().getAttribute("href");
    const eventId = href?.match(/\/events\/events\/edit\/([0-9a-f-]+)/i)?.[1];
    const total = parseAttendanceTotal(await row.locator("td").last().innerText());
    if (!eventId || total === null) {
      throw new Error("Reading the series report table failed: a row had no event link or attendance total");
    }
    occurrences.push({ eventId, total });
  }
  return occurrences;
}

// Clicks Export on one occurrence's attendance tab and returns the download.
export async function exportOccurrence(page: Page, occurrence: DashboardOccurrence): Promise<Download> {
  await openRoute(page, `#/library/events/events/edit/${occurrence.eventId}/responses?tab=attendance`);

  // The tab's own count confirms this occurrence's list has loaded.
  const count = occurrence.total.toLocaleString("en-US").replace(/,/g, ",?");
  const tab = page.getByRole("tab", { name: new RegExp(`^Attended \\(${count}\\)$`) });
  await step("Opening the occurrence's attendance tab", tab.waitFor({ timeout: STEP_TIMEOUT_MS }));
  if ((await tab.getAttribute("aria-selected")) !== "true") {
    await step("Selecting the attendance tab", tab.click());
  }
  await page.waitForTimeout(2_000);

  const [download] = await step(
    "Exporting the attendance CSV",
    Promise.all([
      page.waitForEvent("download", { timeout: STEP_TIMEOUT_MS }),
      page.getByRole("button", { name: "Export", exact: true }).click({ timeout: STEP_TIMEOUT_MS }),
    ])
  );
  return download;
}
