import { describe, expect, it } from "vitest";
import { expandRecipients, isMinor } from "./bulkRecipients";
import type { Profile } from "@/types/profile";

const asOf = new Date(2026, 0, 1);

function person(id: string, extra: Partial<Profile> = {}): Profile {
  return { id, first_name: id, last_name: "X", email: `${id}@example.com`, status: "Member", ...extra } as Profile;
}

const mum = person("mum", { household_id: "h", household_role: "guardian", date_of_birth: "1985-01-01" });
const dad = person("dad", { household_id: "h", household_role: "parent", email: "" });
const kid = person("kid", { household_id: "h", household_role: "child", date_of_birth: "2015-01-01" });
const grown = person("grown", { household_id: "h", household_role: "child", date_of_birth: "2000-01-01" });
const orphan = person("orphan", { date_of_birth: "2012-01-01" });
const all = [mum, dad, kid, grown, orphan];

describe("isMinor", () => {
  it("goes by age first, then household role", () => {
    expect(isMinor(kid, asOf)).toBe(true);
    expect(isMinor(grown, asOf)).toBe(false);
    expect(isMinor(person("a", { household_role: "child" }), asOf)).toBe(true);
    expect(isMinor(person("b"), asOf)).toBe(false);
  });
});

describe("expandRecipients", () => {
  it("replaces a child with both parents, once each", () => {
    const result = expandRecipients(["kid", "mum"], all, asOf);
    expect(result.profileIds.sort()).toEqual(["dad", "mum"]);
    expect(result.emails).toEqual(["mum@example.com"]);
    expect(result.unreachable).toBe(0);
  });

  it("keeps adults, skips unknown ids and counts unreachable children", () => {
    const result = expandRecipients(["grown", "orphan", "nobody"], all, asOf);
    expect(result.profileIds).toEqual(["grown"]);
    expect(result.emails).toEqual(["grown@example.com"]);
    expect(result.unreachable).toBe(1);
  });
});
