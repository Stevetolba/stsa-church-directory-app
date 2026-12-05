import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { requireAdmin } from "@/lib/rbac";
import { isAdminEmail, isWorkspaceEmail, listAdminEmails } from "@/lib/roles";
import { lastSignIns, recordAccessEvent } from "@/lib/accessLog";
import {
  CustomFieldUpdateError,
  getProfile,
  listAllProfiles,
  listProfilesByEmail,
  pickProfileForEmail,
  updateProfile,
} from "@/lib/subsplash";
import {
  ACCESS_LEVELS,
  ACCESS_LEVEL_LABELS,
  buildAccessList,
  levelFromProfile,
  planAccessChange,
  type AccessLevel,
} from "@/lib/userAccess";

// ADR-0039: the User Access page. Admin-only, like every /api/admin route.
export async function GET() {
  const forbidden = await requireAdmin();
  if (forbidden) return forbidden;
  const session = await auth();

  const [profiles, signIns] = await Promise.all([listAllProfiles(), lastSignIns()]);
  const users = buildAccessList({
    profiles,
    adminEmails: listAdminEmails(),
    isWorkspaceEmail,
    lastSignIns: new Map(Array.from(signIns).map(([email, s]) => [email, s.at])),
    signInNames: new Map(
      Array.from(signIns).flatMap(([email, s]) => (s.name ? [[email, s.name] as [string, string]] : []))
    ),
  });
  return NextResponse.json({ users, me: session?.user?.email?.toLowerCase() ?? null });
}

const changeSchema = z.object({
  profileId: z.string().trim().min(1),
  // null removes access.
  level: z.enum(ACCESS_LEVELS as [AccessLevel, ...AccessLevel[]]).nullable(),
});

const label = (level: AccessLevel | null) => (level ? ACCESS_LEVEL_LABELS[level] : "No access");

// Grant, change or remove one person's access by writing their Subsplash
// DirectoryAccess/DirectoryRole fields. Takes effect at their next sign-in,
// or within 15 minutes for someone already signed in (ADR-0033).
export async function PUT(request: NextRequest) {
  const forbidden = await requireAdmin();
  if (forbidden) return forbidden;
  const session = await auth();
  const actor = session?.user;

  const parsed = changeSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid input", issues: parsed.error.flatten() }, { status: 400 });
  }
  const { profileId, level } = parsed.data;

  const profile = await getProfile(profileId);
  if (!profile) return NextResponse.json({ error: "Person not found" }, { status: 404 });
  const email = profile.email?.trim().toLowerCase();
  if (!email) {
    return NextResponse.json(
      { error: "This person has no email address in Subsplash, so they can't sign in. Add one first." },
      { status: 422 }
    );
  }
  if (isAdminEmail(email) || isWorkspaceEmail(email)) {
    return NextResponse.json(
      {
        error: isAdminEmail(email)
          ? "This person is an admin through the ADMIN_EMAILS setting. Change it there."
          : "Church Workspace accounts are always admins.",
      },
      { status: 409 }
    );
  }
  if (actor?.email && actor.email.toLowerCase() === email) {
    return NextResponse.json({ error: "You can't change your own access." }, { status: 400 });
  }

  let sameEmail;
  try {
    sameEmail = await listProfilesByEmail(email);
  } catch {
    return NextResponse.json({ error: "Couldn't reach Subsplash. Nothing was changed." }, { status: 502 });
  }
  if (!sameEmail.some((p) => p.id === profile.id)) sameEmail.push(profile);

  const before = (() => {
    const picked = pickProfileForEmail(
      sameEmail.map((p) => ({ id: p.id, hasAccess: !!p.directory_access, role: p.directory_role }))
    );
    const p = sameEmail.find((x) => x.id === picked.id);
    return p ? levelFromProfile(p) : null;
  })();

  const writes = planAccessChange(profile, sameEmail, level);
  let done = 0;
  try {
    for (const w of writes) {
      await updateProfile(w.profileId, w.fields);
      done++;
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to update access";
    // The first write is the person themself; later ones only clear other
    // profiles on the same email.
    const note = done > 0 ? " Their own profile was updated, but another profile on the same email wasn't." : "";
    return NextResponse.json(
      { error: `${message}${note}` },
      { status: error instanceof CustomFieldUpdateError ? 422 : 502 }
    );
  }

  await recordAccessEvent({
    email: actor?.email ?? "unknown",
    name: actor?.name ?? null,
    role: actor?.role ?? "admin",
    eventType: "access_changed",
    resource: `${email} · ${label(before)} → ${label(level)}`,
  });

  return NextResponse.json({ ok: true, email, before, level });
}
