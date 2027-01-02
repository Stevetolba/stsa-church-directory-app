// ADR-0046: the Monday push reminder to volunteers with a class. Server only.

import webpush from "web-push";
import { deriveAccess } from "./access";
import { listClassAssignments } from "./classAssignments";
import { childrenInClasses } from "./classRules";
import { churchTodayKey } from "./churchTime";
import { contactStatus } from "./followUpRules";
import { lastContactDates } from "./followUps";
import { loadMinistryLookup } from "./ministryAccess";
import { computeScope } from "./ministryScope";
import { isReminderTime, reminderMessage } from "./outreachReminderRules";
import { claimPushSend, listPushSubscriptions, removePushSubscription } from "./pushSubscriptions";
import { resolveRole } from "./roles";
import { FULL_ROSTER_PAGE_SIZE, searchProfiles } from "./subsplash";
import type { Profile } from "@/types/profile";

export interface OutreachReminderResult {
  skipped?: string;
  sent: number;
  // Nothing to remind them of, or they no longer have a class or access.
  passed: number;
  removed: number;
  errors: string[];
}

export async function runOutreachReminders(
  now = new Date(),
  opts: { force?: boolean } = {}
): Promise<OutreachReminderResult> {
  const result: OutreachReminderResult = { sent: 0, passed: 0, removed: 0, errors: [] };
  if (!isReminderTime(now) && !opts.force) return { ...result, skipped: "not Monday noon" };

  const publicKey = process.env.VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  if (!publicKey || !privateKey) return { ...result, skipped: "push keys not set" };
  const vapidDetails = {
    subject: process.env.VAPID_SUBJECT || "https://github.com/web-push-libs/web-push",
    publicKey,
    privateKey,
  };

  const subscriptions = await listPushSubscriptions();
  if (subscriptions.length === 0) return result;

  const [{ profiles }, assignments, accessFor] = await Promise.all([
    searchProfiles({ pageSize: FULL_ROSTER_PAGE_SIZE }),
    listClassAssignments(),
    loadMinistryLookup(),
  ]);
  const profilesById = new Map(profiles.map((p) => [p.id, p]));

  // Access is re-checked now, not trusted from when they turned it on.
  const maySeeChildren = (email: string, profile: Profile | undefined) => {
    if (resolveRole(email) === "admin") return true;
    if (!profile) return false;
    const access = deriveAccess({ hasAccess: !!profile.directory_access, role: profile.directory_role });
    return !!access && computeScope({ ...access, ministries: profile.teams }, accessFor).childrenView;
  };

  const due = subscriptions.map((sub) => {
    const classes = maySeeChildren(sub.email, profilesById.get(sub.profileId))
      ? assignments.filter((a) => a.profileId === sub.profileId)
      : [];
    return { sub, kids: childrenInClasses(profiles, classes) };
  });
  const contacts = await lastContactDates(Array.from(new Set(due.flatMap((d) => d.kids.map((k) => k.id)))));
  const today = churchTodayKey(now);

  await Promise.all(
    due.map(async ({ sub, kids }) => {
      const waiting = kids.filter((k) => !contactStatus(contacts.get(k.id), today).contacted).length;
      if (waiting === 0) {
        result.passed++;
        return;
      }
      try {
        // Claimed first: a missed reminder is better than a double one.
        if (!(await claimPushSend(sub.endpoint, today))) return;
        await webpush.sendNotification(
          { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
          JSON.stringify(reminderMessage(waiting, kids.length)),
          // Dropped if the phone stays unreachable for the rest of the day.
          { vapidDetails, TTL: 12 * 60 * 60, timeout: 10_000 }
        );
        result.sent++;
      } catch (err) {
        const status = (err as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) {
          await removePushSubscription(sub.endpoint);
          result.removed++;
        } else {
          result.errors.push(status ? `push service returned ${status}` : String(err));
        }
      }
    })
  );
  return result;
}
