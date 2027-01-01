// The WebAuthn challenge, kept in a short-lived signed cookie.

import { createHmac, timingSafeEqual } from "crypto";

export const CHALLENGE_TTL_MS = 5 * 60 * 1000;

export interface Challenge {
  challenge: string;
  purpose: "register" | "login";
  // Who a registration was started by; empty for sign-in.
  subject: string;
  issuedAt: number;
}

function signature(payload: string): string {
  const secret = process.env.AUTH_SECRET;
  if (!secret) throw new Error("AUTH_SECRET is not set");
  return createHmac("sha256", secret).update(`passkey:${payload}`).digest("base64url");
}

export function sealChallenge(value: Challenge): string {
  const payload = Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${payload}.${signature(payload)}`;
}

// Null when missing, tampered with, expired or meant for something else.
export function openChallenge(
  sealed: string | undefined,
  purpose: Challenge["purpose"],
  subject = "",
  now = Date.now()
): Challenge | null {
  const [payload, mac] = sealed?.split(".") ?? [];
  if (!payload || !mac) return null;
  const expected = Buffer.from(signature(payload));
  const given = Buffer.from(mac);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  const value = JSON.parse(Buffer.from(payload, "base64url").toString()) as Challenge;
  if (value.purpose !== purpose || value.subject !== subject) return null;
  if (now - value.issuedAt > CHALLENGE_TTL_MS) return null;
  return value;
}
