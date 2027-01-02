"use server";

// ADR-0046: turning the Monday reminder on and off for this browser.

import { z } from "zod";
import { auth } from "@/lib/auth";
import { myClasses } from "@/lib/myClass";
import { isPushEndpoint } from "@/lib/outreachReminderRules";
import { hasPushSubscription, removePushSubscription, savePushSubscription } from "@/lib/pushSubscriptions";

const endpointSchema = z.string().max(1000).refine(isPushEndpoint);
const subscriptionSchema = z.object({
  endpoint: endpointSchema,
  keys: z.object({ p256dh: z.string().min(1).max(200), auth: z.string().min(1).max(100) }),
});

async function viewer() {
  const user = (await auth())?.user;
  return user?.profileId && user.email ? { ...user, profileId: user.profileId, email: user.email } : null;
}

export async function reminderIsOnAction(endpoint: string): Promise<boolean> {
  const user = await viewer();
  const parsed = endpointSchema.safeParse(endpoint);
  return !!user && parsed.success && hasPushSubscription(parsed.data, user.profileId);
}

export async function turnOnReminderAction(subscription: unknown): Promise<{ error?: string }> {
  const user = await viewer();
  if (!user || (await myClasses(user)).length === 0) return { error: "Reminders are for volunteers with a class." };
  const parsed = subscriptionSchema.safeParse(subscription);
  if (!parsed.success) return { error: "This browser's notifications aren't supported." };
  await savePushSubscription({
    endpoint: parsed.data.endpoint,
    profileId: user.profileId,
    email: user.email,
    ...parsed.data.keys,
  });
  return {};
}

// No class check: anyone can always turn their own reminder off.
export async function turnOffReminderAction(endpoint: string): Promise<void> {
  const user = await viewer();
  const parsed = endpointSchema.safeParse(endpoint);
  if (user && parsed.success) await removePushSubscription(parsed.data, user.profileId);
}
