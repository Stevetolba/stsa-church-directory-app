import { beforeEach, describe, expect, it, vi } from "vitest";

const send = vi.fn();
vi.mock("web-push", () => ({ default: { sendNotification: (...args: unknown[]) => send(...args) } }));

const child = (id: string) => ({
  id,
  household_role: "child",
  campuses: ["Arlington"],
  academic_grade_value: 4,
});
const volunteer = (id: string, directory_access: boolean) => ({ id, directory_access, teams: ["KATW"] });
vi.mock("./subsplash", () => ({
  FULL_ROSTER_PAGE_SIZE: 10,
  searchProfiles: async () => ({
    profiles: [child("c1"), child("c2"), volunteer("v1", true), volunteer("gone", false)],
  }),
}));
vi.mock("./ministryAccess", () => ({
  loadMinistryLookup: async () => () => ({ volunteerView: true, audience: "children_families" }),
}));

import { addClassAssignment } from "./classAssignments";
import { addFollowUp } from "./followUps";
import { runOutreachReminders } from "./outreachReminder";
import { listPushSubscriptions, savePushSubscription } from "./pushSubscriptions";

const MONDAY_NOON = new Date("2027-01-04T17:10:00Z");
const subscribe = (profileId: string) =>
  savePushSubscription({
    endpoint: `https://web.push.apple.com/${profileId}`,
    profileId,
    email: `${profileId}@example.com`,
    p256dh: "key",
    auth: "auth",
  });
const grades = { campus: "Arlington", kind: "grade", low: 4, high: 4 } as const;
const contacted = (childProfileId: string) =>
  addFollowUp({
    childProfileId,
    authorEmail: "v1@example.com",
    authorName: "V",
    contactedOn: "2027-01-02",
    kind: "call",
    note: "",
  });

describe("runOutreachReminders", () => {
  beforeEach(async () => {
    vi.stubEnv("DATABASE_URL", "");
    vi.stubEnv("VAPID_PUBLIC_KEY", "public");
    vi.stubEnv("VAPID_PRIVATE_KEY", "private");
    send.mockReset();
    globalThis.__pushStore = [];
    globalThis.__followUpStore = [];
    globalThis.__classAssignmentStore = [];
    await addClassAssignment("v1", grades, "admin@example.com");
    await addClassAssignment("gone", grades, "admin@example.com");
    await subscribe("v1");
  });

  it("sends the count once, even if the job runs again", async () => {
    await contacted("c1");
    expect((await runOutreachReminders(MONDAY_NOON)).sent).toBe(1);
    expect((await runOutreachReminders(MONDAY_NOON)).sent).toBe(0);
    expect(send).toHaveBeenCalledTimes(1);
    expect(JSON.parse(send.mock.calls[0][1]).body).toContain("1 of 2 children");
  });

  it("does nothing outside Monday noon", async () => {
    const result = await runOutreachReminders(new Date("2027-01-04T16:10:00Z"));
    expect(result.skipped).toBe("not Monday noon");
    expect(send).not.toHaveBeenCalled();
  });

  it("passes over someone whose class has all been contacted", async () => {
    await contacted("c1");
    await contacted("c2");
    expect(await runOutreachReminders(MONDAY_NOON)).toMatchObject({ sent: 0, passed: 1 });
  });

  it("passes over someone who lost access", async () => {
    globalThis.__pushStore = [];
    await subscribe("gone");
    expect(await runOutreachReminders(MONDAY_NOON)).toMatchObject({ sent: 0, passed: 1 });
  });

  it("forgets a browser the push service says is gone", async () => {
    send.mockRejectedValue({ statusCode: 410 });
    expect((await runOutreachReminders(MONDAY_NOON)).removed).toBe(1);
    expect(await listPushSubscriptions()).toEqual([]);
  });
});
