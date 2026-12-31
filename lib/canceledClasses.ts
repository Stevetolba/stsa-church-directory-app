// ADR-0040: dates a series didn't meet (no Sunday School that week), so they
// aren't counted as absences. One app_settings row per canceled date, with
// the same Postgres / in-memory dual path as lib/appSettings.ts.

import { eq, like } from "drizzle-orm";
import { getDb, isDbConfigured } from "./db";
import { appSettings } from "./db/schema";
import { listOccurrences } from "./events";

declare global {
  // eslint-disable-next-line no-var
  var __canceledClassStore: Set<string> | undefined;
}
const mem = () => (globalThis.__canceledClassStore ??= new Set<string>());

const prefixFor = (seriesId: string) => `canceled_class:${seriesId}:`;

export async function listCanceledDates(seriesId: string): Promise<Set<string>> {
  const prefix = prefixFor(seriesId);
  const keys = isDbConfigured()
    ? (
        await getDb()
          .select({ key: appSettings.key })
          .from(appSettings)
          .where(like(appSettings.key, `${prefix}%`))
      ).map((r) => r.key)
    : Array.from(mem());
  return new Set(keys.filter((k) => k.startsWith(prefix)).map((k) => k.slice(prefix.length)));
}

export async function setClassCanceled(
  seriesId: string,
  date: string,
  canceled: boolean,
  email: string
): Promise<void> {
  const key = prefixFor(seriesId) + date;
  if (!isDbConfigured()) {
    if (canceled) mem().add(key);
    else mem().delete(key);
    return;
  }
  if (canceled) {
    await getDb().insert(appSettings).values({ key, value: true, updatedByEmail: email }).onConflictDoNothing();
  } else {
    await getDb().delete(appSettings).where(eq(appSettings.key, key));
  }
}

// listOccurrences() without the canceled dates. `limit` counts held dates.
export async function listHeldOccurrences(
  seriesId: string,
  opts: { from?: string; to?: string; limit?: number } = {}
) {
  const canceled = await listCanceledDates(seriesId);
  const occurrences = await listOccurrences(seriesId, {
    ...opts,
    limit: opts.limit === undefined ? undefined : opts.limit + canceled.size,
  });
  return occurrences.filter((o) => !canceled.has(o.occurrence_date)).slice(0, opts.limit);
}
