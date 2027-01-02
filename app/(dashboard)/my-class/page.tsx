import Link from "next/link";
import { redirect } from "next/navigation";
import { AlertTriangle, ChevronRight } from "lucide-react";
import { auth } from "@/lib/auth";
import { loadMyClass } from "@/lib/myClass";
import { classLabel } from "@/lib/classRules";
import { recordAccessEvent } from "@/lib/accessLog";
import { upcomingBirthdayNote } from "@/lib/upcomingBirthday";
import { SundayDots } from "@/components/SundayDots";
import { EmptyState } from "@/components/EmptyState";
import { OutreachReminderToggle } from "@/components/OutreachReminderToggle";

// ADR-0042: a volunteer's own class. Without one, "/" keeps its usual view.
export default async function MyClassPage() {
  const session = await auth();
  if (!session?.user) redirect("/api/session-ended");
  const mine = await loadMyClass(session.user);
  if (!mine) redirect("/");

  await recordAccessEvent({
    email: session.user.email ?? "unknown",
    name: session.user.name ?? null,
    role: session.user.role,
    eventType: "directory_read",
    resource: "my-class",
  });

  const { classes, kids } = mine;
  const missedTwo = kids.filter((k) => k.missed >= 2).length;
  const waiting = kids.filter((k) => k.contact && !k.contact.contacted).length;

  return (
    <div className="mx-auto max-w-[640px]">
      <h1 className="font-heading text-3xl font-semibold text-brand-navy">My Class</h1>
      <p className="mt-1 text-[14px] text-[#5B7185]">
        {classes.map((c) => `${c.campus} · ${classLabel(c)}`).join(", ")} · {kids.length}{" "}
        {kids.length === 1 ? "child" : "children"}
      </p>

      {missedTwo > 0 && (
        <p className="mt-4 rounded-[14px] border border-[#CBD2D9] bg-white px-4 py-3 text-[14px] text-brand-navy">
          <span className="font-semibold">{missedTwo}</span> missed the last 2 Sundays or more.
        </p>
      )}

      {waiting > 0 && (
        <Link
          href="/outreach"
          className="mt-3 block rounded-[14px] border border-[#CBD2D9] bg-white px-4 py-3 text-[14px] text-brand-navy"
        >
          <span className="font-semibold">{waiting}</span> not contacted in 30 days.
        </Link>
      )}

      {process.env.VAPID_PUBLIC_KEY && <OutreachReminderToggle publicKey={process.env.VAPID_PUBLIC_KEY} />}

      {kids.length === 0 ? (
        <div className="mt-6">
          <EmptyState message="No children match your class yet. An admin can check their grade and campus." />
        </div>
      ) : (
        <ul className="mt-4 overflow-hidden rounded-[14px] border border-[#CBD2D9] bg-white">
          {kids.map(({ profile, marks, contact }) => {
            const birthday = upcomingBirthdayNote(profile);
            return (
              <li key={profile.id} className="border-b border-[#F0F2F5] last:border-0">
                <Link href={`/my-class/${profile.id}`} className="flex items-center gap-3 px-4 py-3.5 hover:bg-[#F5F7F9]">
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5 font-semibold text-brand-navy">
                      <span className="truncate">
                        {profile.first_name} {profile.last_name}
                      </span>
                      {profile.allergy_notes && (
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[#946200]" aria-label="Has allergy" />
                      )}
                    </span>
                    <span className="block text-[12.5px] text-[#5B7185]">
                      {[profile.academic_grade, birthday].filter(Boolean).join(" · ") || "No grade on file"}
                    </span>
                    {contact && (
                      <span className={`block text-[12px] ${contact.contacted ? "text-[#8A94A0]" : "text-status-inactive"}`}>
                        {contact.label}
                      </span>
                    )}
                  </span>
                  <SundayDots marks={marks} />
                  <ChevronRight className="h-4 w-4 shrink-0 text-[#97A9B8]" />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      <p className="mt-3 text-[12px] text-[#8A94A0]">
        Dots are the last 4 Sundays, oldest first. Filled means present; dashed means attendance isn&apos;t in yet.
      </p>
    </div>
  );
}
