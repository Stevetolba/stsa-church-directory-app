import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { requireAdmin } from "@/lib/rbac";
import { getVolunteerFieldOptions } from "@/lib/subsplash";
import { listMinistrySettings, saveMinistrySetting } from "@/lib/ministryAccess";
import { AUDIENCES, ministryKey } from "@/lib/ministryRules";

// ADR-0035: admin-only per-ministry access settings. The ministry list is
// whatever Subsplash's Ministry fields offer, so new teams show up on their own.
export async function GET() {
  const forbidden = await requireAdmin();
  if (forbidden) return forbidden;
  try {
    const { teams } = await getVolunteerFieldOptions();
    return NextResponse.json({ ministries: await listMinistrySettings(teams) });
  } catch (err) {
    console.error("Failed to load ministry settings", err);
    return NextResponse.json({ error: "Couldn't load ministry settings." }, { status: 500 });
  }
}

const schema = z.object({
  name: z.string().trim().min(1).max(100),
  audience: z.enum(AUDIENCES),
  leadExport: z.boolean(),
  leadEmail: z.boolean(),
  volunteerView: z.boolean(),
});

export async function PUT(request: NextRequest) {
  const forbidden = await requireAdmin();
  if (forbidden) return forbidden;
  const session = await auth();
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid input", issues: parsed.error.issues }, { status: 400 });
  }
  const { name, ...access } = parsed.data;
  try {
    const { teams } = await getVolunteerFieldOptions();
    const known = teams.find((t) => ministryKey(t) === ministryKey(name));
    if (!known) return NextResponse.json({ error: "Unknown ministry." }, { status: 404 });
    await saveMinistrySetting(known, access, session?.user?.email ?? "unknown");
    return NextResponse.json({ name: known, ...access, isDefault: false });
  } catch (err) {
    console.error("Failed to save ministry settings", err);
    return NextResponse.json({ error: "Couldn't save. Please try again." }, { status: 500 });
  }
}
