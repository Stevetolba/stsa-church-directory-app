"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Baby, CalendarCheck, CalendarDays, GraduationCap, HeartHandshake, Users } from "lucide-react";

const TABS = [
  { href: "/my-class", label: "My Class", icon: Users },
  { href: "/outreach", label: "Outreach", icon: HeartHandshake },
  { href: "/calendar", label: "Calendar", icon: CalendarDays },
  { href: "/events", label: "Events", icon: CalendarCheck },
  { href: "/children", label: "Children", icon: Baby },
  { href: "/training", label: "Training", icon: GraduationCap },
];

// ADR-0042: phone navigation for volunteers with a class. Desktop keeps the
// sidebar.
export function ClassTabBar() {
  const pathname = usePathname();
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-6 border-t border-[#DDE3E8] bg-white pb-[env(safe-area-inset-bottom)] lg:hidden"
    >
      {TABS.map(({ href, label, icon: Icon }) => {
        const active = pathname.startsWith(href);
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={`flex flex-col items-center gap-0.5 py-2 text-[11px] ${
              active ? "font-bold text-brand-navy" : "font-medium text-[#5B7185]"
            }`}
          >
            <Icon className="h-5 w-5" />
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
