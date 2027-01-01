"use client";

import { useState } from "react";
import useSWR from "swr";
import { Download, Mail, Users, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { ContactActions, ContactText } from "@/components/ContactLinks";
import { AdminActions } from "@/components/AdminActions";
import { ComposeEmailDialog } from "@/components/ComposeEmailDialog";
import { EmptyState } from "@/components/EmptyState";
import { SearchBar } from "@/components/SearchBar";
import { downloadCsv, toCsv } from "@/lib/csv";
import type { AdultDirectoryResponse } from "@/types/directory";
import type { Campus } from "@/types/profile";

const CAMPUS_OPTIONS: Campus[] = ["Arlington", "Leesburg"];

const EXPORT_COLUMNS = [
  { key: "first_name", label: "First Name" },
  { key: "last_name", label: "Last Name" },
  { key: "email", label: "Email" },
  { key: "phone", label: "Phone" },
  { key: "campus", label: "Campus" },
];

const secondaryButton =
  "flex items-center gap-2 whitespace-nowrap rounded-[10px] border border-[#CBD2D9] bg-white px-4 py-2 text-[13.5px] font-semibold text-[#5B7185] transition-colors hover:border-brand-navy/30 disabled:cursor-not-allowed disabled:opacity-40";

async function fetcher(url: string): Promise<AdultDirectoryResponse> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to load the directory: ${res.status}`);
  return res.json();
}

export function AdultDirectoryClient({
  user,
  fromAddress,
  canEmail,
  canExport,
  isAdmin,
}: {
  user: { name: string; email: string };
  fromAddress: string;
  canEmail: boolean;
  canExport: boolean;
  isAdmin: boolean;
}) {
  const [search, setSearch] = useState("");
  const [campus, setCampus] = useState<Campus[]>([]);
  const [page, setPage] = useState(1);
  const [emailing, setEmailing] = useState(false);
  const [exporting, setExporting] = useState(false);

  const filters = new URLSearchParams();
  if (search.trim()) filters.set("search", search.trim());
  campus.forEach((c) => filters.append("campus", c));
  const query = filters.toString();
  // Email and export both need a filter, so one click can't take everyone.
  const filtered = query.length > 0;

  const { data, error, isLoading } = useSWR(`/api/directory?${query}&page=${page}`, fetcher, {
    keepPreviousData: true,
  });
  const members = data?.members ?? [];
  const pages = data ? Math.max(Math.ceil(data.total / data.pageSize), 1) : 1;

  async function fetchFilteredProfileIds(): Promise<string[]> {
    return (await fetcher(`/api/directory?${query}&pageSize=20000`)).members.map((m) => m.id);
  }

  async function handleExport() {
    setExporting(true);
    try {
      const all = await fetcher(`/api/directory?${query}&pageSize=20000`);
      const rows = all.members.map((m) => ({
        first_name: m.first_name,
        last_name: m.last_name,
        email: m.email,
        phone: m.phone_number ?? "",
        campus: m.campuses.join(", "),
      }));
      downloadCsv(`members-${new Date().toISOString().slice(0, 10)}.csv`, toCsv(rows, EXPORT_COLUMNS));
    } catch {
      toast.error("Couldn't export. Please try again.");
    } finally {
      setExporting(false);
    }
  }

  return (
    <div>
      <div className="mb-7 flex flex-wrap items-start justify-between gap-6">
        <div>
          <h1 className="font-heading text-3xl font-semibold text-brand-navy">Member Directory</h1>
          <p className="mt-1 text-[14.5px] text-[#5B7185]">
            {data ? `${data.total} adult${data.total === 1 ? "" : "s"}` : "Loading…"}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {isAdmin && (
            <AdminActions
              getProfileIds={fetchFilteredProfileIds}
              disabledReason={filtered ? undefined : "Search or pick a campus first"}
              showEmail={false}
            />
          )}
          {canExport && (
            <button
              type="button"
              onClick={handleExport}
              disabled={!filtered || exporting || !data?.total}
              title={filtered ? undefined : "Search or pick a campus to export"}
              className={secondaryButton}
            >
              <Download className="h-3.5 w-3.5" />
              Export CSV
            </button>
          )}
          {canEmail && (
            <button
              type="button"
              onClick={() => setEmailing(true)}
              disabled={!filtered || !data?.total}
              title={filtered ? undefined : "Search or pick a campus to email"}
              className={secondaryButton}
            >
              <Mail className="h-3.5 w-3.5" />
              Email
            </button>
          )}
        </div>
      </div>

      <div className="mb-6 flex flex-wrap items-center gap-5">
        <SearchBar
          defaultValue={search}
          onDebouncedChange={(value) => {
            setSearch(value);
            setPage(1);
          }}
          placeholder="Search by name, email, or phone"
        />
        {CAMPUS_OPTIONS.map((c) => (
          <label key={c} className="flex cursor-pointer items-center gap-2 text-[13.5px] text-brand-navy">
            <input
              type="checkbox"
              checked={campus.includes(c)}
              onChange={() => {
                setCampus(campus.includes(c) ? campus.filter((x) => x !== c) : [...campus, c]);
                setPage(1);
              }}
              className="h-4 w-4 rounded border-[#CBD2D9] text-brand-navy focus:ring-brand-sky"
            />
            {c}
          </label>
        ))}
      </div>

      {error ? (
        <EmptyState message="Couldn't load the directory. Please try again." />
      ) : isLoading && !data ? (
        <EmptyState message="Loading…" />
      ) : members.length === 0 ? (
        <EmptyState icon={<Users className="h-6 w-6" />} message="No one matches." />
      ) : (
        <div className="overflow-x-auto rounded-[14px] border border-[#CBD2D9] bg-white shadow-[0_1px_3px_rgba(26,58,92,0.05)]">
          <table className="w-full min-w-[620px] text-left text-[13.5px]">
            <thead>
              <tr className="border-b border-[#E4E8EC] text-[11px] font-semibold uppercase tracking-[0.06em] text-[#8A94A0]">
                <th className="px-4 py-3">Name</th>
                <th className="px-4 py-3">Campus</th>
                <th className="px-4 py-3">Email</th>
                <th className="px-4 py-3">Phone</th>
              </tr>
            </thead>
            <tbody>
              {members.map((m) => (
                <tr key={m.id} className="border-b border-[#F0F2F5] last:border-0">
                  <td className="px-4 py-3 font-semibold text-brand-navy">
                    <span className="flex items-center justify-between gap-2">
                      {m.first_name} {m.last_name}
                      <a
                        href={`/api/profiles/${m.id}/vcard`}
                        download
                        aria-label={`Add ${m.first_name} ${m.last_name} to contacts`}
                        title="Add to Contacts"
                        className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-[#CBD2D9] hover:bg-[#EEF2F6]"
                      >
                        <UserPlus className="h-3.5 w-3.5" aria-hidden />
                      </a>
                    </span>
                  </td>
                  <td className="px-4 py-3 text-[#5B7185]">{m.campuses.join(", ") || "—"}</td>
                  <td className="px-4 py-3 text-[#5B7185]">
                    {m.email ? (
                      <span className="flex items-center justify-between gap-2">
                        <ContactText kind="email" text={m.email} />
                        <ContactActions kind="email" text={m.email} name={m.first_name} />
                      </span>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-[#5B7185]">
                    {m.phone_number ? (
                      <span className="flex items-center justify-between gap-2">
                        <ContactText kind="phone" text={m.phone_number} />
                        <ContactActions kind="phone" text={m.phone_number} name={m.first_name} />
                      </span>
                    ) : (
                      "—"
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {pages > 1 && (
        <div className="mt-5 flex items-center justify-end gap-3 text-[13px] text-[#5B7185]">
          <button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)} className={secondaryButton}>
            Previous
          </button>
          Page {page} of {pages}
          <button type="button" disabled={page >= pages} onClick={() => setPage(page + 1)} className={secondaryButton}>
            Next
          </button>
        </div>
      )}

      {emailing && (
        <ComposeEmailDialog
          title="Email Members"
          description="Sends to the adults matching your search and campus filters."
          endpoint="/api/directory/email"
          countQuery={query}
          payload={{ search: search.trim() || undefined, campus }}
          user={user}
          fromAddress={fromAddress}
          onClose={() => setEmailing(false)}
        />
      )}
    </div>
  );
}
