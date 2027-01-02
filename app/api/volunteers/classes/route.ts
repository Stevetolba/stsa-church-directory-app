import { NextResponse, type NextRequest } from "next/server";
import { auth } from "@/lib/auth";
import { recordAccessEvent } from "@/lib/accessLog";
import { addClassAssignment, listClassAssignments } from "@/lib/classAssignments";
import { getClassManager } from "@/lib/classManager";
import { canAssignClass, childrenInClasses, classLabel, onSundaySchoolTeam } from "@/lib/classRules";
import { FULL_ROSTER_PAGE_SIZE, getProfile, searchProfiles } from "@/lib/subsplash";
import { classAssignmentSchema } from "@/lib/validation/classAssignment";
import type { ClassListResponse } from "@/types/volunteer";

// ADR-0041: class assignments — admins, and Team Leads for their own
// ministries' volunteers.
export async function GET() {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const manager = await getClassManager(session.user);
  if (!manager) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const [all, { profiles }] = await Promise.all([
    listClassAssignments(),
    searchProfiles({ pageSize: FULL_ROSTER_PAGE_SIZE }),
  ]);
  const teamsById = new Map(profiles.map((p) => [p.id, p.teams ?? []]));
  // A Team Lead sees the classes of people who share one of their ministries.
  const visible =
    manager.kind === "admin"
      ? all
      : all.filter((a) => (teamsById.get(a.profileId) ?? []).some((t) => manager.teams.includes(t)));

  const body: ClassListResponse = {
    manager,
    assignments: visible.map((a) => ({
      id: a.id,
      profileId: a.profileId,
      campus: a.campus,
      kind: a.kind,
      low: a.low,
      high: a.high,
      kidCount: childrenInClasses(profiles, [a]).length,
    })),
  };
  return NextResponse.json(body);
}

export async function POST(request: NextRequest) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const manager = await getClassManager(session.user);
  if (!manager) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const parsed = classAssignmentSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid input", issues: parsed.error.flatten() }, { status: 400 });
  }
  const { profileId, ...spec } = parsed.data;
  const target = await getProfile(profileId);
  if (!target || !(target.teams?.length || target.ministry_roles?.length)) {
    return NextResponse.json({ error: "That person isn't on the volunteer roster." }, { status: 404 });
  }
  if (!onSundaySchoolTeam(target.teams ?? [])) {
    return NextResponse.json({ error: "Only Sunday School team members can be given a class." }, { status: 403 });
  }
  if (!canAssignClass(manager, target.teams ?? [], spec)) {
    return NextResponse.json({ error: "Your ministry can't assign that class." }, { status: 403 });
  }

  const added = await addClassAssignment(profileId, spec, session.user.email ?? "unknown");
  if (!added) return NextResponse.json({ error: "They already have that class." }, { status: 409 });
  await recordAccessEvent({
    email: session.user.email ?? "unknown",
    name: session.user.name ?? null,
    role: session.user.role,
    eventType: "access_changed",
    resource: `${target.email || profileId} · class added: ${spec.campus} ${classLabel(spec)}`,
  });
  return NextResponse.json({ id: added.id }, { status: 201 });
}
