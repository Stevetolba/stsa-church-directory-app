import { describe, expect, it } from "vitest";
import {
  dashboardDateLabel,
  isSundayDate,
  isZip,
  lastSundayBefore,
  parseAttendanceTotal,
} from "./weeklyAttendanceSync";

const NY = "America/New_York";

describe("lastSundayBefore", () => {
  it("gives yesterday on a Monday at noon", () => {
    expect(lastSundayBefore(new Date("2026-11-30T17:00:00Z"), NY)).toBe("2026-11-29");
  });

  it("gives the same Sunday for a run later that week", () => {
    expect(lastSundayBefore(new Date("2026-12-05T17:00:00Z"), NY)).toBe("2026-11-29");
  });

  it("gives the previous week when run on a Sunday", () => {
    expect(lastSundayBefore(new Date("2026-11-29T17:00:00Z"), NY)).toBe("2026-11-22");
  });

  it("uses the org's calendar date, not UTC's", () => {
    // 9pm Sunday in New York is already Monday in UTC.
    expect(lastSundayBefore(new Date("2026-11-30T02:00:00Z"), NY)).toBe("2026-11-22");
  });

  it("is unaffected by the DST change", () => {
    expect(lastSundayBefore(new Date("2026-11-02T17:00:00Z"), NY)).toBe("2026-11-01");
  });
});

describe("isSundayDate", () => {
  it("accepts only real Sundays", () => {
    expect(isSundayDate("2026-11-29")).toBe(true);
    expect(isSundayDate("2026-11-30")).toBe(false);
    expect(isSundayDate("2026-02-30")).toBe(false);
    expect(isSundayDate("11/29/2026")).toBe(false);
  });
});

describe("isZip", () => {
  it("recognizes the ZIP magic bytes", () => {
    expect(isZip(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x00]))).toBe(true);
    expect(isZip(new TextEncoder().encode("Event Date,Session\n"))).toBe(false);
  });
});

describe("dashboardDateLabel", () => {
  it("matches the series report table's wording", () => {
    expect(dashboardDateLabel("2026-11-01")).toBe("November 1, 2026");
  });
});

describe("parseAttendanceTotal", () => {
  it("reads counts, including thousands", () => {
    expect(parseAttendanceTotal(" 0 ")).toBe(0);
    expect(parseAttendanceTotal("1,024")).toBe(1024);
  });

  it("rejects anything that isn't a count", () => {
    expect(parseAttendanceTotal("")).toBeNull();
    expect(parseAttendanceTotal("—")).toBeNull();
    expect(parseAttendanceTotal("1,2")).toBeNull();
  });
});
