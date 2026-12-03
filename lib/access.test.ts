import { beforeEach, describe, expect, it, vi } from "vitest";
import { canContactParents, deriveAccess } from "./access";
import {
  requireAdmin,
  requireCanEmailChildren,
  requireReportAccess,
  requireStaffOrAdmin,
  requireVolunteerRosterAccess,
} from "./rbac";
import { SUNDAY_SCHOOL_SERIES_BY_CAMPUS } from "./reportAccess";

const session = vi.hoisted(() => ({ current: null as unknown }));
vi.mock("./auth", () => ({ auth: async () => session.current }));
vi.mock("./accessLog", () => ({ recordAccessEvent: async () => {} }));

const USERS = {
  admin: { role: "admin", canEmailChildren: false },
  lead: { role: "volunteer", canEmailChildren: true },
  volunteer: { role: "volunteer", canEmailChildren: false },
  learner: { role: "learner", canEmailChildren: false },
} as const;
type Who = keyof typeof USERS;

async function allowed(guard: () => Promise<unknown>): Promise<Who[]> {
  const passed: Who[] = [];
  for (const who of Object.keys(USERS) as Who[]) {
    session.current = { user: { email: `${who}@example.test`, ...USERS[who] } };
    if ((await guard()) === null) passed.push(who);
  }
  return passed;
}

describe("route guards by tier", () => {
  beforeEach(() => {
    session.current = null;
  });

  it("rejects a missing session with 401", async () => {
    expect((await requireAdmin())?.status).toBe(401);
    expect((await requireCanEmailChildren())?.status).toBe(401);
  });

  it("limits each surface to the right tiers", async () => {
    const sundaySchool = SUNDAY_SCHOOL_SERIES_BY_CAMPUS.Arlington;
    expect(await allowed(requireAdmin)).toEqual(["admin"]);
    expect(await allowed(() => requireStaffOrAdmin("x"))).toEqual(["admin"]);
    expect(await allowed(requireCanEmailChildren)).toEqual(["admin", "lead"]);
    expect(await allowed(requireVolunteerRosterAccess)).toEqual(["admin", "lead"]);
    expect(await allowed(() => requireReportAccess(sundaySchool, "x"))).toEqual(["admin", "lead", "volunteer"]);
    expect(await allowed(() => requireReportAccess("other-series", "x"))).toEqual(["admin"]);
  });

  it("lets only admin and Team Lead contact parents", () => {
    expect((Object.keys(USERS) as Who[]).filter((w) => canContactParents(USERS[w]))).toEqual(["admin", "lead"]);
    expect(canContactParents(undefined)).toBe(false);
  });
});

describe("deriveAccess", () => {
  it("maps Subsplash fields to a tier", () => {
    expect(deriveAccess({ hasAccess: false, role: "Admin" })).toEqual({ role: "admin", canEmailChildren: false });
    expect(deriveAccess({ hasAccess: false, role: "Team Lead" })).toEqual({
      role: "volunteer",
      canEmailChildren: true,
    });
    expect(deriveAccess({ hasAccess: false, role: "Learner" })?.role).toBe("learner");
    expect(deriveAccess({ hasAccess: true, role: "Learner" })?.role).toBe("volunteer");
    expect(deriveAccess({ hasAccess: true })).toEqual({ role: "volunteer", canEmailChildren: false });
  });

  it("returns null once nothing grants access", () => {
    expect(deriveAccess({ hasAccess: false })).toBeNull();
    expect(deriveAccess({ hasAccess: false, role: "Volunteer" })).toBeNull();
  });
});
