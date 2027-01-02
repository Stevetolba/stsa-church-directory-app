// ADR-0041: what a Sunday School class is, which children are in it, and who
// may assign it. Pure and client-safe, so the Volunteers page and the API
// apply the same rules.

import { calculateAge } from "./age";
import { GRADE_LEVELS, MAX_GRADE_VALUE, MIN_GRADE_VALUE } from "./grades";
import { ministryKey } from "./ministryRules";
import { SUNDAY_SCHOOL_PRESETS_BY_CAMPUS } from "./sundaySchoolGroups";
import type { Campus, Profile } from "@/types/profile";

const KINDERGARTEN = 2;

export const CLASS_CAMPUSES: Campus[] = ["Arlington", "Leesburg"];

// Grades use the lib/grades.ts scale (K=2 … 12th=14); ages are in years,
// for Tim's Tots.
export type RangeKind = "grade" | "age";

export interface ClassRange {
  kind: RangeKind;
  low: number;
  high: number;
}

export interface ClassSpec extends ClassRange {
  campus: Campus;
}

export const RANGE_LIMITS: Record<RangeKind, { min: number; max: number }> = {
  grade: { min: MIN_GRADE_VALUE, max: MAX_GRADE_VALUE },
  age: { min: 0, max: 18 },
};

// The classes each children's ministry covers, which is what its Team Leads
// may assign. Keyed by ministryKey().
const MINISTRY_RANGES: Record<string, ClassRange> = {
  [ministryKey("Tim's Tots")]: { kind: "age", low: 3, high: 5 },
  [ministryKey("KATW")]: { kind: "grade", low: 2, high: 7 },
  [ministryKey("The Wave Middle School")]: { kind: "grade", low: 8, high: 10 },
  [ministryKey("The Wave High School")]: { kind: "grade", low: 11, high: 14 },
};

// A Sunday School team is a ministry with classes of its own. Only its
// volunteers and Team Leads may be given a class, whoever is assigning.
export function onSundaySchoolTeam(teams: string[]): boolean {
  return teams.some((t) => ministryKey(t) in MINISTRY_RANGES);
}

// Who is assigning. A Team Lead's `teams` are their ministries that have
// access to children and families.
export type ClassManager = { kind: "admin" } | { kind: "lead"; campuses: Campus[]; teams: string[] };

// Whether `manager` may add or remove this class for a volunteer on
// `targetTeams`. A Team Lead needs a campus of theirs, and every grade (or
// age) in the class covered by a ministry they share with the volunteer.
export function canAssignClass(manager: ClassManager, targetTeams: string[], spec: ClassSpec): boolean {
  if (manager.kind === "admin") return true;
  if (!manager.campuses.includes(spec.campus)) return false;
  const target = new Set(targetTeams.map(ministryKey));
  const covered = manager.teams
    .map(ministryKey)
    .filter((key) => target.has(key))
    .map((key) => MINISTRY_RANGES[key])
    .filter((r): r is ClassRange => !!r && r.kind === spec.kind);
  for (let value = spec.low; value <= spec.high; value++) {
    if (!covered.some((r) => value >= r.low && value <= r.high)) return false;
  }
  return spec.low <= spec.high;
}

const CLASS_STATUSES: Profile["status"][] = ["Member", "Regular Attendee"];

export function childInClass(child: Profile, spec: ClassSpec, asOf?: Date): boolean {
  if (child.household_role !== "child" || !CLASS_STATUSES.includes(child.status)) return false;
  const campuses = child.campuses ?? (child.campus ? [child.campus] : []);
  if (!campuses.includes(spec.campus)) return false;
  // Age classes are Tim's Tots: once in Kindergarten a child belongs to their
  // grade's class, even while still 5.
  if (spec.kind === "age" && (child.academic_grade_value ?? 0) >= KINDERGARTEN) return false;
  const value =
    spec.kind === "grade"
      ? child.academic_grade_value
      : child.date_of_birth
        ? calculateAge(child.date_of_birth, asOf)
        : null;
  return value !== undefined && value !== null && value >= spec.low && value <= spec.high;
}

// The children in any of a volunteer's classes. Follows their current grade
// and age, so nothing needs reassigning when a child moves up.
export function childrenInClasses(profiles: Profile[], specs: ClassSpec[], asOf?: Date): Profile[] {
  return profiles.filter((p) => specs.some((s) => childInClass(p, s, asOf)));
}

export interface ClassOption extends ClassSpec {
  label: string;
}

export function presetClasses(campus: Campus): ClassOption[] {
  return SUNDAY_SCHOOL_PRESETS_BY_CAMPUS[campus].map(({ label, preset }) => ({
    campus,
    label,
    ...(preset.ageFrom !== undefined
      ? { kind: "age" as const, low: preset.ageFrom, high: preset.ageTo! }
      : { kind: "grade" as const, low: preset.gradeFrom!, high: preset.gradeTo! }),
  }));
}

export function gradeName(value: number): string {
  return GRADE_LEVELS.find((g) => g.value === value)?.label ?? String(value);
}

// The preset's name when the class is one, else its grades or ages.
export function classLabel(spec: ClassSpec): string {
  const preset = presetClasses(spec.campus).find(
    (p) => p.kind === spec.kind && p.low === spec.low && p.high === spec.high
  );
  if (preset) return preset.label;
  if (spec.kind === "age") {
    return spec.low === spec.high ? `Age ${spec.low}` : `Ages ${spec.low}–${spec.high}`;
  }
  return spec.low === spec.high ? gradeName(spec.low) : `${gradeName(spec.low)} – ${gradeName(spec.high)}`;
}
