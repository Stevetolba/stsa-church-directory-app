// ADR-0043: who may see a child's follow-up log, who may change an entry, and
// what counts as "contacted". Pure and client-safe.

import { childInClass, type ClassSpec } from "./classRules";
import type { Tier } from "./permissions";
import type { Profile } from "@/types/profile";

export const FOLLOW_UP_KINDS = ["call", "text", "visit", "in_person"] as const;
export type FollowUpKind = (typeof FOLLOW_UP_KINDS)[number];

export const FOLLOW_UP_KIND_LABELS: Record<FollowUpKind, string> = {
  call: "Call",
  text: "Text",
  visit: "Visit",
  in_person: "In person",
};

export const CONTACTED_WITHIN_DAYS = 30;

export interface FollowUp {
  id: string;
  childProfileId: string;
  authorEmail: string;
  authorName: string;
  contactedOn: string; // "YYYY-MM-DD"
  kind: FollowUpKind;
  note: string;
}

// An admin, a Team Lead with children access, or a volunteer with children
// access whose class the child is in.
export function canAccessFollowUps(
  viewer: { tier: Tier | null; childrenView: boolean; classes: ClassSpec[] },
  child: Profile
): boolean {
  if (child.household_role !== "child") return false;
  if (viewer.tier === "admin") return true;
  if (!viewer.childrenView) return false;
  if (viewer.tier === "team_lead") return true;
  return viewer.tier === "volunteer" && viewer.classes.some((c) => childInClass(child, c));
}

// Both assume the person already has access to the child's log.
export function canEditFollowUp(entry: { authorEmail: string }, email: string): boolean {
  return entry.authorEmail.toLowerCase() === email.toLowerCase();
}

export function canDeleteFollowUp(entry: { authorEmail: string }, email: string, tier: Tier | null): boolean {
  return tier === "admin" || canEditFollowUp(entry, email);
}

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
}

export interface ContactStatus {
  contacted: boolean;
  label: string;
}

// `last` is the newest contact date, if any; both dates are "YYYY-MM-DD".
export function contactStatus(last: string | undefined, today: string): ContactStatus {
  if (!last) return { contacted: false, label: "Never contacted" };
  const days = daysBetween(last, today);
  const ago =
    days <= 0 ? "today" : days === 1 ? "yesterday" : days < 14 ? `${days} days ago` : `${Math.floor(days / 7)} weeks ago`;
  return { contacted: days <= CONTACTED_WITHIN_DAYS, label: `Contacted ${ago}` };
}
