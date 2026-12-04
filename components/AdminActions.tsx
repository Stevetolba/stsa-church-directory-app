"use client";

import { useState } from "react";
import { GraduationCap, Mail } from "lucide-react";
import { toast } from "sonner";
import { ComposeEmailDialog } from "@/components/ComposeEmailDialog";
import { InviteToTrainingDialog } from "@/components/training/InviteToTrainingDialog";

export const actionButton =
  "flex items-center gap-2 whitespace-nowrap rounded-[10px] border border-[#CBD2D9] bg-white px-4 py-2 text-[13.5px] font-semibold text-[#5B7185] transition-colors hover:border-brand-navy/30 disabled:cursor-not-allowed disabled:opacity-40";

interface Preview {
  profileIds: string[];
  recipientCount: number;
  unreachable: number;
  sender: { name: string; email: string };
  fromAddress: string;
}

async function preview(ids: string[]): Promise<Preview> {
  if (ids.length === 0) throw new Error("No one in this list.");
  const res = await fetch("/api/admin/email", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ preview: true, profileIds: ids }),
  });
  if (!res.ok) throw new Error("Couldn't work out the recipients.");
  return res.json();
}

// ADR-0038: Email and Invite to Training for whatever an admin's list page is
// showing. Render only for admins; the APIs check again.
export function AdminActions({
  getProfileIds,
  disabledReason,
  showEmail = true,
}: {
  // Everyone matching the page's filters, not just the visible rows.
  getProfileIds: () => Promise<string[]>;
  // Set to disable both buttons and explain why.
  disabledReason?: string;
  showEmail?: boolean;
}) {
  const [email, setEmail] = useState<(Preview & { requested: string[] }) | null>(null);
  const [loading, setLoading] = useState(false);
  const [inviting, setInviting] = useState(false);

  async function openEmail() {
    setLoading(true);
    try {
      const requested = await getProfileIds();
      setEmail({ ...(await preview(requested)), requested });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't work out the recipients.");
    } finally {
      setLoading(false);
    }
  }

  const missed = email?.unreachable
    ? ` ${email.unreachable} under-18${email.unreachable === 1 ? " has" : "s have"} no parent listed and won't be reached.`
    : "";

  return (
    <>
      {showEmail && (
        <button
          type="button"
          onClick={openEmail}
          disabled={!!disabledReason || loading}
          title={disabledReason}
          className={actionButton}
        >
          <Mail className="h-3.5 w-3.5" />
          {loading ? "Preparing…" : "Email"}
        </button>
      )}
      <button
        type="button"
        onClick={() => setInviting(true)}
        disabled={!!disabledReason}
        title={disabledReason}
        className={actionButton}
      >
        <GraduationCap className="h-3.5 w-3.5" />
        Invite to Training
      </button>

      {email && (
        <ComposeEmailDialog
          title="Send Email"
          description={`Sends to the people in this list. Anyone under 18 is reached through their parents.${missed}`}
          endpoint="/api/admin/email"
          count={email.recipientCount}
          payload={{ profileIds: email.requested }}
          user={email.sender}
          fromAddress={email.fromAddress}
          onClose={() => setEmail(null)}
        />
      )}
      {inviting && (
        <InviteToTrainingDialog
          open
          onOpenChange={setInviting}
          getProfileIds={async () => (await preview(await getProfileIds())).profileIds}
          countLabel="Everyone in this list. Parents are invited in place of anyone under 18."
        />
      )}
    </>
  );
}
