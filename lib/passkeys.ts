// Passkey registration and verification (ADR-0045).

import { createHash } from "crypto";
import { cookies, headers } from "next/headers";
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type AuthenticatorTransportFuture,
  type RegistrationResponseJSON,
} from "@simplewebauthn/server";
import { CHALLENGE_TTL_MS, openChallenge, sealChallenge, type Challenge } from "./passkeyChallenge";
import { passkeyOwnerMayConnect } from "./passkeyAccess";
import {
  findPasskey,
  insertPasskey,
  listPasskeys,
  markPasskeyUsed,
  type PasskeyOwner,
  type PasskeyRow,
} from "./passkeyStore";

const COOKIE = "passkey-challenge";
export const MAX_PASSKEYS = 10;

// Passkeys are bound to the domain they were made on.
function relyingParty() {
  const h = headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return { id: host.split(":")[0], origin: `${proto}://${host}`, secure: proto === "https" };
}

function remember(challenge: string, purpose: Challenge["purpose"], subject = "") {
  cookies().set(COOKIE, sealChallenge({ challenge, purpose, subject, issuedAt: Date.now() }), {
    httpOnly: true,
    sameSite: "strict",
    secure: relyingParty().secure,
    maxAge: CHALLENGE_TTL_MS / 1000,
    path: "/",
  });
}

const recall = (purpose: Challenge["purpose"], subject = "") =>
  openChallenge(cookies().get(COOKIE)?.value, purpose, subject);

const subjectOf = (owner: PasskeyOwner) => `${owner.email}|${owner.learnerProfileId ?? ""}`;

export async function registrationOptions(owner: PasskeyOwner, displayName: string) {
  const existing = await listPasskeys(owner);
  const options = await generateRegistrationOptions({
    rpName: process.env.NEXT_PUBLIC_APP_NAME ?? "STSA Church Directory",
    rpID: relyingParty().id,
    // Stable per account, so adding one again on a device replaces it.
    userID: new Uint8Array(createHash("sha256").update(subjectOf(owner)).digest()),
    userName: owner.email,
    userDisplayName: displayName,
    attestationType: "none",
    excludeCredentials: existing.map((p) => ({ id: p.id, transports: p.transports as AuthenticatorTransportFuture[] })),
    // "platform" is the device's own Face ID / Touch ID; a resident key means
    // signing in needs no email address first.
    authenticatorSelection: { authenticatorAttachment: "platform", residentKey: "required", userVerification: "required" },
  });
  remember(options.challenge, "register", subjectOf(owner));
  return options;
}

export async function register(
  owner: PasskeyOwner,
  response: RegistrationResponseJSON,
  details: { name: string | null; label: string; googleVerifiedAt: Date | null }
): Promise<void> {
  const expected = recall("register", subjectOf(owner));
  if (!expected) throw new Error("Passkey setup expired");
  const rp = relyingParty();
  const { verified, registrationInfo } = await verifyRegistrationResponse({
    response,
    expectedChallenge: expected.challenge,
    expectedOrigin: rp.origin,
    expectedRPID: rp.id,
    requireUserVerification: true,
  });
  if (!verified || !registrationInfo) throw new Error("Passkey could not be verified");
  const { credential } = registrationInfo;
  await insertPasskey({
    id: credential.id,
    ...owner,
    name: details.name,
    publicKey: Buffer.from(credential.publicKey).toString("base64url"),
    counter: credential.counter,
    transports: response.response.transports ?? [],
    label: details.label.slice(0, 60),
    googleVerifiedAt: details.googleVerifiedAt,
  });
  cookies().delete(COOKIE);
}

export async function loginOptions() {
  const options = await generateAuthenticationOptions({ rpID: relyingParty().id, userVerification: "required" });
  remember(options.challenge, "login");
  return options;
}

// The passkey's owner when the signature is good, null otherwise. `allowed`
// says whether they still have access.
export async function verifyLogin(
  response: AuthenticationResponseJSON
): Promise<{ passkey: PasskeyRow; allowed: boolean } | null> {
  const expected = recall("login");
  if (!expected) return null;
  const passkey = await findPasskey(response.id);
  if (!passkey) return null;
  const rp = relyingParty();
  const { verified, authenticationInfo } = await verifyAuthenticationResponse({
    response,
    expectedChallenge: expected.challenge,
    expectedOrigin: rp.origin,
    expectedRPID: rp.id,
    requireUserVerification: true,
    credential: {
      id: passkey.id,
      publicKey: new Uint8Array(Buffer.from(passkey.publicKey, "base64url")),
      counter: passkey.counter,
    },
  });
  if (!verified) return null;
  if (!(await markPasskeyUsed(passkey.id, authenticationInfo.newCounter, new Date(expected.issuedAt)))) return null;
  cookies().delete(COOKIE);
  return { passkey, allowed: await passkeyOwnerMayConnect(passkey, passkey.googleVerifiedAt) };
}
