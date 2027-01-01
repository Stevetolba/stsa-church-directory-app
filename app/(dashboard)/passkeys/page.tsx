import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { listPasskeys } from "@/lib/passkeyStore";
import { GOOGLE_RECHECK_DAYS } from "@/lib/passkeyAccess";
import { isWorkspaceEmail } from "@/lib/roles";
import { formatDate } from "@/lib/utils";
import { PasskeyManager } from "@/components/PasskeyManager";

export default async function PasskeysPage() {
  const session = await auth();
  const email = session?.user.email?.toLowerCase();
  if (!session || !email) redirect("/api/session-ended");

  const learnerProfileId = session.user.role === "learner" ? (session.user.profileId ?? null) : null;
  let passkeys;
  try {
    passkeys = await listPasskeys({ email, learnerProfileId });
  } catch (err) {
    console.error("Could not list passkeys", err);
  }

  return (
    <div className="mx-auto max-w-[640px]">
      <h1 className="font-heading text-3xl font-semibold text-brand-navy">Face ID / Touch ID</h1>
      <p className="mt-1 text-[14.5px] text-[#5B7185]">
        Set up this device so you can sign in with your face, fingerprint or screen lock. Only add devices that are
        yours.
        {!learnerProfileId &&
          isWorkspaceEmail(email) &&
          ` Church accounts still need a Google sign-in every ${GOOGLE_RECHECK_DAYS} days.`}
      </p>
      {passkeys ? (
        <PasskeyManager
          passkeys={passkeys.map((p) => ({
            id: p.id,
            label: p.label,
            added: formatDate(p.createdAt.toISOString().slice(0, 10)),
            lastUsed: p.lastUsedAt ? formatDate(p.lastUsedAt.toISOString().slice(0, 10)) : null,
          }))}
        />
      ) : (
        <p className="mt-6 text-[14px] text-[#8A94A0]">This isn&apos;t available right now. Please try again later.</p>
      )}
    </div>
  );
}
