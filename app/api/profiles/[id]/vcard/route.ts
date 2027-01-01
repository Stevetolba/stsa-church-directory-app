import { NextResponse, type NextRequest } from "next/server";
import { auth } from "@/lib/auth";
import { recordAccessEvent } from "@/lib/accessLog";
import { contactCardFor } from "@/lib/contactCard";
import { buildVCard, vcardFilename } from "@/lib/vcard";

export async function GET(_request: NextRequest, { params }: { params: { id: string } }) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const card = await contactCardFor(session.user, params.id);
  // One answer for "not allowed" and "no such person", so ids can't be probed.
  if (!card) return NextResponse.json({ error: "Not found" }, { status: 404 });

  await recordAccessEvent({
    email: session.user.email ?? "unknown",
    name: session.user.name ?? null,
    role: session.user.role,
    eventType: "directory_read",
    resource: "contact-card",
  });

  return new NextResponse(buildVCard(card), {
    headers: {
      "Content-Type": "text/vcard; charset=utf-8",
      "Content-Disposition": `attachment; filename="${vcardFilename(card.first_name, card.last_name)}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
