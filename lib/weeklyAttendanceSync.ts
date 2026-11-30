// Pure logic for scripts/weekly-attendance-sync.ts (ADR-0021), kept here so it
// can be unit-tested without a browser.

// The 3 series the church tracks weekly — the same ids pinned on the Reports
// page (app/(dashboard)/reports/page.tsx).
export const WEEKLY_SERIES = [
  { label: "Sunday School [Arlington]", slug: "arlington", seriesId: "cf945785-424e-4537-9026-97260f911a6e" },
  { label: "Sunday School [Leesburg]", slug: "leesburg", seriesId: "8afcd344-51e4-4cf2-8d77-2dbb67dd0ecc" },
  { label: "LITURGY", slug: "liturgy", seriesId: "b20a0f15-8403-47eb-aee1-dec62bc66fc6" },
] as const;

// The most recent Sunday strictly before `now`, as YYYY-MM-DD in the org's
// time zone. Monday noon gives yesterday; a late run (the Mac slept through
// Monday) still gives the same Sunday for the rest of that week. Run on a
// Sunday, it gives the previous one, since today's check-ins may be partial.
export function lastSundayBefore(now: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const part = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((p) => p.type === type)?.value);

  // Calendar arithmetic in UTC on the local date, so DST never shifts a day.
  const day = new Date(Date.UTC(part("year"), part("month") - 1, part("day")));
  day.setUTCDate(day.getUTCDate() - (day.getUTCDay() || 7));
  return day.toISOString().slice(0, 10);
}

export function isSundayDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const day = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(day.getTime()) && day.toISOString().startsWith(value) && day.getUTCDay() === 0;
}

// Subsplash builds some downloads as a ZIP in the browser (ADR-0021).
export function isZip(bytes: Uint8Array): boolean {
  return bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
}

// How the dashboard writes an occurrence's date in the series report table,
// e.g. "November 29, 2026".
export function dashboardDateLabel(isoDate: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    month: "long",
    day: "numeric",
    year: "numeric",
  }).format(new Date(`${isoDate}T00:00:00Z`));
}

// A "Total attendance" cell ("89", "1,024"). Null for anything else, so a
// still-loading or redesigned cell is never mistaken for zero.
export function parseAttendanceTotal(text: string): number | null {
  const clean = text.trim();
  return /^(\d+|\d{1,3}(,\d{3})+)$/.test(clean) ? Number(clean.replace(/,/g, "")) : null;
}
