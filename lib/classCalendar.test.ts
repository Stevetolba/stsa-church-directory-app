import { describe, expect, it } from "vitest";
import { buildCalendar, CHILDREN_YOUTH_CALENDAR_ID as CY, eventIsForCampus, monthGrid, shiftMonth } from "./classCalendar";
import type { AppEvent } from "@/types/event";
import type { Profile } from "@/types/profile";

function event(title: string, date: string, extra: Partial<AppEvent> = {}): AppEvent {
  return {
    id: title + date,
    series_id: title,
    title,
    start_at: `${date}T16:30:00Z`,
    timezone: "America/New_York",
    all_day: false,
    occurrence_date: date,
    source: "standard",
    status: "published",
    check_in_enabled: false,
    sessions: [],
    calendar_ids: [CY],
    ...extra,
  };
}

const child = (id: string, dob: string) =>
  ({ id, first_name: id, last_name: "K", date_of_birth: dob }) as Profile;

describe("eventIsForCampus", () => {
  it("reads the campus from the title", () => {
    expect(eventIsForCampus("LB KATW Pumpkin Decoration", ["Arlington"])).toBe(false);
    expect(eventIsForCampus("LB KATW Pumpkin Decoration", ["Leesburg"])).toBe(true);
    expect(eventIsForCampus("ARL WAVE Hangout", ["Arlington"])).toBe(true);
    expect(eventIsForCampus("BSG Nights - MS Leesburg", ["Arlington"])).toBe(false);
    expect(eventIsForCampus("Kids Hymns Class", ["Arlington"])).toBe(true);
    // "LB" only as its own word.
    expect(eventIsForCampus("Bulbs planting", ["Arlington"])).toBe(true);
  });
});

describe("month helpers", () => {
  it("steps across years and pads weeks", () => {
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(shiftMonth("2027-01", -1)).toBe("2026-12");
    const weeks = monthGrid("2027-01"); // Jan 1 2027 is a Friday
    expect(weeks[0].slice(4, 6)).toEqual([null, "2027-01-01"]);
    expect(weeks.every((w) => w.length === 7)).toBe(true);
    expect(weeks.flat().filter(Boolean)).toHaveLength(31);
  });
});

describe("buildCalendar", () => {
  const base = { campuses: ["Arlington" as const], sundaySchool: [{ seriesId: "ss-arl", canceled: new Set(["2027-01-10"]) }] };

  it("keeps the class's Sunday School and Children & Youth events only", () => {
    const month = buildCalendar({
      ...base,
      month: "2027-01",
      children: [],
      events: [
        event("Sunday School [Arlington]", "2027-01-03", { series_id: "ss-arl" }),
        event("Sunday School [Arlington]", "2027-01-10", { series_id: "ss-arl" }),
        event("Sunday School [Leesburg]", "2027-01-03", { series_id: "ss-lb" }),
        event("Kids Hymns Class", "2027-01-09"),
        event("Liturgy", "2027-01-03", { calendar_ids: ["service"] }),
        event("Kids Hymns Class", "2027-02-06"),
      ],
    });
    expect(Array.from(month.values()).flat().map((i) => [i.date, i.title, "canceled" in i && i.canceled])).toEqual([
      ["2027-01-03", "Sunday School [Arlington]", false],
      ["2027-01-09", "Kids Hymns Class", false],
      ["2027-01-10", "Sunday School [Arlington]", true],
    ]);
  });

  it("puts birthdays on the day, with Feb 29 on Mar 1", () => {
    const children = [child("a", "2017-01-08"), child("b", "2016-02-29"), child("c", "")];
    const jan = buildCalendar({ ...base, month: "2027-01", events: [], children });
    expect(jan.get("2027-01-08")).toEqual([
      { kind: "birthday", date: "2027-01-08", title: "a K", profileId: "a", turning: 10 },
    ]);
    expect(buildCalendar({ ...base, month: "2027-02", events: [], children }).size).toBe(0);
    expect(buildCalendar({ ...base, month: "2027-03", events: [], children }).has("2027-03-01")).toBe(true);
  });
});
