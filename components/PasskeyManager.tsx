"use client";

import { useEffect, useState } from "react";
import { browserSupportsWebAuthn, startRegistration } from "@simplewebauthn/browser";
import { Fingerprint } from "lucide-react";
import { finishRegistrationAction, removePasskeyAction, startRegistrationAction } from "@/app/(dashboard)/passkeys/actions";

interface PasskeyItem {
  id: string;
  label: string;
  added: string;
  lastUsed: string | null;
}

function deviceLabel(): string {
  const match = navigator.userAgent.match(/iPhone|iPad|Android|Macintosh|Windows/);
  if (!match) return "This device";
  return match[0] === "Macintosh" ? "Mac" : match[0];
}

export function PasskeyManager({ passkeys }: { passkeys: PasskeyItem[] }) {
  const [supported, setSupported] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => setSupported(browserSupportsWebAuthn()), []);

  async function add() {
    setBusy(true);
    setMessage(null);
    try {
      const start = await startRegistrationAction();
      if (!start.options) {
        setMessage(start.error ?? null);
        return;
      }
      const response = await startRegistration({ optionsJSON: start.options });
      const done = await finishRegistrationAction(response, deviceLabel());
      setMessage(done.error ?? "Done. You can now sign in with this device.");
    } catch (err) {
      const name = err instanceof Error ? err.name : "";
      // NotAllowedError is the person closing the prompt.
      if (name === "InvalidStateError") setMessage("This device is already set up.");
      else if (name !== "NotAllowedError") setMessage("That didn't work. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function remove(item: PasskeyItem) {
    if (!window.confirm(`Stop signing in with ${item.label}?`)) return;
    setBusy(true);
    const result = await removePasskeyAction(item.id);
    setMessage(result.error ?? null);
    setBusy(false);
  }

  return (
    <div className="mt-6 flex flex-col gap-3">
      {passkeys.map((p) => (
        <div
          key={p.id}
          className="flex items-center justify-between gap-3 rounded-[14px] border border-[#CBD2D9] bg-white px-4 py-3"
        >
          <div>
            <div className="font-semibold text-brand-navy">{p.label}</div>
            <div className="text-[12.5px] text-[#8A94A0]">
              Added {p.added}
              {p.lastUsed && ` · Last used ${p.lastUsed}`}
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={() => remove(p)}
            aria-label={`Remove ${p.label}`}
            className="rounded-[10px] px-2 py-1.5 text-[12.5px] font-semibold text-[#B04A3A] hover:bg-[#F6EDEA] disabled:opacity-50"
          >
            Remove
          </button>
        </div>
      ))}
      {supported ? (
        <button
          type="button"
          disabled={busy}
          onClick={add}
          className="flex w-fit items-center gap-2 rounded-[10px] bg-brand-navy px-4 py-2 text-[13.5px] font-semibold text-brand-cream disabled:opacity-50"
        >
          <Fingerprint className="h-4 w-4" />
          {busy ? "Working…" : "Set up this device"}
        </button>
      ) : (
        <p className="text-[14px] text-[#8A94A0]">This browser doesn&apos;t support passkeys.</p>
      )}
      <p role="status" className="text-[13.5px] text-[#3E5670]">
        {message}
      </p>
    </div>
  );
}
