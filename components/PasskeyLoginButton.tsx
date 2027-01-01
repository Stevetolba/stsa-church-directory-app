"use client";

import { useEffect, useState } from "react";
import { browserSupportsWebAuthn, startAuthentication } from "@simplewebauthn/browser";
import { Fingerprint } from "lucide-react";
import { signInWithPasskeyAction, startPasskeyLoginAction } from "@/app/(auth)/login/actions";

export function PasskeyLoginButton() {
  const [supported, setSupported] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => setSupported(browserSupportsWebAuthn()), []);

  if (!supported) return null;

  async function signInWithPasskey() {
    setBusy(true);
    setError(null);
    let response;
    try {
      response = await startAuthentication({ optionsJSON: await startPasskeyLoginAction() });
    } catch (err) {
      // NotAllowedError is the person closing the prompt.
      if (!(err instanceof Error && err.name === "NotAllowedError")) setError("That didn't work. Please try again.");
      setBusy(false);
      return;
    }
    // Outside the try: a successful sign-in redirects by throwing.
    const result = await signInWithPasskeyAction(response);
    if (result?.error) setError(result.error);
    setBusy(false);
  }

  return (
    <>
      <button
        type="button"
        disabled={busy}
        onClick={signInWithPasskey}
        className="mt-3 flex w-full items-center justify-center gap-3 rounded-lg border border-[#CBD2D9] bg-white px-4 py-3 text-sm font-semibold text-brand-navy shadow-sm transition hover:bg-[#F5F7F9] disabled:opacity-50"
      >
        <Fingerprint className="h-[18px] w-[18px]" />
        Sign in with Face ID / Touch ID
      </button>
      {error && (
        <p role="alert" className="mt-3 rounded-lg bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {error}
        </p>
      )}
    </>
  );
}
