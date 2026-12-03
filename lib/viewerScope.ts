import { loadMinistryLookup } from "./ministryAccess";
import { computeScope, type Scope } from "./ministryScope";
import { defaultAccess } from "./ministryRules";
import { tierOf, type PermissionUser } from "./permissions";

// ADR-0036: the signed-in person's scope, from the saved ministry settings.
export async function getScope(user: PermissionUser | undefined): Promise<Scope> {
  const tier = tierOf(user);
  // Admins and learners don't depend on the settings, so skip the read.
  if (tier !== "team_lead" && tier !== "volunteer") return computeScope(user, defaultAccess);
  try {
    return computeScope(user, await loadMinistryLookup());
  } catch (err) {
    // Fall back to the built-in defaults rather than failing every page.
    console.error("Failed to load ministry settings; using defaults", err);
    return computeScope(user, defaultAccess);
  }
}
