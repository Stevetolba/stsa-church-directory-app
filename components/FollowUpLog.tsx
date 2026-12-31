"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Lock, Plus, X } from "lucide-react";
import { toast } from "sonner";
import { FOLLOW_UP_KINDS, FOLLOW_UP_KIND_LABELS, type FollowUp, type FollowUpKind } from "@/lib/followUpRules";

export type FollowUpRow = Pick<FollowUp, "id" | "authorName" | "contactedOn" | "kind" | "note"> & {
  canEdit: boolean;
  canDelete: boolean;
};

function dateLabel(date: string) {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

// ADR-0043: one child's private follow-up log, with adding and editing.
export function FollowUpLog({
  childProfileId,
  entries,
  today,
}: {
  childProfileId: string;
  entries: FollowUpRow[];
  today: string;
}) {
  const router = useRouter();
  // An entry being edited, "new", or closed.
  const [open, setOpen] = useState<FollowUpRow | "new" | null>(null);

  async function remove(entry: FollowUpRow) {
    if (!window.confirm("Delete this follow-up? This can't be undone.")) return;
    const res = await fetch(`/api/follow-ups/${entry.id}`, { method: "DELETE" });
    if (!res.ok) {
      toast.error("Could not delete the follow-up.");
      return;
    }
    toast.success("Follow-up deleted");
    router.refresh();
  }

  return (
    <div className="rounded-[14px] border border-[#CBD2D9] bg-white px-4 py-3.5">
      <div className="font-semibold text-brand-navy">Follow-up log</div>
      <div className="flex items-center gap-1 text-[12px] text-[#8A94A0]">
        <Lock className="h-3 w-3" />
        Volunteers and leaders only
      </div>

      {entries.length === 0 ? (
        <p className="mt-3 text-[13.5px] text-[#8A94A0]">No follow-ups yet.</p>
      ) : (
        <ul className="mt-2">
          {entries.map((e) => (
            <li key={e.id} className="border-t border-[#F0F2F5] py-2.5">
              <div className="text-[12.5px] text-[#5B7185]">
                {dateLabel(e.contactedOn)} · {FOLLOW_UP_KIND_LABELS[e.kind]} · {e.authorName}
              </div>
              {e.note && <div className="mt-0.5 whitespace-pre-wrap text-[14px] text-brand-navy">{e.note}</div>}
              {(e.canEdit || e.canDelete) && (
                <div className="mt-1 flex gap-3 text-[12px] font-semibold">
                  {e.canEdit && (
                    <button type="button" onClick={() => setOpen(e)} className="text-[#5B7185] underline">
                      Edit
                    </button>
                  )}
                  {e.canDelete && (
                    <button type="button" onClick={() => remove(e)} className="text-destructive underline">
                      Delete
                    </button>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      <button
        type="button"
        onClick={() => setOpen("new")}
        className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-[10px] bg-brand-navy py-2.5 text-[14px] font-semibold text-brand-cream"
      >
        <Plus className="h-4 w-4" />
        Add note
      </button>

      {open && (
        <NoteSheet
          childProfileId={childProfileId}
          existing={open === "new" ? null : open}
          today={today}
          onClose={() => setOpen(null)}
          onSaved={() => {
            setOpen(null);
            router.refresh();
          }}
        />
      )}
    </div>
  );
}

// A bottom sheet on phones, a centered dialog on wider screens.
function NoteSheet({
  childProfileId,
  existing,
  today,
  onClose,
  onSaved,
}: {
  childProfileId: string;
  existing: FollowUpRow | null;
  today: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [kind, setKind] = useState<FollowUpKind>(existing?.kind ?? "call");
  const [contactedOn, setContactedOn] = useState(existing?.contactedOn ?? today);
  const [note, setNote] = useState(existing?.note ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(existing ? `/api/follow-ups/${existing.id}` : "/api/follow-ups", {
        method: existing ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ childProfileId, contactedOn, kind, note }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        setError((body?.error as string | undefined) ?? "Could not save. Please try again.");
        return;
      }
      toast.success("Follow-up saved");
      onSaved();
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  const label = "mb-1.5 block text-[12.5px] font-semibold text-[#5B7185]";
  const field = "w-full rounded-[10px] border border-[#CBD2D9] bg-white px-3 py-2.5 text-[16px] text-brand-navy";

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={existing ? "Edit follow-up" : "Add note"}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center sm:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-full w-full max-w-[440px] flex-col gap-4 overflow-y-auto rounded-t-[18px] bg-white p-5 sm:rounded-[14px]">
        <div className="flex items-center justify-between">
          <h2 className="font-heading text-xl font-semibold text-brand-navy">
            {existing ? "Edit follow-up" : "Add note"}
          </h2>
          <button type="button" onClick={onClose} aria-label="Close" className="text-[#8A94A0]">
            <X className="h-5 w-5" />
          </button>
        </div>
        <fieldset>
          <legend className={label}>How did you connect?</legend>
          <div className="flex flex-wrap gap-2">
            {FOLLOW_UP_KINDS.map((k) => (
              <button
                key={k}
                type="button"
                aria-pressed={kind === k}
                onClick={() => setKind(k)}
                className={`rounded-full border px-4 py-2 text-[13.5px] font-semibold ${
                  kind === k ? "border-brand-navy bg-brand-navy text-brand-cream" : "border-[#CBD2D9] text-brand-navy"
                }`}
              >
                {FOLLOW_UP_KIND_LABELS[k]}
              </button>
            ))}
          </div>
        </fieldset>
        <div>
          <label className={label} htmlFor="follow-up-date">When</label>
          <input
            id="follow-up-date"
            type="date"
            max={today}
            value={contactedOn}
            onChange={(e) => setContactedOn(e.target.value)}
            className={field}
          />
        </div>
        <div>
          <label className={label} htmlFor="follow-up-note">Note (optional)</label>
          <textarea
            id="follow-up-note"
            rows={4}
            maxLength={1500}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className={field}
          />
        </div>
        <p className="flex items-start gap-1.5 text-[12px] text-[#8A94A0]">
          <Lock className="mt-0.5 h-3 w-3 shrink-0" />
          Seen by this class&apos;s volunteers, children&apos;s Team Leads and admins. Not parents.
        </p>
        {error && (
          <p role="alert" className="rounded-lg bg-destructive/10 px-4 py-2.5 text-[13px] text-destructive">
            {error}
          </p>
        )}
        <button
          type="button"
          onClick={save}
          disabled={saving || !contactedOn}
          className="rounded-[10px] bg-brand-navy py-3 text-[14px] font-semibold text-brand-cream disabled:opacity-50"
        >
          {saving ? "Saving…" : "Save"}
        </button>
      </div>
    </div>
  );
}
