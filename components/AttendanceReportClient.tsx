"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import useSWR, { mutate as globalMutate } from "swr";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowUpDown,
  BarChart3,
  ChevronDown,
  ChevronUp,
  Download,
  ExternalLink,
  Mail,
  Upload,
  UserX,
} from "lucide-react";
import { EmptyState } from "@/components/EmptyState";
import { EmailAbsenteesDialog } from "@/components/EmailAbsenteesDialog";
import { toast } from "sonner";
import { EmailWeeklyReportButton } from "@/components/EmailWeeklyReportButton";
import { FilterPill } from "@/components/FilterPill";
import { AddFilterMenu } from "@/components/AddFilterMenu";
import { SuggestedFilters } from "@/components/SuggestedFilters";
import { avatarTintForId, initialsOf } from "@/lib/avatar";
import { formatDate } from "@/lib/utils";
import { timeLabelInTz } from "@/lib/eventTime";
import { eventAutoSessionType } from "@/lib/sessionMapping";
import { campusGroupFor, type SeriesOccurrence } from "@/lib/events";
import { isSundaySchoolSeriesId } from "@/lib/reportAccess";
import { SUNDAY_SCHOOL_PRESETS_BY_CAMPUS, type ReportPreset } from "@/lib/sundaySchoolGroups";
import { GRADE_LEVELS } from "@/lib/grades";
import {
  OCCURRENCE_REPORT_COLUMNS,
  checkInToExportRow,
  downloadCsv,
  seriesFrequencyColumns,
  seriesFrequencyToExportRow,
  toCsv,
} from "@/lib/csv";
import type { AppEvent } from "@/types/event";
import type { AttendanceSummary, CheckInRecord } from "@/types/attendance";
import type { SeriesFrequencyResult } from "@/lib/attendance";
import type { AttendanceImportRun } from "@/lib/attendanceImport";
import type { Campus, MemberStatus, Profile } from "@/types/profile";

async function fetcher(url: string) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Request failed: ${res.status}`);
  return res.json();
}

// --- Report filters (Campus/Status/Grade) shared by all three tabs ---
// Same FilterPill/AddFilterMenu "dynamic filter" pattern as the People/
// Children pages (PeoplePageClient), but kept as per-tab local state rather
// than URL params — each tab already manages its own local state (date,
// month/year range, lastN, etc.), not a shared URL-driven view.

const STATUS_OPTIONS: MemberStatus[] = [
  "Member",
  "Regular Attendee",
  "Visitor",
  "Newcomer",
  "Former Attender",
];

const CAMPUS_OPTIONS: Campus[] = ["Arlington", "Leesburg"];

type ReportFilterKey = "campus" | "status" | "grade" | "age";
const ALL_REPORT_FILTER_KEYS: ReportFilterKey[] = ["campus", "status", "grade", "age"];
const REPORT_FILTER_LABELS: Record<ReportFilterKey, string> = {
  campus: "Campus",
  status: "Status",
  grade: "Grade",
  age: "Age",
};

// Same bound as ChildrenPageClient's Age filter — wide enough to cover
// Pre-K through a graduated senior without being meaningless.
const MIN_AGE = 0;
const MAX_AGE = 25;

interface ReportFilters {
  campus: Campus[];
  status: MemberStatus[];
  gradeFrom?: number;
  gradeTo?: number;
  ageFrom?: number;
  ageTo?: number;
}

const EMPTY_REPORT_FILTERS: ReportFilters = { campus: [], status: [] };

function reportFiltersToParams(filters: ReportFilters): URLSearchParams {
  const params = new URLSearchParams();
  filters.campus.forEach((c) => params.append("campus", c));
  filters.status.forEach((s) => params.append("status", s));
  if (filters.gradeFrom !== undefined) params.set("gradeFrom", String(filters.gradeFrom));
  if (filters.gradeTo !== undefined) params.set("gradeTo", String(filters.gradeTo));
  if (filters.ageFrom !== undefined) params.set("ageFrom", String(filters.ageFrom));
  if (filters.ageTo !== undefined) params.set("ageTo", String(filters.ageTo));
  return params;
}

function summarizeCampus(campus: Campus[]): string {
  if (campus.length === 0) return "Campus";
  return `Campus: ${campus.join(", ")}`;
}

function summarizeStatus(status: MemberStatus[]): string {
  if (status.length === 0) return "Status";
  if (status.length > 2) return `Status: ${status.length} selected`;
  return `Status: ${status.join(", ")}`;
}

function summarizeGrade(gradeFrom?: number, gradeTo?: number): string {
  if (gradeFrom === undefined && gradeTo === undefined) return "Grade";
  const from = GRADE_LEVELS.find((g) => g.value === gradeFrom)?.label;
  const to = GRADE_LEVELS.find((g) => g.value === gradeTo)?.label;
  if (from && to) return `Grade: ${from} – ${to}`;
  if (from) return `Grade: ${from}+`;
  if (to) return `Grade: up to ${to}`;
  return "Grade";
}

function summarizeAge(ageFrom?: number, ageTo?: number): string {
  if (ageFrom === undefined && ageTo === undefined) return "Age";
  if (ageFrom !== undefined && ageTo !== undefined) return `Age: ${ageFrom} – ${ageTo}`;
  if (ageFrom !== undefined) return `Age: ${ageFrom}+`;
  return `Age: up to ${ageTo}`;
}

// Renders the active filter pills + "+ Filter" menu for one tab. The
// filter *values* are lifted to the caller (each tab needs them in its SWR
// query key); this component only owns the "which pill is open / manually
// added but still empty" UI state, same split PeoplePageClient uses.
function ReportFilterBar({
  filters,
  onChange,
}: {
  filters: ReportFilters;
  onChange: (next: ReportFilters) => void;
}) {
  const [manuallyAdded, setManuallyAdded] = useState<Set<ReportFilterKey>>(new Set());
  const [openFilter, setOpenFilter] = useState<ReportFilterKey | null>(null);

  const activeFilters = new Set<ReportFilterKey>(manuallyAdded);
  if (filters.campus.length > 0) activeFilters.add("campus");
  if (filters.status.length > 0) activeFilters.add("status");
  if (filters.gradeFrom !== undefined || filters.gradeTo !== undefined) activeFilters.add("grade");
  if (filters.ageFrom !== undefined || filters.ageTo !== undefined) activeFilters.add("age");

  function toggleListValue(key: "campus" | "status", value: string) {
    const current = filters[key] as string[];
    const next = current.includes(value) ? current.filter((v) => v !== value) : [...current, value];
    onChange({ ...filters, [key]: next });
  }

  function handleAddFilter(key: ReportFilterKey) {
    setManuallyAdded((prev) => new Set(prev).add(key));
    setOpenFilter(key);
  }

  function handleRemoveFilter(key: ReportFilterKey) {
    setManuallyAdded((prev) => {
      const next = new Set(prev);
      next.delete(key);
      return next;
    });
    if (openFilter === key) setOpenFilter(null);
    if (key === "campus") onChange({ ...filters, campus: [] });
    else if (key === "status") onChange({ ...filters, status: [] });
    else if (key === "grade") onChange({ ...filters, gradeFrom: undefined, gradeTo: undefined });
    else onChange({ ...filters, ageFrom: undefined, ageTo: undefined });
  }

  return (
    <>
      {activeFilters.has("campus") && (
        <FilterPill
          label={summarizeCampus(filters.campus)}
          active={filters.campus.length > 0}
          open={openFilter === "campus"}
          onOpenChange={(open) => setOpenFilter(open ? "campus" : null)}
          onRemove={() => handleRemoveFilter("campus")}
        >
          <div className="flex flex-col gap-1.5">
            {CAMPUS_OPTIONS.map((option) => (
              <label key={option} className="flex cursor-pointer items-center gap-2 text-[13.5px] text-brand-navy">
                <input
                  type="checkbox"
                  checked={filters.campus.includes(option)}
                  onChange={() => toggleListValue("campus", option)}
                  className="h-4 w-4 rounded border-[#CBD2D9] text-brand-navy focus:ring-brand-sky"
                />
                {option}
              </label>
            ))}
          </div>
        </FilterPill>
      )}

      {activeFilters.has("status") && (
        <FilterPill
          label={summarizeStatus(filters.status)}
          active={filters.status.length > 0}
          open={openFilter === "status"}
          onOpenChange={(open) => setOpenFilter(open ? "status" : null)}
          onRemove={() => handleRemoveFilter("status")}
        >
          <div className="flex flex-col gap-1.5">
            {STATUS_OPTIONS.map((option) => (
              <label key={option} className="flex cursor-pointer items-center gap-2 text-[13.5px] text-brand-navy">
                <input
                  type="checkbox"
                  checked={filters.status.includes(option)}
                  onChange={() => toggleListValue("status", option)}
                  className="h-4 w-4 rounded border-[#CBD2D9] text-brand-navy focus:ring-brand-sky"
                />
                {option}
              </label>
            ))}
          </div>
        </FilterPill>
      )}

      {activeFilters.has("grade") && (
        <FilterPill
          label={summarizeGrade(filters.gradeFrom, filters.gradeTo)}
          active={filters.gradeFrom !== undefined || filters.gradeTo !== undefined}
          open={openFilter === "grade"}
          onOpenChange={(open) => setOpenFilter(open ? "grade" : null)}
          onRemove={() => handleRemoveFilter("grade")}
        >
          <div className="flex flex-col gap-3">
            <div>
              <label className="mb-1 block text-[12px] font-semibold uppercase tracking-[0.04em] text-[#8A94A0]">
                Min
              </label>
              <select
                value={filters.gradeFrom ?? ""}
                onChange={(e) =>
                  onChange({ ...filters, gradeFrom: e.target.value ? Number(e.target.value) : undefined })
                }
                className="w-full cursor-pointer rounded-lg border border-[#CBD2D9] bg-white px-2.5 py-1.5 text-[13.5px] text-brand-navy outline-none"
              >
                <option value="">None</option>
                {GRADE_LEVELS.map((grade) => (
                  <option key={grade.value} value={grade.value}>
                    {grade.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[12px] font-semibold uppercase tracking-[0.04em] text-[#8A94A0]">
                Max
              </label>
              <select
                value={filters.gradeTo ?? ""}
                onChange={(e) =>
                  onChange({ ...filters, gradeTo: e.target.value ? Number(e.target.value) : undefined })
                }
                className="w-full cursor-pointer rounded-lg border border-[#CBD2D9] bg-white px-2.5 py-1.5 text-[13.5px] text-brand-navy outline-none"
              >
                <option value="">None</option>
                {GRADE_LEVELS.map((grade) => (
                  <option key={grade.value} value={grade.value}>
                    {grade.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </FilterPill>
      )}

      {activeFilters.has("age") && (
        <FilterPill
          label={summarizeAge(filters.ageFrom, filters.ageTo)}
          active={filters.ageFrom !== undefined || filters.ageTo !== undefined}
          open={openFilter === "age"}
          onOpenChange={(open) => setOpenFilter(open ? "age" : null)}
          onRemove={() => handleRemoveFilter("age")}
        >
          <div className="flex flex-col gap-3">
            <div>
              <label className="mb-1 block text-[12px] font-semibold uppercase tracking-[0.04em] text-[#8A94A0]">
                Min
              </label>
              <input
                type="number"
                min={MIN_AGE}
                max={MAX_AGE}
                value={filters.ageFrom ?? ""}
                onChange={(e) =>
                  onChange({ ...filters, ageFrom: e.target.value ? Number(e.target.value) : undefined })
                }
                className="w-full rounded-lg border border-[#CBD2D9] bg-white px-2.5 py-1.5 text-[13.5px] text-brand-navy outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-[12px] font-semibold uppercase tracking-[0.04em] text-[#8A94A0]">
                Max
              </label>
              <input
                type="number"
                min={MIN_AGE}
                max={MAX_AGE}
                value={filters.ageTo ?? ""}
                onChange={(e) =>
                  onChange({ ...filters, ageTo: e.target.value ? Number(e.target.value) : undefined })
                }
                className="w-full rounded-lg border border-[#CBD2D9] bg-white px-2.5 py-1.5 text-[13.5px] text-brand-navy outline-none"
              />
            </div>
          </div>
        </FilterPill>
      )}

      <AddFilterMenu
        options={ALL_REPORT_FILTER_KEYS.filter((key) => !activeFilters.has(key)).map((key) => ({
          key,
          label: REPORT_FILTER_LABELS[key],
        }))}
        onSelect={(key) => handleAddFilter(key as ReportFilterKey)}
      />

      {activeFilters.size > 0 && (
        <button
          type="button"
          onClick={() => {
            setManuallyAdded(new Set());
            setOpenFilter(null);
            onChange(EMPTY_REPORT_FILTERS);
          }}
          className="whitespace-nowrap text-[13px] font-semibold text-[#5B7185] underline-offset-2 hover:underline"
        >
          Clear all
        </button>
      )}
    </>
  );
}

// --- Suggested Filters (Sunday School reports only) ---
// Mirrors the age/grade bands in ChildrenPageClient.tsx's own
// SUGGESTED_FILTERS, minus the Campus dimension — a Sunday School report is
// already scoped to one campus via its event.title (e.g.
// "Sunday School [Arlington]"), so campus doesn't need to be part of the
// preset here. Keep these bands in sync with ChildrenPageClient.tsx if the
// ministry's groupings change.
// A preset fully sets Grade or Age to its exact values, clearing the other
// dimension — same "jump to this ministry group" behavior as the Children
// page's applyPreset, so picking an age-based preset after a grade-based
// one doesn't leave a stale grade filter still narrowing the results.
// Campus/Status are left alone so a preset can still be combined with them.
function applySundaySchoolPreset(filters: ReportFilters, preset: ReportPreset): ReportFilters {
  return {
    ...filters,
    gradeFrom: preset.gradeFrom,
    gradeTo: preset.gradeTo,
    ageFrom: preset.ageFrom,
    ageTo: preset.ageTo,
  };
}

// Renders the Suggested Filters panel only for a Sunday School series at a
// campus we have bands for — silent (renders nothing) for Liturgy or any
// other series, since those age/grade groupings don't apply there.
function SundaySchoolSuggestedFilters({
  event,
  onApply,
}: {
  event: AppEvent;
  onApply: (preset: ReportPreset) => void;
}) {
  if (!/sunday school/i.test(event.title)) return null;
  const campus = campusGroupFor(event.title);
  if (campus !== "Arlington" && campus !== "Leesburg") return null;
  return (
    <div className="mb-4">
      <SuggestedFilters filters={SUNDAY_SCHOOL_PRESETS_BY_CAMPUS[campus]} onSelect={onApply} />
    </div>
  );
}

type Tab = "occurrence" | "series" | "absentees";

// ADR-0015 (Phase 4): staff/admin attendance reporting for a series — three
// tabs. Occurrence: one date's full attendee list (via
// /api/attendance/report?seriesId&occurrenceDate, which reads check-ins
// directly rather than requiring a resolvable Subsplash event, so a
// backfill-only date still works). Series: a frequency table over a month
// or year range. Absentees: roster minus attended over the last N
// occurrences — the only view that can surface someone who has *never*
// attended, since a GROUP BY over check-ins can't.
export function AttendanceReportClient({
  event,
  occurrences,
  canceledDates,
  user,
  fromAddress,
  isAdmin,
  canEmail,
}: {
  event: AppEvent;
  occurrences: SeriesOccurrence[];
  canceledDates: string[];
  user: { name: string; email: string };
  fromAddress: string;
  isAdmin: boolean;
  canEmail: boolean;
}) {
  const [tab, setTab] = useState<Tab>("occurrence");
  const [canceled, setCanceled] = useState(() => new Set(canceledDates));

  return (
    <div className="mx-auto max-w-4xl">
      <Link
        href="/reports"
        className="mb-4 inline-flex items-center gap-1.5 text-[13px] font-semibold text-[#5B7185] hover:text-brand-navy"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        All reports
      </Link>

      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-heading text-2xl font-semibold text-brand-navy">{event.title}</h1>
          <p className="mt-1 text-[13.5px] text-[#5B7185]">Attendance report</p>
        </div>
        {isSundaySchoolSeriesId(event.series_id) && <EmailWeeklyReportButton seriesId={event.series_id} />}
      </div>

      <div className="mb-5 flex w-fit items-center rounded-full border border-[#CBD2D9] bg-white p-0.5">
        <TabButton active={tab === "occurrence"} onClick={() => setTab("occurrence")}>
          Occurrence
        </TabButton>
        <TabButton active={tab === "series"} onClick={() => setTab("series")}>
          Series
        </TabButton>
        <TabButton active={tab === "absentees"} onClick={() => setTab("absentees")}>
          Absentees
        </TabButton>
      </div>

      {tab === "occurrence" && <OccurrenceTab
          event={event}
          occurrences={occurrences}
          canceled={canceled}
          onCanceledChange={setCanceled}
          isAdmin={isAdmin}
        />}
      {tab === "series" && <SeriesTab event={event} />}
      {tab === "absentees" && (
        <AbsenteesTab event={event} user={user} fromAddress={fromAddress} canEmail={canEmail} />
      )}
    </div>
  );
}

function TabButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-full px-3.5 py-2 text-[13.5px] font-semibold transition-colors ${
        active ? "bg-brand-navy text-brand-cream" : "text-[#5B7185]"
      }`}
    >
      {children}
    </button>
  );
}

function Loading() {
  return <div className="py-[60px] text-center text-[14.5px] text-[#8A94A0]">Loading…</div>;
}

function Stat({ label, value, accent = false }: { label: string; value: number; accent?: boolean }) {
  return (
    <div className={`rounded-[12px] border px-4 py-2 ${accent ? "border-[#3F6B45]/30 bg-[#E6EEE1]" : "border-[#CBD2D9] bg-white"}`}>
      <div className={`text-[20px] font-semibold ${accent ? "text-[#3F6B45]" : "text-brand-navy"}`}>{value}</div>
      <div className="text-[11.5px] uppercase tracking-[0.04em] text-[#8A94A0]">{label}</div>
    </div>
  );
}

function ExportButton({ onClick, disabled }: { onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="flex items-center gap-1.5 rounded-[10px] border border-[#CBD2D9] bg-white px-3.5 py-2 text-[13px] font-semibold text-[#5B7185] transition-colors hover:border-brand-navy/30 disabled:cursor-not-allowed disabled:opacity-50"
    >
      <Download className="h-3.5 w-3.5" />
      Export CSV
    </button>
  );
}

interface UploadOccurrenceResult {
  occurrenceDate: string;
  matched: number;
  unmatched: number;
  unmatchedNames: string[];
  error: string | null;
}

interface UploadResponse {
  results: UploadOccurrenceResult[];
  skipped: { rowNumber: number; reason: string }[];
}

// Lets an admin import a Subsplash Check-In export straight from the report
// page (ADR-0021), as an alternative to running scripts/sync-subsplash-
// attendance.ts from the command line. Posts to the same idempotent import
// path the CLI script uses, so re-uploading the same export is safe.
function UploadCsvButton({
  seriesId,
  timezone,
  onResult,
}: {
  seriesId: string;
  timezone: string;
  onResult: (result: { kind: "success" | "error"; message: string }) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);

  async function handleFile(file: File) {
    setUploading(true);
    try {
      const form = new FormData();
      form.append("file", file);
      form.append("seriesId", seriesId);
      form.append("timezone", timezone);
      const res = await fetch("/api/attendance/import/upload", { method: "POST", body: form });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data) {
        onResult({ kind: "error", message: data?.error ?? `Upload failed (${res.status})` });
        return;
      }
      const { results, skipped } = data as UploadResponse;
      const errors = results.filter((r) => r.error);
      const skippedNote = skipped.length > 0 ? ` ${skipped.length} row(s) skipped (couldn't parse).` : "";
      if (results.length === 0) {
        onResult({ kind: "error", message: `No attendance rows found in that file.${skippedNote}` });
        return;
      }
      if (errors.length > 0) {
        onResult({ kind: "error", message: errors.map((e) => e.error).join(" ") });
        return;
      }
      const matched = results.reduce((sum, r) => sum + r.matched, 0);
      const unmatched = results.reduce((sum, r) => sum + r.unmatched, 0);
      onResult({
        kind: "success",
        message:
          `Imported ${results.length} occurrence${results.length === 1 ? "" : "s"}: ` +
          `${matched} matched, ${unmatched} unmatched.${skippedNote}`,
      });
      await globalMutate(`/api/attendance/imports?seriesId=${encodeURIComponent(seriesId)}`);
    } catch (err) {
      onResult({ kind: "error", message: err instanceof Error ? err.message : "Upload failed" });
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        disabled={uploading}
        className="flex items-center gap-1.5 rounded-[10px] border border-[#CBD2D9] bg-white px-3.5 py-2 text-[13px] font-semibold text-[#5B7185] transition-colors hover:border-brand-navy/30 disabled:cursor-not-allowed disabled:opacity-50"
      >
        <Upload className="h-3.5 w-3.5" />
        {uploading ? "Uploading…" : "Upload CSV"}
      </button>
      <input
        ref={inputRef}
        type="file"
        accept=".csv,text/csv"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) handleFile(file);
        }}
      />
    </>
  );
}

function NameAvatar({ displayName }: { displayName: string }) {
  const [first, ...rest] = displayName.trim().split(/\s+/);
  const last = rest.join(" ");
  const tint = avatarTintForId(displayName);
  return (
    <div
      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[12.5px] font-semibold"
      style={{ backgroundColor: tint.bg, color: tint.text }}
    >
      {initialsOf(first ?? "", last)}
    </div>
  );
}

// --- Occurrence tab ---

// The dashboard's shareable per-series Check-In report — confirmed against
// the real dashboard while investigating automation (ADR-0021's "Full
// automation was investigated and abandoned" section). {seriesId} is exactly
// the Subsplash repeating-event id already on hand as event.series_id, so
// this always deep-links straight to the right series, not just the
// dashboard's home page.
function subsplashCheckInReportUrl(seriesId: string): string {
  return `https://dashboard.subsplash.com/-d/#/library/repeating-events/${encodeURIComponent(seriesId)}/check-in-report`;
}

// Collapsible container shared by ExportAndUploadSteps and
// ImportStatusBanner — same header-button + chevron pattern as
// SuggestedFilters, so both panels read consistently with it. The header
// (title + optional badge) stays visible when collapsed, since that's
// usually enough on its own; only the detail body hides.
function CollapsiblePanel({
  title,
  badge,
  defaultOpen = false,
  children,
}: {
  title: string;
  badge?: React.ReactNode;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="mb-4 rounded-[12px] border border-[#CBD2D9] bg-[#F5F7F9] text-[12.5px] text-[#5B7185]">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-2 px-3.5 py-3 text-left"
      >
        <span className="flex items-center gap-2 text-[12px] font-semibold uppercase tracking-[0.04em] text-[#8A94A0]">
          {title}
          {badge}
        </span>
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-[#8A94A0] transition-transform ${open ? "rotate-180" : ""}`}
        />
      </button>
      {open && <div className="border-t border-[#E4E8EC] px-3.5 py-3">{children}</div>}
    </div>
  );
}

// Walks an admin through the manual half of ADR-0021: Subsplash has no API
// for per-person check-in data, so getting a CSV out of it is an
// authenticated dashboard click-through, not something this app can fetch on
// its own. Kept right next to the Upload CSV button it feeds. Collapsed by
// default — it's reference material for an occasional task, not something
// that needs to take up space on every visit.
function ExportAndUploadSteps({ seriesId }: { seriesId: string }) {
  return (
    <CollapsiblePanel title="Import attendance from Subsplash">
      <ol className="list-decimal space-y-1 pl-4">
        <li>
          <a
            href={subsplashCheckInReportUrl(seriesId)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-semibold text-brand-navy underline underline-offset-2"
          >
            Click here to open this series in Subsplash
            <ExternalLink className="h-3 w-3" />
          </a>
        </li>
        <li>Pick the Sunday (occurrence) you want to import.</li>
        <li>
          Click <strong className="text-brand-navy">Total Attendance</strong>, then{" "}
          <strong className="text-brand-navy">Export</strong> to download the CSV.
        </li>
        <li>
          Come back here, click <strong className="text-brand-navy">Upload CSV</strong> above, and choose the file
          you just downloaded.
        </li>
      </ol>
    </CollapsiblePanel>
  );
}

// Surfaces the series' most recent Subsplash attendance-import run (ADR-0021)
// — when it ran, and, critically, any attendees the import couldn't match to
// a directory profile. An unmatched attendee is still counted in the
// occurrence totals (as a guest row), but without this banner they'd quietly
// show up on the Absentees tab as though they'd missed the service, with no
// visible reason why. Silent for a series with no import history yet (e.g.
// entirely backfilled) — nothing to report. Collapsed by default (even when
// there's a warning) — the header's title and warning badge are enough to
// notice something's worth a look; expanding is a click away.
function ImportStatusBanner({ seriesId }: { seriesId: string }) {
  const { data } = useSWR<{ run: AttendanceImportRun | null }>(
    `/api/attendance/imports?seriesId=${encodeURIComponent(seriesId)}`,
    fetcher
  );
  const run = data?.run;
  if (!run) return null;

  const hasWarning = run.rowsUnmatched > 0 || !!run.error;

  return (
    <CollapsiblePanel
      title={`Last imported from Subsplash: ${formatDate(run.occurrenceDate)}`}
      badge={hasWarning ? <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[#8A5A2B]" /> : undefined}
    >
      <div className="flex flex-col gap-1.5">
        <div>Occurrence: {formatDate(run.occurrenceDate)}, imported on {new Date(run.ranAt).toLocaleString()}</div>
        {run.rowsUnmatched > 0 && (
          <div className="flex items-start gap-1.5 text-[#8A5A2B]">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>
              {run.rowsUnmatched} attendee{run.rowsUnmatched === 1 ? "" : "s"} couldn&apos;t be matched to a
              directory profile — counted in totals, but will show up as absent unless fixed:{" "}
              {run.unmatchedNames.join(", ")}
            </span>
          </div>
        )}
        {run.error && <div className="text-[#B3453C]">Last import error: {run.error}</div>}
      </div>
    </CollapsiblePanel>
  );
}

function OccurrenceTab({
  event,
  occurrences,
  canceled,
  onCanceledChange,
  isAdmin,
}: {
  event: AppEvent;
  occurrences: SeriesOccurrence[];
  canceled: Set<string>;
  onCanceledChange: (next: Set<string>) => void;
  isAdmin: boolean;
}) {
  const [occurrenceDate, setOccurrenceDate] = useState(
    occurrences.find((o) => o.occurrence_date === event.occurrence_date)?.occurrence_date ??
      occurrences[0]?.occurrence_date ??
      event.occurrence_date
  );
  const [filters, setFilters] = useState<ReportFilters>(EMPTY_REPORT_FILTERS);
  const filterQuery = reportFiltersToParams(filters).toString();
  const [uploadStatus, setUploadStatus] = useState<{ kind: "success" | "error"; message: string } | null>(null);

  const { data, isLoading, mutate } = useSWR<{ records: CheckInRecord[]; summary: AttendanceSummary }>(
    `/api/attendance/report?seriesId=${encodeURIComponent(event.series_id)}&occurrenceDate=${occurrenceDate}${
      filterQuery ? `&${filterQuery}` : ""
    }`,
    fetcher
  );
  const records = data?.records ?? [];
  const summary = data?.summary;
  const attendees = records.filter((r) => !r.isGuest);
  const guests = records.filter((r) => r.isGuest);
  const isCanceled = canceled.has(occurrenceDate);
  const [saving, setSaving] = useState(false);

  async function toggleCanceled() {
    setSaving(true);
    try {
      const res = await fetch("/api/attendance/canceled", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ seriesId: event.series_id, occurrenceDate, canceled: !isCanceled }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? "Could not save.");
      const next = new Set(canceled);
      if (isCanceled) next.delete(occurrenceDate);
      else next.add(occurrenceDate);
      onCanceledChange(next);
      toast.success(isCanceled ? "Restored" : "Marked as canceled");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save.");
    } finally {
      setSaving(false);
    }
  }

  function handleExport() {
    const rows = records.map((r) => checkInToExportRow(r, event.timezone));
    downloadCsv(`attendance-${occurrenceDate}.csv`, toCsv(rows, OCCURRENCE_REPORT_COLUMNS));
  }

  return (
    <div>
      <SundaySchoolSuggestedFilters
        event={event}
        onApply={(preset) => setFilters((f) => applySundaySchoolPreset(f, preset))}
      />

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <select
          value={occurrenceDate}
          onChange={(e) => setOccurrenceDate(e.target.value)}
          className="cursor-pointer rounded-[10px] border border-[#CBD2D9] bg-white px-3 py-2 text-[13.5px] text-brand-navy outline-none"
        >
          {occurrences.map((o) => (
            <option key={o.occurrence_date} value={o.occurrence_date}>
              {formatDate(o.occurrence_date)}
              {!o.hasEvent ? " (backfilled)" : ""}
              {canceled.has(o.occurrence_date) ? " (canceled)" : ""}
            </option>
          ))}
        </select>
        <ReportFilterBar filters={filters} onChange={setFilters} />
        <ExportButton onClick={handleExport} disabled={records.length === 0} />
        {isAdmin && (isCanceled || (data && records.length === 0)) && (
          <button
            type="button"
            onClick={toggleCanceled}
            disabled={saving}
            className="rounded-[10px] border border-[#CBD2D9] bg-white px-3 py-2 text-[13.5px] font-semibold text-brand-navy hover:border-brand-navy/30 disabled:opacity-50"
          >
            {isCanceled ? "Undo cancellation" : "Mark as canceled"}
          </button>
        )}
        {isAdmin && !isCanceled && (
          <UploadCsvButton
            seriesId={event.series_id}
            timezone={event.timezone}
            onResult={(result) => {
              setUploadStatus(result);
              if (result.kind === "success") mutate();
            }}
          />
        )}
      </div>

      {isAdmin && <ExportAndUploadSteps seriesId={event.series_id} />}

      {isAdmin && uploadStatus && (
        <div
          className={`mb-4 rounded-[12px] border px-3.5 py-2.5 text-[12.5px] ${
            uploadStatus.kind === "error"
              ? "border-[#E9C9C2] bg-[#F6EDEA] text-[#B04A3A]"
              : "border-[#CFE0CF] bg-[#EEF6EE] text-[#3F6B45]"
          }`}
        >
          {uploadStatus.message}
        </div>
      )}

      <ImportStatusBanner seriesId={event.series_id} />

      {summary && !isCanceled && (
        <div className="mb-5 flex flex-wrap gap-2">
          <Stat label="Checked in" value={summary.total} accent />
          <Stat label="Children" value={summary.children} />
          <Stat label="Adults" value={summary.adults} />
          {summary.guests > 0 && <Stat label="Guests" value={summary.guests} />}
        </div>
      )}

      {isLoading ? (
        <Loading />
      ) : isCanceled ? (
        <EmptyState
          icon={<BarChart3 className="h-6 w-6" />}
          message="Canceled. This date isn't counted in attendance or absences."
        />
      ) : records.length === 0 ? (
        <EmptyState icon={<BarChart3 className="h-6 w-6" />} message="No check-ins for this occurrence." />
      ) : (
        <div className="flex flex-col gap-5">
          <AttendeeTable title={`Attendees (${attendees.length})`} records={attendees} timezone={event.timezone} />
          {guests.length > 0 && (
            <AttendeeTable title={`Guests (${guests.length})`} records={guests} timezone={event.timezone} />
          )}
        </div>
      )}
    </div>
  );
}

function AttendeeTable({ title, records, timezone }: { title: string; records: CheckInRecord[]; timezone: string }) {
  return (
    <div>
      <div className="mb-1.5 text-[12px] font-semibold uppercase tracking-[0.04em] text-[#8A94A0]">{title}</div>
      <div className="flex flex-col gap-2">
        {records.map((r) => (
          <div key={r.id} className="flex flex-wrap items-center gap-3 rounded-[12px] border border-[#CBD2D9] bg-white px-3.5 py-2.5">
            <NameAvatar displayName={r.displayName} />
            <div className="min-w-[110px] flex-1">
              <div className="text-[14.5px] font-semibold text-brand-navy">{r.displayName}</div>
              <div className="text-[12px] text-[#8A94A0]">
                {r.sessionName ? `${r.sessionName} · ` : ""}
                {r.method === "subsplash" ? (
                  <>
                    <span className="rounded-full bg-[#EEF2F6] px-1.5 py-0.5 text-[11px] font-semibold text-[#4C6178]">
                      Subsplash
                    </span>{" "}
                    · In {timeLabelInTz(new Date(r.checkedInAt), timezone)}
                    {r.checkedOutAt ? ` · Out ${timeLabelInTz(new Date(r.checkedOutAt), timezone)}` : ""}
                    {r.droppedOffByName ? ` · Dropped off by ${r.droppedOffByName}` : ""}
                  </>
                ) : (
                  <>
                    In {timeLabelInTz(new Date(r.checkedInAt), timezone)} by {r.checkedInBy}
                    {r.checkedOutAt
                      ? ` · Out ${timeLabelInTz(new Date(r.checkedOutAt), timezone)} by ${r.checkedOutBy}`
                      : ""}
                  </>
                )}
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// --- Series tab ---

function monthRange(month: string): { from: string; to: string } {
  const [y, m] = month.split("-").map(Number);
  const lastDay = new Date(y, m, 0).getDate();
  return { from: `${month}-01`, to: `${month}-${String(lastDay).padStart(2, "0")}` };
}

function yearRange(year: string): { from: string; to: string } {
  return { from: `${year}-01-01`, to: `${year}-12-31` };
}

type ChildFilter = "all" | "children" | "adults";

type SeriesSortKey = "name" | "grade" | "attended" | "last";
interface SeriesSort {
  key: SeriesSortKey;
  dir: "asc" | "desc";
}

// "Attended" and "%" always agree on order (% is just attended/occurrenceDates,
// a constant divisor across everyone in one view), so one sortable column
// covers both — there's no separate "%" sort key.
function sortSeriesPeople(people: SeriesFrequencyResult["people"], sort: SeriesSort): SeriesFrequencyResult["people"] {
  const sorted = [...people];
  sorted.sort((a, b) => {
    // Sorted by gradeValue (the numeric ordinal — grade itself, "Pre-K"/
    // "3rd"/…, doesn't sort meaningfully as a string), with nobody-has-a-
    // grade-on-file rows always last regardless of direction (an adult, or
    // a guest row with no real Subsplash profile) — flipping asc/desc
    // shouldn't relocate "unknown" to the top.
    if (sort.key === "grade") {
      const av = a.gradeValue ?? null;
      const bv = b.gradeValue ?? null;
      if (av === null && bv === null) return a.displayName.localeCompare(b.displayName);
      if (av === null) return 1;
      if (bv === null) return -1;
      const cmp = av - bv;
      return sort.dir === "asc" ? cmp : -cmp;
    }
    let cmp = 0;
    if (sort.key === "name") cmp = a.displayName.localeCompare(b.displayName);
    else if (sort.key === "attended") cmp = a.attendedDates.length - b.attendedDates.length;
    else cmp = (a.lastAttended ?? "").localeCompare(b.lastAttended ?? "");
    if (cmp === 0 && sort.key !== "name") cmp = a.displayName.localeCompare(b.displayName);
    return sort.dir === "asc" ? cmp : -cmp;
  });
  return sorted;
}

function SortableColumnHeader({
  label,
  sortKey,
  sort,
  onChange,
}: {
  label: string;
  sortKey: SeriesSortKey;
  sort: SeriesSort;
  onChange: (next: SeriesSort) => void;
}) {
  const active = sort.key === sortKey;
  return (
    <th className="whitespace-nowrap px-3 py-2">
      <button
        type="button"
        onClick={() =>
          onChange({
            key: sortKey,
            // Flip direction on the already-active column; otherwise start
            // with the direction that makes sense for that column ("most
            // recent"/"most attended" first, but names A→Z and youngest
            // grade first).
            dir: active
              ? sort.dir === "asc"
                ? "desc"
                : "asc"
              : sortKey === "name" || sortKey === "grade"
                ? "asc"
                : "desc",
          })
        }
        className={`flex items-center gap-1 text-[11.5px] font-semibold uppercase tracking-[0.04em] transition-colors ${
          active ? "text-brand-navy" : "text-[#8A94A0] hover:text-brand-navy"
        }`}
      >
        {label}
        {active ? (
          sort.dir === "asc" ? (
            <ChevronUp className="h-3 w-3" />
          ) : (
            <ChevronDown className="h-3 w-3" />
          )
        ) : (
          <ArrowUpDown className="h-3 w-3 opacity-40" />
        )}
      </button>
    </th>
  );
}

function SeriesTab({ event }: { event: AppEvent }) {
  const now = new Date();
  const [rangeMode, setRangeMode] = useState<"month" | "year">("month");
  const [month, setMonth] = useState(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`);
  const [year, setYear] = useState(String(now.getFullYear()));
  const [childFilter, setChildFilter] = useState<ChildFilter>("all");
  const [filters, setFilters] = useState<ReportFilters>(EMPTY_REPORT_FILTERS);
  const filterQuery = reportFiltersToParams(filters).toString();
  const [sort, setSort] = useState<SeriesSort>({ key: "attended", dir: "desc" });

  const { from, to } = rangeMode === "month" ? monthRange(month) : yearRange(year);
  const { data, isLoading } = useSWR<SeriesFrequencyResult>(
    `/api/attendance/report?seriesId=${encodeURIComponent(event.series_id)}&from=${from}&to=${to}${
      filterQuery ? `&${filterQuery}` : ""
    }`,
    fetcher
  );
  const occurrenceDates = data?.occurrenceDates ?? [];
  const people = useMemo(() => {
    const list = data?.people ?? [];
    const filtered = childFilter === "all" ? list : list.filter((p) => (childFilter === "children" ? p.isChild : !p.isChild));
    return sortSeriesPeople(filtered, sort);
  }, [data, childFilter, sort]);
  // Grade is a live Subsplash lookup (lib/attendance.ts's attachGrades), not
  // something every series needs cluttering its table — shown only for
  // Sunday School, where knowing each attendee's grade is actually useful.
  const showGrade = isSundaySchoolSeriesId(event.series_id);

  function handleExport() {
    const columns = seriesFrequencyColumns(occurrenceDates);
    const rows = people.map((p) => seriesFrequencyToExportRow(p, occurrenceDates));
    downloadCsv(`series-attendance-${from}-to-${to}.csv`, toCsv(rows, columns));
  }

  return (
    <div>
      <SundaySchoolSuggestedFilters
        event={event}
        onApply={(preset) => setFilters((f) => applySundaySchoolPreset(f, preset))}
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="flex items-center rounded-full border border-[#CBD2D9] bg-white p-0.5">
          <TabButton active={rangeMode === "month"} onClick={() => setRangeMode("month")}>
            Month
          </TabButton>
          <TabButton active={rangeMode === "year"} onClick={() => setRangeMode("year")}>
            Year
          </TabButton>
        </div>
        {rangeMode === "month" ? (
          <input
            type="month"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            className="rounded-[10px] border border-[#CBD2D9] bg-white px-3 py-2 text-[13.5px] text-brand-navy outline-none"
          />
        ) : (
          <input
            type="number"
            value={year}
            onChange={(e) => setYear(e.target.value)}
            className="w-24 rounded-[10px] border border-[#CBD2D9] bg-white px-3 py-2 text-[13.5px] text-brand-navy outline-none"
          />
        )}
        <select
          value={childFilter}
          onChange={(e) => setChildFilter(e.target.value as ChildFilter)}
          className="cursor-pointer rounded-[10px] border border-[#CBD2D9] bg-white px-3 py-2 text-[13.5px] text-brand-navy outline-none"
        >
          <option value="all">Everyone</option>
          <option value="children">Children only</option>
          <option value="adults">Adults only</option>
        </select>
        <ReportFilterBar filters={filters} onChange={setFilters} />
        <ExportButton onClick={handleExport} disabled={people.length === 0} />
      </div>

      {isLoading ? (
        <Loading />
      ) : occurrenceDates.length === 0 ? (
        <EmptyState icon={<BarChart3 className="h-6 w-6" />} message="No occurrences in this range." />
      ) : people.length === 0 ? (
        <EmptyState icon={<BarChart3 className="h-6 w-6" />} message="No attendance recorded in this range." />
      ) : (
        <div className="overflow-x-auto rounded-[12px] border border-[#CBD2D9]">
          <table className="w-full border-collapse text-[13px]">
            <thead>
              <tr className="border-b border-[#CBD2D9] bg-[#F5F7F9] text-left text-[11.5px] uppercase tracking-[0.04em] text-[#8A94A0]">
                <SortableColumnHeader label="Name" sortKey="name" sort={sort} onChange={setSort} />
                {showGrade && (
                  <SortableColumnHeader label="Grade" sortKey="grade" sort={sort} onChange={setSort} />
                )}
                <SortableColumnHeader label="Attended" sortKey="attended" sort={sort} onChange={setSort} />
                <th className="whitespace-nowrap px-3 py-2">%</th>
                <SortableColumnHeader label="Last attended" sortKey="last" sort={sort} onChange={setSort} />
                {occurrenceDates.map((d) => (
                  <th key={d} className="whitespace-nowrap px-2 py-2 text-center" title={formatDate(d)}>
                    {d.slice(5)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {people.map((p) => {
                const attended = new Set(p.attendedDates);
                const pct = Math.round((p.attendedDates.length / occurrenceDates.length) * 100);
                return (
                  <tr key={p.profileId} className="border-b border-[#CBD2D9] last:border-0">
                    <td className="whitespace-nowrap px-3 py-2 font-semibold text-brand-navy">{p.displayName}</td>
                    {showGrade && (
                      <td className="whitespace-nowrap px-3 py-2 text-[#5B7185]">{p.grade ?? "—"}</td>
                    )}
                    <td className="whitespace-nowrap px-3 py-2 text-[#5B7185]">
                      {p.attendedDates.length}/{occurrenceDates.length}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-[#5B7185]">{pct}%</td>
                    <td className="whitespace-nowrap px-3 py-2 text-[#5B7185]">
                      {p.lastAttended ? formatDate(p.lastAttended) : "—"}
                    </td>
                    {occurrenceDates.map((d) => (
                      <td key={d} className="px-2 py-2 text-center text-[#3F6B45]">
                        {attended.has(d) ? "●" : ""}
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// --- Absentees tab ---

function AbsenteesTab({
  event,
  user,
  fromAddress,
  canEmail,
}: {
  event: AppEvent;
  user: { name: string; email: string };
  fromAddress: string;
  canEmail: boolean;
}) {
  const autoType = eventAutoSessionType(event.sessions);
  const [lastN, setLastN] = useState(4);
  const [childrenOnly, setChildrenOnly] = useState(autoType === "child");
  const [emailOpen, setEmailOpen] = useState(false);

  // Campus starts pre-set from the event title's guess (unchanged default
  // behavior), but is now a regular, editable filter pill like Status/Grade
  // rather than a hardcoded, un-removable value.
  const campusGuess = campusGroupFor(event.title);
  const [filters, setFilters] = useState<ReportFilters>({
    ...EMPTY_REPORT_FILTERS,
    campus: campusGuess === "Arlington" || campusGuess === "Leesburg" ? [campusGuess] : [],
  });

  const params = new URLSearchParams({
    seriesId: event.series_id,
    lastN: String(lastN),
    childrenOnly: String(childrenOnly),
  });
  filters.campus.forEach((c) => params.append("campus", c));
  filters.status.forEach((s) => params.append("status", s));
  if (filters.gradeFrom !== undefined) params.set("gradeFrom", String(filters.gradeFrom));
  if (filters.gradeTo !== undefined) params.set("gradeTo", String(filters.gradeTo));
  if (filters.ageFrom !== undefined) params.set("ageFrom", String(filters.ageFrom));
  if (filters.ageTo !== undefined) params.set("ageTo", String(filters.ageTo));

  const { data, isLoading } = useSWR<{ occurrenceDates: string[]; absentees: Profile[] }>(
    `/api/attendance/absentees?${params.toString()}`,
    fetcher
  );
  const absentees = data?.absentees ?? [];
  const occurrenceDates = data?.occurrenceDates ?? [];

  function handleExport() {
    const rows = absentees.map((p) => ({
      name: `${p.first_name} ${p.last_name}`,
      role: p.household_role ?? "",
      grade: p.academic_grade ?? "",
    }));
    downloadCsv(
      `absentees-last-${lastN}.csv`,
      toCsv(rows, [
        { key: "name", label: "Name" },
        { key: "role", label: "Household Role" },
        { key: "grade", label: "Grade" },
      ])
    );
  }

  return (
    <div>
      <SundaySchoolSuggestedFilters
        event={event}
        onApply={(preset) => setFilters((f) => applySundaySchoolPreset(f, preset))}
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <select
          value={lastN}
          onChange={(e) => setLastN(Number(e.target.value))}
          className="cursor-pointer rounded-[10px] border border-[#CBD2D9] bg-white px-3 py-2 text-[13.5px] text-brand-navy outline-none"
        >
          {[4, 8, 12, 26, 52].map((n) => (
            <option key={n} value={n}>
              Last {n} occurrences
            </option>
          ))}
        </select>
        <label className="flex cursor-pointer items-center gap-2 text-[13.5px] font-semibold text-brand-navy">
          <input
            type="checkbox"
            checked={childrenOnly}
            onChange={(e) => setChildrenOnly(e.target.checked)}
            className="h-4 w-4 rounded border-[#CBD2D9] text-brand-navy focus:ring-brand-sky"
          />
          Children only
        </label>
        <ReportFilterBar filters={filters} onChange={setFilters} />
        <ExportButton onClick={handleExport} disabled={absentees.length === 0} />
        {canEmail && (
          <button
            type="button"
            onClick={() => setEmailOpen(true)}
            disabled={absentees.length === 0}
            className="flex items-center gap-1.5 rounded-[10px] bg-brand-navy px-3.5 py-2 text-[13px] font-semibold text-brand-cream transition-colors hover:bg-brand-navy/90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Mail className="h-3.5 w-3.5" />
            Email absentees
          </button>
        )}
      </div>

      {!isLoading && occurrenceDates.length > 0 && (
        <p className="mb-4 text-[12.5px] text-[#8A94A0]">
          Checked against {occurrenceDates.length} occurrence{occurrenceDates.length === 1 ? "" : "s"}, most recent{" "}
          {formatDate(occurrenceDates[0])}.
        </p>
      )}

      {isLoading ? (
        <Loading />
      ) : absentees.length === 0 ? (
        <EmptyState
          icon={<UserX className="h-6 w-6" />}
          message={`Everyone attended at least one of the last ${lastN} occurrences.`}
        />
      ) : (
        <div className="flex flex-col gap-2">
          {absentees.map((p) => (
            <Link
              key={p.id}
              href={`/people/${p.id}`}
              className="flex items-center gap-3 rounded-[12px] border border-[#CBD2D9] bg-white px-3.5 py-2.5 transition-colors hover:border-brand-navy/30"
            >
              <NameAvatar displayName={`${p.first_name} ${p.last_name}`} />
              <div className="min-w-0 flex-1">
                <div className="truncate text-[14.5px] font-semibold text-brand-navy">
                  {p.first_name} {p.last_name}
                </div>
                {p.academic_grade && <div className="text-[12px] text-[#8A94A0]">{p.academic_grade}</div>}
              </div>
            </Link>
          ))}
        </div>
      )}

      {canEmail && (
        <EmailAbsenteesDialog
          open={emailOpen}
          onOpenChange={setEmailOpen}
          user={user}
          fromAddress={fromAddress}
          seriesTitle={event.title}
          filters={{
            seriesId: event.series_id,
            lastN,
            childrenOnly,
            campus: filters.campus,
            status: filters.status,
            gradeFrom: filters.gradeFrom,
            gradeTo: filters.gradeTo,
          }}
          absenteeCount={absentees.length}
        />
      )}
    </div>
  );
}
