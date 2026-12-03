import { beforeEach, describe, expect, it, vi } from "vitest";
import { listMinistrySettings, saveMinistrySetting } from "./ministryAccess";
import { defaultAccess, ministryKey } from "./ministryRules";

vi.mock("./db", () => ({ isDbConfigured: () => false, getDb: () => null }));

describe("defaultAccess", () => {
  it("gives the Children and Youth ministries families, export and email", () => {
    for (const name of ["Tim's Tots", "Tims Tots", "KATW", "The Wave Middle School", "the wave  high school"]) {
      expect(defaultAccess(name)).toEqual({
        audience: "children_families",
        leadExport: true,
        leadEmail: true,
        volunteerView: true,
      });
    }
  });

  it("starts every other ministry closed", () => {
    expect(defaultAccess("Choir")).toEqual({
      audience: "team_only",
      leadExport: false,
      leadEmail: false,
      volunteerView: true,
    });
  });

  it("matches names regardless of apostrophes, case and spacing", () => {
    expect(ministryKey(" Tim’s   TOTS ")).toBe("tims tots");
  });
});

describe("saved ministry settings", () => {
  beforeEach(() => {
    globalThis.__ministryAccessStore = undefined;
  });

  it("override the default for that ministry only", async () => {
    const access = { audience: "adult_members", leadExport: false, leadEmail: true, volunteerView: false } as const;
    await saveMinistrySetting("Choir", access, "a@x.test");
    const [choir, ushers] = await listMinistrySettings(["Choir", "Ushers"]);
    expect(choir).toEqual({ name: "Choir", ...access, isDefault: false });
    expect(ushers).toMatchObject({ audience: "team_only", isDefault: true });
  });
});
