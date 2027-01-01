import Link from "next/link";

// List / Calendar switch. The choice lives in the URL so it survives a reload
// and the back button.
export function ViewToggle({ calendar, listHref, calendarHref }: { calendar: boolean; listHref: string; calendarHref: string }) {
  const option = (label: string, href: string, active: boolean) => (
    <Link
      href={href}
      replace
      scroll={false}
      aria-current={active ? "page" : undefined}
      className={`rounded-full px-3.5 py-1.5 text-[13px] font-semibold ${
        active ? "bg-brand-navy text-brand-cream" : "text-[#5B7185]"
      }`}
    >
      {label}
    </Link>
  );
  return (
    <div className="inline-flex gap-1 rounded-full border border-[#CBD2D9] bg-white p-1">
      {option("List", listHref, !calendar)}
      {option("Calendar", calendarHref, calendar)}
    </div>
  );
}
