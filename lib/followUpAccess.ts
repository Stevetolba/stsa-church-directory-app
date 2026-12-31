// ADR-0043: the signed-in person's access to one child's log. Server only.

import { canAccessFollowUps } from "./followUpRules";
import { myClasses } from "./myClass";
import { tierOf, type PermissionUser } from "./permissions";
import { getScope } from "./viewerScope";
import type { Profile } from "@/types/profile";

export async function mayFollowUp(
  user: (PermissionUser & { profileId?: string }) | undefined,
  child: Profile
): Promise<boolean> {
  const tier = tierOf(user);
  if (tier === "admin") return canAccessFollowUps({ tier, childrenView: true, classes: [] }, child);
  const [scope, classes] = await Promise.all([getScope(user), myClasses(user)]);
  return canAccessFollowUps({ tier, childrenView: scope.childrenView, classes }, child);
}
