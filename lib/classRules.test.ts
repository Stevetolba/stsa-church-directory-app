import { describe, expect, it } from "vitest";
import { canAssignClass, childInClass, childrenInClasses, classLabel, onSundaySchoolTeam, type ClassManager, type ClassSpec } from "./classRules";
import type { Profile } from "@/types/profile";

const arlington45: ClassSpec = { campus: "Arlington", kind: "grade", low: 6, high: 7 };
const admin: ClassManager = { kind: "admin" };
const lead: ClassManager = { kind: "lead", campuses: ["Arlington"], teams: ["KATW"] };

describe("onSundaySchoolTeam", () => {
  it("accepts a member of any children's ministry, however it's spelled", () => {
    for (const team of ["Tim's Tots", "Tims Tots", "KATW", "The Wave Middle School", "the wave  high school"]) {
      expect(onSundaySchoolTeam(["Choir", team])).toBe(true);
    }
  });

  it("refuses everyone else", () => {
    expect(onSundaySchoolTeam([])).toBe(false);
    expect(onSundaySchoolTeam(["Choir", "Welcome"])).toBe(false);
  });
});

describe("canAssignClass", () => {
  it("lets an admin assign anything", () => {
    expect(canAssignClass(admin, [], { ...arlington45, campus: "Leesburg" })).toBe(true);
  });

  it("lets a KATW lead assign 4th–5th to a KATW volunteer", () => {
    expect(canAssignClass(lead, ["KATW", "Choir"], arlington45)).toBe(true);
  });

  it("refuses another campus, a grade outside the ministry, and ages", () => {
    expect(canAssignClass(lead, ["KATW"], { ...arlington45, campus: "Leesburg" })).toBe(false);
    expect(canAssignClass(lead, ["KATW"], { ...arlington45, low: 8, high: 8 })).toBe(false);
    expect(canAssignClass(lead, ["KATW"], { ...arlington45, low: 7, high: 8 })).toBe(false);
    expect(canAssignClass(lead, ["KATW"], { campus: "Arlington", kind: "age", low: 3, high: 5 })).toBe(false);
  });

  it("refuses volunteers outside the lead's ministries", () => {
    expect(canAssignClass(lead, ["Choir"], arlington45)).toBe(false);
  });

  it("uses only ministries the lead and volunteer share", () => {
    const both: ClassManager = { kind: "lead", campuses: ["Arlington"], teams: ["KATW", "The Wave Middle School"] };
    const spanning: ClassSpec = { campus: "Arlington", kind: "grade", low: 7, high: 8 };
    expect(canAssignClass(both, ["KATW", "The Wave Middle School"], spanning)).toBe(true);
    expect(canAssignClass(both, ["KATW"], spanning)).toBe(false);
  });

  it("gives Tim's Tots leads ages 3–5, however the name is punctuated", () => {
    const tots: ClassManager = { kind: "lead", campuses: ["Arlington"], teams: ["Tim’s Tots"] };
    expect(canAssignClass(tots, ["Tims Tots"], { campus: "Arlington", kind: "age", low: 3, high: 5 })).toBe(true);
    expect(canAssignClass(tots, ["Tims Tots"], { campus: "Arlington", kind: "age", low: 3, high: 6 })).toBe(false);
  });

  it("gives a lead with no campus nothing", () => {
    expect(canAssignClass({ ...lead, campuses: [] } as ClassManager, ["KATW"], arlington45)).toBe(false);
  });
});

const child = (over: Partial<Profile>): Profile =>
  ({
    id: "c",
    first_name: "A",
    last_name: "B",
    email: "",
    household_role: "child",
    status: "Member",
    campus: "Arlington",
    academic_grade_value: 6,
    created_at: "",
    updated_at: "",
    ...over,
  }) as Profile;

describe("childInClass", () => {
  const asOf = new Date(2026, 11, 31);

  it("matches campus and grade", () => {
    expect(childInClass(child({}), arlington45, asOf)).toBe(true);
    expect(childInClass(child({ campus: "Leesburg" }), arlington45, asOf)).toBe(false);
    expect(childInClass(child({ campus: "Leesburg", campuses: ["Leesburg", "Arlington"] }), arlington45, asOf)).toBe(true);
    expect(childInClass(child({ academic_grade_value: 8 }), arlington45, asOf)).toBe(false);
    expect(childInClass(child({ academic_grade_value: undefined }), arlington45, asOf)).toBe(false);
  });

  it("matches Tim's Tots by age", () => {
    const tots: ClassSpec = { campus: "Arlington", kind: "age", low: 3, high: 5 };
    const tot = (date_of_birth?: string) => child({ date_of_birth, academic_grade_value: undefined });
    expect(childInClass(tot("2023-12-31"), tots, asOf)).toBe(true);
    expect(childInClass(tot("2024-01-01"), tots, asOf)).toBe(false);
    expect(childInClass(tot(), tots, asOf)).toBe(false);
  });

  it("puts a 5-year-old Kindergartner in Kindergarten only", () => {
    const tots: ClassSpec = { campus: "Arlington", kind: "age", low: 3, high: 5 };
    const kindergarten: ClassSpec = { campus: "Arlington", kind: "grade", low: 2, high: 2 };
    const five = child({ date_of_birth: "2021-03-01", academic_grade_value: 2 });
    expect(childInClass(five, tots, asOf)).toBe(false);
    expect(childInClass(five, kindergarten, asOf)).toBe(true);
    expect(childInClass(child({ date_of_birth: "2021-03-01", academic_grade_value: 1 }), tots, asOf)).toBe(true);
  });

  it("leaves out adults", () => {
    expect(childInClass(child({ household_role: "parent" }), arlington45, asOf)).toBe(false);
  });

  it("takes Members and Regular Attendees only", () => {
    expect(childInClass(child({ status: "Regular Attendee" }), arlington45, asOf)).toBe(true);
    for (const status of ["Visitor", "Newcomer", "Former Attender"] as const) {
      expect(childInClass(child({ status }), arlington45, asOf)).toBe(false);
    }
  });

  it("lists each child once across overlapping classes", () => {
    expect(childrenInClasses([child({})], [arlington45, { ...arlington45, low: 2 }], asOf)).toHaveLength(1);
  });
});

describe("classLabel", () => {
  it("uses the class group's name, else the grades", () => {
    expect(classLabel(arlington45)).toBe("KATW (4th–5th)");
    expect(classLabel({ ...arlington45, low: 6, high: 6 })).toBe("4th Grade");
  });
});
