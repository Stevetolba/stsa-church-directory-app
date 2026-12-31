import { NextResponse, type NextRequest } from "next/server";
import { auth } from "@/lib/auth";
import { getScope } from "@/lib/viewerScope";
import { deriveAccess } from "@/lib/access";
import { resolveRole } from "@/lib/roles";
import { teamsWithin } from "@/lib/ministryScope";
import { requireVolunteerRosterAccess } from "@/lib/rbac";
import { FULL_ROSTER_PAGE_SIZE, searchProfiles } from "@/lib/subsplash";
import type { Campus } from "@/types/profile";
import type { VolunteerListResponse } from "@/types/volunteer";

// Volunteer roster read — admins, and others within their own ministries. Returns only roster fields
// (see types/volunteer.ts), never the full profile.
export async function GET(request: NextRequest) {
  const forbidden = await requireVolunteerRosterAccess();
  if (forbidden) return forbidden;

  const { searchParams } = new URL(request.url);
  const search = searchParams.get("search") ?? undefined;
  const campus = searchParams
    .getAll("campus")
    .filter((c): c is Campus => c === "Arlington" || c === "Leesburg");
  const teams = searchParams.getAll("team");
  const ministryRoles = searchParams.getAll("role");

  const result = await searchProfiles({
    search,
    campus,
    teams,
    ministryRoles,
    volunteersOnly: true,
    sortBy: "last_name",
    page: 1,
    pageSize: FULL_ROSTER_PAGE_SIZE,
  });

  // ADR-0036: outside "all", only teammates, and only the shared teams.
  const { rosterTeams } = await getScope((await auth())?.user);
  const visible = result.profiles
    .map((p) => ({ ...p, teams: teamsWithin(p.teams ?? [], rosterTeams) }))
    .filter((p) => rosterTeams === "all" || p.teams.length > 0);

  const body: VolunteerListResponse = {
    total: visible.length,
    volunteers: visible.map((p) => ({
      id: p.id,
      first_name: p.first_name,
      last_name: p.last_name,
      email: p.email,
      phone_number: p.phone_number,
      status: p.status,
      campuses: p.campuses ?? (p.campus ? [p.campus] : []),
      teams: p.teams ?? [],
      ministry_roles: p.ministry_roles ?? [],
      // ADR-0041: flags a volunteer who can't use an assigned class yet.
      can_sign_in:
        !!p.email &&
        (resolveRole(p.email) === "admin" ||
          // A training-only "learner" can't open a class either.
          !["learner", undefined].includes(
            deriveAccess({ hasAccess: !!p.directory_access, role: p.directory_role })?.role
          )),
    })),
  };
  return NextResponse.json(body);
}
