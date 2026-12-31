import { NextResponse, type NextRequest } from "next/server";
import { auth } from "@/lib/auth";
import { mayFollowUp } from "@/lib/followUpAccess";
import { canDeleteFollowUp, canEditFollowUp } from "@/lib/followUpRules";
import { deleteFollowUp, getFollowUp, updateFollowUp } from "@/lib/followUps";
import { tierOf } from "@/lib/permissions";
import { getProfile } from "@/lib/subsplash";
import { followUpSchema } from "@/lib/validation/followUp";

const forbidden = () => NextResponse.json({ error: "Forbidden" }, { status: 403 });

// The entry, if the person can still see that child's log.
async function load(id: string) {
  const session = await auth();
  if (!session?.user?.email) return null;
  const entry = await getFollowUp(id);
  const child = entry && (await getProfile(entry.childProfileId));
  if (!entry || !child || !(await mayFollowUp(session.user, child))) return null;
  return { entry, email: session.user.email, tier: tierOf(session.user) };
}

// ADR-0043: authors edit their own entries.
export async function PATCH(request: NextRequest, { params }: { params: { id: string } }) {
  const found = await load(params.id);
  if (!found || !canEditFollowUp(found.entry, found.email)) return forbidden();
  const parsed = followUpSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid input" }, { status: 400 });
  }
  await updateFollowUp(params.id, parsed.data);
  return NextResponse.json({ ok: true });
}

// Authors delete their own; admins delete any.
export async function DELETE(_request: NextRequest, { params }: { params: { id: string } }) {
  const found = await load(params.id);
  if (!found || !canDeleteFollowUp(found.entry, found.email, found.tier)) return forbidden();
  await deleteFollowUp(params.id);
  return NextResponse.json({ ok: true });
}
