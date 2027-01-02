// ADR-0046: who wants the outreach reminder, with the same Postgres /
// in-memory dual path as lib/appSettings.ts. Server only.

import { and, eq, isNull, ne, or } from "drizzle-orm";
import { getDb, isDbConfigured } from "./db";
import { pushSubscriptions } from "./db/schema";

export interface PushSubscriptionRecord {
  endpoint: string;
  profileId: string;
  email: string;
  p256dh: string;
  auth: string;
  lastSentOn: string | null; // "YYYY-MM-DD"
}

declare global {
  // eslint-disable-next-line no-var
  var __pushStore: PushSubscriptionRecord[] | undefined;
}
const mem = () => (globalThis.__pushStore ??= []);

export async function listPushSubscriptions(): Promise<PushSubscriptionRecord[]> {
  if (!isDbConfigured()) return [...mem()];
  return getDb().select().from(pushSubscriptions);
}

export async function hasPushSubscription(endpoint: string, profileId: string): Promise<boolean> {
  if (!isDbConfigured()) return mem().some((s) => s.endpoint === endpoint && s.profileId === profileId);
  const rows = await getDb()
    .select({ endpoint: pushSubscriptions.endpoint })
    .from(pushSubscriptions)
    .where(and(eq(pushSubscriptions.endpoint, endpoint), eq(pushSubscriptions.profileId, profileId)));
  return rows.length > 0;
}

// A browser has one endpoint, so whoever turned it on last owns it.
export async function savePushSubscription(sub: Omit<PushSubscriptionRecord, "lastSentOn">): Promise<void> {
  if (!isDbConfigured()) {
    globalThis.__pushStore = [...mem().filter((s) => s.endpoint !== sub.endpoint), { ...sub, lastSentOn: null }];
    return;
  }
  const { profileId, email, p256dh, auth } = sub;
  await getDb()
    .insert(pushSubscriptions)
    .values(sub)
    .onConflictDoUpdate({ target: pushSubscriptions.endpoint, set: { profileId, email, p256dh, auth } });
}

// With a profile id, only that person's own subscription is removed.
export async function removePushSubscription(endpoint: string, profileId?: string): Promise<void> {
  if (!isDbConfigured()) {
    globalThis.__pushStore = mem().filter(
      (s) => s.endpoint !== endpoint || (profileId !== undefined && s.profileId !== profileId)
    );
    return;
  }
  const match = eq(pushSubscriptions.endpoint, endpoint);
  await getDb()
    .delete(pushSubscriptions)
    .where(profileId === undefined ? match : and(match, eq(pushSubscriptions.profileId, profileId)));
}

// False when this subscription was already reminded on `date`.
export async function claimPushSend(endpoint: string, date: string): Promise<boolean> {
  if (!isDbConfigured()) {
    const row = mem().find((s) => s.endpoint === endpoint);
    if (!row || row.lastSentOn === date) return false;
    row.lastSentOn = date;
    return true;
  }
  const rows = await getDb()
    .update(pushSubscriptions)
    .set({ lastSentOn: date })
    .where(
      and(
        eq(pushSubscriptions.endpoint, endpoint),
        or(isNull(pushSubscriptions.lastSentOn), ne(pushSubscriptions.lastSentOn, date))
      )
    )
    .returning({ endpoint: pushSubscriptions.endpoint });
  return rows.length > 0;
}
