import { NextResponse, type NextRequest } from "next/server";
import { auth } from "@/lib/auth";
import { searchAdultMembers, uniqueEmails } from "@/lib/audience";
import { sendAudienceEmail } from "@/lib/audienceEmail";
import { requireCanEmailAdults } from "@/lib/rbac";
import { emailDirectorySchema } from "@/lib/validation/email";
import type { Campus } from "@/types/profile";

const NEEDS_FILTER = "Search or pick a campus before emailing.";

async function recipientsFor(search: string | undefined, campus: Campus[]) {
  return uniqueEmails((await searchAdultMembers({ search, campus })).map((m) => m.email));
}

// ADR-0037: the compose dialog's recipient count. Addresses aren't returned,
// so being allowed to email doesn't amount to being allowed to export.
export async function GET(request: NextRequest) {
  const forbidden = await requireCanEmailAdults();
  if (forbidden) return forbidden;

  const { searchParams } = new URL(request.url);
  const search = searchParams.get("search")?.trim() || undefined;
  const campus = searchParams
    .getAll("campus")
    .filter((c): c is Campus => c === "Arlington" || c === "Leesburg");
  if (!search && campus.length === 0) {
    return NextResponse.json({ error: NEEDS_FILTER }, { status: 400 });
  }
  return NextResponse.json({ recipientCount: (await recipientsFor(search, campus)).length });
}

export async function POST(request: NextRequest) {
  const forbidden = await requireCanEmailAdults();
  if (forbidden) return forbidden;
  const user = (await auth())?.user;
  if (!user?.email) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const parsed = emailDirectorySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request", issues: parsed.error.issues }, { status: 400 });
  }
  const { subject, bodyHtml, attachments, campus = [] } = parsed.data;
  const search = parsed.data.search || undefined;
  if (!search && campus.length === 0) {
    return NextResponse.json({ error: NEEDS_FILTER }, { status: 400 });
  }

  return sendAudienceEmail({
    user: { ...user, email: user.email },
    kind: "adult-directory-email",
    recipients: await recipientsFor(search, campus),
    subject,
    bodyHtml,
    attachments,
  });
}
