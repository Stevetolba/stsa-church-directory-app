"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { shiftMonth } from "@/lib/classCalendar";
import { churchTodayKey } from "@/lib/churchTime";

// The List/Calendar choice and the shown month, read from the URL. Other
// params (filters) are carried along in every link.
export function useCalendarView(monthsBack: number, monthsAhead: number) {
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const today = churchTodayKey();
  const current = today.slice(0, 7);
  const first = shiftMonth(current, -monthsBack);
  const last = shiftMonth(current, monthsAhead);
  const asked = searchParams.get("month") ?? "";
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(asked) && asked >= first && asked <= last ? asked : current;

  function href(view: "list" | "calendar", shown?: string) {
    const params = new URLSearchParams(searchParams.toString());
    params.delete("view");
    params.delete("month");
    if (view === "calendar") params.set("view", "calendar");
    if (shown) params.set("month", shown);
    const query = params.toString();
    return query ? `${pathname}?${query}` : pathname;
  }

  return {
    calendar: searchParams.get("view") === "calendar",
    today,
    month,
    first,
    last,
    listHref: href("list"),
    calendarHref: href("calendar"),
    monthHref: (shown: string) => href("calendar", shown),
  };
}
