import { describe, expect, it } from "vitest";
import { missedInARow, sundayMarks } from "./classAttendance";

const dates = ["2026-12-27", "2026-12-06", "2026-12-20", "2026-12-13"];
const records = [
  { occurrenceDate: "2026-12-06", profileId: "me" },
  { occurrenceDate: "2026-12-13", profileId: "other" },
  { occurrenceDate: "2026-12-20", profileId: "other" },
];

describe("sundayMarks", () => {
  it("runs oldest first and keeps un-imported Sundays apart from absences", () => {
    expect(sundayMarks("me", dates, records).map((m) => m.status)).toEqual(["present", "absent", "absent", "no_data"]);
  });

  it("counts the latest misses in a row, skipping dates with no data", () => {
    expect(missedInARow(sundayMarks("me", dates, records))).toBe(2);
    expect(missedInARow(sundayMarks("other", dates, records))).toBe(0);
    expect(missedInARow(sundayMarks("me", dates, []))).toBe(0);
  });
});
