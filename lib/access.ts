// Pure permission rules, kept free of auth/Subsplash imports so they're
// testable and usable from both guards and server components.

import type { Role } from "@/types/auth";
import type { DirectoryRole } from "@/types/profile";

export interface Access {
  role: Role;
  canEmailChildren: boolean;
}

// The tier a personal-email person gets from their Subsplash fields
// (ADR-0010/0017/0023), or null when nothing grants them access any more.
export function deriveAccess(resolved: { hasAccess: boolean; role?: DirectoryRole }): Access | null {
  const { hasAccess, role } = resolved;
  if (role === "Admin") return { role: "admin", canEmailChildren: false };
  if (role === "Team Lead") return { role: "volunteer", canEmailChildren: true };
  if (role === "Learner" && !hasAccess) return { role: "learner", canEmailChildren: false };
  return hasAccess ? { role: "volunteer", canEmailChildren: false } : null;
}

// Who may email parents or export their contact details: admin/staff, plus
// a Team Lead.
export function canContactParents(user: { role?: Role; canEmailChildren?: boolean } | undefined): boolean {
  if (!user) return false;
  if (user.role === "admin" || user.role === "staff") return true;
  return user.role === "volunteer" && !!user.canEmailChildren;
}
