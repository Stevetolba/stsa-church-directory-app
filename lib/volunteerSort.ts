import type { VolunteerRow } from "@/types/volunteer";

export const VOLUNTEER_SORT_KEYS = ["name", "campus", "team", "role", "email", "phone"] as const;
export type VolunteerSortKey = (typeof VOLUNTEER_SORT_KEYS)[number];
export interface VolunteerSort {
  key: VolunteerSortKey;
  dir: "asc" | "desc";
}

const compare = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: "base", numeric: true });

const byName = (a: VolunteerRow, b: VolunteerRow) =>
  compare(a.last_name, b.last_name) || compare(a.first_name, b.first_name);

// A cell with several values sorts by them in alphabetical order (the order
// the table shows its chips in).
const joined = (values: string[]) => [...values].sort(compare).join(", ");

const CELL: Record<Exclude<VolunteerSortKey, "name">, (v: VolunteerRow) => string> = {
  campus: (v) => joined(v.campuses),
  team: (v) => joined(v.teams),
  role: (v) => joined(v.ministry_roles),
  email: (v) => v.email,
  phone: (v) => v.phone_number ?? "",
};

// Returns a new array. Blank cells stay at the bottom in either direction, and
// ties are listed by name A→Z.
export function sortVolunteers(volunteers: VolunteerRow[], { key, dir }: VolunteerSort): VolunteerRow[] {
  const sign = dir === "asc" ? 1 : -1;
  return [...volunteers].sort((a, b) => {
    if (key === "name") return sign * byName(a, b);
    const x = CELL[key](a);
    const y = CELL[key](b);
    if (!x !== !y) return x ? -1 : 1;
    return sign * compare(x, y) || byName(a, b);
  });
}
