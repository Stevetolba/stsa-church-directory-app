// Who may still sign in with a passkey (ADR-0045). A passkey proves identity
// only, so this asks what Google sign-in asks (lib/auth.ts).

import { deriveAccess } from "./access";
import { eligibleLearners } from "./loginCode";
import type { PasskeyOwner } from "./passkeyStore";
import { isAdminEmail, isWorkspaceEmail } from "./roles";
import { resolveProfileByEmail } from "./subsplash";

// A church account disabled in Google Workspace can't be detected here, so
// those passkeys expire unless the person keeps signing in with Google.
export const GOOGLE_RECHECK_DAYS = 30;

export function googleCheckIsFresh(email: string, verifiedAt: Date | null, now = Date.now()): boolean {
  if (!isWorkspaceEmail(email)) return true;
  return !!verifiedAt && now - verifiedAt.getTime() < GOOGLE_RECHECK_DAYS * 24 * 60 * 60 * 1000;
}

export async function passkeyOwnerMayConnect(
  owner: PasskeyOwner,
  googleVerifiedAt: Date | null
): Promise<boolean> {
  // A learner's passkey only ever signs in as that learner (ADR-0025).
  if (owner.learnerProfileId) {
    return (await eligibleLearners(owner.email)).some((c) => c.profileId === owner.learnerProfileId);
  }
  if (!googleCheckIsFresh(owner.email, googleVerifiedAt)) return false;
  if (isAdminEmail(owner.email) || isWorkspaceEmail(owner.email)) return true;
  // Fails closed: a lookup error resolves to no access.
  return deriveAccess(await resolveProfileByEmail(owner.email)) !== null;
}
