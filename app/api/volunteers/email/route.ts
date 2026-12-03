import { NextResponse, type NextRequest } from "next/server";
import { auth } from "@/lib/auth";
import { teamEmails } from "@/lib/audience";
import { sendAudienceEmail } from "@/lib/audienceEmail";
import { teamsWithin } from "@/lib/ministryScope";
import { requireCanEmailTeams } from "@/lib/rbac";
import { emailTeamSchema } from "@/lib/validation/email";
import { getScope } from "@/lib/viewerScope";

// ADR-0037: the guard only says some team may be emailed; this checks which.
async function mayEmail(team: string): Promise<boolean> {
  const { emailTeams } = await getScope((await auth())?.user);
  return teamsWithin([team], emailTeams).length > 0;
}

const forbiddenTeam = () => NextResponse.json({ error: "You can't email that team." }, { status: 403 });

export async function GET(request: NextRequest) {
  const forbidden = await requireCanEmailTeams();
  if (forbidden) return forbidden;

  const team = new URL(request.url).searchParams.get("team")?.trim();
  if (!team) return NextResponse.json({ error: "Pick a team" }, { status: 400 });
  if (!(await mayEmail(team))) return forbiddenTeam();
  return NextResponse.json({ recipientCount: (await teamEmails(team)).length });
}

export async function POST(request: NextRequest) {
  const forbidden = await requireCanEmailTeams();
  if (forbidden) return forbidden;
  const user = (await auth())?.user;
  if (!user?.email) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const parsed = emailTeamSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request", issues: parsed.error.issues }, { status: 400 });
  }
  const { team, subject, bodyHtml, attachments } = parsed.data;
  if (!(await mayEmail(team))) return forbiddenTeam();

  return sendAudienceEmail({
    user: { ...user, email: user.email },
    kind: "team-email",
    recipients: await teamEmails(team),
    subject,
    logSubject: `${team}: ${subject}`,
    bodyHtml,
    attachments,
  });
}
