import { describe, expect, it } from "vitest";
import { isPushEndpoint, isReminderTime, reminderMessage } from "./outreachReminderRules";

describe("isReminderTime", () => {
  it("is Monday noon Eastern in summer and winter", () => {
    expect(isReminderTime(new Date("2027-07-05T16:10:00Z"))).toBe(true);
    expect(isReminderTime(new Date("2027-01-04T17:10:00Z"))).toBe(true);
  });

  it("skips the other cron run of the day", () => {
    expect(isReminderTime(new Date("2027-07-05T17:10:00Z"))).toBe(false);
    expect(isReminderTime(new Date("2027-01-04T16:10:00Z"))).toBe(false);
  });

  it("skips other days", () => {
    expect(isReminderTime(new Date("2027-01-05T17:10:00Z"))).toBe(false);
  });
});

describe("reminderMessage", () => {
  it("gives counts and no names", () => {
    expect(reminderMessage(1, 8).body).toBe("1 of 8 children in your class hasn't been contacted in 30 days.");
    expect(reminderMessage(3, 8).body).toBe("3 of 8 children in your class haven't been contacted in 30 days.");
  });
});

describe("isPushEndpoint", () => {
  it("accepts browser push services", () => {
    expect(isPushEndpoint("https://web.push.apple.com/abc")).toBe(true);
    expect(isPushEndpoint("https://fcm.googleapis.com/fcm/send/abc")).toBe(true);
    expect(isPushEndpoint("https://updates.push.services.mozilla.com/wpush/v2/abc")).toBe(true);
  });

  it("rejects anything else", () => {
    expect(isPushEndpoint("http://web.push.apple.com/abc")).toBe(false);
    expect(isPushEndpoint("https://evilpush.apple.com.example.com/abc")).toBe(false);
    expect(isPushEndpoint("https://evilfcm.googleapis.com/abc")).toBe(false);
    expect(isPushEndpoint("https://localhost/abc")).toBe(false);
    expect(isPushEndpoint("not a url")).toBe(false);
  });
});
