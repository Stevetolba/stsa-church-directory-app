import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { auth } from "@/lib/auth";
import { recordAccessEvent } from "@/lib/accessLog";
import { listCanceledDates } from "@/lib/canceledClasses";
import { buildCalendar, monthGrid, shiftMonth, type CalendarItem } from "@/lib/classCalendar";
import { churchTodayKey } from "@/lib/churchTime";
import { listEvents } from "@/lib/events";
import { classChildren, myClasses, sundaySchoolSeries } from "@/lib/myClass";
import { EmptyState } from "@/components/EmptyState";

const card = "rounded-[14px] border border-[#CBD2D9] bg-white";
const DOT: Record<CalendarItem["kind"], string> = {
  sunday_school: "bg-brand-navy",
  event: "bg-[#2F8F9D]",
  birthday: "bg-[#D9822B]",
};
const LEGEND: [CalendarItem["kind"], string][] = [
  ["sunday_school", "Sunday School"],
  ["event", "Children & Youth"],
  ["birthday", "Birthday"],
];
// How far the arrows go either side of this month.
const MONTHS_EITHER_SIDE = 6;

const dayLabel = (date: string, options: Intl.DateTimeFormatOptions) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString("en-US", { ...options, timeZone: "UTC" });

// ADR-0044: a month of Sunday School, Children & Youth events and the class's
// birthdays.
export default async function CalendarPage({ searchParams }: { searchParams: { month?: string } }) {
  const session = await auth();
  if (!session?.user) redirect("/api/session-ended");
  const classes = await myClasses(session.user);
  if (classes.length === 0) redirect("/");

  const today = churchTodayKey();
  const current = today.slice(0, 7);
  const first = shiftMonth(current, -MONTHS_EITHER_SIDE);
  const last = shiftMonth(current, MONTHS_EITHER_SIDE);
  const asked = searchParams.month ?? "";
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(asked) && asked >= first && asked <= last ? asked : current;

  await recordAccessEvent({
    email: session.user.email ?? "unknown",
    name: session.user.name ?? null,
    role: session.user.role,
    eventType: "directory_read",
    resource: "class-calendar",
  });

  const campuses = Array.from(new Set(classes.map((c) => c.campus)));
  const [children, events, sundaySchool] = await Promise.all([
    classChildren(classes),
    listEvents({ from: `${month}-01`, to: `${month}-31` }).catch((err) => {
      // Birthdays still show if Subsplash events can't be read.
      console.error("Failed to load calendar events", err);
      return null;
    }),
    Promise.all(
      campuses.map(async (campus) => {
        const seriesId = sundaySchoolSeries(campus);
        return { seriesId, canceled: await listCanceledDates(seriesId) };
      })
    ),
  ]);
  const byDate = buildCalendar({ month, events: events ?? [], children, campuses, sundaySchool });

  const arrow = "flex h-9 w-9 items-center justify-center rounded-full border border-[#CBD2D9] text-brand-navy";
  return (
    <div className="mx-auto max-w-[640px]">
      <h1 className="font-heading text-3xl font-semibold text-brand-navy">Calendar</h1>

      <div className={`${card} mt-4 p-3`}>
        <div className="flex items-center justify-between">
          {month > first ? (
            <Link href={`/calendar?month=${shiftMonth(month, -1)}`} aria-label="Previous month" className={arrow}>
              <ChevronLeft className="h-4 w-4" />
            </Link>
          ) : (
            <span className="h-9 w-9" />
          )}
          <h2 className="font-semibold text-brand-navy">{dayLabel(`${month}-01`, { month: "long", year: "numeric" })}</h2>
          {month < last ? (
            <Link href={`/calendar?month=${shiftMonth(month, 1)}`} aria-label="Next month" className={arrow}>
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
              const items = byDate.get(date) ?? [];
              const kinds = Array.from(new Set(items.map((item) => item.kind)));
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
                    {kinds.map((k) => (
                      <span key={k} className={`h-1.5 w-1.5 rounded-full ${DOT[k]}`} />
                    ))}
                  </span>
                </>
              );
              const box = "flex flex-col items-center py-1";
              return items.length ? (
                <a
                  key={date}
                  href={`#d-${date}`}
                  aria-label={`${dayLabel(date, { month: "long", day: "numeric" })}: ${items.map((item) => item.title).join(", ")}`}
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

        <div className="mt-2 flex flex-wrap justify-center gap-x-4 gap-y-1 border-t border-[#F0F2F5] pt-2 text-[11.5px] text-[#5B7185]">
          {LEGEND.map(([kind, label]) => (
            <span key={kind} className="flex items-center gap-1.5">
              <span className={`h-2 w-2 rounded-full ${DOT[kind]}`} />
              {label}
            </span>
          ))}
        </div>
      </div>

      {events === null && (
        <p role="alert" className="mt-3 rounded-lg bg-destructive/10 px-4 py-2.5 text-[13px] text-destructive">
          Events couldn&apos;t be loaded. Only birthdays are shown.
        </p>
      )}

      {byDate.size === 0 ? (
        <div className="mt-4">
          <EmptyState message="Nothing on the calendar this month." />
        </div>
      ) : (
        Array.from(byDate).map(([date, items]) => (
          <section key={date} id={`d-${date}`} className="mt-4 scroll-mt-20">
            <h3 className="text-[12.5px] font-semibold uppercase tracking-[0.06em] text-[#8A94A0]">
              {dayLabel(date, { weekday: "long", month: "short", day: "numeric" })}
            </h3>
            <ul className={`${card} mt-1.5 overflow-hidden`}>
              {items.map((item, i) => {
                const row = (
                  <>
                    <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${DOT[item.kind]}`} />
                    <span className="min-w-0">
                      <span
                        className={`block font-semibold text-brand-navy ${
                          item.kind === "sunday_school" && item.canceled ? "line-through" : ""
                        }`}
                      >
                        {item.title}
                      </span>
                      <span className="block text-[12.5px] text-[#5B7185]">
                        {item.kind === "birthday"
                          ? `Turns ${item.turning}`
                          : item.kind === "sunday_school" && item.canceled
                            ? "No class"
                            : item.time}
                      </span>
                    </span>
                  </>
                );
                return (
                  <li key={i} className="border-b border-[#F0F2F5] last:border-0">
                    {item.kind === "birthday" ? (
                      <Link href={`/my-class/${item.profileId}`} className="flex gap-3 px-4 py-3 hover:bg-[#F5F7F9]">
                        {row}
                      </Link>
                    ) : (
                      <div className="flex gap-3 px-4 py-3">{row}</div>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        ))
      )}
    </div>
  );
}
