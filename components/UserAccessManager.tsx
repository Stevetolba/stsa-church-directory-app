"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import useSWR from "swr";
import { toast } from "sonner";
import { KeyRound, Search, UserPlus, X } from "lucide-react";
import { ContactActions, ContactText } from "@/components/ContactLinks";
import { EmptyState } from "@/components/EmptyState";
import {
  ACCESS_LEVELS,
  ACCESS_LEVEL_LABELS,
  levelFromProfile,
  type AccessLevel,
  type AccessUser,
} from "@/lib/accessLevels";
import type { Profile } from "@/types/profile";

const URL = "/api/admin/access";

async function fetcher(url: string) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to load users: ${res.status}`);
  return res.json();
}

const LEVEL_HELP: Record<AccessLevel, string> = {
  admin: "Everything, including editing people and these settings.",
  team_lead: "Volunteer access, plus email and export for their ministries.",
  volunteer: "Read-only, limited to what their ministries allow.",
  learner: "Training only. No directory access.",
};

const LEVEL_BADGE: Record<AccessLevel, string> = {
  admin: "bg-[#EEF2F6] text-[#1A3A5C]",
  team_lead: "bg-[#EEF6EE] text-[#3F6B45]",
  volunteer: "bg-[#F5F7F9] text-[#5B7185]",
  learner: "bg-[#FBF6E9] text-[#7A5E1E]",
};

const SOURCE_NOTE: Record<AccessUser["source"], string | null> = {
  subsplash: null,
  admin_list: "Admin through the ADMIN_EMAILS setting",
  workspace: "Church Workspace account",
};

function formatLastSignIn(iso?: string): string {
  if (!iso) return "Never signed in";
  return `Last signed in ${new Date(iso).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  })}`;
}

async function changeAccess(profileId: string, level: AccessLevel | null): Promise<void> {
  const res = await fetch(URL, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ profileId, level }),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error((body?.error as string | undefined) ?? "Couldn't save. Please try again.");
  }
}

function confirmChange(name: string, level: AccessLevel | null): boolean {
  if (level === null) return window.confirm(`Remove ${name}'s access to the directory?`);
  if (level === "admin") return window.confirm(`Make ${name} an admin? Admins can see and edit everyone.`);
  return true;
}

// ADR-0039: everyone who can sign in, and at what level. Each change saves on
// its own, like Ministry Access.
export function UserAccessManager() {
  const { data, error, isLoading, mutate } = useSWR<{ users: AccessUser[]; me: string | null }>(URL, fetcher);
  const users = useMemo(() => data?.users ?? [], [data]);
  const [filter, setFilter] = useState<AccessLevel | "all">("all");
  const [query, setQuery] = useState("");
  const [saving, setSaving] = useState<string | null>(null);
  const [granting, setGranting] = useState(false);

  const counts = useMemo(() => {
    const c: Record<AccessLevel, number> = { admin: 0, team_lead: 0, volunteer: 0, learner: 0 };
    for (const u of users) c[u.level]++;
    return c;
  }, [users]);

  const shown = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return users.filter(
      (u) =>
        (filter === "all" || u.level === filter) &&
        (!needle ||
          u.name.toLowerCase().includes(needle) ||
          u.email.includes(needle) ||
          u.ministries.some((m) => m.toLowerCase().includes(needle)))
    );
  }, [users, filter, query]);

  async function apply(user: AccessUser, level: AccessLevel | null) {
    if (!user.profileId || !confirmChange(user.name, level)) return;
    setSaving(user.email);
    try {
      await changeAccess(user.profileId, level);
      toast.success(level ? `${user.name} is now ${ACCESS_LEVEL_LABELS[level]}` : `Removed ${user.name}'s access`);
      await mutate();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't save. Please try again.");
    } finally {
      setSaving(null);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="font-heading text-[22px] font-semibold text-brand-navy">User Access</h1>
          <p className="mt-1 text-[13.5px] text-[#5B7185]">Everyone who can sign in to the directory, and what they can do.</p>
        </div>
        <button
          type="button"
          onClick={() => setGranting(true)}
          className="flex shrink-0 items-center gap-2 self-start rounded-[10px] bg-brand-navy px-4 py-2 text-[13.5px] font-semibold text-white hover:opacity-90"
        >
          <UserPlus className="h-4 w-4" />
          Give access
        </button>
      </div>

      <p className="rounded-[10px] border border-[#E6D9B8] bg-[#FBF6E9] px-4 py-2.5 text-[13px] text-[#7A5E1E]">
        Changes are saved to Subsplash and take effect at the person&apos;s next sign-in, or within 15 minutes if
        they&apos;re signed in now. What Team Leads and volunteers can reach depends on their ministries (Ministry
        Access).
      </p>

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Filter by access level">
          {(["all", ...ACCESS_LEVELS] as const).map((key) => {
            const active = filter === key;
            const count = key === "all" ? users.length : counts[key];
            return (
              <button
                key={key}
                type="button"
                aria-pressed={active}
                onClick={() => setFilter(key)}
                className={`rounded-full border px-3 py-1 text-[12.5px] font-semibold ${
                  active
                    ? "border-brand-navy bg-brand-navy text-white"
                    : "border-[#CBD2D9] bg-white text-[#3E5670] hover:bg-[#F3F6F9]"
                }`}
              >
                {key === "all" ? "Everyone" : ACCESS_LEVEL_LABELS[key]} · {count}
              </button>
            );
          })}
        </div>
        <label className="relative block lg:w-[280px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8A94A0]" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search name, email or ministry"
            aria-label="Search users"
            className="w-full rounded-[10px] border border-[#CBD2D9] bg-white py-2 pl-9 pr-3 text-[13.5px] outline-none focus:border-brand-sky"
          />
        </label>
      </div>

      {isLoading ? (
        <div className="py-16 text-center text-[15px] text-[#8A94A0]">Loading…</div>
      ) : error ? (
        <EmptyState message="Couldn't load users." />
      ) : shown.length === 0 ? (
        <EmptyState
          icon={<KeyRound className="h-6 w-6" />}
          message={users.length === 0 ? "No one has access yet." : "No users match."}
        />
      ) : (
        <div className="flex flex-col gap-2">
          {shown.map((u) => {
            const isMe = data?.me === u.email;
            const editable = u.source === "subsplash" && !!u.profileId && !isMe;
            const busy = saving === u.email;
            const note = isMe ? "This is you" : SOURCE_NOTE[u.source];
            return (
              <div
                key={u.email}
                className="flex flex-col gap-3 rounded-[14px] border border-[#CBD2D9] bg-white px-4 py-3 lg:flex-row lg:items-center lg:justify-between"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    {u.profileId ? (
                      <Link
                        href={`/people/${u.profileId}`}
                        className="truncate text-[14.5px] font-semibold text-brand-navy hover:underline"
                      >
                        {u.name}
                      </Link>
                    ) : (
                      <span className="truncate text-[14.5px] font-semibold text-brand-navy">{u.name}</span>
                    )}
                    {u.ministries.map((m) => (
                      <span key={m} className="rounded-full bg-[#F5F7F9] px-2 py-0.5 text-[11px] font-semibold text-[#5B7185]">
                        {m}
                      </span>
                    ))}
                  </div>
                  <div className="mt-0.5 flex flex-wrap gap-x-3 text-[12.5px] text-[#8A94A0]">
                    {u.name !== u.email && <ContactText kind="email" text={u.email} className="break-all" />}
                    <ContactActions kind="email" text={u.email} name={u.name} />
                    <span>{formatLastSignIn(u.lastSignIn)}</span>
                    {u.sharedWith.length > 0 && <span>Email shared with {u.sharedWith.join(", ")}</span>}
                  </div>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-3">
                  {note && <span className="text-[12px] text-[#8A94A0]">{note}</span>}
                  {editable ? (
                    <>
                      <select
                        aria-label={`Access level for ${u.name}`}
                        value={u.level}
                        disabled={busy}
                        onChange={(e) => apply(u, e.target.value as AccessLevel)}
                        className="rounded-[10px] border border-[#CBD2D9] bg-white px-3 py-1.5 text-[13.5px] text-brand-navy disabled:opacity-50"
                      >
                        {ACCESS_LEVELS.map((l) => (
                          <option key={l} value={l}>
                            {ACCESS_LEVEL_LABELS[l]}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => apply(u, null)}
                        className="rounded-[10px] px-2 py-1.5 text-[12.5px] font-semibold text-[#B04A3A] hover:bg-[#F6EDEA] disabled:opacity-50"
                      >
                        Remove
                      </button>
                    </>
                  ) : (
                    <span className={`rounded-full px-2.5 py-1 text-[12px] font-semibold ${LEVEL_BADGE[u.level]}`}>
                      {ACCESS_LEVEL_LABELS[u.level]}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {granting && (
        <GrantAccessDialog
          me={data?.me ?? null}
          onClose={() => setGranting(false)}
          onSaved={async () => {
            setGranting(false);
            await mutate();
          }}
        />
      )}
    </div>
  );
}

function GrantAccessDialog({
  me,
  onClose,
  onSaved,
}: {
  me: string | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Profile[]>([]);
  const [searching, setSearching] = useState(false);
  const [person, setPerson] = useState<Profile | null>(null);
  const [level, setLevel] = useState<AccessLevel>("volunteer");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (person || query.trim().length < 2) {
      setResults([]);
      return;
    }
    const handle = setTimeout(async () => {
      setSearching(true);
      try {
        const res = await fetch(`/api/profiles?search=${encodeURIComponent(query.trim())}&pageSize=10`);
        if (res.ok) setResults(((await res.json()) as { profiles: Profile[] }).profiles);
      } finally {
        setSearching(false);
      }
    }, 300);
    return () => clearTimeout(handle);
  }, [query, person]);

  const current = person ? levelFromProfile(person) : null;
  const noEmail = !!person && !person.email?.trim();
  const isMe = !!person && !!me && person.email?.trim().toLowerCase() === me;

  async function save() {
    if (!person || !confirmChange(`${person.first_name} ${person.last_name}`, level)) return;
    setSaving(true);
    setError(null);
    try {
      await changeAccess(person.id, level);
      toast.success(`${person.first_name} ${person.last_name} is now ${ACCESS_LEVEL_LABELS[level]}`);
      await onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Give access"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-[480px] rounded-[14px] bg-white p-6 shadow-xl">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="font-heading text-xl font-semibold text-brand-navy">Give Access</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="text-[#8A94A0]">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-col gap-4">
          <div>
            <div className="mb-1.5 text-[12.5px] font-semibold text-[#5B7185]">Person</div>
            {person ? (
              <div className="flex items-center justify-between rounded-[10px] border border-[#CBD2D9] px-3.5 py-2.5 text-[14px] text-brand-navy">
                <div className="min-w-0">
                  <div className="font-semibold">
                    {person.first_name} {person.last_name}
                  </div>
                  <div className="truncate text-[12px] text-[#8A94A0]">{person.email || "No email"}</div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setPerson(null);
                    setError(null);
                  }}
                  className="text-[12px] font-semibold text-[#5B7185] hover:underline"
                >
                  Change
                </button>
              </div>
            ) : (
              <>
                <input
                  autoFocus
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search people by name or email"
                  aria-label="Search people"
                  className="w-full rounded-[10px] border border-[#CBD2D9] px-3.5 py-2.5 text-[14px] outline-none focus:border-brand-sky"
                />
                {query.trim().length >= 2 && (
                  <ul className="mt-1.5 max-h-48 overflow-y-auto rounded-[10px] border border-[#E4E8EC]">
                    {searching && <li className="px-3 py-2 text-[13px] text-[#8A94A0]">Searching…</li>}
                    {!searching && results.length === 0 && (
                      <li className="px-3 py-2 text-[13px] text-[#8A94A0]">No people found.</li>
                    )}
                    {results.map((p) => {
                      const has = levelFromProfile(p);
                      return (
                        <li key={p.id}>
                          <button
                            type="button"
                            onClick={() => {
                              setPerson(p);
                              setLevel(has ?? "volunteer");
                              setQuery("");
                            }}
                            className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-[13.5px] hover:bg-[#F3F6F9]"
                          >
                            <span className="font-semibold text-brand-navy">
                              {p.first_name} {p.last_name}
                            </span>
                            <span className="truncate text-[12px] text-[#8A94A0]">
                              {has ? ACCESS_LEVEL_LABELS[has] : p.email || "No email"}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </>
            )}
          </div>

          <fieldset disabled={!person || noEmail || isMe}>
            <legend className="mb-1.5 text-[12.5px] font-semibold text-[#5B7185]">Access level</legend>
            <div className="flex flex-col gap-1.5">
              {ACCESS_LEVELS.map((l) => (
                <label
                  key={l}
                  className={`flex cursor-pointer items-start gap-2.5 rounded-[10px] border px-3 py-2 ${
                    level === l ? "border-brand-navy bg-[#F3F6F9]" : "border-[#E4E8EC]"
                  }`}
                >
                  <input
                    type="radio"
                    name="level"
                    value={l}
                    checked={level === l}
                    onChange={() => setLevel(l)}
                    className="mt-0.5"
                  />
                  <span>
                    <span className="block text-[13.5px] font-semibold text-brand-navy">{ACCESS_LEVEL_LABELS[l]}</span>
                    <span className="block text-[12px] text-[#5B7185]">{LEVEL_HELP[l]}</span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>

          {person && noEmail && (
            <p className="text-[13px] text-[#B04A3A]">This person has no email in Subsplash, so they can&apos;t sign in.</p>
          )}
          {isMe && <p className="text-[13px] text-[#B04A3A]">You can&apos;t change your own access.</p>}
          {person && current && !isMe && (
            <p className="text-[13px] text-[#5B7185]">Currently {ACCESS_LEVEL_LABELS[current]}.</p>
          )}
          {error && <p className="text-[13px] text-[#B04A3A]">{error}</p>}

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-[10px] px-4 py-2 text-[13.5px] font-semibold text-[#5B7185] hover:bg-[#F3F6F9]"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={save}
              disabled={!person || noEmail || isMe || saving || current === level}
              className="rounded-[10px] bg-brand-navy px-4 py-2 text-[13.5px] font-semibold text-white disabled:opacity-50"
            >
              {saving ? "Saving…" : "Save"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
