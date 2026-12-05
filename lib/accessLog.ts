// Access/audit log (ADR-0016): who signed in (or was denied), and who read
// directory data and when. Same DB/mock dual-path convention as
// lib/attendance.ts — Neon Postgres via Drizzle in production, an in-memory
// globalThis array in dev/test so `npm run dev` needs zero setup.
//
// Logging is best-effort: recordAccessEvent never throws. A logging failure
// must not block the sign-in or directory read it's trying to record — it's
// an audit trail, not a gate.

import { desc, eq, gte } from "drizzle-orm";
import { getDb, isDbConfigured } from "./db";
import { accessEvents, type AccessEventRow } from "./db/schema";
import type { Role } from "@/types/auth";

export type AccessEventType =
  | "sign_in"
  | "sign_in_denied"
  | "directory_read"
  | "household_update_view"
  | "household_update_submit"
  | "household_update_apply"
  | "email_sent"
  | "email_failed"
  // ADR-0039: an admin changed someone's access. `resource` is
  // "<email> · <old level> → <new level>".
  | "access_changed";

// Household visitors aren't NextAuth users (lib/householdSession.ts), so
// "household" exists only as an audit-log role.
export type AccessRole = Role | "household";

export interface AccessEvent {
  id: string;
  occurredAt: string; // ISO 8601
  email: string;
  name: string | null;
  role: AccessRole;
  eventType: AccessEventType;
  resource: string | null;
}

function fromRow(row: AccessEventRow): AccessEvent {
  return {
    id: row.id,
    occurredAt: row.occurredAt.toISOString(),
    email: row.email,
    name: row.name,
    role: row.role as AccessRole,
    eventType: row.eventType as AccessEventType,
    resource: row.resource,
  };
}

declare global {
  // eslint-disable-next-line no-var
  var __mockAccessEvents: AccessEvent[] | undefined;
}

function mockStore(): AccessEvent[] {
  return (globalThis.__mockAccessEvents ??= []);
}

export interface RecordAccessEventInput {
  email: string;
  name?: string | null;
  role: AccessRole;
  eventType: AccessEventType;
  // What was read — omitted for sign_in/sign_in_denied.
  resource?: string;
}

// Never throws. Swallows and console.errors any failure so an outage in the
// audit log (or a missing DATABASE_URL in a misconfigured deploy) can never
// turn into a broken sign-in or a broken directory page.
export async function recordAccessEvent(input: RecordAccessEventInput): Promise<void> {
  try {
    if (isDbConfigured()) {
      const db = getDb();
      await db.insert(accessEvents).values({
        email: input.email,
        name: input.name ?? null,
        role: input.role,
        eventType: input.eventType,
        resource: input.resource ?? null,
      });
      return;
    }
    mockStore().unshift({
      id: `access-${crypto.randomUUID()}`,
      occurredAt: new Date().toISOString(),
      email: input.email,
      name: input.name ?? null,
      role: input.role,
      eventType: input.eventType,
      resource: input.resource ?? null,
    });
  } catch (err) {
    console.error("Failed to record access event", err);
  }
}

const MAX_SUBJECT_IN_LOG = 150;

// ADR-0033: one row per bulk send. `resource` carries "kind · N recipients ·
// subject" so no new column is needed; the addresses are deliberately not kept.
export async function recordEmailEvent(input: {
  user: { email?: string | null; name?: string | null; role: AccessRole };
  kind: string;
  subject: string;
  recipientCount: number;
  ok: boolean;
}): Promise<void> {
  const count = `${input.recipientCount} recipient${input.recipientCount === 1 ? "" : "s"}`;
  await recordAccessEvent({
    email: input.user.email ?? "unknown",
    name: input.user.name ?? null,
    role: input.user.role,
    eventType: input.ok ? "email_sent" : "email_failed",
    resource: [input.kind, count, input.subject.slice(0, MAX_SUBJECT_IN_LOG)].join(" · "),
  });
}

// This isn't a compliance archive — just an at-a-glance "who's been in here"
// for the admin-only Activity Log page — so it's capped to a recent window
// rather than supporting a full historical export/pagination. Rows
// themselves are never deleted (recordAccessEvent only ever inserts), so
// this window governs what listAccessEvents surfaces, not what's retained
// in Postgres.
//
// The window is time-based (at least the last 30 days), not row-count-based
// — a fixed row cap (the previous design) could silently show far less than
// a month once an org's sign-in/directory-read volume grew, even though the
// data was still sitting in the table the whole time. MAX_EVENTS is now
// just a safety ceiling for a pathologically high-traffic window, not the
// primary bound.
const MIN_RETENTION_DAYS = 30;
const MAX_EVENTS = 5000;

export async function listAccessEvents(limit = MAX_EVENTS): Promise<AccessEvent[]> {
  const cappedLimit = Math.max(0, Math.min(limit, MAX_EVENTS));
  const since = new Date(Date.now() - MIN_RETENTION_DAYS * 24 * 60 * 60 * 1000);
  if (isDbConfigured()) {
    const db = getDb();
    const rows = await db
      .select()
      .from(accessEvents)
      .where(gte(accessEvents.occurredAt, since))
      .orderBy(desc(accessEvents.occurredAt))
      .limit(cappedLimit);
    return rows.map(fromRow);
  }
  return mockStore()
    .filter((r) => new Date(r.occurredAt) >= since)
    .slice()
    .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))
    .slice(0, cappedLimit);
}

export interface LastSignIn {
  at: string; // ISO 8601
  name: string | null;
}

// ADR-0039: each email's most recent successful sign-in, ever (not limited to
// the Activity Log's 30-day window). Keys are lowercased emails. Best-effort:
// an empty map on failure, so the User Access page still loads.
export async function lastSignIns(): Promise<Map<string, LastSignIn>> {
  const out = new Map<string, LastSignIn>();
  try {
    if (isDbConfigured()) {
      const db = getDb();
      // One row per email: its newest sign_in (DISTINCT ON keeps the first
      // row of each email in the ORDER BY).
      const rows = await db
        .selectDistinctOn([accessEvents.email], {
          email: accessEvents.email,
          at: accessEvents.occurredAt,
          name: accessEvents.name,
        })
        .from(accessEvents)
        .where(eq(accessEvents.eventType, "sign_in"))
        .orderBy(accessEvents.email, desc(accessEvents.occurredAt));
      for (const r of rows) {
        const key = r.email.toLowerCase();
        const at = r.at.toISOString();
        const prev = out.get(key);
        if (!prev || prev.at < at) out.set(key, { at, name: r.name ?? prev?.name ?? null });
      }
      return out;
    }
    for (const e of mockStore()) {
      if (e.eventType !== "sign_in") continue;
      const key = e.email.toLowerCase();
      const prev = out.get(key);
      if (!prev || prev.at < e.occurredAt) out.set(key, { at: e.occurredAt, name: e.name });
    }
  } catch (err) {
    console.error("Failed to read last sign-ins", err);
  }
  return out;
}
