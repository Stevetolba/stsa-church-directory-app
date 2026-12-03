// ADR-0037: the send shared by the adult-directory and team email routes.

import { NextResponse } from "next/server";
import type { Session } from "next-auth";
import { recordEmailEvent } from "./accessLog";
import { uniqueEmails } from "./audience";
import { sendBulkEmail, type EmailAttachment } from "./email";

export async function sendAudienceEmail({
  user,
  kind,
  recipients,
  subject,
  logSubject = subject,
  bodyHtml,
  attachments,
}: {
  user: Session["user"] & { email: string };
  kind: string;
  recipients: string[];
  subject: string;
  logSubject?: string;
  bodyHtml: string;
  attachments?: EmailAttachment[];
}): Promise<NextResponse> {
  if (recipients.length === 0) {
    return NextResponse.json({ error: "No email addresses found." }, { status: 400 });
  }
  // The sender gets a copy.
  const bcc = uniqueEmails([...recipients, user.email]);
  const log = { user, kind, subject: logSubject, recipientCount: bcc.length };
  try {
    const { batches } = await sendBulkEmail({
      bcc,
      fromName: user.name ?? user.email,
      replyTo: user.email,
      subject,
      html: bodyHtml,
      attachments,
    });
    await recordEmailEvent({ ...log, ok: true });
    return NextResponse.json({ recipientCount: recipients.length, batches });
  } catch (err) {
    console.error(`Failed to send ${kind}`, err);
    await recordEmailEvent({ ...log, ok: false });
    const message = err instanceof Error ? err.message : "Failed to send email.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
