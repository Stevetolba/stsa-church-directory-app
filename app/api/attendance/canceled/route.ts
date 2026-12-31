import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { requireAdmin } from "@/lib/rbac";
import { listCheckIns } from "@/lib/attendance";
import { setClassCanceled } from "@/lib/canceledClasses";

const schema = z.object({
  seriesId: z.string().trim().min(1).max(100),
  occurrenceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  canceled: z.boolean(),
});

// ADR-0040: mark (or unmark) a date as having no class.
export async function PUT(request: NextRequest) {
  const forbidden = await requireAdmin();
  if (forbidden) return forbidden;

  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const { seriesId, occurrenceDate, canceled } = parsed.data;

  // Canceling would hide real attendance, so refuse.
  if (canceled && (await listCheckIns(seriesId, occurrenceDate)).length > 0) {
    return NextResponse.json({ error: "Attendance is recorded for this date." }, { status: 409 });
  }
  const session = await auth();
  await setClassCanceled(seriesId, occurrenceDate, canceled, session?.user?.email ?? "unknown");
  return NextResponse.json({ canceled });
}
