// ADR-0035: saved per-ministry settings (ministry_access), with the same
// Postgres / in-memory dual path as lib/appSettings.ts. Only ministries an
// admin has changed have a row; the rest use defaultAccess().

import { getDb, isDbConfigured } from "./db";
import { ministryAccess } from "./db/schema";
import { defaultAccess, ministryKey, type Audience, type MinistryAccess } from "./ministryRules";

export interface MinistrySetting extends MinistryAccess {
  name: string;
  isDefault: boolean;
}

declare global {
  // eslint-disable-next-line no-var
  var __ministryAccessStore: Map<string, MinistryAccess> | undefined;
}
const mem = () => (globalThis.__ministryAccessStore ??= new Map<string, MinistryAccess>());

async function savedSettings(): Promise<Map<string, MinistryAccess>> {
  if (!isDbConfigured()) return mem();
  const rows = await getDb().select().from(ministryAccess);
  return new Map(
    rows.map((r) => [
      r.ministryKey,
      {
        audience: r.audience as Audience,
        leadExport: r.leadExport,
        leadEmail: r.leadEmail,
        volunteerView: r.volunteerView,
      },
    ])
  );
}

// One entry per ministry name, saved values winning over the defaults.
export async function listMinistrySettings(names: string[]): Promise<MinistrySetting[]> {
  const saved = await savedSettings();
  return names.map((name) => {
    const row = saved.get(ministryKey(name));
    return { name, ...(row ?? defaultAccess(name)), isDefault: !row };
  });
}

// Settings for any ministry name: saved if an admin changed it, else default.
export async function loadMinistryLookup(): Promise<(name: string) => MinistryAccess> {
  const saved = await savedSettings();
  return (name) => saved.get(ministryKey(name)) ?? defaultAccess(name);
}

export async function saveMinistrySetting(name: string, access: MinistryAccess, email: string): Promise<void> {
  const key = ministryKey(name);
  if (!isDbConfigured()) {
    mem().set(key, access);
    return;
  }
  const values = { name, ...access, updatedByEmail: email, updatedAt: new Date() };
  await getDb()
    .insert(ministryAccess)
    .values({ ministryKey: key, ...values })
    .onConflictDoUpdate({ target: ministryAccess.ministryKey, set: values });
}
