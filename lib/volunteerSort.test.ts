import { describe, expect, it } from "vitest";
import { sortVolunteers } from "./volunteerSort";
import type { VolunteerRow } from "@/types/volunteer";

const row = (id: string, last_name: string, teams: string[]): VolunteerRow => ({
  id,
  first_name: "A",
  last_name,
  email: `${id}@example.com`,
  status: "Member",
  campuses: ["Arlington"],
  teams,
  ministry_roles: [],
});

const people = [row("1", "Zed", ["audio"]), row("2", "Brown", []), row("3", "Adams", ["Worship"]), row("4", "Cole", ["audio"])];
const ids = (rows: VolunteerRow[]) => rows.map((v) => v.id);

describe("sortVolunteers", () => {
  it("sorts by last name in both directions without mutating the input", () => {
    expect(ids(sortVolunteers(people, { key: "name", dir: "asc" }))).toEqual(["3", "2", "4", "1"]);
    expect(ids(sortVolunteers(people, { key: "name", dir: "desc" }))).toEqual(["1", "4", "2", "3"]);
    expect(ids(people)).toEqual(["1", "2", "3", "4"]);
  });

  it("ignores case, breaks ties by name and keeps blanks last", () => {
    expect(ids(sortVolunteers(people, { key: "team", dir: "asc" }))).toEqual(["4", "1", "3", "2"]);
    expect(ids(sortVolunteers(people, { key: "team", dir: "desc" }))).toEqual(["3", "4", "1", "2"]);
  });
});
