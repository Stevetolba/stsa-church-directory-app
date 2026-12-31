import { NextResponse, type NextRequest } from "next/server";
import { auth } from "@/lib/auth";
import { mayFollowUp } from "@/lib/followUpAccess";
import { addFollowUp } from "@/lib/followUps";
import { getProfile } from "@/lib/subsplash";
import { newFollowUpSchema } from "@/lib/validation/followUp";

// ADR-0043: add to a child's follow-up log.
export async function POST(request: NextRequest) {
  const session = await auth();
  if (!session?.user?.email) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const parsed = newFollowUpSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid input" }, { status: 400 });
  }
  const child = await getProfile(parsed.data.childProfileId);
  if (!child || !(await mayFollowUp(session.user, child))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const added = await addFollowUp({
    ...parsed.data,
    authorEmail: session.user.email,
    authorName: session.user.name || session.user.email,
  });
  return NextResponse.json({ id: added.id }, { status: 201 });
}
