// ADR-0042: the signed-in volunteer's class — the children in their assigned
// classes, with parent contacts and recent Sunday attendance. Server only.

import { listCheckInsForSeries } from "./attendance";
import { listHeldOccurrences } from "./canceledClasses";
import { listClassAssignments, type ClassAssignment } from "./classAssignments";
import { missedInARow, sundayMarks, type SundayMark } from "./classAttendance";
import { childInClass } from "./classRules";
import { churchToday } from "./churchTime";
import type { PermissionUser } from "./permissions";
import { SUNDAY_SCHOOL_SERIES_BY_CAMPUS } from "./reportAccess";
import { attachParentContacts, FULL_ROSTER_PAGE_SIZE, searchProfiles, type ChildWithParents } from "./subsplash";
import { getScope } from "./viewerScope";
import type { Campus, Profile } from "@/types/profile";

const SUNDAYS_SHOWN = 4;

// The mock fixtures (lib/mockData.ts) use their own series ids.
const MOCK_SERIES: Record<Campus, string> = { Arlington: "series-ss-arlington", Leesburg: "series-ss-leesburg" };
const seriesFor = (campus: Campus) =>
  (process.env.SUBSPLASH_USE_MOCK !== "false" ? MOCK_SERIES : SUNDAY_SCHOOL_SERIES_BY_CAMPUS)[campus];

export interface ClassKid {
  profile: ChildWithParents;
  marks: SundayMark[];
  missed: number;
}

export interface MyClass {
  classes: ClassAssignment[];
  // Most Sundays missed in a row first, then by name.
  kids: ClassKid[];
}

type Viewer = (PermissionUser & { profileId?: string }) | undefined;

// The viewer's classes, or none if they may not see children (ADR-0036) —
// an assignment alone grants nothing.
export async function myClasses(user: Viewer): Promise<ClassAssignment[]> {
  if (!user?.profileId || !(await getScope(user)).childrenView) return [];
  try {
    return await listClassAssignments(user.profileId);
  } catch (err) {
    // Keeps every page working if the table isn't there yet.
    console.error("Failed to load class assignments", err);
    return [];
  }
}

async function recentSundays(campus: Campus) {
  const seriesId = seriesFor(campus);
  const today = churchToday();
  const to = [today.getFullYear(), today.getMonth() + 1, today.getDate()]
    .map((n) => String(n).padStart(2, "0"))
    .join("-");
  const dates = (await listHeldOccurrences(seriesId, { to, limit: SUNDAYS_SHOWN })).map((o) => o.occurrence_date);
  const oldest = dates[dates.length - 1];
  const records = oldest ? await listCheckInsForSeries(seriesId, oldest, to) : [];
  return { dates, records };
}

export async function loadMyClass(user: Viewer): Promise<MyClass | null> {
  const classes = await myClasses(user);
  if (classes.length === 0) return null;

  const { profiles } = await searchProfiles({ pageSize: FULL_ROSTER_PAGE_SIZE });
  const campusOf = (p: Profile) => classes.find((c) => childInClass(p, c))?.campus;
  const children = profiles.filter((p) => campusOf(p));

  const campuses = Array.from(new Set(classes.map((c) => c.campus)));
  const [withParents, sundays] = await Promise.all([
    attachParentContacts(children),
    Promise.all(campuses.map(recentSundays)),
  ]);
  const byCampus = new Map(campuses.map((c, i) => [c, sundays[i]]));

  const kids = withParents.map((profile) => {
    const { dates, records } = byCampus.get(campusOf(profile)!)!;
    const marks = sundayMarks(profile.id, dates, records);
    return { profile, marks, missed: missedInARow(marks) };
  });
  kids.sort(
    (a, b) =>
      b.missed - a.missed ||
      a.profile.first_name.localeCompare(b.profile.first_name) ||
      a.profile.last_name.localeCompare(b.profile.last_name)
  );
  return { classes, kids };
}
