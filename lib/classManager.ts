// ADR-0041: who the signed-in person is when assigning classes, or null when
// they may not assign any.

import { CLASS_CAMPUSES, type ClassManager } from "./classRules";
import { loadMinistryLookup } from "./ministryAccess";
import { tierOf, type PermissionUser } from "./permissions";
import { getProfile } from "./subsplash";

export async function getClassManager(
  user: (PermissionUser & { profileId?: string }) | undefined
): Promise<ClassManager | null> {
  const tier = tierOf(user);
  if (tier === "admin") return { kind: "admin" };
  if (tier !== "team_lead" || !user?.profileId) return null;
  // No fallback to default settings: if they can't be read, this fails rather
  // than grant something an admin has switched off.
  const [accessFor, profile] = await Promise.all([loadMinistryLookup(), getProfile(user.profileId)]);
  const teams = (user.ministries ?? []).filter((t) => accessFor(t).audience === "children_families");
  if (teams.length === 0) return null;
  const campuses = profile?.campuses ?? (profile?.campus ? [profile.campus] : []);
  return { kind: "lead", teams, campuses: campuses.filter((c) => CLASS_CAMPUSES.includes(c)) };
}
