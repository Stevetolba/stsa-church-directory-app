"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Backpack,
  BarChart3,
  BookOpen,
  Cake,
  CalendarCheck,
  CalendarDays,
  ClipboardCheck,
  Contact,
  Fingerprint,
  GraduationCap,
  HeartHandshake,
  History,
  Home,
  KeyRound,
  LogOut,
  Menu,
  MessageCircle,
  Network,
  Settings2,
  Users,
  X,
} from "lucide-react";
import { signOutAction } from "@/app/(dashboard)/actions";
import type { Role } from "@/types/auth";

// Pixel values transcribed from the Member Directory mockup (design/README.md
// §Shared: Sidebar). Uses real Lucide icons in place of the mockup's
// placeholder CSS-shape icons (its own README notes those aren't meant to
// be recreated literally — "not SVGs or an icon font").
//
// No mobile app exists yet, so below the `lg` breakpoint this collapses to
// a top bar + slide-out drawer (same nav content) instead of the always-
// visible desktop rail — a stopgap responsive treatment, not a mobile
// redesign.

// ADR-0011: nav is role-scoped. Volunteers see Children, Events, and Reports
// (the latter scoped further to just Sunday School — lib/reportAccess.ts);
// staff/admin get the full directory plus everything volunteers see.
const NAV_ITEMS: Array<{
  href: string;
  label: string;
  icon: typeof Users;
  roles: Role[];
  // A "volunteer"-tier user only sees this item when their ministries give
  // them that access (ADR-0036).
  needs?: "showClass" | "showChildren" | "showRoster" | "showAdults";
}> = [
  // ADR-0042: anyone assigned a Sunday School class.
  { href: "/my-class", label: "My Class", icon: BookOpen, roles: ["admin", "staff", "volunteer"], needs: "showClass" },
  { href: "/outreach", label: "Outreach", icon: MessageCircle, roles: ["admin", "staff", "volunteer"], needs: "showClass" },
  { href: "/calendar", label: "Calendar", icon: CalendarDays, roles: ["admin", "staff", "volunteer"], needs: "showClass" },
  { href: "/people", label: "People", icon: Users, roles: ["admin", "staff"] },
  { href: "/households", label: "Households", icon: Home, roles: ["admin", "staff"] },
  { href: "/birthdays", label: "Birthdays", icon: Cake, roles: ["admin", "staff"] },
  {
    href: "/children",
    label: "Children and Youth",
    icon: Backpack,
    roles: ["admin", "staff", "volunteer"],
    needs: "showChildren",
  },
  // ADR-0037: admins already have People, so only others get this one.
  { href: "/directory", label: "Member Directory", icon: Contact, roles: ["volunteer"], needs: "showAdults" },
  {
    href: "/volunteers",
    label: "Volunteers",
    icon: HeartHandshake,
    roles: ["admin", "staff", "volunteer"],
    needs: "showRoster",
  },
  { href: "/events", label: "Events", icon: CalendarCheck, roles: ["admin", "staff", "volunteer"] },
  // Volunteers only ever get Sunday School reports, which follow children access.
  { href: "/reports", label: "Reports", icon: BarChart3, roles: ["admin", "staff", "volunteer"], needs: "showChildren" },
  // ADR-0023: Training is the one nav item a "learner" sees at all — every
  // role can reach it (admin/staff/volunteer use it same as a learner does).
  {
    href: "/training",
    label: "Training",
    icon: GraduationCap,
    roles: ["admin", "staff", "volunteer", "learner"],
  },
  { href: "/settings/training", label: "Manage Training", icon: Settings2, roles: ["admin"] },
  { href: "/settings/household-updates", label: "Household Updates", icon: ClipboardCheck, roles: ["admin"] },
  { href: "/settings/access", label: "User Access", icon: KeyRound, roles: ["admin"] },
  { href: "/settings/ministries", label: "Ministry Access", icon: Network, roles: ["admin"] },
  { href: "/settings/activity", label: "Activity Log", icon: History, roles: ["admin"] },
];

const ROLE_LABEL: Record<Role, string> = {
  admin: "Admin",
  staff: "Staff (View Only)",
  volunteer: "Volunteer (View Only)",
  learner: "Learner",
};

interface SidebarUser {
  name: string;
  role: Role;
  canEmailChildren?: boolean;
  showClass: boolean;
  showChildren: boolean;
  showRoster: boolean;
  showAdults: boolean;
}

function initialsOf(name: string): string {
  return name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();
}

function SidebarContent({
  user,
  appName,
  pathname,
  onNavigate,
}: {
  user: SidebarUser;
  appName: string;
  pathname: string;
  onNavigate?: () => void;
}) {
  // ADR-0017: a Team Lead is role "volunteer" under the hood (see
  // types/auth.ts) — canEmailChildren is the only thing distinguishing them,
  // so the label falls back to it rather than adding a new Role value just
  // for display purposes.
  const roleLabel =
    user.role === "volunteer" && user.canEmailChildren ? "Team Lead" : ROLE_LABEL[user.role];
  return (
    <>
      <Link href="/" onClick={onNavigate} className="mb-9 flex items-center gap-2.5 px-1">
        <div className="relative h-9 w-9 shrink-0 overflow-hidden rounded-full bg-white">
          <Image src="/stsa-logo.png" alt="STSA Church" fill sizes="36px" className="object-cover" />
        </div>
        <div>
          <div className="font-heading text-base font-semibold leading-tight text-brand-cream">
            {appName}
          </div>
          <div className="text-[11px] uppercase tracking-[0.04em] text-[#B9C4CF]">
            People Directory
          </div>
        </div>
      </Link>

      <div className="mb-2.5 ml-3 text-[11px] font-semibold uppercase tracking-[0.08em] text-[#7C8FA0]">
        Directory
      </div>
      <nav>
        {NAV_ITEMS.filter(
          (item) =>
            item.roles.includes(user.role) &&
            !(item.needs && (user.role === "volunteer" || item.needs === "showClass") && !user[item.needs])
        ).map(({ href, label, icon: Icon }) => {
          const active = pathname.startsWith(href);
          return (
            <Link
              key={href}
              href={href}
              onClick={onNavigate}
              className={`mb-0.5 flex items-center gap-[11px] rounded-[9px] px-3 py-2.5 text-[14.5px] transition-colors ${
                active
                  ? "bg-brand-sky/[0.18] font-bold text-brand-cream"
                  : "font-medium text-[#B7C3CF] hover:bg-white/5"
              }`}
            >
              <Icon className={`h-[18px] w-[18px] ${active ? "text-brand-sky" : "text-[#7C8FA0]"}`} />
              {label}
            </Link>
          );
        })}
      </nav>

      <div className="mt-auto border-t border-white/[0.12] pt-5">
        <Link
          href="/passkeys"
          onClick={onNavigate}
          className="mb-1 flex items-center gap-[11px] rounded-[9px] px-3 py-2 text-[13px] font-medium text-[#B7C3CF] hover:bg-white/5"
        >
          <Fingerprint className="h-4 w-4 text-[#7C8FA0]" />
          Face ID / Touch ID
        </Link>
        <div className="flex items-center gap-2.5 px-3 py-[9px]">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#2E4E6E] text-[11px] font-bold text-[#8FD9FA]">
            {initialsOf(user.name)}
          </div>
          <div className="min-w-0">
            <div className="truncate text-[13px] font-semibold text-brand-cream">{user.name}</div>
            <div className="text-[11.5px] text-[#8FA1B2]">{roleLabel}</div>
          </div>
          <form action={signOutAction} className="ml-auto">
            <button
              type="submit"
              aria-label="Sign out"
              className="rounded p-1 text-[#8FA1B2] transition-colors hover:text-brand-cream"
            >
              <LogOut className="h-3.5 w-3.5" />
            </button>
          </form>
        </div>
      </div>
    </>
  );
}

export function Sidebar({ user }: { user: SidebarUser }) {
  const pathname = usePathname();
  const appName = process.env.NEXT_PUBLIC_APP_NAME ?? "STSA Church Directory";
  const [drawerOpen, setDrawerOpen] = useState(false);

  // Auto-close the drawer whenever navigation happens (covers taps on a
  // nav link as well as back/forward).
  useEffect(() => {
    setDrawerOpen(false);
  }, [pathname]);

  return (
    <>
      {/* Mobile top bar — replaces the desktop rail below `lg`. */}
      <header className="flex items-center justify-between bg-brand-navy px-4 py-3 lg:hidden">
        <Link href="/" className="flex items-center gap-2.5">
          <div className="relative h-8 w-8 shrink-0 overflow-hidden rounded-full bg-white">
            <Image src="/stsa-logo.png" alt="STSA Church" fill sizes="32px" className="object-cover" />
          </div>
          <div className="font-heading text-[15px] font-semibold leading-tight text-brand-cream">
            {appName}
          </div>
        </Link>
        <button
          type="button"
          aria-label="Open menu"
          onClick={() => setDrawerOpen(true)}
          className="rounded p-1.5 text-brand-cream"
        >
          <Menu className="h-5 w-5" />
        </button>
      </header>

      {/* Mobile drawer + backdrop */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <button
            type="button"
            aria-label="Close menu"
            onClick={() => setDrawerOpen(false)}
            className="absolute inset-0 bg-black/40"
          />
          <aside className="relative flex h-full w-[248px] max-w-[85vw] flex-col bg-brand-navy px-5 py-7">
            <button
              type="button"
              aria-label="Close menu"
              onClick={() => setDrawerOpen(false)}
              className="absolute right-3 top-3 rounded p-1.5 text-brand-cream"
            >
              <X className="h-5 w-5" />
            </button>
            <SidebarContent
              user={user}
              appName={appName}
              pathname={pathname}
              onNavigate={() => setDrawerOpen(false)}
            />
          </aside>
        </div>
      )}

      {/* Desktop rail — always visible at `lg` and up. */}
      <aside className="hidden w-[248px] shrink-0 flex-col bg-brand-navy px-5 py-7 lg:flex">
        <SidebarContent user={user} appName={appName} pathname={pathname} />
      </aside>
    </>
  );
}
