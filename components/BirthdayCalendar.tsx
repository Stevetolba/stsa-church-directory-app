import { BirthdayRow } from "@/components/BirthdayAgenda";
import { EmptyState } from "@/components/EmptyState";
import { dayLabel, MonthCalendar } from "@/components/MonthCalendar";
import { birthdaysInMonth } from "@/lib/birthdays";
import type { Profile } from "@/types/profile";

export function BirthdayCalendar({
  profiles,
  ...calendar
}: {
  profiles: Profile[];
  month: string;
  first: string;
  last: string;
  today: string;
  hrefFor: (month: string) => string;
}) {
  const byDate = birthdaysInMonth(profiles, calendar.month);
  const days = new Map(
    Array.from(byDate, ([date, entries]) => [
      date,
      { dots: ["bg-[#D9822B]"], titles: entries.map((e) => `${e.profile.first_name} ${e.profile.last_name}`) },
    ])
  );

  return (
    <div className="max-w-[640px]">
      <MonthCalendar {...calendar} days={days} />
      {byDate.size === 0 ? (
        <div className="mt-4">
          <EmptyState message="No birthdays this month." />
        </div>
      ) : (
        Array.from(byDate, ([date, entries]) => (
          <section key={date} id={`d-${date}`} className="mt-4 scroll-mt-20">
            <h3 className="mb-2.5 text-[13px] font-semibold uppercase tracking-[0.04em] text-[#8A94A0]">
              {dayLabel(date, { weekday: "long", month: "long", day: "numeric" })}
            </h3>
            <div className="flex flex-col gap-2">
              {entries.map((entry) => (
                <BirthdayRow key={entry.profile.id} {...entry} />
              ))}
            </div>
          </section>
        ))
      )}
    </div>
  );
}
