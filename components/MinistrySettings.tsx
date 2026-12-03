"use client";

import useSWR from "swr";
import { Network } from "lucide-react";
import { toast } from "sonner";
import { EmptyState } from "@/components/EmptyState";
import { AUDIENCES, AUDIENCE_LABELS, type Audience } from "@/lib/ministryRules";
import type { MinistrySetting } from "@/lib/ministryAccess";

const URL = "/api/admin/ministries";

async function fetcher(url: string) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to load ministries: ${res.status}`);
  return res.json();
}

const TOGGLES = [
  { key: "leadEmail", label: "Team Leads can email" },
  { key: "leadExport", label: "Team Leads can export" },
  { key: "volunteerView", label: "Volunteers can view" },
] as const;

// ADR-0035: one row per ministry. Each change saves on its own.
export function MinistrySettings() {
  const { data, error, isLoading, mutate } = useSWR<{ ministries: MinistrySetting[] }>(URL, fetcher);
  const ministries = data?.ministries ?? [];

  async function save(next: MinistrySetting) {
    const optimistic = {
      ministries: ministries.map((m) => (m.name === next.name ? { ...next, isDefault: false } : m)),
    };
    const { isDefault: _isDefault, ...body } = next;
    void _isDefault;
    try {
      await mutate(
        async () => {
          const res = await fetch(URL, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          });
          if (!res.ok) throw new Error(`Save failed: ${res.status}`);
          return optimistic;
        },
        { optimisticData: optimistic, rollbackOnError: true, revalidate: false }
      );
      toast.success(`Saved ${next.name}`);
    } catch {
      toast.error(`Couldn't save ${next.name}. Please try again.`);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="font-heading text-[22px] font-semibold text-brand-navy">Ministry Access</h1>
        <p className="mt-1 text-[13.5px] text-[#5B7185]">
          Who each ministry&apos;s Team Leads and volunteers should be able to reach.
        </p>
        <p className="mt-3 rounded-[10px] border border-[#E6D9B8] bg-[#FBF6E9] px-4 py-2.5 text-[13px] text-[#7A5E1E]">
          Changes apply right away. &quot;Adult members&quot; lets the ministry look up adults&apos; names, phones,
          emails and campus. Email goes to the audience chosen here: parents, adult members, or the team itself.
        </p>
      </div>

      {isLoading ? (
        <div className="py-16 text-center text-[15px] text-[#8A94A0]">Loading…</div>
      ) : error ? (
        <EmptyState message="Couldn't load ministry settings." />
      ) : ministries.length === 0 ? (
        <EmptyState icon={<Network className="h-6 w-6" />} message="No ministries found in Subsplash." />
      ) : (
        <div className="flex flex-col gap-2">
          {ministries.map((m) => (
            <div
              key={m.name}
              className="flex flex-col gap-3 rounded-[14px] border border-[#CBD2D9] bg-white px-4 py-3 lg:flex-row lg:items-center lg:justify-between"
            >
              <div className="flex items-center gap-2 lg:w-[220px]">
                <span className="text-[14.5px] font-semibold text-brand-navy">{m.name}</span>
                {m.isDefault && (
                  <span className="rounded-full bg-[#F5F7F9] px-2 py-0.5 text-[11px] font-semibold text-[#8A94A0]">
                    Default
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                <select
                  aria-label={`Audience for ${m.name}`}
                  value={m.audience}
                  onChange={(e) => save({ ...m, audience: e.target.value as Audience })}
                  className="rounded-[10px] border border-[#CBD2D9] bg-white px-3 py-1.5 text-[13.5px] text-brand-navy"
                >
                  {AUDIENCES.map((a) => (
                    <option key={a} value={a}>
                      {AUDIENCE_LABELS[a]}
                    </option>
                  ))}
                </select>
                {TOGGLES.map((t) => (
                  <label key={t.key} className="flex cursor-pointer items-center gap-2 text-[13px] text-[#3E5670]">
                    <input
                      type="checkbox"
                      checked={m[t.key]}
                      onChange={(e) => save({ ...m, [t.key]: e.target.checked })}
                      className="h-4 w-4 rounded border-[#CBD2D9] text-brand-navy focus:ring-brand-sky"
                    />
                    {t.label}
                  </label>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
