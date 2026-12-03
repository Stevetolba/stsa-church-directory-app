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
      adultView: false,
      adultEmail: false,
      adultExport: false,
      emailTeams: [],
      rosterTeams: ["KATW"],
      rosterExportTeams: ["KATW"],
    });
  });

  it("gives a Children and Youth volunteer a read-only view and no roster", () => {
    expect(scope(volunteer("Tims Tots"))).toEqual({
      childrenView: true,
      childrenEmail: false,
      childrenExport: false,
      adultView: false,
      adultEmail: false,
      adultExport: false,
      emailTeams: [],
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

describe("adult and own-team audiences", () => {
  const settings = (audience: MinistryAccess["audience"], on: boolean) => (): MinistryAccess => ({
    audience,
    leadEmail: on,
    leadExport: on,
    volunteerView: true,
  });

  it("opens the adult directory to a ministry set to adult members", () => {
    expect(scope(volunteer("Ushers"), settings("adult_members", true))).toMatchObject({
      adultView: true,
      adultEmail: false,
      adultExport: false,
      childrenView: false,
      emailTeams: [],
    });
    expect(scope(lead("Ushers"), settings("adult_members", true))).toMatchObject({
      adultView: true,
      adultEmail: true,
      adultExport: true,
      emailTeams: [],
    });
    expect(scope(lead("Ushers"), settings("adult_members", false))).toMatchObject({
      adultView: true,
      adultEmail: false,
      adultExport: false,
    });
  });

  it("lets only a switched-on Team Lead email their own team", () => {
    expect(scope(lead("Choir")).emailTeams).toEqual([]);
    expect(scope(lead("Choir"), settings("team_only", true))).toMatchObject({
      adultView: false,
      emailTeams: ["Choir"],
    });
    expect(scope(volunteer("Choir"), settings("team_only", true)).emailTeams).toEqual([]);
  });
});

describe("teamsWithin", () => {
  it("matches ministry names loosely and passes everything for admins", () => {
    expect(teamsWithin(["Tim's Tots", "Choir"], ["Tims Tots"])).toEqual(["Tim's Tots"]);
    expect(teamsWithin(["Choir"], "all")).toEqual(["Choir"]);
  });
});
