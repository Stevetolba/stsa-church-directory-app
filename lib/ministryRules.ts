// ADR-0035: what each ministry may reach. Pure, so the Settings page, the API
// and tests share one set of defaults.

export const AUDIENCES = ["children_families", "adult_members", "team_only"] as const;
export type Audience = (typeof AUDIENCES)[number];

export const AUDIENCE_LABELS: Record<Audience, string> = {
  children_families: "Children and families",
  adult_members: "Adult members",
  team_only: "Own team only",
};

export interface MinistryAccess {
  audience: Audience;
  leadExport: boolean;
  leadEmail: boolean;
  // Whether plain volunteers see the audience. They never export or email.
  volunteerView: boolean;
}

// The ministries that make up Children and Youth. Compared by ministryKey, so
// "Tim's Tots" and "Tims Tots" are the same team.
const CHILDREN_AND_YOUTH = ["Tims Tots", "KATW", "The Wave Middle School", "The Wave High School"];

export function ministryKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

const CHILDREN_KEYS = new Set(CHILDREN_AND_YOUTH.map(ministryKey));

// What a ministry gets until an admin saves something else: Children and
// Youth keep today's access, everything else starts closed.
export function defaultAccess(name: string): MinistryAccess {
  const children = CHILDREN_KEYS.has(ministryKey(name));
  return {
    audience: children ? "children_families" : "team_only",
    leadExport: children,
    leadEmail: children,
    volunteerView: true,
  };
}
