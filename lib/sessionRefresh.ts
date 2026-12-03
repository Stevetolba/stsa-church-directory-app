// ADR-0033: re-reads a personal-email person's DirectoryRole/DirectoryAccess
// during their session, so a change applies in minutes instead of at the next
// sign-in. Cached per server instance; a Subsplash outage keeps the last good
// answer (or the signed-in token) rather than locking people out.

import { lookupProfileByEmail, type EmailProfileResolution } from "./subsplash";

export const ACCESS_REFRESH_MS = 15 * 60 * 1000;

const cache = new Map<string, { checkedAt: number; value: EmailProfileResolution }>();

// undefined means "couldn't check" — leave the session as it is.
export async function currentResolution(
  email: string,
  now = Date.now()
): Promise<EmailProfileResolution | undefined> {
  const key = email.trim().toLowerCase();
  const hit = cache.get(key);
  if (hit && now - hit.checkedAt < ACCESS_REFRESH_MS) return hit.value;
  try {
    const value = await lookupProfileByEmail(key);
    cache.set(key, { checkedAt: now, value });
    return value;
  } catch (err) {
    console.error("Could not refresh directory access", err);
    return hit?.value;
  }
}
