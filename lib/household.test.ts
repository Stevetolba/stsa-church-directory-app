import { describe, expect, it } from "vitest";
import { campusesOf, householdCampuses } from "./household";
import type { Household } from "@/types/household";
import type { Profile } from "@/types/profile";

const dual = { campus: "Leesburg", campuses: ["Leesburg", "Arlington"], household_role: "parent" } as Profile;

describe("campuses", () => {
  it("returns every campus, not just the first", () => {
    expect(campusesOf(dual)).toEqual(["Leesburg", "Arlington"]);
    expect(householdCampuses({ members: [dual] } as Household)).toEqual(["Leesburg", "Arlington"]);
  });

  it("falls back to the single campus field", () => {
    expect(campusesOf({ campus: "Arlington" })).toEqual(["Arlington"]);
    expect(campusesOf({})).toEqual([]);
  });
});
