// Which tier a person's Subsplash fields give them. What a tier may do is in
// lib/permissions.ts.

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
