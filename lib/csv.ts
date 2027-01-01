import type { Profile } from "@/types/profile";
import type { VolunteerRow } from "@/types/volunteer";
import type { Household } from "@/types/household";
import type { ChildWithParents } from "@/lib/subsplash";
import type { CheckInRecord } from "@/types/attendance";
import type { SeriesFrequencyPerson } from "@/lib/attendance";
import { timeLabelInTz } from "@/lib/eventTime";
import { campusesOf, householdCampuses } from "@/lib/household";

// Minimal CSV encoder — no dependency needed for the flat, string-only rows
// this app exports. RFC 4180: quote a field if it contains a comma, quote,
// or newline, and double up any embedded quotes.
function escapeCsvField(value: string): string {
  return /[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

export function toCsv(rows: Record<string, string>[], columns: { key: string; label: string }[]): string {
  const header = columns.map((c) => escapeCsvField(c.label)).join(",");
  const lines = rows.map((row) => columns.map((c) => escapeCsvField(row[c.key] ?? "")).join(","));
  return [header, ...lines].join("\r\n");
}

// Triggers a browser download of the given CSV text. Client-only (needs
// document/URL), never called from a server component.
export function downloadCsv(filename: string, csv: string): void {
  // Leading BOM so Excel (the most common consumer of a church directory
  // export) opens the file as UTF-8 instead of guessing a legacy encoding.
  const blob = new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

// Shared column set for People/Children exports — a superset that's still
// meaningful for both (Household Role/Grade are simply blank for a profile
// they don't apply to).
export const PROFILE_EXPORT_COLUMNS: { key: string; label: string }[] = [
  { key: "first_name", label: "First Name" },
  { key: "last_name", label: "Last Name" },
  { key: "email", label: "Email" },
  { key: "phone", label: "Phone" },
  { key: "status", label: "Status" },
  { key: "campus", label: "Campus" },
  { key: "household", label: "Household" },
  { key: "household_role", label: "Household Role" },
  { key: "grade", label: "Grade" },
  { key: "address", label: "Address" },
];

export function profileToExportRow(profile: Profile): Record<string, string> {
  return {
    first_name: profile.first_name,
    last_name: profile.last_name,
    email: profile.email,
    phone: profile.phone_number ?? "",
    status: profile.status,
    campus: campusesOf(profile).join("; "),
    household: profile.household_name ?? "",
    household_role: profile.household_role ?? "",
    grade: profile.academic_grade ?? "",
    address: profile.address ?? "",
  };
}

// Children and Youth export — adds Parent 1/Parent 2 contact columns
// alongside the same base fields, so a roster of children also carries who
// to contact for each. Not a new exposure: a volunteer viewing a child can
// already see that child's parents by opening the household (ADR-0011) —
// this just bundles it into the same row for a printable/shareable export.
export const CHILD_EXPORT_COLUMNS: { key: string; label: string }[] = [
  ...PROFILE_EXPORT_COLUMNS,
  { key: "date_of_birth", label: "Date of Birth" },
  { key: "parent1_name", label: "Parent 1 Name" },
  { key: "parent1_phone", label: "Parent 1 Phone" },
  { key: "parent1_email", label: "Parent 1 Email" },
  { key: "parent2_name", label: "Parent 2 Name" },
  { key: "parent2_phone", label: "Parent 2 Phone" },
  { key: "parent2_email", label: "Parent 2 Email" },
];

export function childProfileToExportRow(child: ChildWithParents): Record<string, string> {
  return {
    ...profileToExportRow(child),
    date_of_birth: child.date_of_birth ?? "",
    parent1_name: child.parent1 ? `${child.parent1.first_name} ${child.parent1.last_name}` : "",
    parent1_phone: child.parent1?.phone_number ?? "",
    parent1_email: child.parent1?.email ?? "",
    parent2_name: child.parent2 ? `${child.parent2.first_name} ${child.parent2.last_name}` : "",
    parent2_phone: child.parent2?.phone_number ?? "",
    parent2_email: child.parent2?.email ?? "",
  };
}

// Household export — one row per member, with the household's own fields
// repeated on every row so opening the CSV in Excel/Sheets and sorting by
// "Household Name" (already the row order below) visibly groups each
// family's members together. A household with no members still gets a
// single row (blank member fields) so it isn't silently dropped from the
// export.
export const HOUSEHOLD_EXPORT_COLUMNS: { key: string; label: string }[] = [
  { key: "household_name", label: "Household Name" },
  { key: "household_address", label: "Household Address" },
  { key: "household_campus", label: "Household Campus" },
  { key: "member_first_name", label: "Member First Name" },
  { key: "member_last_name", label: "Member Last Name" },
  { key: "household_role", label: "Household Role" },
  { key: "status", label: "Status" },
  { key: "grade", label: "Grade" },
  { key: "email", label: "Email" },
  { key: "phone", label: "Phone" },
];

export function householdsToExportRows(households: Household[]): Record<string, string>[] {
  const sorted = [...households].sort((a, b) => (a.name ?? "").localeCompare(b.name ?? ""));
  return sorted.flatMap((household) => {
    const base = {
      household_name: household.name ?? "",
      household_address: household.address ?? "",
      household_campus: householdCampuses(household).join("; "),
    };
    const members = household.members ?? [];
    if (members.length === 0) {
      return [
        {
          ...base,
          member_first_name: "",
          member_last_name: "",
          household_role: "",
          status: "",
          grade: "",
          email: "",
          phone: "",
        },
      ];
    }
    return members.map((member) => ({
      ...base,
      member_first_name: member.first_name,
      member_last_name: member.last_name,
      household_role: member.household_role ?? "",
      status: member.status,
      grade: member.academic_grade ?? "",
      email: member.email,
      phone: member.phone_number ?? "",
    }));
  });
}

// Occurrence attendance report export (ADR-0015 Phase 4; source column added
// ADR-0021 — imported rows carry no check-in operator or check-out data, so
// "Checked In By"/"Checked Out *" are only meaningful for a pre-ADR-0021
// live/backfill row).
export const OCCURRENCE_REPORT_COLUMNS: { key: string; label: string }[] = [
  { key: "name", label: "Name" },
  { key: "type", label: "Type" },
  { key: "session", label: "Session" },
  { key: "source", label: "Source" },
  { key: "checked_in_at", label: "Checked In At" },
  { key: "checked_in_by", label: "Checked In By" },
  { key: "checked_out_at", label: "Checked Out At" },
  { key: "checked_out_by", label: "Checked Out By" },
  { key: "dropped_off_by", label: "Dropped Off By" },
];

const METHOD_LABEL: Record<CheckInRecord["method"], string> = {
  subsplash: "Subsplash",
  backfill: "Backfill",
  live: "Live",
  kiosk: "Kiosk",
};

// An imported row's check-in/check-out times are real (Subsplash's own
// Check-In export), so they're exported like any other row. "Checked In
// By"/"Checked Out By" stay blank for an import, since there's no real
// operator identity behind them (`checkedInBy` is a synthetic
// "import:subsplash" marker, not a person) — Dropped Off By is the
// meaningful "who" for an imported child row instead.
export function checkInToExportRow(record: CheckInRecord, timezone: string): Record<string, string> {
  const isImported = record.method === "subsplash";
  return {
    name: record.displayName,
    type: record.isGuest ? "Guest" : record.isChild ? "Child" : "Adult",
    session: record.sessionName ?? "",
    source: METHOD_LABEL[record.method],
    checked_in_at: timeLabelInTz(new Date(record.checkedInAt), timezone),
    checked_in_by: isImported ? "" : record.checkedInBy,
    checked_out_at: record.checkedOutAt ? timeLabelInTz(new Date(record.checkedOutAt), timezone) : "",
    checked_out_by: isImported ? "" : (record.checkedOutBy ?? ""),
    dropped_off_by: record.droppedOffByName ?? "",
  };
}

// Series frequency report export — one column per occurrence date (an "X"
// marks attendance), plus summary columns. Columns are built per-call since
// they depend on the report's date range, unlike the static sets above.
export function seriesFrequencyColumns(occurrenceDates: string[]): { key: string; label: string }[] {
  return [
    { key: "name", label: "Name" },
    { key: "type", label: "Type" },
    { key: "grade", label: "Grade" },
    { key: "attended", label: "Attended" },
    { key: "total", label: "Total" },
    { key: "percent", label: "Percent" },
    { key: "last_attended", label: "Last Attended" },
    ...occurrenceDates.map((d) => ({ key: `date_${d}`, label: d })),
  ];
}

export function seriesFrequencyToExportRow(
  person: SeriesFrequencyPerson,
  occurrenceDates: string[]
): Record<string, string> {
  const row: Record<string, string> = {
    name: person.displayName,
    type: person.isChild ? "Child" : "Adult",
    grade: person.grade ?? "",
    attended: String(person.attendedDates.length),
    total: String(occurrenceDates.length),
    percent: occurrenceDates.length
      ? `${Math.round((person.attendedDates.length / occurrenceDates.length) * 100)}%`
      : "",
    last_attended: person.lastAttended ?? "",
  };
  const attended = new Set(person.attendedDates);
  for (const d of occurrenceDates) row[`date_${d}`] = attended.has(d) ? "X" : "";
  return row;
}

// Volunteer roster export — volunteer contact details plus their Teams and
// Roles. Multiple values in one cell are joined with "; " (a comma would
// force quoting and read poorly in a spreadsheet).
export const VOLUNTEER_EXPORT_COLUMNS: { key: string; label: string }[] = [
  { key: "team", label: "Team" },
  { key: "first_name", label: "First Name" },
  { key: "last_name", label: "Last Name" },
  { key: "email", label: "Email" },
  { key: "phone", label: "Phone" },
  { key: "campus", label: "Campus" },
  { key: "teams", label: "All Teams" },
  { key: "roles", label: "Roles" },
  { key: "status", label: "Status" },
];

export function volunteerToExportRow(v: VolunteerRow): Record<string, string> {
  return {
    first_name: v.first_name,
    last_name: v.last_name,
    email: v.email,
    phone: v.phone_number ?? "",
    campus: v.campuses.join("; "),
    teams: v.teams.join("; "),
    roles: v.ministry_roles.join("; "),
    status: v.status,
  };
}

// Grouped by Team: teams in alphabetical order, people within a team in the
// order given. Someone on several teams is listed under each; people with no
// team come last. `onlyTeams` (the active Team filter) limits the groups, so a
// filtered export doesn't also list those people's other teams.
export function volunteersToExportRows(
  volunteers: VolunteerRow[],
  onlyTeams: string[] = []
): Record<string, string>[] {
  const groups = new Map<string, Record<string, string>[]>();
  const noTeam: Record<string, string>[] = [];
  for (const v of volunteers) {
    const row = volunteerToExportRow(v);
    if (v.teams.length === 0) noTeam.push({ ...row, team: "No Team" });
    for (const team of v.teams) {
      if (onlyTeams.length > 0 && !onlyTeams.includes(team)) continue;
      const group = groups.get(team) ?? [];
      group.push({ ...row, team });
      groups.set(team, group);
    }
  }
  const teams = Array.from(groups.keys()).sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
  return [...teams.flatMap((team) => groups.get(team) ?? []), ...noTeam];
}
