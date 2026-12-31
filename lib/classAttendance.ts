// ADR-0042: each child's presence on recent Sundays. Pure.

export type SundayStatus = "present" | "absent" | "no_data";

export interface SundayMark {
  date: string; // "YYYY-MM-DD"
  status: SundayStatus;
}

// `dates` are Sundays class was held. A date nobody at all is checked in on
// hasn't been imported, so it reads as "no data" rather than absent.
export function sundayMarks(
  profileId: string,
  dates: string[],
  records: { occurrenceDate: string; profileId: string }[]
): SundayMark[] {
  return [...dates].sort().map((date) => {
    const onDate = records.filter((r) => r.occurrenceDate === date);
    const status: SundayStatus =
      onDate.length === 0 ? "no_data" : onDate.some((r) => r.profileId === profileId) ? "present" : "absent";
    return { date, status };
  });
}

// How many of the most recent Sundays with data were missed in a row.
export function missedInARow(marks: SundayMark[]): number {
  let missed = 0;
  for (const mark of [...marks].reverse()) {
    if (mark.status === "no_data") continue;
    if (mark.status === "present") break;
    missed++;
  }
  return missed;
}
