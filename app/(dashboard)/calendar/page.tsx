import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { recordAccessEvent } from "@/lib/accessLog";
import { listCanceledDates } from "@/lib/canceledClasses";
import { buildCalendar, shiftMonth, type CalendarItem } from "@/lib/classCalendar";
import { churchTodayKey } from "@/lib/churchTime";
import { listEvents } from "@/lib/events";
import { classChildren, myClasses, sundaySchoolSeries } from "@/lib/myClass";
import { EmptyState } from "@/components/EmptyState";
import { calendarCard, dayLabel, MonthCalendar } from "@/components/MonthCalendar";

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

  const days = new Map(
    Array.from(byDate, ([date, items]) => [
      date,
      {
        dots: Array.from(new Set(items.map((item) => DOT[item.kind]))),
        titles: items.map((item) => item.title),
      },
    ])
  );
  return (
    <div className="mx-auto max-w-[640px]">
      <h1 className="font-heading text-3xl font-semibold text-brand-navy">Calendar</h1>

      <div className="mt-4">
        <MonthCalendar
          month={month}
          first={first}
          last={last}
          today={today}
          days={days}
          legend={LEGEND.map(([kind, label]) => ({ dot: DOT[kind], label }))}
          hrefFor={(shown) => `/calendar?month=${shown}`}
        />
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
            <ul className={`${calendarCard} mt-1.5 overflow-hidden`}>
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
