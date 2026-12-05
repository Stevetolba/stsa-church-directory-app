import { describe, expect, it } from "vitest";
import {
  ACCESS_LEVELS,
  buildAccessList,
  fieldsForLevel,
  levelFromProfile,
  planAccessChange,
} from "./userAccess";
import type { Profile } from "@/types/profile";

function profile(p: Partial<Profile> & { id: string }): Profile {
  return {
    first_name: p.id,
    last_name: "Test",
    email: `${p.id}@example.com`,
    status: "Member",
    created_at: "",
    updated_at: "",
    ...p,
  } as Profile;
}

const isWorkspaceEmail = (e: string) => e.endsWith("@stsa.church");

function build(profiles: Profile[], opts: { adminEmails?: string[]; lastSignIns?: Map<string, string> } = {}) {
  return buildAccessList({
    profiles,
    adminEmails: opts.adminEmails ?? [],
    isWorkspaceEmail,
    lastSignIns: opts.lastSignIns ?? new Map(),
  });
}

describe("fieldsForLevel / levelFromProfile", () => {
  it("round-trips every level", () => {
    for (const level of ACCESS_LEVELS) {
      expect(levelFromProfile(fieldsForLevel(level))).toBe(level);
    }
  });

  it("removing access leaves no level", () => {
    expect(levelFromProfile(fieldsForLevel(null))).toBeNull();
  });
});

describe("buildAccessList", () => {
  it("lists only people with access, admins first", () => {
    const users = build([
      profile({ id: "none" }),
      profile({ id: "vol", directory_access: true }),
      profile({ id: "lead", directory_access: true, directory_role: "Team Lead" }),
      profile({ id: "boss", directory_role: "Admin" }),
      profile({ id: "learn", directory_role: "Learner" }),
    ]);
    expect(users.map((u) => [u.profileId, u.level])).toEqual([
      ["boss", "admin"],
      ["lead", "team_lead"],
      ["vol", "volunteer"],
      ["learn", "learner"],
    ]);
    expect(users.every((u) => u.source === "subsplash")).toBe(true);
  });

  it("skips profiles with no email", () => {
    expect(build([profile({ id: "x", email: "", directory_access: true })])).toEqual([]);
  });

  it("uses the profile sign-in would pick when an email is shared", () => {
    const users = build([
      profile({ id: "kid", email: "family@example.com", first_name: "Kid" }),
      profile({ id: "mom", email: "Family@example.com", first_name: "Mom", directory_access: true }),
    ]);
    expect(users).toHaveLength(1);
    expect(users[0]).toMatchObject({ profileId: "mom", level: "volunteer", sharedWith: ["Kid Test"] });
  });

  it("marks env-list and Workspace admins, even without a profile", () => {
    const users = build([profile({ id: "pastor", email: "pastor@stsa.church" })], {
      adminEmails: ["owner@gmail.com"],
      lastSignIns: new Map([
        ["office@stsa.church", "2026-12-01T10:00:00.000Z"],
        ["stranger@gmail.com", "2026-12-01T10:00:00.000Z"],
      ]),
    });
    expect(users.map((u) => [u.email, u.source])).toEqual([
      ["office@stsa.church", "workspace"],
      ["owner@gmail.com", "admin_list"],
      ["pastor@stsa.church", "workspace"],
    ]);
    expect(users.find((u) => u.email === "office@stsa.church")?.lastSignIn).toBe("2026-12-01T10:00:00.000Z");
  });

  it("env-list admin overrides a lower Subsplash level", () => {
    const [u] = build([profile({ id: "a", directory_access: true })], { adminEmails: ["a@example.com"] });
    expect(u).toMatchObject({ level: "admin", source: "admin_list", profileId: "a" });
  });
});

describe("planAccessChange", () => {
  it("writes the target and clears other granting profiles on the same email", () => {
    const target = profile({ id: "mom", email: "f@example.com" });
    const writes = planAccessChange(
      target,
      [
        target,
        profile({ id: "kid", email: "f@example.com" }),
        profile({ id: "old", email: "f@example.com", directory_role: "Admin" }),
      ],
      "volunteer"
    );
    expect(writes).toEqual([
      { profileId: "mom", fields: { directory_access: true, directory_role: "Volunteer" } },
      { profileId: "old", fields: { directory_access: false, directory_role: "Volunteer" } },
    ]);
  });

  it("removing access clears the target", () => {
    const target = profile({ id: "v", directory_access: true });
    expect(planAccessChange(target, [target], null)).toEqual([
      { profileId: "v", fields: { directory_access: false, directory_role: "Volunteer" } },
    ]);
  });
});
