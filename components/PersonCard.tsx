import Link from "next/link";
import { Mail, Phone } from "lucide-react";
import type { Profile } from "@/types/profile";
import { AVATAR_TINTS, initialsOf } from "@/lib/avatar";
import { ContactActions, ContactText } from "@/components/ContactLinks";
import { StatusBadge } from "@/components/StatusBadge";
import { calculateAge } from "@/lib/age";
import { campusesOf } from "@/lib/household";

// Pixel values transcribed from design/README.md §Member card grid (the
// mockup's "Member" naming became "People" in-app — see ADR-0008; this
// still renders any person regardless of membership status). Uses real
// Lucide icons in place of the mockup's placeholder CSS-shape icons.

// Grade (preferred) or age, for a child profile only — lets a glance at the
// Children and Youth directory tell an actual kid apart from a household
// member Subsplash still tags "child" (family position) despite being a
// grown adult (household_role doesn't track majority — ADR-0011).
function childGradeOrAge(profile: Profile): string | null {
  if (profile.household_role !== "child") return null;
  if (profile.academic_grade) return profile.academic_grade;
  if (profile.date_of_birth) {
    const age = calculateAge(profile.date_of_birth);
    if (age !== null) return `Age ${age}`;
  }
  return null;
}

export function PersonCard({ profile, index }: { profile: Profile; index: number }) {
  const tint = AVATAR_TINTS[index % AVATAR_TINTS.length];
  const householdCampus = [profile.household_name, campusesOf(profile).join(", ")].filter(Boolean).join(" · ");
  const gradeOrAge = childGradeOrAge(profile);

  return (
    <div
      className="relative flex cursor-pointer flex-col gap-3.5 rounded-[14px] border border-[#CBD2D9] bg-white p-5 shadow-[0_1px_3px_rgba(26,58,92,0.05)]"
    >
      <div className="flex items-start justify-between gap-2.5">
        <div className="flex min-w-0 items-center gap-3">
          <div
            className="flex h-[46px] w-[46px] shrink-0 items-center justify-center rounded-full font-heading text-base font-semibold"
            style={{ backgroundColor: tint.bg, color: tint.text }}
          >
            {initialsOf(profile.first_name, profile.last_name)}
          </div>
          <div className="min-w-0">
            <Link
              href={`/people/${profile.id}`}
              className="block truncate font-heading text-[17px] font-semibold text-brand-navy after:absolute after:inset-0"
            >
              {profile.first_name} {profile.last_name}
            </Link>
            {householdCampus && (
              <div className="mt-0.5 truncate text-[12.5px] text-[#8A94A0]">{householdCampus}</div>
            )}
          </div>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          {gradeOrAge && (
            <span className="whitespace-nowrap rounded-full bg-[#EEF2F6] px-[11px] py-1 text-[12px] font-semibold text-[#4C6178]">
              {gradeOrAge}
            </span>
          )}
          <StatusBadge status={profile.status} />
        </div>
      </div>

      {(profile.email || profile.phone_number) && <div className="h-px bg-[#E4E8EC]" />}

      <div className="flex flex-col gap-2">
        {profile.email && (
          <div className="flex items-center gap-2.5 text-[13.5px] text-[#3E5670]">
            <Mail className="h-[13px] w-[13px] shrink-0 text-[#97A9B8]" />
            <ContactText kind="email" text={profile.email} className="flex-1 truncate" />
            <ContactActions kind="email" text={profile.email} name={profile.first_name} />
          </div>
        )}
        {profile.phone_number && (
          <div className="flex items-center gap-2.5 text-[13.5px] text-[#3E5670]">
            <Phone className="h-[13px] w-[13px] shrink-0 text-[#97A9B8]" />
            <span className="flex-1">
              <ContactText kind="phone" text={profile.phone_number} />
            </span>
            <ContactActions kind="phone" text={profile.phone_number} name={profile.first_name} />
          </div>
        )}
      </div>
    </div>
  );
}
