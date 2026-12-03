#!/usr/bin/env -S npx tsx
// ADR-0036: read-only report of what each personal-email Team Lead and
// volunteer can reach under the ministry limits, and what they lose. It reads
// Subsplash and the saved ministry settings and writes nothing.
//
//   node --env-file=.env.local node_modules/.bin/tsx scripts/ministry-access-impact.ts

import { deriveAccess } from "../lib/access";
import { loadMinistryLookup } from "../lib/ministryAccess";
import { computeScope } from "../lib/ministryScope";
import { mockProfiles } from "../lib/mockData";
import { resolveRole } from "../lib/roles";
import { mapProfile, pickProfileForEmail, subsplashFetch } from "../lib/subsplash";
import type { Profile } from "../types/profile";

const PAGE_SIZE = 100;
const MAX_PAGES = 200;

// The app's own roster walk is cached through Next.js, which a script can't use.
async function fetchProfiles(): Promise<Profile[]> {
  if (process.env.SUBSPLASH_USE_MOCK !== "false") return mockProfiles;
  const all: Profile[] = [];
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const data = await subsplashFetch<{ _embedded: { profiles: Parameters<typeof mapProfile>[0][] } }>(
      `/people/v1/profiles?page[number]=${page}&page[size]=${PAGE_SIZE}`
    );
    // Only active profiles can sign in (same rule as the sign-in lookup).
    const active = data._embedded.profiles.filter((raw) => !raw.status || raw.status.toLowerCase() === "active");
    all.push(...active.map(mapProfile));
    if (data._embedded.profiles.length < PAGE_SIZE) return all;
  }
  throw new Error("Stopped before reaching the end of the profile list.");
}

async function main() {
  const accessFor = await loadMinistryLookup();
  const byEmail = new Map<string, Profile[]>();
  for (const p of await fetchProfiles()) {
    const email = p.email?.trim().toLowerCase();
    if (email) byEmail.set(email, [...(byEmail.get(email) ?? []), p]);
  }

  const rows: { name: string; line: string; loses: boolean }[] = [];
  for (const [email, profiles] of Array.from(byEmail)) {
    if (resolveRole(email) === "admin") continue;
    // Same choice of profile as sign-in (ADR-0027).
    const picked = pickProfileForEmail(
      profiles.map((p) => ({
        id: p.id,
        hasAccess: !!p.directory_access,
        role: p.directory_role,
        teams: p.teams,
      }))
    );
    const access = deriveAccess(picked);
    if (!access || access.role !== "volunteer") continue;

    const teams = picked.teams ?? [];
    const scope = computeScope({ ...access, ministries: teams }, accessFor);
    const lead = access.canEmailChildren;
    const lost = [
      !scope.childrenView && "children view",
      lead && !scope.childrenEmail && "parent email",
      lead && !scope.childrenExport && "parent export",
    ].filter(Boolean);
    const person = profiles.find((p) => p.id === picked.id)!;
    const name = `${person.first_name} ${person.last_name}`.trim();
    rows.push({
      name,
      loses: lost.length > 0,
      line: `${name} (${lead ? "Team Lead" : "Volunteer"}) — ministries: ${teams.join(", ") || "none"}${
        lost.length ? ` — LOSES ${lost.join(", ")}` : ""
      }`,
    });
  }

  rows.sort((a, b) => a.name.localeCompare(b.name));
  const losing = rows.filter((r) => r.loses);
  console.log(`\n${losing.length} of ${rows.length} Team Leads and volunteers lose something:\n`);
  for (const r of losing) console.log(`  ${r.line}`);
  console.log(`\nKeeping everything they have today: ${rows.length - losing.length}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
