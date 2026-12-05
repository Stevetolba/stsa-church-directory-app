// ADR-0039: who can sign in to the directory, and at what level, in one list.
// Pure functions (no network or DB calls), so it can be unit tested; the route
// in app/api/admin/access gathers the inputs.
//
// Access comes from three places (lib/auth.ts):
//   - ADMIN_EMAILS (env): admin, any Google account
//   - the church Workspace domain: admin
//   - Subsplash DirectoryAccess + DirectoryRole on a profile: any tier
// Only the last can be changed from the app; the others are shown read-only.

import { pickProfileForEmail } from "./subsplash";
import { ACCESS_LEVELS, fieldsForLevel, levelFromProfile, type AccessLevel, type AccessUser } from "./accessLevels";
import type { Profile } from "@/types/profile";

export * from "./accessLevels";

function displayName(p: Pick<Profile, "first_name" | "last_name">): string {
  return `${p.first_name ?? ""} ${p.last_name ?? ""}`.trim();
}

export interface BuildAccessListInput {
  profiles: Profile[];
  adminEmails: string[];
  isWorkspaceEmail: (email: string) => boolean;
  // Lowercased email -> last successful sign-in (ISO 8601).
  lastSignIns: Map<string, string>;
  // Name recorded at sign-in, for admins with no Subsplash profile.
  signInNames?: Map<string, string>;
}

export function buildAccessList({
  profiles,
  adminEmails,
  isWorkspaceEmail,
  lastSignIns,
  signInNames = new Map(),
}: BuildAccessListInput): AccessUser[] {
  const byEmail = new Map<string, Profile[]>();
  for (const p of profiles) {
    const email = p.email?.trim().toLowerCase();
    if (!email) continue; // no email, no way to sign in
    const list = byEmail.get(email);
    if (list) list.push(p);
    else byEmail.set(email, [p]);
  }

  const users = new Map<string, AccessUser>();

  for (const [email, group] of Array.from(byEmail)) {
    const picked = pickProfileForEmail(
      group.map((p) => ({ id: p.id, hasAccess: !!p.directory_access, role: p.directory_role, teams: p.teams }))
    );
    const profile = group.find((p) => p.id === picked.id) ?? group[0];
    const envAdmin = adminEmails.includes(email);
    const workspace = isWorkspaceEmail(email);
    const level = envAdmin || workspace ? "admin" : levelFromProfile(profile);
    if (!level) continue;
    users.set(email, {
      email,
      name: displayName(profile) || email,
      level,
      source: envAdmin ? "admin_list" : workspace ? "workspace" : "subsplash",
      profileId: profile.id,
      ministries: profile.teams ?? [],
      lastSignIn: lastSignIns.get(email),
      sharedWith: group.filter((p) => p.id !== profile.id).map(displayName).filter(Boolean),
    });
  }

  // Admins on the env list, and Workspace accounts that have signed in, may
  // have no Subsplash profile at all. (Workspace accounts that never signed in
  // can't be listed: there's no Google directory lookup.)
  const extraAdmins = [
    ...adminEmails.map((e) => ({ email: e, source: "admin_list" as const })),
    ...Array.from(lastSignIns.keys())
      .filter((e) => isWorkspaceEmail(e) && !adminEmails.includes(e))
      .map((e) => ({ email: e, source: "workspace" as const })),
  ];
  for (const { email, source } of extraAdmins) {
    if (users.has(email)) continue;
    users.set(email, {
      email,
      name: signInNames.get(email) ?? email,
      level: "admin",
      source,
      ministries: [],
      lastSignIn: lastSignIns.get(email),
      sharedWith: [],
    });
  }

  const order = (u: AccessUser) => ACCESS_LEVELS.indexOf(u.level);
  return Array.from(users.values()).sort((a, b) => order(a) - order(b) || a.name.localeCompare(b.name));
}

// What to write so that `email` ends up at `level`: the chosen profile gets
// the level's fields, and any other profile on the same email that grants
// access on its own is cleared — otherwise sign-in could still pick it
// (pickProfileForEmail prefers whichever profile grants the most).
export function planAccessChange(
  target: Pick<Profile, "id" | "email">,
  sameEmail: Profile[],
  level: AccessLevel | null
): { profileId: string; fields: ReturnType<typeof fieldsForLevel> }[] {
  const writes = [{ profileId: target.id, fields: fieldsForLevel(level) }];
  for (const p of sameEmail) {
    if (p.id === target.id) continue;
    if (levelFromProfile(p)) writes.push({ profileId: p.id, fields: fieldsForLevel(null) });
  }
  return writes;
}
