"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Backpack,
  BarChart3,
  Cake,
  CalendarCheck,
  CalendarDays,
  ClipboardCheck,
  GraduationCap,
  HeartHandshake,
  Users,
} from "lucide-react";

const TABS = {
  // ADR-0042: volunteers with a class.
  class: [
    { href: "/my-class", label: "My Class", icon: Users },
    { href: "/outreach", label: "Outreach", icon: HeartHandshake },
    { href: "/calendar", label: "Calendar", icon: CalendarDays },
    { href: "/events", label: "Events", icon: CalendarCheck },
    { href: "/children", label: "Children", icon: Backpack },
    { href: "/training", label: "Training", icon: GraduationCap },
  ],
  admin: [
    { href: "/people", label: "People", icon: Users },
    { href: "/birthdays", label: "Birthdays", icon: Cake },
    { href: "/volunteers", label: "Volunteers", icon: HeartHandshake },
    { href: "/events", label: "Events", icon: CalendarCheck },
    { href: "/reports", label: "Reports", icon: BarChart3 },
    { href: "/settings/household-updates", label: "Updates", icon: ClipboardCheck },
  ],
};

// Phone navigation. Desktop keeps the sidebar, and the drawer still holds
// every screen.
export function TabBar({ variant }: { variant: keyof typeof TABS }) {
  const pathname = usePathname();
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-6 border-t border-[#DDE3E8] bg-white pb-[env(safe-area-inset-bottom)] lg:hidden"
    >
      {TABS[variant].map(({ href, label, icon: Icon }) => {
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
