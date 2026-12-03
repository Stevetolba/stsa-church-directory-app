import { NextResponse, type NextRequest } from "next/server";
import { auth } from "@/lib/auth";
import { searchAdultMembers } from "@/lib/audience";
import { requireAdultDirectory } from "@/lib/rbac";
import { getScope } from "@/lib/viewerScope";
import { FULL_ROSTER_PAGE_SIZE } from "@/lib/subsplash";
import type { AdultDirectoryResponse } from "@/types/directory";
import type { Campus } from "@/types/profile";

const PAGE_SIZE = 50;

// ADR-0037: the adult-member directory.
export async function GET(request: NextRequest) {
  const forbidden = await requireAdultDirectory();
  if (forbidden) return forbidden;

  const { searchParams } = new URL(request.url);
  const search = searchParams.get("search") ?? undefined;
  const campus = searchParams
    .getAll("campus")
    .filter((c): c is Campus => c === "Arlington" || c === "Leesburg");

  // Only someone who may export gets more than a page at a time.
  const { adultExport } = await getScope((await auth())?.user);
  const max = adultExport ? FULL_ROSTER_PAGE_SIZE : PAGE_SIZE;
  const pageSize = Math.min(Math.max(Number(searchParams.get("pageSize")) || PAGE_SIZE, 1), max);
  const page = Math.max(Math.floor(Number(searchParams.get("page")) || 1), 1);

  const all = await searchAdultMembers({ search, campus });
  const body: AdultDirectoryResponse = {
    members: all.slice((page - 1) * pageSize, page * pageSize),
    total: all.length,
    page,
    pageSize,
  };
  return NextResponse.json(body);
}
