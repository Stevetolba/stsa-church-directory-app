import { describe, expect, it } from "vitest";
import { isAdultMember, toAdultMember } from "./audience";
import type { Profile } from "@/types/profile";

const base: Profile = {
  id: "p1",
  first_name: "Ada",
  last_name: "Lane",
  email: "ada@example.test",
  status: "Member",
  created_at: "2020-01-01",
  updated_at: "2020-01-01",
};
const asOf = new Date(2026, 5, 1);
const adult = (extra: Partial<Profile>) => isAdultMember({ ...base, ...extra }, asOf);

describe("isAdultMember", () => {
  it("takes Members and Regular Attendees only", () => {
    expect(adult({})).toBe(true);
    expect(adult({ status: "Regular Attendee" })).toBe(true);
    for (const status of ["Visitor", "Newcomer", "Former Attender"] as const) {
      expect(adult({ status })).toBe(false);
    }
  });

  it("leaves out children by household role, age or grade", () => {
    expect(adult({ household_role: "child", date_of_birth: "1990-01-01" })).toBe(false);
    expect(adult({ date_of_birth: "2008-06-02" })).toBe(false);
    expect(adult({ date_of_birth: "2008-06-01" })).toBe(true);
    expect(adult({ academic_grade_value: 9 })).toBe(false);
    expect(adult({ academic_grade_value: 9, date_of_birth: "2000-01-01" })).toBe(true);
  });
});

describe("toAdultMember", () => {
  it("drops everything but name, contact and campus", () => {
    const row = toAdultMember({
      ...base,
      phone_number: "555",
      campus: "Arlington",
      date_of_birth: "1990-01-01",
      address: "1 Main St",
      care_notes: "x",
      allergy_notes: "y",
      household_id: "h1",
    });
    expect(Object.keys(row).sort()).toEqual([
      "campuses",
      "email",
      "first_name",
      "id",
      "last_name",
      "phone_number",
    ]);
  });
});
