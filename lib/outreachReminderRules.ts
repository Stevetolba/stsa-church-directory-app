// ADR-0046: when the outreach reminder goes out, what it says and which push
// addresses are accepted. Pure.

import { CONTACTED_WITHIN_DAYS } from "./followUpRules";
import { CHURCH_TIMEZONE, churchTodayKey } from "./churchTime";

// Monday from 12:00 to 12:59 in the church's timezone.
export function isReminderTime(now: Date): boolean {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: CHURCH_TIMEZONE,
    hour: "2-digit",
    hourCycle: "h23",
  }).format(now);
  const [y, m, d] = churchTodayKey(now).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay() === 1 && Number(parts) === 12;
}

// Counts only: a notification shows on a locked screen, so no names.
export function reminderMessage(waiting: number, total: number) {
  return {
    title: "Monday outreach",
    body: `${waiting} of ${total} ${total === 1 ? "child" : "children"} in your class ${
      waiting === 1 ? "hasn't" : "haven't"
    } been contacted in ${CONTACTED_WITHIN_DAYS} days.`,
    url: "/outreach",
  };
}

// The server posts to whatever address the browser hands over, so only the
// browser vendors' push services are allowed.
const PUSH_HOSTS = [
  "fcm.googleapis.com",
  "push.services.mozilla.com",
  "push.apple.com",
  "notify.windows.com",
];

export function isPushEndpoint(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  return (
    url.protocol === "https:" &&
    !url.port &&
    PUSH_HOSTS.some((h) => url.hostname === h || url.hostname.endsWith(`.${h}`))
  );
}
