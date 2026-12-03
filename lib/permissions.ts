// ADR-0034: the one table of who may do what. Pure and Edge-safe (no auth,
// Subsplash or DB imports) so guards, server components and middleware can
// all ask the same question.

import type { Role } from "@/types/auth";

export type Capability =
  | "children.view" // Children and Youth directory, and children's care notes
  | "people.view" // full People/Households directory, and emailing from it
  | "contacts.export" // bulk parent contacts
  | "email.send" // emailing parents
  | "roster.view"
  | "roster.edit"
  | "reports.view" // Sunday School attendance reports
  | "reports.all" // every attendance report
  | "training";

export type Tier = "admin" | "team_lead" | "volunteer" | "learner";

export interface PermissionUser {
  role?: Role;
  canEmailChildren?: boolean; // DirectoryRole "Team Lead" (ADR-0017)
  ministries?: string[]; // the person's Subsplash Ministry teams
}

const VOLUNTEER: Capability[] = ["children.view", "reports.view", "training"];

const GRANTS: Record<Tier, ReadonlySet<Capability>> = {
  admin: new Set<Capability>([
    ...VOLUNTEER,
    "people.view",
    "contacts.export",
    "email.send",
    "roster.view",
    "roster.edit",
    "reports.all",
  ]),
  team_lead: new Set<Capability>([...VOLUNTEER, "contacts.export", "email.send", "roster.view"]),
  volunteer: new Set<Capability>(VOLUNTEER),
  learner: new Set<Capability>(["training"]),
};

// "staff" is never assigned any more (lib/roles.ts) and counts as admin.
export function tierOf(user: PermissionUser | undefined): Tier | null {
  switch (user?.role) {
    case "admin":
    case "staff":
      return "admin";
    case "volunteer":
      return user.canEmailChildren ? "team_lead" : "volunteer";
    case "learner":
      return "learner";
    default:
      return null;
  }
}

// With a `ministry`, also requires the person to belong to it (admins don't
// need to). No route passes one yet — enforcement by ministry comes with the
// per-ministry settings.
export function can(user: PermissionUser | undefined, capability: Capability, ministry?: string): boolean {
  const tier = tierOf(user);
  if (!tier || !GRANTS[tier].has(capability)) return false;
  if (ministry === undefined || tier === "admin") return true;
  return !!user?.ministries?.includes(ministry);
}

// Which ministries a capability reaches: "all" for admins, the person's own
// for anyone else who holds it, none otherwise.
export function scopeFor(user: PermissionUser | undefined, capability: Capability): "all" | string[] {
  if (!can(user, capability)) return [];
  return tierOf(user) === "admin" ? "all" : (user?.ministries ?? []);
}
