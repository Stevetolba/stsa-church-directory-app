// ADR-0042: the signed-in volunteer's class — the children in their assigned
// classes, with parent contacts and recent Sunday attendance. Server only.

import { listCheckInsForSeries } from "./attendance";
import { listHeldOccurrences } from "./canceledClasses";
import { listClassAssignments, type ClassAssignment } from "./classAssignments";
import { missedInARow, sundayMarks, type SundayMark } from "./classAttendance";
import { childInClass } from "./classRules";
import { churchTodayKey } from "./churchTime";
import { contactStatus, type ContactStatus } from "./followUpRules";
import { lastContactDates } from "./followUps";
import type { PermissionUser } from "./permissions";
import { SUNDAY_SCHOOL_SERIES_BY_CAMPUS } from "./reportAccess";
import { attachParentContacts, FULL_ROSTER_PAGE_SIZE, searchProfiles, type ChildWithParents } from "./subsplash";
import { getScope } from "./viewerScope";
import type { Campus, Profile } from "@/types/profile";

const SUNDAYS_SHOWN = 4;

// The mock fixtures (lib/mockData.ts) use their own series ids.
const MOCK_SERIES: Record<Campus, string> = { Arlington: "series-ss-arlington", Leesburg: "series-ss-leesburg" };
export const sundaySchoolSeries = (campus: Campus) =>
  (process.env.SUBSPLASH_USE_MOCK !== "false" ? MOCK_SERIES : SUNDAY_SCHOOL_SERIES_BY_CAMPUS)[campus];

export interface ClassKid {
  profile: ChildWithParents;
  marks: SundayMark[];
  missed: number;
  // Undefined when the follow-up log can't be read.
  contact?: ContactStatus;
  lastContact?: string;
}

export interface MyClass {
  classes: ClassAssignment[];
  // Most Sundays missed in a row first, then by name.
  kids: ClassKid[];
  contactsAvailable: boolean;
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
  const seriesId = sundaySchoolSeries(campus);
  const to = churchTodayKey();
  const dates = (await listHeldOccurrences(seriesId, { to, limit: SUNDAYS_SHOWN })).map((o) => o.occurrence_date);
  const oldest = dates[dates.length - 1];
  const records = oldest ? await listCheckInsForSeries(seriesId, oldest, to) : [];
  return { dates, records };
}

export async function classChildren(classes: ClassAssignment[]): Promise<Profile[]> {
  const { profiles } = await searchProfiles({ pageSize: FULL_ROSTER_PAGE_SIZE });
  return profiles.filter((p) => classes.some((c) => childInClass(p, c)));
}

export async function loadMyClass(user: Viewer): Promise<MyClass | null> {
  const classes = await myClasses(user);
  if (classes.length === 0) return null;

  const campusOf = (p: Profile) => classes.find((c) => childInClass(p, c))?.campus;
  const children = await classChildren(classes);

  const campuses = Array.from(new Set(classes.map((c) => c.campus)));
  const [withParents, sundays, contacts] = await Promise.all([
    attachParentContacts(children),
    Promise.all(campuses.map(recentSundays)),
    lastContactDates(children.map((c) => c.id)).catch((err) => {
      // The rest of the class still shows if the log can't be read.
      console.error("Failed to load follow-up dates", err);
      return null;
    }),
  ]);
  const today = churchTodayKey();
  const byCampus = new Map(campuses.map((c, i) => [c, sundays[i]]));

  const kids = withParents.map((profile) => {
    const { dates, records } = byCampus.get(campusOf(profile)!)!;
    const marks = sundayMarks(profile.id, dates, records);
    const lastContact = contacts?.get(profile.id);
    const contact = contacts ? contactStatus(lastContact, today) : undefined;
    return { profile, marks, missed: missedInARow(marks), contact, lastContact };
  });
  kids.sort(
    (a, b) =>
      b.missed - a.missed ||
      a.profile.first_name.localeCompare(b.profile.first_name) ||
      a.profile.last_name.localeCompare(b.profile.last_name)
  );
  return { classes, kids, contactsAvailable: contacts !== null };
}
