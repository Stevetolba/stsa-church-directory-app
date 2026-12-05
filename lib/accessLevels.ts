// ADR-0039: the access levels the User Access page offers, and the Subsplash
// fields behind each. Client-safe (no server imports), so the page can use it.

import { deriveAccess } from "./access";
import { tierOf, type Tier } from "./permissions";
import type { DirectoryRole, Profile } from "@/types/profile";

export type AccessLevel = Tier;

export const ACCESS_LEVELS: AccessLevel[] = ["admin", "team_lead", "volunteer", "learner"];

export const ACCESS_LEVEL_LABELS: Record<AccessLevel, string> = {
  admin: "Admin",
  team_lead: "Team Lead",
  volunteer: "Volunteer",
  learner: "Training only",
};

// Where a person's access comes from. Only "subsplash" is editable here.
export type AccessSource = "subsplash" | "admin_list" | "workspace";

// One row of the User Access page (built by lib/userAccess.ts).
export interface AccessUser {
  email: string;
  name: string;
  level: AccessLevel;
  source: AccessSource;
  // The profile sign-in resolves to (lib/subsplash.ts pickProfileForEmail).
  profileId?: string;
  ministries: string[];
  lastSignIn?: string; // ISO 8601
  // Other active profiles sharing this email (a child on a parent's address).
  sharedWith: string[];
}

// The two Subsplash fields that give each level; null removes access.
// "Volunteer" is how DirectoryRole reads as "no elevation" (ADR-0017), since
// a dropdown can't be reliably cleared through the API.
export function fieldsForLevel(level: AccessLevel | null): {
  directory_access: boolean;
  directory_role: DirectoryRole;
} {
  switch (level) {
    case "admin":
      return { directory_access: true, directory_role: "Admin" };
    case "team_lead":
      return { directory_access: true, directory_role: "Team Lead" };
    case "volunteer":
      return { directory_access: true, directory_role: "Volunteer" };
    case "learner":
      return { directory_access: false, directory_role: "Learner" };
    default:
      return { directory_access: false, directory_role: "Volunteer" };
  }
}

// The level a profile's own fields give, or null for none. Same rules as
// sign-in (lib/access.ts deriveAccess).
export function levelFromProfile(p: Pick<Profile, "directory_access" | "directory_role">): AccessLevel | null {
  const access = deriveAccess({ hasAccess: !!p.directory_access, role: p.directory_role });
  return access ? tierOf(access) : null;
}
