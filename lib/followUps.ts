// ADR-0043: the follow-up log, app-owned and never sent to Subsplash. Same
// Postgres / in-memory dual path as lib/appSettings.ts. Server only.

import { desc, eq, inArray } from "drizzle-orm";
import { getDb, isDbConfigured } from "./db";
import { followUps } from "./db/schema";
import type { FollowUp, FollowUpKind } from "./followUpRules";

declare global {
  // eslint-disable-next-line no-var
  var __followUpStore: FollowUp[] | undefined;
}
const mem = () => (globalThis.__followUpStore ??= []);

export type FollowUpInput = Pick<FollowUp, "contactedOn" | "kind" | "note">;

function fromRow(row: typeof followUps.$inferSelect): FollowUp {
  return {
    id: row.id,
    childProfileId: row.childProfileId,
    authorEmail: row.authorEmail,
    authorName: row.authorName,
    contactedOn: row.contactedOn,
    kind: row.kind as FollowUpKind,
    note: row.note,
  };
}

const newestFirst = (a: FollowUp, b: FollowUp) => b.contactedOn.localeCompare(a.contactedOn);

export async function listFollowUps(childProfileId: string): Promise<FollowUp[]> {
  if (!isDbConfigured()) {
    return mem().filter((f) => f.childProfileId === childProfileId).sort(newestFirst);
  }
  const rows = await getDb()
    .select()
    .from(followUps)
    .where(eq(followUps.childProfileId, childProfileId))
    .orderBy(desc(followUps.contactedOn), desc(followUps.createdAt));
  return rows.map(fromRow);
}

// Each child's newest contact date; children never contacted are absent.
export async function lastContactDates(childProfileIds: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (childProfileIds.length === 0) return out;
  const rows = isDbConfigured()
    ? await getDb()
        .select({ childProfileId: followUps.childProfileId, contactedOn: followUps.contactedOn })
        .from(followUps)
        .where(inArray(followUps.childProfileId, childProfileIds))
    : mem().filter((f) => childProfileIds.includes(f.childProfileId));
  for (const r of rows) {
    if (r.contactedOn > (out.get(r.childProfileId) ?? "")) out.set(r.childProfileId, r.contactedOn);
  }
  return out;
}

export async function getFollowUp(id: string): Promise<FollowUp | null> {
  if (!isDbConfigured()) return mem().find((f) => f.id === id) ?? null;
  const [row] = await getDb().select().from(followUps).where(eq(followUps.id, id));
  return row ? fromRow(row) : null;
}

export async function addFollowUp(
  entry: FollowUpInput & Pick<FollowUp, "childProfileId" | "authorEmail" | "authorName">
): Promise<FollowUp> {
  if (!isDbConfigured()) {
    const row = { ...entry, id: crypto.randomUUID() };
    mem().unshift(row);
    return row;
  }
  const [row] = await getDb().insert(followUps).values(entry).returning();
  return fromRow(row);
}

export async function updateFollowUp(id: string, input: FollowUpInput): Promise<void> {
  if (!isDbConfigured()) {
    const row = mem().find((f) => f.id === id);
    if (row) Object.assign(row, input);
    return;
  }
  await getDb()
    .update(followUps)
    .set({ ...input, updatedAt: new Date() })
    .where(eq(followUps.id, id));
}

export async function deleteFollowUp(id: string): Promise<void> {
  if (!isDbConfigured()) {
    globalThis.__followUpStore = mem().filter((f) => f.id !== id);
    return;
  }
  await getDb().delete(followUps).where(eq(followUps.id, id));
}
