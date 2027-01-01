"use server";

import { revalidatePath } from "next/cache";
import type { RegistrationResponseJSON } from "@simplewebauthn/server";
import { auth } from "@/lib/auth";
import { googleCheckIsFresh } from "@/lib/passkeyAccess";
import { MAX_PASSKEYS, register, registrationOptions } from "@/lib/passkeys";
import { deletePasskey, listPasskeys, type PasskeyOwner } from "@/lib/passkeyStore";

// Identity always comes from the session, never from the caller.
async function signedIn() {
  const session = await auth();
  const email = session?.user.email?.toLowerCase();
  if (!session || !email) return null;
  const learner = session.user.role === "learner";
  if (learner && !session.user.profileId) return null;
  const owner: PasskeyOwner = { email, learnerProfileId: learner ? session.user.profileId! : null };
  const verifiedAt = session.user.googleVerifiedAt ? new Date(session.user.googleVerifiedAt) : null;
  return { session, owner, verifiedAt };
}

const EXPIRED = "Please sign out and back in, then try again.";

export async function startRegistrationAction() {
  const me = await signedIn();
  if (!me) return { error: EXPIRED };
  if (!me.owner.learnerProfileId && !googleCheckIsFresh(me.owner.email, me.verifiedAt)) {
    return { error: "Please sign out and sign in with Google first, then try again." };
  }
  if ((await listPasskeys(me.owner)).length >= MAX_PASSKEYS) {
    return { error: "You've reached the limit. Remove a device first." };
  }
  try {
    return { options: await registrationOptions(me.owner, me.session.user.name ?? me.owner.email) };
  } catch (err) {
    console.error("Could not start passkey setup", err);
    return { error: "Couldn't start setup. Please try again." };
  }
}

export async function finishRegistrationAction(response: RegistrationResponseJSON, label: string) {
  const me = await signedIn();
  if (!me) return { error: EXPIRED };
  try {
    await register(me.owner, response, {
      name: me.session.user.name ?? null,
      label: String(label) || "This device",
      googleVerifiedAt: me.verifiedAt,
    });
  } catch (err) {
    console.error("Passkey setup failed", err);
    return { error: "That didn't work. Please try again." };
  }
  revalidatePath("/passkeys");
  return {};
}

export async function removePasskeyAction(id: string) {
  const me = await signedIn();
  if (!me) return { error: EXPIRED };
  await deletePasskey(me.owner, String(id));
  revalidatePath("/passkeys");
  return {};
}
