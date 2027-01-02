import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { loadMyClass, type ClassKid } from "@/lib/myClass";
import { recordAccessEvent } from "@/lib/accessLog";
import { EmptyState } from "@/components/EmptyState";
import { OutreachReminderToggle } from "@/components/OutreachReminderToggle";

const card = "rounded-[14px] border border-[#CBD2D9] bg-white";

// ADR-0043: who in the viewer's class has and hasn't been contacted lately.
export default async function OutreachPage({ searchParams }: { searchParams: { view?: string } }) {
  const session = await auth();
  if (!session?.user) redirect("/api/session-ended");
  const mine = await loadMyClass(session.user);
  if (!mine) redirect("/");

  await recordAccessEvent({
    email: session.user.email ?? "unknown",
    name: session.user.name ?? null,
    role: session.user.role,
    eventType: "directory_read",
    resource: "outreach",
  });

  const header = <h1 className="font-heading text-3xl font-semibold text-brand-navy">Outreach</h1>;
  if (!mine.contactsAvailable) {
    return (
      <div className="mx-auto max-w-[640px]">
        {header}
        <div className="mt-6">
          <EmptyState message="Follow-ups aren't available yet. Please try again later." />
        </div>
      </div>
    );
  }

  const contacted = mine.kids.filter((k) => k.contact?.contacted);
  const waiting = mine.kids
    .filter((k) => !k.contact?.contacted)
    // Never contacted first, then longest ago.
    .sort((a, b) => (a.lastContact ?? "").localeCompare(b.lastContact ?? ""));
  const showContacted = searchParams.view === "contacted";
  const list: ClassKid[] = showContacted
    ? contacted.sort((a, b) => (b.lastContact ?? "").localeCompare(a.lastContact ?? ""))
    : waiting;

  const grades = Array.from(new Set(mine.kids.map((k) => k.profile.academic_grade_value ?? 0))).sort((a, b) => a - b);

  return (
    <div className="mx-auto max-w-[640px]">
      {header}
      <div className={`${card} mt-4 px-4 py-3.5`}>
        <div className="text-[12px] font-semibold uppercase tracking-[0.06em] text-[#8A94A0]">
          Not contacted in 30 days
        </div>
        <div className="mt-1 text-brand-navy">
          <span className="text-[28px] font-semibold">{waiting.length}</span> of {mine.kids.length}
        </div>
      </div>

      {process.env.VAPID_PUBLIC_KEY && <OutreachReminderToggle publicKey={process.env.VAPID_PUBLIC_KEY} />}

      {grades.length > 1 && (
        <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
          {grades.map((g) => {
            const inGrade = mine.kids.filter((k) => (k.profile.academic_grade_value ?? 0) === g);
            return (
              <div key={g} className={`${card} px-4 py-3`}>
                <div className="text-[12.5px] text-[#5B7185]">{inGrade[0].profile.academic_grade ?? "No grade"}</div>
                <div className="text-[20px] font-semibold text-brand-navy">
                  {inGrade.filter((k) => !k.contact?.contacted).length}
                </div>
                <div className="text-[12px] text-[#8A94A0]">of {inGrade.length}</div>
              </div>
            );
          })}
        </div>
      )}

      <div className="mt-4 grid grid-cols-2 rounded-[10px] bg-[#EAF0F5] p-1 text-center text-[13.5px] font-semibold">
        {[
          { href: "/outreach", label: `Not contacted · ${waiting.length}`, active: !showContacted },
          { href: "/outreach?view=contacted", label: `Contacted · ${contacted.length}`, active: showContacted },
        ].map((t) => (
          <Link
            key={t.href}
            href={t.href}
            replace
            aria-current={t.active ? "page" : undefined}
            className={`rounded-[8px] py-2 ${t.active ? "bg-white text-brand-navy" : "text-[#5B7185]"}`}
          >
            {t.label}
          </Link>
        ))}
      </div>

      {list.length === 0 ? (
        <div className="mt-4">
          <EmptyState message={showContacted ? "No one contacted in the last 30 days." : "Everyone has been contacted."} />
        </div>
      ) : (
        <ul className={`${card} mt-3 overflow-hidden`}>
          {list.map(({ profile, contact }) => (
            <li key={profile.id} className="border-b border-[#F0F2F5] last:border-0">
              <Link href={`/my-class/${profile.id}`} className="flex items-center justify-between gap-3 px-4 py-3.5 hover:bg-[#F5F7F9]">
                <span className="min-w-0">
                  <span className="block truncate font-semibold text-brand-navy">
                    {profile.first_name} {profile.last_name}
                  </span>
                  <span className="block text-[12.5px] text-[#5B7185]">{profile.academic_grade ?? "No grade"}</span>
                </span>
                <span className={`shrink-0 text-[12.5px] ${contact?.contacted ? "text-[#5B7185]" : "text-status-inactive"}`}>
                  {contact?.label}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
