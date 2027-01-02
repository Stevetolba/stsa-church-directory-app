import { NextResponse, type NextRequest } from "next/server";
import { cronSecretMatches } from "@/lib/cronAuth";
import { runOutreachReminders } from "@/lib/outreachReminder";

// ADR-0046. Vercel Cron target (vercel.json `crons`). Runs Mondays at both
// 16:00 and 17:00 UTC; only the run that lands at noon Eastern sends.
export async function GET(request: NextRequest) {
  if (!cronSecretMatches(request.headers.get("authorization"))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  // Dev-only testing hook (never honored in production).
  const force =
    process.env.NODE_ENV !== "production" && new URL(request.url).searchParams.get("force") === "true";
  const result = await runOutreachReminders(new Date(), { force });
  if (result.errors.length > 0) console.error("Outreach reminders: some sends failed", result.errors);
  return NextResponse.json(result);
}
