"use client";

import { useState } from "react";
import { X } from "lucide-react";
import { toast } from "sonner";
import {
  canAssignClass,
  CLASS_CAMPUSES,
  classLabel,
  gradeName,
  onSundaySchoolTeam,
  presetClasses,
  RANGE_LIMITS,
  type ClassManager,
  type ClassSpec,
  type RangeKind,
} from "@/lib/classRules";
import type { Campus } from "@/types/profile";
import type { ClassRow, VolunteerRow } from "@/types/volunteer";

const field = "w-full rounded-[10px] border border-[#CBD2D9] bg-white px-3 py-2 text-[14px] text-brand-navy";
const label = "mb-1.5 block text-[12.5px] font-semibold text-[#5B7185]";

// ADR-0041: a volunteer's classes. Only offers what `manager` may assign; the
// API enforces the same rules.
export function ClassAssignDialog({
  volunteer,
  manager,
  assignments,
  onChanged,
  onClose,
}: {
  volunteer: VolunteerRow;
  manager: ClassManager;
  assignments: ClassRow[];
  onChanged: () => Promise<void>;
  onClose: () => void;
}) {
  const allowed = (spec: ClassSpec) => canAssignClass(manager, volunteer.teams, spec);
  const campuses = CLASS_CAMPUSES.filter((c) => presetClasses(c).some(allowed));
  const [campus, setCampus] = useState<Campus>(
    campuses.find((c) => volunteer.campuses.includes(c)) ?? campuses[0]
  );
  const presets = campus ? presetClasses(campus).filter(allowed) : [];
  // The values a custom range may use, per kind.
  const valuesFor = (kind: RangeKind) => {
    const { min, max } = RANGE_LIMITS[kind];
    return Array.from({ length: max - min + 1 }, (_, i) => min + i).filter((v) =>
      allowed({ campus, kind, low: v, high: v })
    );
  };

  // A preset's index, or "grade" / "age" for a custom range.
  const [choice, setChoice] = useState("0");
  const [low, setLow] = useState<number | null>(null);
  const [high, setHigh] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const custom = choice === "grade" || choice === "age" ? choice : null;
  const values = custom ? valuesFor(custom) : [];
  const from = low ?? values[0];
  const to = high ?? from;
  const preset = custom ? undefined : presets[Number(choice)];
  const spec: ClassSpec | undefined = custom ? { campus, kind: custom, low: from, high: to } : preset;
  const problem = spec && !allowed(spec) ? "Choose a range your ministry covers." : null;
  const valueName = (v: number) => (custom === "grade" ? gradeName(v) : `Age ${v}`);

  function pick(next: string) {
    setChoice(next);
    setLow(null);
    setHigh(null);
    setError(null);
  }

  async function send(url: string, init: RequestInit, done: string) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(url, init);
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        setError((body?.error as string | undefined) ?? "Could not save. Please try again.");
        return;
      }
      toast.success(done);
      await onChanged();
    } finally {
      setBusy(false);
    }
  }

  const name = `${volunteer.first_name} ${volunteer.last_name}`;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Classes for ${name}`}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="max-h-full w-full max-w-[440px] overflow-y-auto rounded-[14px] bg-white p-6 shadow-xl">
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <h2 className="font-heading text-xl font-semibold text-brand-navy">Classes</h2>
            <p className="text-[13.5px] text-[#5B7185]">{name}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="text-[#8A94A0]">
            <X className="h-4 w-4" />
          </button>
        </div>

        {assignments.length === 0 ? (
          <p className="mb-4 text-[13.5px] text-[#8A94A0]">No class yet.</p>
        ) : (
          <ul className="mb-4 flex flex-col gap-2">
            {assignments.map((a) => (
              <li
                key={a.id}
                className="flex items-center justify-between gap-3 rounded-[10px] border border-[#E4E8EC] px-3 py-2"
              >
                <span className="text-[13.5px] text-brand-navy">
                  <span className="font-semibold">
                    {a.campus} · {classLabel(a)}
                  </span>
                  <span className="block text-[12px] text-[#8A94A0]">
                    {a.kidCount} {a.kidCount === 1 ? "child" : "children"}
                  </span>
                </span>
                {allowed(a) && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => send(`/api/volunteers/classes/${a.id}`, { method: "DELETE" }, "Class removed")}
                    className="text-[12px] font-semibold text-destructive hover:underline disabled:opacity-50"
                  >
                    Remove
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}

        {!onSundaySchoolTeam(volunteer.teams) ? (
          <p className="text-[13.5px] text-[#5B7185]">Only Sunday School team members can be given a class.</p>
        ) : campuses.length === 0 ? (
          <p className="text-[13.5px] text-[#5B7185]">There is no class you can assign to this person.</p>
        ) : (
          <div className="flex flex-col gap-3 border-t border-[#E4E8EC] pt-4">
            <div>
              <label className={label} htmlFor="class-campus">Campus</label>
              <select
                id="class-campus"
                className={field}
                value={campus}
                onChange={(e) => {
                  setCampus(e.target.value as Campus);
                  pick("0");
                }}
              >
                {campuses.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </div>
            <div>
              <label className={label} htmlFor="class-choice">Class</label>
              <select id="class-choice" className={field} value={choice} onChange={(e) => pick(e.target.value)}>
                {presets.map((p, i) => (
                  <option key={p.label} value={i}>
                    {p.label}
                  </option>
                ))}
                {valuesFor("grade").length > 0 && <option value="grade">Choose grades…</option>}
                {valuesFor("age").length > 0 && <option value="age">Choose ages…</option>}
              </select>
            </div>
            {custom && (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className={label} htmlFor="class-from">From</label>
                  <select
                    id="class-from"
                    className={field}
                    value={from}
                    onChange={(e) => {
                      setLow(Number(e.target.value));
                      setHigh(null);
                    }}
                  >
                    {values.map((v) => (
                      <option key={v} value={v}>
                        {valueName(v)}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={label} htmlFor="class-to">To</label>
                  <select
                    id="class-to"
                    className={field}
                    value={to}
                    onChange={(e) => setHigh(Number(e.target.value))}
                  >
                    {values
                      .filter((v) => v >= from)
                      .map((v) => (
                        <option key={v} value={v}>
                          {valueName(v)}
                        </option>
                      ))}
                  </select>
                </div>
              </div>
            )}
            <button
              type="button"
              disabled={busy || !spec || !!problem}
              onClick={() =>
                spec &&
                send(
                  "/api/volunteers/classes",
                  {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      profileId: volunteer.id,
                      campus: spec.campus,
                      kind: spec.kind,
                      low: spec.low,
                      high: spec.high,
                    }),
                  },
                  "Class assigned"
                )
              }
              className="rounded-[10px] bg-brand-navy px-5 py-2.5 text-[14px] font-semibold text-brand-cream disabled:opacity-50"
            >
              {busy ? "Saving…" : "Assign class"}
            </button>
          </div>
        )}

        {(error || problem) && (
          <p role="alert" className="mt-3 rounded-lg bg-destructive/10 px-4 py-3 text-[13px] text-destructive">
            {error ?? problem}
          </p>
        )}
      </div>
    </div>
  );
}
