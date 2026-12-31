import { groupProfilesByUpcomingBirthday } from "./birthdays";
import type { Profile } from "@/types/profile";

// "Turns 10 on Jan 8" when the birthday is within 30 days, else null.
export function upcomingBirthdayNote(profile: Profile, today?: Date): string | null {
  const [group] = groupProfilesByUpcomingBirthday([profile], today);
  if (!group || group.daysUntil > 30) return null;
  const age = group.entries[0].turningAge;
  if (group.daysUntil === 0) return `Turns ${age} today`;
  const [month, day] = group.monthDay.split("-").map(Number);
  const date = new Date(2000, month - 1, day).toLocaleDateString("en-US", { month: "short", day: "numeric" });
  return `Turns ${age} on ${date}`;
}
