// Registered passkeys. Same dual path as lib/loginCode.ts: Postgres when
// DATABASE_URL is set, otherwise memory so dev and tests need no setup.

import { and, desc, eq, isNull, lt, or } from "drizzle-orm";
import { getDb, isDbConfigured } from "./db";
import { passkeys } from "./db/schema";

export type PasskeyRow = typeof passkeys.$inferSelect;
export type NewPasskey = Omit<PasskeyRow, "createdAt" | "lastUsedAt">;

// Whose passkeys: a learner's are tied to their profile, so people sharing an
// email can't see or remove each other's.
export interface PasskeyOwner {
  email: string;
  learnerProfileId: string | null;
}

declare global {
  // eslint-disable-next-line no-var
  var __passkeyStore: PasskeyRow[] | undefined;
}

const mem = () => (globalThis.__passkeyStore ??= []);

const ownedBy = (owner: PasskeyOwner) =>
  and(
    eq(passkeys.email, owner.email),
    owner.learnerProfileId
      ? eq(passkeys.learnerProfileId, owner.learnerProfileId)
      : isNull(passkeys.learnerProfileId)
  );
const owns = (owner: PasskeyOwner, row: PasskeyRow) =>
  row.email === owner.email && row.learnerProfileId === owner.learnerProfileId;

export async function listPasskeys(owner: PasskeyOwner): Promise<PasskeyRow[]> {
  if (isDbConfigured()) {
    return getDb().select().from(passkeys).where(ownedBy(owner)).orderBy(desc(passkeys.createdAt));
  }
  return mem()
    .filter((r) => owns(owner, r))
    .reverse();
}

export async function findPasskey(id: string): Promise<PasskeyRow | null> {
  if (isDbConfigured()) {
    const [row] = await getDb().select().from(passkeys).where(eq(passkeys.id, id)).limit(1);
    return row ?? null;
  }
  return mem().find((r) => r.id === id) ?? null;
}

export async function insertPasskey(passkey: NewPasskey): Promise<void> {
  if (isDbConfigured()) {
    await getDb().insert(passkeys).values(passkey);
    return;
  }
  if (mem().some((r) => r.id === passkey.id)) throw new Error("Passkey already registered");
  mem().push({ ...passkey, createdAt: new Date(), lastUsedAt: null });
}

export async function deletePasskey(owner: PasskeyOwner, id: string): Promise<void> {
  if (isDbConfigured()) {
    await getDb().delete(passkeys).where(and(eq(passkeys.id, id), ownedBy(owner)));
    return;
  }
  globalThis.__passkeyStore = mem().filter((r) => !(r.id === id && owns(owner, r)));
}

// False when the passkey was already used since the challenge was issued, so a
// captured sign-in response can't be replayed.
export async function markPasskeyUsed(id: string, counter: number, challengeIssuedAt: Date): Promise<boolean> {
  if (isDbConfigured()) {
    const rows = await getDb()
      .update(passkeys)
      .set({ counter, lastUsedAt: new Date() })
      .where(and(eq(passkeys.id, id), or(isNull(passkeys.lastUsedAt), lt(passkeys.lastUsedAt, challengeIssuedAt))))
      .returning({ id: passkeys.id });
    return rows.length === 1;
  }
  const row = mem().find((r) => r.id === id);
  if (!row || (row.lastUsedAt && row.lastUsedAt >= challengeIssuedAt)) return false;
  Object.assign(row, { counter, lastUsedAt: new Date() });
  return true;
}

export async function recordGoogleSignIn(email: string, at: Date): Promise<void> {
  if (isDbConfigured()) {
    await getDb().update(passkeys).set({ googleVerifiedAt: at }).where(eq(passkeys.email, email));
    return;
  }
  for (const r of mem()) if (r.email === email) r.googleVerifiedAt = at;
}
