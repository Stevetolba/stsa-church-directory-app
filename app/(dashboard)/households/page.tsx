"use client";

import { useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Download, Home } from "lucide-react";
import { toast } from "sonner";
import { AdminActions } from "@/components/AdminActions";
import { SearchBar } from "@/components/SearchBar";
import { HouseholdCard } from "@/components/HouseholdCard";
import { HouseholdCardSkeleton } from "@/components/HouseholdCardSkeleton";
import { EmptyState } from "@/components/EmptyState";
import { FilterPill } from "@/components/FilterPill";
import { AddFilterMenu } from "@/components/AddFilterMenu";
import { SuggestedFilters, type SuggestedFilter } from "@/components/SuggestedFilters";
import { useHouseholds } from "@/hooks/useHouseholds";
import { GRADE_LEVELS } from "@/lib/grades";
import { downloadCsv, HOUSEHOLD_EXPORT_COLUMNS, householdsToExportRows, toCsv } from "@/lib/csv";
import type { HouseholdChildrenMode, HouseholdSearchResult } from "@/lib/subsplash";
import type { Campus, MemberStatus } from "@/types/profile";

// Same "dynamic filters" pattern as the People page (see PeoplePageClient):
// only active filter dimensions show as a pill, inactive ones live behind
// "+ Filter".

const STATUS_OPTIONS: MemberStatus[] = [
  "Member",
  "Regular Attendee",
  "Visitor",
  "Newcomer",
  "Former Attender",
];

const CAMPUS_OPTIONS: Campus[] = ["Arlington", "Leesburg"];

const CHILDREN_MODE_OPTIONS: Array<{ value: HouseholdChildrenMode; label: string }> = [
  { value: "with", label: "Has Children" },
  { value: "without", label: "No Children" },
];

// Matches lib/subsplash.ts's FULL_ROSTER_PAGE_SIZE (not imported directly —
// that module is server-only). Plenty of headroom for a single church
// directory without risking an unbounded in-memory scan — a lower cap here
// silently truncated both this "fetch every match" view and the CSV export
// once the org passed 5,000 profiles (confirmed against real data).
const SHOW_ALL_PAGE_SIZE = 20000;

type FilterKey = "status" | "campus" | "grade" | "children";
const ALL_FILTER_KEYS: FilterKey[] = ["status", "campus", "grade", "children"];
const FILTER_LABELS: Record<FilterKey, string> = {
  status: "Status",
  campus: "Campus",
  grade: "Grade",
  children: "Children",
};

interface HouseholdPreset {
  campus?: Campus;
  childrenMode?: HouseholdChildrenMode;
}

const SUGGESTED_FILTERS: SuggestedFilter<HouseholdPreset>[] = [
  { label: "Arlington Households", preset: { campus: "Arlington" } },
  { label: "Leesburg Households", preset: { campus: "Leesburg" } },
  { label: "Households with No Children", preset: { childrenMode: "without" } },
  { label: "Households with Children", preset: { childrenMode: "with" } },
];

function summarizeStatus(status: MemberStatus[]): string {
  if (status.length === 0) return "Status";
  if (status.length > 2) return `Status: ${status.length} selected`;
  return `Status: ${status.join(", ")}`;
}

function summarizeCampus(campus: Campus[]): string {
  if (campus.length === 0) return "Campus";
  return `Campus: ${campus.join(", ")}`;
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

function summarizeChildren(mode: HouseholdChildrenMode | null): string {
  if (mode === "with") return "Has Children";
  if (mode === "without") return "No Children";
  return "Children";
}

export default function HouseholdsPage() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const search = searchParams.get("search") ?? "";
  const status = searchParams.getAll("status") as MemberStatus[];
  const campus = searchParams.getAll("campus") as Campus[];
  const gradeFromRaw = searchParams.get("gradeFrom");
  const gradeToRaw = searchParams.get("gradeTo");
  const gradeFrom = gradeFromRaw ? Number(gradeFromRaw) : undefined;
  const gradeTo = gradeToRaw ? Number(gradeToRaw) : undefined;
  const childrenModeRaw = searchParams.get("childrenMode");
  const childrenMode = CHILDREN_MODE_OPTIONS.some((o) => o.value === childrenModeRaw)
    ? (childrenModeRaw as HouseholdChildrenMode)
    : null;
  const page = Number(searchParams.get("page") ?? "1");

  const { data, isLoading } = useHouseholds({
    search,
    status,
    campus,
    gradeFrom,
    gradeTo,
    childrenMode: childrenMode ?? undefined,
    page,
  });

  // Dimensions with a real value are always "active" (so reloading a
  // filtered URL still shows the right pills); manuallyAdded additionally
  // keeps a just-added-but-not-yet-configured pill visible until it's given
  // a value or removed.
  const [manuallyAdded, setManuallyAdded] = useState<Set<FilterKey>>(new Set());
  const [openFilter, setOpenFilter] = useState<FilterKey | null>(null);
  const activeFilters = new Set<FilterKey>(manuallyAdded);
  if (status.length > 0) activeFilters.add("status");
  if (campus.length > 0) activeFilters.add("campus");
  if (gradeFrom !== undefined || gradeTo !== undefined) activeFilters.add("grade");
  if (childrenMode !== null) activeFilters.add("children");

  const hasActiveFilter =
    !!search ||
    status.length > 0 ||
    campus.length > 0 ||
    gradeFrom !== undefined ||
    gradeTo !== undefined ||
    childrenMode !== null;
  const [isExporting, setIsExporting] = useState(false);

  // Every household matching the filters, not just the visible page.
  async function fetchFiltered(): Promise<HouseholdSearchResult["households"]> {
    const params = new URLSearchParams();
    if (search) params.set("search", search);
    status.forEach((s) => params.append("status", s));
    campus.forEach((c) => params.append("campus", c));
    if (gradeFrom !== undefined) params.set("gradeFrom", String(gradeFrom));
    if (gradeTo !== undefined) params.set("gradeTo", String(gradeTo));
    if (childrenMode) params.set("childrenMode", childrenMode);
    params.set("pageSize", String(SHOW_ALL_PAGE_SIZE));
    const res = await fetch(`/api/households?${params.toString()}`);
    if (!res.ok) throw new Error(`Could not load households: ${res.status}`);
    const result: HouseholdSearchResult = await res.json();
    return result.households;
  }

  // Exports the currently filtered set of households (not just the visible
  // page), grouped by household name — gated on hasActiveFilter so a click
  // can't dump the whole directory, same rationale as the People page export.
  async function handleExport() {
    setIsExporting(true);
    try {
      const csv = toCsv(householdsToExportRows(await fetchFiltered()), HOUSEHOLD_EXPORT_COLUMNS);
      downloadCsv(`households-export-${new Date().toISOString().slice(0, 10)}.csv`, csv);
    } catch {
      toast.error("Export failed. Please try again.");
    } finally {
      setIsExporting(false);
    }
  }

  function updateParams(updates: Record<string, string | null>) {
    const params = new URLSearchParams(searchParams.toString());
    for (const [key, value] of Object.entries(updates)) {
      if (value === null) {
        params.delete(key);
      } else {
        params.set(key, value);
      }
    }
    const query = params.toString();
    router.replace(query ? `${pathname}?${query}` : pathname);
  }

  // Toggles `value` in a multi-select query param (status/campus), resetting
  // to page 1 the same way single-value filters already do.
  function toggleListParam(key: "status" | "campus", value: string, current: string[]) {
    const next = current.includes(value) ? current.filter((v) => v !== value) : [...current, value];
    const params = new URLSearchParams(searchParams.toString());
    params.delete(key);
    next.forEach((v) => params.append(key, v));
    params.delete("page");
    const query = params.toString();
    router.replace(query ? `${pathname}?${query}` : pathname);
  }

  function handleAddFilter(key: FilterKey) {
    setManuallyAdded((prev) => new Set(prev).add(key));
    setOpenFilter(key);
  }

  function handleRemoveFilter(key: FilterKey) {
    setManuallyAdded((prev) => {
      const next = new Set(prev);
      next.delete(key);
      return next;
    });
    if (openFilter === key) setOpenFilter(null);
    if (key === "status") updateParams({ status: null, page: null });
    else if (key === "campus") updateParams({ campus: null, page: null });
    else if (key === "grade") updateParams({ gradeFrom: null, gradeTo: null, page: null });
    else updateParams({ childrenMode: null, page: null });
  }

  function handleClearAll() {
    setManuallyAdded(new Set());
    setOpenFilter(null);
    updateParams({
      status: null,
      campus: null,
      gradeFrom: null,
      gradeTo: null,
      childrenMode: null,
      page: null,
    });
  }

  // A suggested filter fully sets its exact values (rather than toggling
  // into whatever was already selected) — it's meant as a "jump to this
  // segment" shortcut. Search is left alone so a preset can still be
  // combined with it.
  function applyPreset(preset: HouseholdPreset) {
    updateParams({
      campus: preset.campus ?? null,
      childrenMode: preset.childrenMode ?? null,
      page: null,
    });
  }

  const households = data?.households ?? [];
  const total = data?.total ?? 0;
  const overallTotal = data?.overallTotal ?? 0;
  const pageSize = data?.pageSize ?? 25;
  const hasMultiplePages = total > pageSize;

  return (
    <div>
      <div className="mb-7 flex flex-wrap items-start justify-between gap-6">
        <div>
          <h1 className="font-heading text-3xl font-semibold text-brand-navy">Households</h1>
          <p className="mt-1 text-[14.5px] text-[#5B7185]">
            {total} of {overallTotal} households
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {/* This page is admin-only (middleware). */}
          <AdminActions
            getProfileIds={async () => (await fetchFiltered()).flatMap((h) => (h.members ?? []).map((m) => m.id))}
            disabledReason={hasActiveFilter ? undefined : "Apply a filter first"}
          />
          <button
            type="button"
            onClick={handleExport}
            disabled={!hasActiveFilter || isExporting}
            title={hasActiveFilter ? undefined : "Apply a filter to export"}
            className="flex items-center gap-2 whitespace-nowrap rounded-[10px] border border-[#CBD2D9] bg-white px-4 py-2 text-[13.5px] font-semibold text-[#5B7185] transition-colors hover:border-brand-navy/30 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Download className="h-3.5 w-3.5" />
            {isExporting ? "Exporting…" : "Export CSV"}
          </button>
          <div className="flex h-[34px] items-center rounded-full border border-[#C7E9F7] bg-[#E4F4FC] px-3 text-[12px] font-bold text-[#1B6E93]">
            Staff only
          </div>
        </div>
      </div>

      <div className="mb-4">
        <SuggestedFilters filters={SUGGESTED_FILTERS} onSelect={applyPreset} />
      </div>

      <div className="mb-7 flex flex-col gap-3">
        <SearchBar
          defaultValue={search}
          onDebouncedChange={(value) => updateParams({ search: value || null, page: null })}
          placeholder="Search by household name or address"
        />

        <div className="flex flex-wrap items-center gap-2">
          {activeFilters.has("status") && (
            <FilterPill
              label={summarizeStatus(status)}
              active={status.length > 0}
              open={openFilter === "status"}
              onOpenChange={(open) => setOpenFilter(open ? "status" : null)}
              onRemove={() => handleRemoveFilter("status")}
            >
              <div className="flex flex-col gap-1.5">
                {STATUS_OPTIONS.map((option) => (
                  <label
                    key={option}
                    className="flex cursor-pointer items-center gap-2 text-[13.5px] text-brand-navy"
                  >
                    <input
                      type="checkbox"
                      checked={status.includes(option)}
                      onChange={() => toggleListParam("status", option, status)}
                      className="h-4 w-4 rounded border-[#CBD2D9] text-brand-navy focus:ring-brand-sky"
                    />
                    {option}
                  </label>
                ))}
              </div>
            </FilterPill>
          )}

          {activeFilters.has("campus") && (
            <FilterPill
              label={summarizeCampus(campus)}
              active={campus.length > 0}
              open={openFilter === "campus"}
              onOpenChange={(open) => setOpenFilter(open ? "campus" : null)}
              onRemove={() => handleRemoveFilter("campus")}
            >
              <div className="flex flex-col gap-1.5">
                {CAMPUS_OPTIONS.map((option) => (
                  <label
                    key={option}
                    className="flex cursor-pointer items-center gap-2 text-[13.5px] text-brand-navy"
                  >
                    <input
                      type="checkbox"
                      checked={campus.includes(option)}
                      onChange={() => toggleListParam("campus", option, campus)}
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
              label={summarizeGrade(gradeFrom, gradeTo)}
              active={gradeFrom !== undefined || gradeTo !== undefined}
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
                    value={gradeFromRaw ?? ""}
                    onChange={(e) => updateParams({ gradeFrom: e.target.value || null, page: null })}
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
                    value={gradeToRaw ?? ""}
                    onChange={(e) => updateParams({ gradeTo: e.target.value || null, page: null })}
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

          {activeFilters.has("children") && (
            <FilterPill
              label={summarizeChildren(childrenMode)}
              active={childrenMode !== null}
              open={openFilter === "children"}
              onOpenChange={(open) => setOpenFilter(open ? "children" : null)}
              onRemove={() => handleRemoveFilter("children")}
            >
              <div className="flex flex-col gap-1.5">
                {CHILDREN_MODE_OPTIONS.map((option) => (
                  <label
                    key={option.value}
                    className="flex cursor-pointer items-center gap-2 text-[13.5px] text-brand-navy"
                  >
                    <input
                      type="radio"
                      name="childrenMode"
                      checked={childrenMode === option.value}
                      onChange={() => updateParams({ childrenMode: option.value, page: null })}
                      className="h-4 w-4 border-[#CBD2D9] text-brand-navy focus:ring-brand-sky"
                    />
                    {option.label}
                  </label>
                ))}
              </div>
            </FilterPill>
          )}

          <AddFilterMenu
            options={ALL_FILTER_KEYS.filter((key) => !activeFilters.has(key)).map((key) => ({
              key,
              label: FILTER_LABELS[key],
            }))}
            onSelect={(key) => handleAddFilter(key as FilterKey)}
          />

          {activeFilters.size > 0 && (
            <button
              type="button"
              onClick={handleClearAll}
              className="whitespace-nowrap text-[13px] font-semibold text-[#5B7185] underline-offset-2 hover:underline"
            >
              Clear all
            </button>
          )}
        </div>
      </div>

      {isLoading ? (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(min(320px,100%),1fr))] gap-[18px]">
          {Array.from({ length: 6 }).map((_, index) => (
            <HouseholdCardSkeleton key={index} />
          ))}
        </div>
      ) : households.length === 0 ? (
        <EmptyState icon={<Home className="h-6 w-6" />} message={`No households match "${search}".`} />
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(min(320px,100%),1fr))] gap-[18px]">
          {households.map((household) => (
            <HouseholdCard key={household.id} household={household} />
          ))}
        </div>
      )}

      {hasMultiplePages && (
        <div className="mt-7 flex items-center justify-center gap-3">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => updateParams({ page: String(page - 1) })}
            className="rounded-[10px] border border-[#CBD2D9] bg-white px-4 py-2 text-[13px] font-semibold text-[#5B7185] disabled:cursor-not-allowed disabled:opacity-40"
          >
            Previous
          </button>
          <span className="text-[13px] text-[#5B7185]">
            Page {page} of {Math.ceil(total / pageSize)}
          </span>
          <button
            type="button"
            disabled={page >= Math.ceil(total / pageSize)}
            onClick={() => updateParams({ page: String(page + 1) })}
            className="rounded-[10px] border border-[#CBD2D9] bg-white px-4 py-2 text-[13px] font-semibold text-[#5B7185] disabled:cursor-not-allowed disabled:opacity-40"
          >
            Next
          </button>
        </div>
      )}
    </div>
  );
}
