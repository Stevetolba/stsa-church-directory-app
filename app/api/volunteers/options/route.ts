import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { getScope } from "@/lib/viewerScope";
import { teamsWithin } from "@/lib/ministryScope";
import { requireVolunteerRosterAccess } from "@/lib/rbac";
import { getVolunteerFieldOptions } from "@/lib/subsplash";

// Team / Role choices discovered from Subsplash — used by the roster filters
// and the admin pickers.
export async function GET() {
  const forbidden = await requireVolunteerRosterAccess();
  if (forbidden) return forbidden;
  const options = await getVolunteerFieldOptions();
  const { rosterTeams } = await getScope((await auth())?.user);
  return NextResponse.json({ ...options, teams: teamsWithin(options.teams, rosterTeams) });
}
