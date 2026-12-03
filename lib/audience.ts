// ADR-0037: who the "Adult members" audience is, and the few fields shown.

import { calculateAge } from "./age";
import { MAX_GRADE_VALUE, MIN_GRADE_VALUE } from "./grades";
import { ministryKey } from "./ministryRules";
import { FULL_ROSTER_PAGE_SIZE, searchProfiles } from "./subsplash";
import type { Campus, MemberStatus, Profile } from "@/types/profile";
import type { AdultMember } from "@/types/directory";

const ADULT_STATUSES: MemberStatus[] = ["Member", "Regular Attendee"];

// Household role alone misses children who aren't in a household, so age and
// then school grade are checked too.
export function isAdultMember(p: Profile, asOf?: Date): boolean {
  if (p.household_role === "child" || !ADULT_STATUSES.includes(p.status)) return false;
  const age = p.date_of_birth ? calculateAge(p.date_of_birth, asOf) : null;
  if (age !== null) return age >= 18;
  const grade = p.academic_grade_value;
  return grade === undefined || grade < MIN_GRADE_VALUE || grade > MAX_GRADE_VALUE;
}

export function toAdultMember(p: Profile): AdultMember {
  return {
    id: p.id,
    first_name: p.first_name,
    last_name: p.last_name,
    email: p.email,
    phone_number: p.phone_number,
    campuses: p.campuses ?? (p.campus ? [p.campus] : []),
  };
}

// Every match, sorted by last name. Search covers name, email and phone only.
export async function searchAdultMembers(filters: { search?: string; campus?: Campus[] }): Promise<AdultMember[]> {
  const { profiles } = await searchProfiles({
    ...filters,
    status: ADULT_STATUSES,
    sortBy: "last_name",
    pageSize: FULL_ROSTER_PAGE_SIZE,
  });
  return profiles.filter((p) => isAdultMember(p)).map(toAdultMember);
}

// One address each, ignoring case.
export function uniqueEmails(emails: (string | undefined)[]): string[] {
  const byKey = new Map<string, string>();
  for (const email of emails) {
    const key = email?.trim().toLowerCase();
    if (key && !byKey.has(key)) byKey.set(key, email!.trim());
  }
  return Array.from(byKey.values());
}

// Email addresses of everyone serving on a team.
export async function teamEmails(team: string): Promise<string[]> {
  const key = ministryKey(team);
  const { profiles } = await searchProfiles({ volunteersOnly: true, pageSize: FULL_ROSTER_PAGE_SIZE });
  return uniqueEmails(
    profiles.filter((p) => p.teams?.some((t) => ministryKey(t) === key)).map((p) => p.email)
  );
}
