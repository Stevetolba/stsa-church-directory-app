// ADR-0044: what goes on a class volunteer's month calendar. Pure and
// client-safe.

import { timeLabelInTz } from "./eventTime";
import type { AppEvent } from "@/types/event";
import type { Campus, Profile } from "@/types/profile";

// The Subsplash "Children & Youth Calendar", confirmed against the live org's
// /events/v2/calendars.
export const CHILDREN_YOUTH_CALENDAR_ID = "dc83104b-0d48-4d0b-bc11-2bdc8354f3dd";

export type CalendarItem =
  | { kind: "sunday_school"; date: string; title: string; time: string; canceled: boolean }
  | { kind: "event"; date: string; title: string; time: string }
  | { kind: "birthday"; date: string; title: string; profileId: string; turning: number };

// Events carry no campus, so it is read from the title ("LB KATW …", "ARL
// WAVE …", "… - Leesburg"). No campus named means both.
export function eventIsForCampus(title: string, campuses: Campus[]): boolean {
  const named: Campus[] = [];
  if (/arlington|\bARL\b/i.test(title)) named.push("Arlington");
  if (/leesburg|\bLB\b/i.test(title)) named.push("Leesburg");
  return named.length === 0 || named.some((c) => campuses.includes(c));
}

const pad = (n: number) => String(n).padStart(2, "0");

// "YYYY-MM" moved by a number of months.
export function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`;
}

// Weeks starting Sunday; null pads the days outside the month.
export function monthGrid(month: string): (string | null)[][] {
  const [y, m] = month.split("-").map(Number);
  const lead = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const cells: (string | null)[] = Array(lead).fill(null);
  for (let d = 1; d <= days; d++) cells.push(`${month}-${pad(d)}`);
  while (cells.length % 7) cells.push(null);
  return Array.from({ length: cells.length / 7 }, (_, i) => cells.slice(i * 7, i * 7 + 7));
}

function birthdays(month: string, children: Profile[]): CalendarItem[] {
  const year = Number(month.slice(0, 4));
  const out: CalendarItem[] = [];
  for (const child of children) {
    const [born, m, d] = (child.date_of_birth ?? "").split("-").map(Number);
    if (!born || !m || !d || year < born) continue;
    // Feb 29 rolls to Mar 1 outside leap years, as on the birthdays agenda.
    const date = new Date(Date.UTC(year, m - 1, d)).toISOString().slice(0, 10);
    if (!date.startsWith(month)) continue;
    out.push({
      kind: "birthday",
      date,
      title: `${child.first_name} ${child.last_name}`,
      profileId: child.id,
      turning: year - born,
    });
  }
  return out;
}

const ORDER: Record<CalendarItem["kind"], number> = { birthday: 0, sunday_school: 1, event: 2 };

// One month's items, by date.
export function buildCalendar({
  month,
  events,
  children,
  campuses,
  sundaySchool,
}: {
  month: string;
  events: AppEvent[];
  children: Profile[];
  campuses: Campus[];
  // The viewer's campuses' Sunday School series and the weeks they didn't meet.
  sundaySchool: { seriesId: string; canceled: Set<string> }[];
}): Map<string, CalendarItem[]> {
  const items = birthdays(month, children);
  const sorted = [...events].sort((a, b) => a.start_at.localeCompare(b.start_at));
  for (const e of sorted) {
    if (!e.occurrence_date.startsWith(month)) continue;
    const time = e.all_day ? "All day" : timeLabelInTz(new Date(e.start_at), e.timezone);
    const base = { date: e.occurrence_date, title: e.title, time };
    const ss = sundaySchool.find((s) => s.seriesId === e.series_id);
    if (ss) {
      items.push({ ...base, kind: "sunday_school", canceled: ss.canceled.has(e.occurrence_date) });
    } else if (e.calendar_ids?.includes(CHILDREN_YOUTH_CALENDAR_ID) && eventIsForCampus(e.title, campuses)) {
      // Another campus's Sunday School is on this calendar too.
      if (!/sunday school/i.test(e.title)) items.push({ ...base, kind: "event" });
    }
  }
  items.sort((a, b) => a.date.localeCompare(b.date) || ORDER[a.kind] - ORDER[b.kind]);
  const byDate = new Map<string, CalendarItem[]>();
  for (const item of items) byDate.set(item.date, [...(byDate.get(item.date) ?? []), item]);
  return byDate;
}
