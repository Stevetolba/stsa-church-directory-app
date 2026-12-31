// ADR-0041: which volunteer has which class, with the same Postgres /
// in-memory dual path as lib/appSettings.ts.

import { eq } from "drizzle-orm";
import { getDb, isDbConfigured } from "./db";
import { classAssignments } from "./db/schema";
import type { ClassSpec, RangeKind } from "./classRules";
import type { Campus } from "@/types/profile";

export interface ClassAssignment extends ClassSpec {
  id: string;
  profileId: string;
  assignedByEmail: string;
  assignedAt: string; // ISO 8601
}

declare global {
  // eslint-disable-next-line no-var
  var __classAssignmentStore: ClassAssignment[] | undefined;
}
const mem = () => (globalThis.__classAssignmentStore ??= []);

function fromRow(row: typeof classAssignments.$inferSelect): ClassAssignment {
  return {
    id: row.id,
    profileId: row.profileId,
    campus: row.campus as Campus,
    kind: row.kind as RangeKind,
    low: row.low,
    high: row.high,
    assignedByEmail: row.assignedByEmail,
    assignedAt: row.assignedAt.toISOString(),
  };
}

export async function listClassAssignments(profileId?: string): Promise<ClassAssignment[]> {
  if (!isDbConfigured()) return mem().filter((a) => !profileId || a.profileId === profileId);
  const query = getDb().select().from(classAssignments);
  const rows = await (profileId ? query.where(eq(classAssignments.profileId, profileId)) : query);
  return rows.map(fromRow);
}

export async function getClassAssignment(id: string): Promise<ClassAssignment | null> {
  if (!isDbConfigured()) return mem().find((a) => a.id === id) ?? null;
  const [row] = await getDb().select().from(classAssignments).where(eq(classAssignments.id, id));
  return row ? fromRow(row) : null;
}

// Null when the volunteer already has this exact class.
export async function addClassAssignment(
  profileId: string,
  spec: ClassSpec,
  email: string
): Promise<ClassAssignment | null> {
  const values = {
    profileId,
    campus: spec.campus,
    kind: spec.kind,
    low: spec.low,
    high: spec.high,
    assignedByEmail: email,
  };
  if (!isDbConfigured()) {
    const exists = mem().some(
      (a) =>
        a.profileId === profileId &&
        a.campus === spec.campus &&
        a.kind === spec.kind &&
        a.low === spec.low &&
        a.high === spec.high
    );
    if (exists) return null;
    const row = { ...values, id: crypto.randomUUID(), assignedAt: new Date().toISOString() };
    mem().push(row);
    return row;
  }
  const [row] = await getDb().insert(classAssignments).values(values).onConflictDoNothing().returning();
  return row ? fromRow(row) : null;
}

export async function removeClassAssignment(id: string): Promise<void> {
  if (!isDbConfigured()) {
    globalThis.__classAssignmentStore = mem().filter((a) => a.id !== id);
    return;
  }
  await getDb().delete(classAssignments).where(eq(classAssignments.id, id));
}
