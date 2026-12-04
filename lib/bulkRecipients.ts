// ADR-0038: who an admin's bulk email or training invite actually reaches.
// Anyone under 18 is reached through their parents, never directly.

import { calculateAge } from "./age";
import { uniqueEmails } from "./audience";
import { MAX_GRADE_VALUE, MIN_GRADE_VALUE } from "./grades";
import { FULL_ROSTER_PAGE_SIZE, searchProfiles } from "./subsplash";
import type { Profile } from "@/types/profile";

// Date of birth decides when there is one; otherwise household role or a
// school grade.
export function isMinor(p: Profile, asOf?: Date): boolean {
  const age = p.date_of_birth ? calculateAge(p.date_of_birth, asOf) : null;
  if (age !== null) return age < 18;
  const grade = p.academic_grade_value;
  return p.household_role === "child" || (grade !== undefined && grade >= MIN_GRADE_VALUE && grade <= MAX_GRADE_VALUE);
}

export interface BulkRecipients {
  profileIds: string[]; // the people to invite
  emails: string[];
  unreachable: number; // under-18s with no parent in their household
}

export function expandRecipients(ids: string[], all: Profile[], asOf?: Date): BulkRecipients {
  const byId = new Map(all.map((p) => [p.id, p]));
  const parents = new Map<string, Profile[]>();
  for (const p of all) {
    if (!p.household_id || (p.household_role !== "guardian" && p.household_role !== "parent")) continue;
    if (isMinor(p, asOf)) continue;
    parents.set(p.household_id, [...(parents.get(p.household_id) ?? []), p]);
  }

  const people = new Map<string, Profile>();
  let unreachable = 0;
  for (const id of Array.from(new Set(ids))) {
    const person = byId.get(id);
    if (!person) continue;
    if (!isMinor(person, asOf)) {
      people.set(person.id, person);
      continue;
    }
    const guardians = (person.household_id && parents.get(person.household_id)) || [];
    if (guardians.length === 0) unreachable += 1;
    for (const g of guardians) people.set(g.id, g);
  }

  const reached = Array.from(people.values());
  return { profileIds: reached.map((p) => p.id), emails: uniqueEmails(reached.map((p) => p.email)), unreachable };
}

export async function resolveRecipients(ids: string[]): Promise<BulkRecipients> {
  const { profiles } = await searchProfiles({ pageSize: FULL_ROSTER_PAGE_SIZE });
  return expandRecipients(ids, profiles);
}
