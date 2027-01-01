import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { monthGrid, shiftMonth } from "@/lib/classCalendar";

// A month grid with a dot per kind of item on each day. Days with items jump to
// their "d-YYYY-MM-DD" section, which the page lists below. No hooks, so both
// server and client pages can use it.

export interface CalendarDay {
  dots: string[]; // background classes, one per kind
  titles: string[];
}

export const dayLabel = (date: string, options: Intl.DateTimeFormatOptions) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString("en-US", { ...options, timeZone: "UTC" });

export const calendarCard = "rounded-[14px] border border-[#CBD2D9] bg-white";

export function MonthCalendar({
  month,
  first,
  last,
  today,
  days,
  legend = [],
  hrefFor,
}: {
  month: string; // "YYYY-MM"
  first: string; // how far the arrows go
  last: string;
  today: string; // "YYYY-MM-DD"
  days: Map<string, CalendarDay>;
  legend?: { dot: string; label: string }[];
  hrefFor: (month: string) => string;
}) {
  const arrow = "flex h-9 w-9 items-center justify-center rounded-full border border-[#CBD2D9] text-brand-navy";
  return (
    <div className={`${calendarCard} p-3`}>
      <div className="flex items-center justify-between">
        {month > first ? (
          <Link href={hrefFor(shiftMonth(month, -1))} scroll={false} aria-label="Previous month" className={arrow}>
            <ChevronLeft className="h-4 w-4" />
          </Link>
        ) : (
          <span className="h-9 w-9" />
        )}
        <h2 className="font-semibold text-brand-navy">{dayLabel(`${month}-01`, { month: "long", year: "numeric" })}</h2>
        {month < last ? (
          <Link href={hrefFor(shiftMonth(month, 1))} scroll={false} aria-label="Next month" className={arrow}>
            <ChevronRight className="h-4 w-4" />
          </Link>
        ) : (
          <span className="h-9 w-9" />
        )}
      </div>

      <div className="mt-3 grid grid-cols-7 text-center text-[11px] font-semibold text-[#8A94A0]" aria-hidden>
        {["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"].map((d) => (
          <div key={d}>{d}</div>
        ))}
      </div>
      {monthGrid(month).map((week, i) => (
        <div key={i} className="grid grid-cols-7">
          {week.map((date, j) => {
            if (!date) return <div key={j} />;
            const day = days.get(date);
            const cell = (
              <>
                <span
                  className={`flex h-7 w-7 items-center justify-center rounded-full text-[13.5px] ${
                    date === today ? "bg-brand-navy font-semibold text-brand-cream" : "text-brand-navy"
                  }`}
                >
                  {Number(date.slice(8))}
                </span>
                <span className="mt-0.5 flex h-1.5 gap-0.5">
                  {day?.dots.map((dot) => (
                    <span key={dot} className={`h-1.5 w-1.5 rounded-full ${dot}`} />
                  ))}
                </span>
              </>
            );
            const box = "flex flex-col items-center py-1";
            return day ? (
              <a
                key={date}
                href={`#d-${date}`}
                aria-label={`${dayLabel(date, { month: "long", day: "numeric" })}: ${day.titles.join(", ")}`}
                className={`${box} rounded-lg hover:bg-[#F5F7F9]`}
              >
                {cell}
              </a>
            ) : (
              <div key={date} className={box}>
                {cell}
              </div>
            );
          })}
        </div>
      ))}

      {legend.length > 0 && (
        <div className="mt-2 flex flex-wrap justify-center gap-x-4 gap-y-1 border-t border-[#F0F2F5] pt-2 text-[11.5px] text-[#5B7185]">
          {legend.map(({ dot, label }) => (
            <span key={label} className="flex items-center gap-1.5">
              <span className={`h-2 w-2 rounded-full ${dot}`} />
              {label}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
