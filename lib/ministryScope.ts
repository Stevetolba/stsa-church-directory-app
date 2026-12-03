// ADR-0036: what one person may reach, from their tier and their ministries'
// settings. Pure; lib/viewerScope.ts supplies the saved settings.

import { tierOf, type PermissionUser } from "./permissions";
import { ministryKey, type MinistryAccess } from "./ministryRules";

export interface Scope {
  childrenView: boolean;
  childrenEmail: boolean;
  childrenExport: boolean;
  // The adult-member directory (lib/audience.ts).
  adultView: boolean;
  adultEmail: boolean;
  adultExport: boolean;
  // "Own team only" ministries whose team the person may email.
  emailTeams: "all" | string[];
  // Ministry names whose volunteer roster the person may read / export.
  rosterTeams: "all" | string[];
  rosterExportTeams: "all" | string[];
}

const NOTHING: Scope = {
  childrenView: false,
  childrenEmail: false,
  childrenExport: false,
  adultView: false,
  adultEmail: false,
  adultExport: false,
  emailTeams: [],
  rosterTeams: [],
  rosterExportTeams: [],
};

export function computeScope(
  user: PermissionUser | undefined,
  accessFor: (ministry: string) => MinistryAccess
): Scope {
  const tier = tierOf(user);
  if (tier === "admin") {
    return {
      childrenView: true,
      childrenEmail: true,
      childrenExport: true,
      adultView: true,
      adultEmail: true,
      adultExport: true,
      emailTeams: "all",
      rosterTeams: "all",
      rosterExportTeams: "all",
    };
  }
  if (tier !== "team_lead" && tier !== "volunteer") return NOTHING;

  const lead = tier === "team_lead";
  const rosterTeams: string[] = [];
  const rosterExportTeams: string[] = [];
  const emailTeams: string[] = [];
  let childrenView = false;
  let childrenEmail = false;
  let childrenExport = false;
  let adultView = false;
  let adultEmail = false;
  let adultExport = false;

  // A person in several ministries gets everything any one of them allows.
  for (const name of user?.ministries ?? []) {
    const access = accessFor(name);
    if (!lead && !access.volunteerView) continue;
    if (access.audience === "children_families") {
      childrenView = true;
      childrenEmail ||= lead && access.leadEmail;
      childrenExport ||= lead && access.leadExport;
    }
    if (access.audience === "adult_members") {
      adultView = true;
      adultEmail ||= lead && access.leadEmail;
      adultExport ||= lead && access.leadExport;
    }
    if (access.audience === "team_only" && lead && access.leadEmail) emailTeams.push(name);
    // Leads see their own teams' rosters; volunteers only where the ministry's
    // audience is the team itself.
    if (lead || access.audience === "team_only") rosterTeams.push(name);
    if (lead && access.leadExport) rosterExportTeams.push(name);
  }
  return {
    childrenView,
    childrenEmail,
    childrenExport,
    adultView,
    adultEmail,
    adultExport,
    emailTeams,
    rosterTeams,
    rosterExportTeams,
  };
}

export function canEmailAnyTeam(scope: Scope): boolean {
  return scope.emailTeams === "all" || scope.emailTeams.length > 0;
}

export function hasRoster(scope: Scope): boolean {
  return scope.rosterTeams === "all" || scope.rosterTeams.length > 0;
}

// The subset of `teams` that falls inside `allowed`.
export function teamsWithin(teams: string[], allowed: "all" | string[]): string[] {
  if (allowed === "all") return teams;
  const keys = new Set(allowed.map(ministryKey));
  return teams.filter((t) => keys.has(ministryKey(t)));
}
