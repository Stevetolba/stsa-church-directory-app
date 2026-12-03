import { describe, expect, it } from "vitest";
import { computeScope, hasRoster, teamsWithin } from "./ministryScope";
import { defaultAccess, type MinistryAccess } from "./ministryRules";

const lead = (...ministries: string[]) => ({ role: "volunteer" as const, canEmailChildren: true, ministries });
const volunteer = (...ministries: string[]) => ({ role: "volunteer" as const, ministries });
const scope = (user: Parameters<typeof computeScope>[0], access = defaultAccess) => computeScope(user, access);

describe("computeScope with the default settings", () => {
  it("gives a Children and Youth lead families, email, export and their roster", () => {
    expect(scope(lead("KATW"))).toEqual({
      childrenView: true,
      childrenEmail: true,
      childrenExport: true,
      rosterTeams: ["KATW"],
      rosterExportTeams: ["KATW"],
    });
  });

  it("gives a Children and Youth volunteer a read-only view and no roster", () => {
    expect(scope(volunteer("Tims Tots"))).toEqual({
      childrenView: true,
      childrenEmail: false,
      childrenExport: false,
      rosterTeams: [],
      rosterExportTeams: [],
    });
  });

  it("keeps other ministries to their own team", () => {
    expect(scope(lead("Choir"))).toMatchObject({
      childrenView: false,
      childrenEmail: false,
      rosterTeams: ["Choir"],
      rosterExportTeams: [],
    });
    expect(scope(volunteer("Choir"))).toMatchObject({ childrenView: false, rosterTeams: ["Choir"] });
  });

  it("gives someone with no ministry nothing", () => {
    for (const user of [lead(), volunteer()]) {
      expect(hasRoster(scope(user))).toBe(false);
      expect(scope(user).childrenView).toBe(false);
    }
  });

  it("combines several ministries", () => {
    expect(scope(lead("Choir", "KATW"))).toMatchObject({
      childrenEmail: true,
      rosterTeams: ["Choir", "KATW"],
      rosterExportTeams: ["KATW"],
    });
  });

  it("gives admins everything and learners nothing", () => {
    expect(scope({ role: "admin" })).toMatchObject({ childrenEmail: true, rosterTeams: "all" });
    expect(scope({ role: "learner", ministries: ["KATW"] })).toMatchObject({ childrenView: false, rosterTeams: [] });
  });
});

describe("computeScope with saved settings", () => {
  const closed: MinistryAccess = {
    audience: "children_families",
    leadExport: false,
    leadEmail: false,
    volunteerView: false,
  };

  it("honours the volunteer view and lead switches", () => {
    expect(scope(volunteer("KATW"), () => closed).childrenView).toBe(false);
    expect(scope(lead("KATW"), () => closed)).toMatchObject({
      childrenView: true,
      childrenEmail: false,
      childrenExport: false,
    });
  });
});

describe("teamsWithin", () => {
  it("matches ministry names loosely and passes everything for admins", () => {
    expect(teamsWithin(["Tim's Tots", "Choir"], ["Tims Tots"])).toEqual(["Tim's Tots"]);
    expect(teamsWithin(["Choir"], "all")).toEqual(["Choir"]);
  });
});
