import { beforeEach, describe, expect, it, vi } from "vitest";
import { deriveAccess } from "./access";
import {
  requireAdmin,
  requireAdultDirectory,
  requireCanEmailAdults,
  requireCanEmailTeams,
  requireCanEmailChildren,
  requireReportAccess,
  requireStaffOrAdmin,
  requireVolunteerRosterAccess,
} from "./rbac";
import { saveMinistrySetting } from "./ministryAccess";
import { SUNDAY_SCHOOL_SERIES_BY_CAMPUS } from "./reportAccess";

const session = vi.hoisted(() => ({ current: null as unknown }));
vi.mock("./auth", () => ({ auth: async () => session.current }));
vi.mock("./accessLog", () => ({ recordAccessEvent: async () => {} }));

const USERS = {
  admin: { role: "admin", canEmailChildren: false },
  lead: { role: "volunteer", canEmailChildren: true, ministries: ["KATW"] },
  volunteer: { role: "volunteer", canEmailChildren: false, ministries: ["KATW"] },
  choirLead: { role: "volunteer", canEmailChildren: true, ministries: ["Choir"] },
  learner: { role: "learner", canEmailChildren: false, ministries: ["KATW"] },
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
    expect(await allowed(requireVolunteerRosterAccess)).toEqual(["admin", "lead", "choirLead"]);
    expect(await allowed(() => requireReportAccess(sundaySchool, "x"))).toEqual(["admin", "lead", "volunteer"]);
    expect(await allowed(() => requireReportAccess("other-series", "x"))).toEqual(["admin"]);
  });

  it("keeps adult and team email closed until a ministry is set up for them", async () => {
    expect(await allowed(requireAdultDirectory)).toEqual(["admin"]);
    expect(await allowed(requireCanEmailAdults)).toEqual(["admin"]);
    expect(await allowed(requireCanEmailTeams)).toEqual(["admin"]);

    const open = { leadEmail: true, leadExport: false, volunteerView: true };
    await saveMinistrySetting("Choir", { audience: "adult_members", ...open }, "a@example.test");
    expect(await allowed(requireAdultDirectory)).toEqual(["admin", "choirLead"]);
    expect(await allowed(requireCanEmailAdults)).toEqual(["admin", "choirLead"]);
    expect(await allowed(requireCanEmailTeams)).toEqual(["admin"]);

    await saveMinistrySetting("Choir", { audience: "team_only", ...open }, "a@example.test");
    expect(await allowed(requireAdultDirectory)).toEqual(["admin"]);
    expect(await allowed(requireCanEmailTeams)).toEqual(["admin", "choirLead"]);
    globalThis.__ministryAccessStore = undefined;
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
