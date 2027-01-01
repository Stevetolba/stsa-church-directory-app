import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, Mail, MapPin, Phone } from "lucide-react";
import { auth } from "@/lib/auth";
import { getScope } from "@/lib/viewerScope";
import { getHousehold, householdVisibleToVolunteer } from "@/lib/subsplash";
import { avatarTintForId, initialsOf } from "@/lib/avatar";
import { householdCampuses } from "@/lib/household";
import { StatusBadge } from "@/components/StatusBadge";
import { CopyableField } from "@/components/CopyableField";
import { ContactActions, ContactText } from "@/components/ContactLinks";
import { HouseholdTypeBadge } from "@/components/HouseholdTypeBadge";

// No mockup exists for this screen as a page (the mockup shows a household
// modal) — built as a real route per the earlier decision to keep household
// detail navigable/linkable rather than a modal-only overlay.

function Section({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="mb-3 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#8A94A0]">
        {label}
      </div>
      {children}
    </div>
  );
}

export default async function HouseholdDetailPage({ params }: { params: { id: string } }) {
  const [session, household] = await Promise.all([auth(), getHousehold(params.id)]);
  if (!session?.user) redirect("/api/session-ended");

  if (!household) {
    notFound();
  }

  // ADR-0011: volunteers may only open households that contain a child (the
  // family of a child they can already see). Others redirect to the children
  // directory.
  const isVolunteer = session?.user.role === "volunteer";
  if (isVolunteer && !((await getScope(session.user)).childrenView && (await householdVisibleToVolunteer(household.id)))) {
    redirect("/children");
  }

  const campus = householdCampuses(household).join(", ");
  const members = household.members ?? [];
  const backHref = isVolunteer ? "/children" : "/households";
  const backLabel = isVolunteer ? "Children" : "Households";

  return (
    <div className="mx-auto max-w-[640px]">
      <Link
        href={backHref}
        className="mb-6 inline-flex items-center gap-1.5 text-[13.5px] font-semibold text-[#5B7185] hover:text-brand-navy"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        {backLabel}
      </Link>

      <div className="overflow-hidden rounded-[14px] border border-[#CBD2D9] bg-white shadow-[0_1px_3px_rgba(26,58,92,0.05)]">
        <div className="bg-brand-navy px-6 py-6">
          <h1 className="font-heading text-[22px] font-semibold text-brand-cream">
            {household.name}
          </h1>
          <p className="mt-1 text-[13.5px] text-[#B9C4CF]">
            {campus}
            {campus && household.address && " · "}
            {household.address && <ContactText kind="address" text={household.address} />}
          </p>
        </div>

        <div className="flex flex-col gap-6 p-6">
          {(household.primary_email || household.primary_phone) && (
            <>
              <Section label="Primary Contact">
                <div className="flex flex-col gap-1">
                  {household.primary_email && (
                    <CopyableField
                      icon={<Mail className="h-4 w-4 shrink-0 text-[#97A9B8]" />}
                      value={household.primary_email}
                      kind="email"
                    />
                  )}
                  {household.primary_phone && (
                    <CopyableField
                      icon={<Phone className="h-4 w-4 shrink-0 text-[#97A9B8]" />}
                      value={household.primary_phone}
                      kind="phone"
                    />
                  )}
                </div>
              </Section>
              <div className="h-px bg-[#E4E8EC]" />
            </>
          )}

          {household.address && (
            <>
              <Section label="Address">
                <CopyableField
                  icon={<MapPin className="h-4 w-4 shrink-0 text-[#97A9B8]" />}
                  value={household.address}
                  kind="address"
                />
              </Section>
              <div className="h-px bg-[#E4E8EC]" />
            </>
          )}

          <Section label={`${members.length} Member${members.length === 1 ? "" : "s"}`}>
            <div className="flex flex-col gap-1">
              {members.map((member) => {
                const tint = avatarTintForId(member.id);
                return (
                  <div
                    key={member.id}
                    className="relative flex flex-wrap items-center gap-3 rounded-lg px-2 py-2 transition-colors hover:bg-[#F5F7F9]"
                  >
                    <div
                      className="flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-full font-heading text-[13px] font-semibold"
                      style={{ backgroundColor: tint.bg, color: tint.text }}
                    >
                      {initialsOf(member.first_name, member.last_name)}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2">
                        <Link
                          href={`/people/${member.id}`}
                          className="truncate text-[14px] font-semibold text-brand-navy after:absolute after:inset-0"
                        >
                          {member.first_name} {member.last_name}
                        </Link>
                        <HouseholdTypeBadge role={member.household_role} />
                        <StatusBadge status={member.status} />
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-3 text-[12.5px] text-[#8A94A0]">
                        {member.email && <ContactText kind="email" text={member.email} className="truncate" />}
                        {member.phone_number && <ContactText kind="phone" text={member.phone_number} />}
                      </div>
                    </div>
                    {/* On a phone the buttons get their own line, so names aren't squeezed. */}
                    <div className="flex w-full gap-1.5 pl-[54px] sm:w-auto sm:pl-0">
                      {member.phone_number && (
                        <ContactActions kind="phone" text={member.phone_number} name={member.first_name} />
                      )}
                      {member.email && <ContactActions kind="email" text={member.email} name={member.first_name} />}
                    </div>
                  </div>
                );
              })}
            </div>
          </Section>
        </div>
      </div>
    </div>
  );
}
