import Link from "next/link";
import { redirect } from "next/navigation";
import { AlertTriangle, ArrowLeft, Check, Minus, MessageSquare, Phone, X } from "lucide-react";
import { auth } from "@/lib/auth";
import { loadMyClass } from "@/lib/myClass";
import { recordAccessEvent } from "@/lib/accessLog";
import { upcomingBirthdayNote } from "@/lib/upcomingBirthday";
import { CareNotesEditor } from "@/components/CareNotesEditor";
import { FollowUpSection } from "@/components/FollowUpSection";
import { sundayLabel } from "@/components/SundayDots";

const card = "rounded-[14px] border border-[#CBD2D9] bg-white px-4 py-3.5";
const contactButton =
  "flex items-center gap-1.5 rounded-full border border-[#CBD2D9] px-3.5 py-2 text-[13px] font-semibold text-brand-navy";

const MARK = {
  present: { icon: Check, word: "Present", color: "text-status-active" },
  absent: { icon: X, word: "Absent", color: "text-status-inactive" },
  no_data: { icon: Minus, word: "No data", color: "text-[#97A9B8]" },
};

// ADR-0042: only children in the viewer's own classes; anyone else goes back
// to the list.
export default async function ClassKidPage({ params }: { params: { id: string } }) {
  const session = await auth();
  if (!session?.user) redirect("/api/session-ended");
  const mine = await loadMyClass(session.user);
  const kid = mine?.kids.find((k) => k.profile.id === params.id);
  if (!kid) redirect(mine ? "/my-class" : "/");

  await recordAccessEvent({
    email: session.user.email ?? "unknown",
    name: session.user.name ?? null,
    role: session.user.role,
    eventType: "directory_read",
    resource: "my-class-child",
  });

  const { profile, marks } = kid;
  const parents = [profile.parent1, profile.parent2].filter((p) => !!p);

  return (
    <div className="mx-auto flex max-w-[640px] flex-col gap-3">
      <Link href="/my-class" className="inline-flex items-center gap-1.5 text-[13.5px] font-semibold text-[#5B7185]">
        <ArrowLeft className="h-3.5 w-3.5" />
        My Class
      </Link>
      <div>
        <h1 className="font-heading text-[26px] font-semibold text-brand-navy">
          {profile.first_name} {profile.last_name}
        </h1>
        <p className="text-[14px] text-[#5B7185]">
          {[profile.academic_grade, upcomingBirthdayNote(profile)].filter(Boolean).join(" · ")}
        </p>
      </div>

      {profile.allergy_notes && (
        <div className="rounded-[14px] border border-[#F0D9A6] bg-[#FDF6E7] px-4 py-3">
          <div className="flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-[0.04em] text-[#946200]">
            <AlertTriangle className="h-3.5 w-3.5" />
            Allergies
          </div>
          <div className="mt-1 whitespace-pre-wrap text-[14px] text-[#5A4210]">{profile.allergy_notes}</div>
        </div>
      )}

      {parents.length === 0 && <div className={`${card} text-[13.5px] text-[#8A94A0]`}>No parent on file.</div>}
      {parents.map((parent, i) => {
        const number = parent!.phone_number?.replace(/[^\d+]/g, "");
        const name = `${parent!.first_name} ${parent!.last_name}`;
        return (
          <div key={i} className={`${card} flex flex-wrap items-center justify-between gap-3`}>
            <div>
              <div className="font-semibold text-brand-navy">{name}</div>
              <div className="text-[12.5px] text-[#5B7185]">{parent!.phone_number || "No phone on file"}</div>
            </div>
            {number && (
              <div className="flex gap-2">
                <a href={`tel:${number}`} aria-label={`Call ${name}`} className={contactButton}>
                  <Phone className="h-3.5 w-3.5" />
                  Call
                </a>
                <a href={`sms:${number}`} aria-label={`Text ${name}`} className={contactButton}>
                  <MessageSquare className="h-3.5 w-3.5" />
                  Text
                </a>
              </div>
            )}
          </div>
        );
      })}

      <div className={card}>
        <div className="mb-2 font-semibold text-brand-navy">Last 4 Sundays</div>
        {marks.length === 0 ? (
          <p className="text-[13.5px] text-[#8A94A0]">No Sundays yet.</p>
        ) : (
          <div className="grid grid-cols-4 gap-2 text-center">
            {marks.map((m) => {
              const { icon: Icon, word, color } = MARK[m.status];
              return (
                <div key={m.date}>
                  <Icon className={`mx-auto h-5 w-5 ${color}`} aria-hidden />
                  <div className="mt-1 text-[12px] font-semibold text-brand-navy">{sundayLabel(m.date)}</div>
                  <div className="text-[11.5px] text-[#8A94A0]">{word}</div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <CareNotesEditor profileId={profile.id} initialValue={profile.care_notes ?? ""} parentsCanSee />

      <FollowUpSection user={session.user} child={profile} />

      <Link href={`/people/${profile.id}`} className="text-[13.5px] font-semibold text-brand-sky hover:underline">
        Full profile
      </Link>
    </div>
  );
}
