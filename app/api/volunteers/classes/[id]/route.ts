import { NextResponse, type NextRequest } from "next/server";
import { auth } from "@/lib/auth";
import { recordAccessEvent } from "@/lib/accessLog";
import { getClassAssignment, removeClassAssignment } from "@/lib/classAssignments";
import { getClassManager } from "@/lib/classManager";
import { canAssignClass, classLabel } from "@/lib/classRules";
import { getProfile } from "@/lib/subsplash";

// ADR-0041: remove a class from a volunteer, under the same limits as adding.
export async function DELETE(_request: NextRequest, { params }: { params: { id: string } }) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const manager = await getClassManager(session.user);
  if (!manager) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const assignment = await getClassAssignment(params.id);
  if (!assignment) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const target = await getProfile(assignment.profileId);
  if (!canAssignClass(manager, target?.teams ?? [], assignment)) {
    return NextResponse.json({ error: "Your ministry can't remove that class." }, { status: 403 });
  }

  await removeClassAssignment(assignment.id);
  await recordAccessEvent({
    email: session.user.email ?? "unknown",
    name: session.user.name ?? null,
    role: session.user.role,
    eventType: "access_changed",
    resource: `${target?.email || assignment.profileId} · class removed: ${assignment.campus} ${classLabel(assignment)}`,
  });
  return NextResponse.json({ ok: true });
}
