import { describe, expect, it } from "vitest";
import { buildCampusReport,
  buildWeekBirthdays, reportWeekFor, recipientsFor } from "./weeklyAttendanceReport";
import { buildWeeklyAttendanceEmail } from "./attendanceReportEmail";
import { defaultAccess } from "./ministryRules";
import { SUNDAY_SCHOOL_PRESETS_BY_CAMPUS } from "./sundaySchoolGroups";
import type { CheckInRecord } from "@/types/attendance";
import type { Profile } from "@/types/profile";

describe("reportWeekFor", () => {
  it("is outside the window before Wednesday noon ET", () => {
    // Wed 2026-11-04 11:59 EST = 16:59 UTC
    expect(reportWeekFor(new Date("2026-11-04T16:59:00Z")).isSendWindow).toBe(false);
    expect(reportWeekFor(new Date("2026-11-04T17:00:00Z")).isSendWindow).toBe(true);
  });
  it("covers Thursday–Saturday and excludes Sunday–Tuesday", () => {
    expect(reportWeekFor(new Date("2026-11-05T15:00:00Z")).isSendWindow).toBe(true);
    expect(reportWeekFor(new Date("2026-11-07T15:00:00Z")).isSendWindow).toBe(true);
    expect(reportWeekFor(new Date("2026-11-08T15:00:00Z")).isSendWindow).toBe(false);
    expect(reportWeekFor(new Date("2026-11-03T15:00:00Z")).isSendWindow).toBe(false);
  });
  it("reports the Sunday just past and its month (EDT week)", () => {
    // Wed 2026-10-07 noon EDT = 16:00 UTC
    const w = reportWeekFor(new Date("2026-10-07T16:00:00Z"));
    expect(w).toEqual({ sunday: "2026-10-04", monthFrom: "2026-10-01", isSendWindow: true });
  });
  it("uses the prior month when the Sunday is at month end", () => {
    const w = reportWeekFor(new Date("2026-12-02T17:00:00Z"));
    expect(w.sunday).toBe("2026-11-29");
    expect(w.monthFrom).toBe("2026-11-01");
  });
});

function rec(profileId: string, name: string, date: string, isChild = true): CheckInRecord {
  return { id: `${profileId}${date}`, seriesId: "s", eventId: "e", occurrenceDate: date, profileId, displayName: name, isChild, checkedInAt: "", checkedInBy: "x", method: "subsplash", isGuest: false };
}
const profile = (id: string, extra: Partial<Profile>): Profile =>
  ({ id, first_name: id, last_name: "", email: "", status: "Member", ...extra }) as Profile;

describe("buildCampusReport", () => {
  const dates = ["2026-11-01", "2026-11-08"];
  const sunday = "2026-11-08";
  const profiles = new Map<string, Profile>([
    ["a", profile("a", { academic_grade: "K", academic_grade_value: 2 })],
    ["b", profile("b", { academic_grade: "1st", academic_grade_value: 3 })],
    ["t", profile("t", { date_of_birth: "2022-01-01" })],
  ]);
  const records = [
    rec("a", "Ann", "2026-11-01"),
    rec("a", "Ann", "2026-11-08"),
    rec("b", "Ben", "2026-11-01"),
    rec("t", "Tot", "2026-11-08"),
    rec("p", "Parent", "2026-11-08", false),
  ];
  const report = buildCampusReport(records, dates, profiles, SUNDAY_SCHOOL_PRESETS_BY_CAMPUS.Arlington, sunday);
  const section = (label: string) => report.sections.find((s) => s.label.startsWith(label))!;

  it("buckets children by grade and age, excluding adults", () => {
    expect(section("KATW (K–1st)").people.map((p) => p.displayName)).toEqual(["Ann", "Ben"]);
    expect(section("Tim's Tots").people.map((p) => p.displayName)).toEqual(["Tot"]);
    expect(section("All Sunday School").people.map((p) => p.displayName)).toEqual(["Ann", "Tot", "Ben"]);
  });
  it("sorts last-Sunday attendees first and counts them", () => {
    expect(section("KATW (K–1st)").cameLastSunday).toBe(1);
    expect(section("All Sunday School").cameLastSunday).toBe(2);
    expect(section("KATW (K–1st)").people[0].attendedDates).toHaveLength(2);
  });
});

describe("recipientsFor", () => {
  const at = { campus: "Arlington" as const, directory_access: true };
  const roster = [
    profile("1", { ...at, directory_role: "Team Lead", email: "a@x.org" }),
    profile("2", { ...at, directory_role: "Team Lead", email: "A@x.org" }),
    profile("3", { ...at, directory_role: "Team Lead", campus: "Leesburg", email: "b@x.org" }),
    profile("4", { ...at, directory_role: "Volunteer", email: "c@x.org", teams: ["KATW"] }),
    profile("5", { ...at, directory_role: "Volunteer", email: "d@x.org", teams: ["Welcome"] }),
    profile("6", { ...at, directory_role: "Volunteer", email: "e@x.org" }),
    profile("7", { ...at, directory_access: false, email: "f@x.org", teams: ["KATW"] }),
    profile("8", { ...at, directory_role: "Team Lead", email: "" }),
  ];
  it("keeps campus Team Leads and children's ministry volunteers", () => {
    expect(recipientsFor("Arlington", roster, defaultAccess).map((p) => p.id)).toEqual(["1", "4"]);
  });
  it("leaves volunteers out when their ministry disallows viewing", () => {
    const closed = (name: string) => ({ ...defaultAccess(name), volunteerView: false });
    expect(recipientsFor("Arlington", roster, closed).map((p) => p.id)).toEqual(["1"]);
  });
  it("emails only Team Leads when settings can't be read", () => {
    expect(recipientsFor("Arlington", roster, null).map((p) => p.id)).toEqual(["1"]);
  });
});

describe("buildWeeklyAttendanceEmail", () => {
  it("escapes names, leads with birthdays and has one section per band", () => {
    const kid = profile("a", { academic_grade_value: 2 });
    const report = buildCampusReport([rec("a", "<b>Ann</b>", "2026-11-08")], ["2026-11-08"], new Map([["a", kid]]), SUNDAY_SCHOOL_PRESETS_BY_CAMPUS.Leesburg, "2026-11-08");
    const { subject, html } = buildWeeklyAttendanceEmail({ campus: "Leesburg", report, reportUrl: "https://x.test/r", logoUrl: "https://x.test/l.png" });
    expect(subject).toContain("1 came");
    expect(html).toContain("&lt;b&gt;Ann");
    expect(html).not.toContain("<b>Ann");
    expect((html.match(/<h3 /g) ?? []).length).toBe(6); // birthdays + 5 bands
    expect(html).not.toContain("All Sunday School");
    expect(html.indexOf("birthdays</h3>")).toBeLessThan(html.indexOf("Tim's Tots") === -1 ? html.indexOf("Tim&#39;s Tots") : html.indexOf("Tim's Tots"));
    expect(html).toContain("Children's birthdays");
  });
  it("lists children's birthdays for each week", () => {
    const kid = profile("k", { household_role: "child", date_of_birth: "2016-11-10", first_name: "Kay", last_name: "Lee" });
    const weeks = buildWeekBirthdays(["2026-11-01", "2026-11-08"], [kid]);
    expect(weeks[0].children).toEqual([]);
    expect(weeks[1].children).toEqual([{ name: "Kay Lee", date: "2026-11-10", turning: 10 }]);
  });
});
