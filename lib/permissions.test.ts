import { describe, expect, it } from "vitest";
import { can, type Capability, type PermissionUser } from "./permissions";

const admin: PermissionUser = { role: "admin" };
const lead: PermissionUser = { role: "volunteer", canEmailChildren: true, ministries: ["Choir"] };
const volunteer: PermissionUser = { role: "volunteer", ministries: ["Choir"] };
const learner: PermissionUser = { role: "learner", ministries: ["Choir"] };
const EVERYONE = { admin, lead, volunteer, learner };

function holders(capability: Capability) {
  return Object.entries(EVERYONE)
    .filter(([, user]) => can(user, capability))
    .map(([name]) => name);
}

describe("can", () => {
  it("grants each capability to the right tiers", () => {
    expect(holders("training")).toEqual(["admin", "lead", "volunteer", "learner"]);
    expect(holders("children.view")).toEqual(["admin", "lead", "volunteer"]);
    expect(holders("reports.view")).toEqual(["admin", "lead", "volunteer"]);
    for (const c of ["contacts.export", "email.send", "roster.view"] as const) {
      expect(holders(c)).toEqual(["admin", "lead"]);
    }
    for (const c of ["people.view", "roster.edit", "reports.all"] as const) {
      expect(holders(c)).toEqual(["admin"]);
    }
  });

  it("denies a missing user or role", () => {
    expect(can(undefined, "training")).toBe(false);
    expect(can({}, "training")).toBe(false);
  });
});
