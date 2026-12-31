import { describe, expect, it } from "vitest";
import { canAccessFollowUps, canDeleteFollowUp, canEditFollowUp, contactStatus } from "./followUpRules";
import type { ClassSpec } from "./classRules";
import type { Profile } from "@/types/profile";

const child = { household_role: "child", status: "Member", campus: "Arlington", academic_grade_value: 6 } as Profile;
const fourth: ClassSpec = { campus: "Arlington", kind: "grade", low: 6, high: 7 };
const second: ClassSpec = { campus: "Arlington", kind: "grade", low: 4, high: 5 };
const volunteer = { tier: "volunteer" as const, childrenView: true, classes: [fourth] };

describe("canAccessFollowUps", () => {
  it("lets the class's volunteers in and keeps other classes out", () => {
    expect(canAccessFollowUps(volunteer, child)).toBe(true);
    expect(canAccessFollowUps({ ...volunteer, classes: [second] }, child)).toBe(false);
    expect(canAccessFollowUps({ ...volunteer, classes: [] }, child)).toBe(false);
  });

  it("needs children access, whatever the class", () => {
    expect(canAccessFollowUps({ ...volunteer, childrenView: false }, child)).toBe(false);
    expect(canAccessFollowUps({ tier: "team_lead", childrenView: false, classes: [] }, child)).toBe(false);
  });

  it("lets children's Team Leads and admins in without a class", () => {
    expect(canAccessFollowUps({ tier: "team_lead", childrenView: true, classes: [] }, child)).toBe(true);
    expect(canAccessFollowUps({ tier: "admin", childrenView: true, classes: [] }, child)).toBe(true);
    expect(canAccessFollowUps({ tier: "learner", childrenView: false, classes: [fourth] }, child)).toBe(false);
  });

  it("only keeps logs for children", () => {
    const adult = { ...child, household_role: "parent" } as Profile;
    expect(canAccessFollowUps({ tier: "admin", childrenView: true, classes: [] }, adult)).toBe(false);
  });
});

describe("changing entries", () => {
  const entry = { authorEmail: "Me@x.test" };
  it("lets authors edit and delete, and admins only delete others'", () => {
    expect(canEditFollowUp(entry, "me@x.test")).toBe(true);
    expect(canEditFollowUp(entry, "other@x.test")).toBe(false);
    expect(canDeleteFollowUp(entry, "other@x.test", "admin")).toBe(true);
    expect(canDeleteFollowUp(entry, "other@x.test", "team_lead")).toBe(false);
  });
});

describe("contactStatus", () => {
  it("counts the last 30 days as contacted", () => {
    expect(contactStatus(undefined, "2026-12-31")).toEqual({ contacted: false, label: "Never contacted" });
    expect(contactStatus("2026-12-31", "2026-12-31").label).toBe("Contacted today");
    expect(contactStatus("2026-12-01", "2026-12-31")).toEqual({ contacted: true, label: "Contacted 4 weeks ago" });
    expect(contactStatus("2026-11-30", "2026-12-31").contacted).toBe(false);
  });
});
