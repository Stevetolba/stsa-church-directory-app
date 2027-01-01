"use client";

import { EmptyState } from "@/components/EmptyState";
import { EventCard } from "@/components/EventCard";
import { dayLabel, MonthCalendar } from "@/components/MonthCalendar";
import { useEvents } from "@/hooks/useEvents";
import { groupEventsByDate } from "@/lib/eventAgenda";
import { isSundaySchoolSeriesId } from "@/lib/reportAccess";
import type { Role } from "@/types/auth";

const SUNDAY_SCHOOL_DOT = "bg-brand-navy";
const EVENT_DOT = "bg-[#2F8F9D]";

// One month of events, past days included (so their reports are reachable).
export function EventsCalendar({
  search,
  role,
  canViewClassReports,
  ...calendar
}: {
  search: string;
  role: Role;
  canViewClassReports: boolean;
  month: string;
  first: string;
  last: string;
  today: string;
  hrefFor: (month: string) => string;
}) {
  const { month } = calendar;
  const { events, isLoading, error } = useEvents({ from: `${month}-01`, to: `${month}-31`, search: search || undefined });
  const groups = groupEventsByDate(events);
  const days = new Map(
    groups.map((group) => [
      group.dateKey,
      {
        dots: Array.from(new Set(group.events.map((e) => (isSundaySchoolSeriesId(e.series_id) ? SUNDAY_SCHOOL_DOT : EVENT_DOT)))),
        titles: group.events.map((e) => e.title),
      },
    ])
  );
  const now = new Date();

  return (
    <div className="max-w-[640px]">
      <MonthCalendar
        {...calendar}
        days={days}
        legend={[
          { dot: SUNDAY_SCHOOL_DOT, label: "Sunday School" },
          { dot: EVENT_DOT, label: "Other events" },
        ]}
      />
      {error ? (
        <p role="alert" className="mt-3 rounded-lg bg-destructive/10 px-4 py-2.5 text-[13px] text-destructive">
          Events couldn&apos;t be loaded.
        </p>
      ) : isLoading ? (
        <div className="py-10 text-center text-[14.5px] text-[#8A94A0]">Loading events…</div>
      ) : groups.length === 0 ? (
        <div className="mt-4">
          <EmptyState message={search ? `No events match "${search}" this month.` : "No events this month."} />
        </div>
      ) : (
        groups.map((group) => (
          <section key={group.dateKey} id={`d-${group.dateKey}`} className="mt-4 scroll-mt-20">
            <h3 className="mb-2.5 text-[13px] font-semibold uppercase tracking-[0.04em] text-[#8A94A0]">
              {dayLabel(group.dateKey, { weekday: "long", month: "long", day: "numeric" })}
            </h3>
            <div className="flex flex-col gap-2.5">
              {group.events.map((event) => (
                <EventCard key={event.id} event={event} role={role} canViewClassReports={canViewClassReports} now={now} />
              ))}
            </div>
          </section>
        ))
      )}
    </div>
  );
}
