import { NextResponse, type NextRequest } from "next/server";
import { auth } from "@/lib/auth";
import { recordAccessEvent } from "@/lib/accessLog";
import { getScope } from "@/lib/viewerScope";
import {
  attachParentContacts,
  FULL_ROSTER_PAGE_SIZE,
  searchChildren,
  type ChildrenMemberType,
  type SearchProfilesParams,
} from "@/lib/subsplash";
import type { Campus, MemberStatus } from "@/types/profile";

const VALID_MEMBER_TYPES: ChildrenMemberType[] = ["Child", "Adult", "All"];
const VALID_SORT_BY: NonNullable<SearchProfilesParams["sortBy"]>[] = [
  "first_name",
  "last_name",
  "updated_at",
  "created_at",
];

// ADR-0011: the children-scoped read endpoint. Unlike /api/profiles this is
// open to any authenticated role (volunteers included) — the scoping to
// child-bearing-household members happens server-side in searchChildren
// (defaulting to children only unless memberType asks to widen to family),
// so a volunteer can never coax an unrelated adult out of it regardless of
// params.
export async function GET(request: NextRequest) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  // ADR-0036: only admins and people in a children's ministry. Bulk parent
  // contacts (the export and the email preview) need export or email too.
  const scope = await getScope(session.user);
  const wantsParents = new URL(request.url).searchParams.get("includeParents") === "true";
  if (!scope.childrenView || (wantsParents && !scope.childrenExport && !scope.childrenEmail)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  // ADR-0016: this is the one directory-read endpoint reachable by
  // volunteers, so it's logged directly rather than via requireStaffOrAdmin
  // (which 403s a volunteer before it would get the chance to log).
  await recordAccessEvent({
    email: session.user.email ?? "unknown",
    name: session.user.name ?? null,
    role: session.user.role,
    eventType: "directory_read",
    resource: "children",
  });

  const { searchParams } = new URL(request.url);
  const search = searchParams.get("search") ?? undefined;
  const status = searchParams.getAll("status") as MemberStatus[];
  const campus = searchParams.getAll("campus") as Campus[];
  const gradeFromRaw = searchParams.get("gradeFrom");
  const gradeToRaw = searchParams.get("gradeTo");
  const gradeFrom = gradeFromRaw ? Number(gradeFromRaw) : undefined;
  const gradeTo = gradeToRaw ? Number(gradeToRaw) : undefined;
  const ageFromRaw = searchParams.get("ageFrom");
  const ageToRaw = searchParams.get("ageTo");
  const ageFrom = ageFromRaw ? Number(ageFromRaw) : undefined;
  const ageTo = ageToRaw ? Number(ageToRaw) : undefined;
  const memberTypeRaw = searchParams.get("memberType");
  const memberType = VALID_MEMBER_TYPES.includes(memberTypeRaw as ChildrenMemberType)
    ? (memberTypeRaw as ChildrenMemberType)
    : undefined;
  const sortByRaw = searchParams.get("sortBy");
  const sortBy = VALID_SORT_BY.includes(sortByRaw as NonNullable<SearchProfilesParams["sortBy"]>)
    ? (sortByRaw as SearchProfilesParams["sortBy"])
    : undefined;
  const page = Number(searchParams.get("page") ?? "1");
  // Callers (e.g. CSV export) can ask for more than the default page — capped
  // so a client can't force an unbounded in-memory scan.
  const pageSizeRaw = searchParams.get("pageSize");
  const pageSize = pageSizeRaw ? Math.min(Number(pageSizeRaw), FULL_ROSTER_PAGE_SIZE) : undefined;
  // Only the CSV export asks for this — attaches each row's parent/guardian
  // contacts (drawn from the same cached data, no extra Subsplash calls) so
  // the export can include Parent 1/Parent 2 columns.
  const includeParents = searchParams.get("includeParents") === "true";
  const expandHouseholds = searchParams.get("expandHouseholds") === "true";

  const result = await searchChildren({
    search,
    status,
    campus,
    gradeFrom,
    gradeTo,
    ageFrom,
    ageTo,
    memberType,
    sortBy,
    page,
    pageSize,
    expandHouseholds,
  });

  if (includeParents) {
    const profiles = await attachParentContacts(result.profiles);
    return NextResponse.json({ ...result, profiles });
  }
  return NextResponse.json(result);
}
