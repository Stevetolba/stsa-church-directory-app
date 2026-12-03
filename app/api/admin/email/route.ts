import { NextResponse, type NextRequest } from "next/server";
import { auth } from "@/lib/auth";
import { sendAudienceEmail } from "@/lib/audienceEmail";
import { resolveRecipients } from "@/lib/bulkRecipients";
import { getFromAddress } from "@/lib/email";
import { requireAdmin } from "@/lib/rbac";
import { adminRecipientsSchema, adminEmailSchema } from "@/lib/validation/email";

// ADR-0038: admin-only email to the people a list page is showing. With
// `preview` it only reports who would be reached; otherwise it sends.
export async function POST(request: NextRequest) {
  const forbidden = await requireAdmin();
  if (forbidden) return forbidden;
  const session = await auth();
  const email = session?.user?.email;
  if (!session?.user || !email) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await request.json().catch(() => null);
  const preview = body?.preview === true;
  const parsed = (preview ? adminRecipientsSchema : adminEmailSchema).safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request", issues: parsed.error.issues }, { status: 400 });
  }

  const recipients = await resolveRecipients(parsed.data.profileIds);
  if (preview) {
    return NextResponse.json({
      profileIds: recipients.profileIds,
      recipientCount: recipients.emails.length,
      unreachable: recipients.unreachable,
      sender: { name: session.user.name ?? email, email },
      fromAddress: getFromAddress(),
    });
  }

  const { subject, bodyHtml, attachments } = parsed.data as typeof adminEmailSchema._output;
  return sendAudienceEmail({
    user: { ...session.user, email },
    kind: "admin-email",
    recipients: recipients.emails,
    subject,
    bodyHtml,
    attachments,
  });
}
