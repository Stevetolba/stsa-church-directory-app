"use client";

import { useEffect, useState } from "react";
import { Bell } from "lucide-react";
import {
  reminderIsOnAction,
  turnOffReminderAction,
  turnOnReminderAction,
} from "@/app/(dashboard)/outreach/actions";

// "install": an iPhone or iPad only offers push to a Home Screen app.
type State = "loading" | "unsupported" | "install" | "on" | "off";

function keyBytes(base64Url: string): Uint8Array<ArrayBuffer> {
  const binary = atob(base64Url.replace(/-/g, "+").replace(/_/g, "/"));
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

// Undefined when no service worker is registered (it's off in development).
const registration = () => navigator.serviceWorker.getRegistration();

// ADR-0046: this device's Monday outreach reminder.
export function OutreachReminderToggle({ publicKey }: { publicKey: string }) {
  const [state, setState] = useState<State>("loading");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    async function check(): Promise<State> {
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
        return /iPhone|iPad/.test(navigator.userAgent) ? "install" : "unsupported";
      }
      const reg = await registration();
      if (!reg) return "unsupported";
      const sub = await reg.pushManager.getSubscription();
      if (!sub || Notification.permission !== "granted") return "off";
      return (await reminderIsOnAction(sub.endpoint)) ? "on" : "off";
    }
    check().then(setState, () => setState("unsupported"));
  }, []);

  async function turnOn() {
    if ((await Notification.requestPermission()) !== "granted") {
      setMessage("Notifications are blocked. Allow them for this app in your device or browser settings.");
      return;
    }
    const reg = await registration();
    if (!reg) return;
    const sub =
      (await reg.pushManager.getSubscription()) ??
      (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) }));
    const result = await turnOnReminderAction(sub.toJSON());
    if (result.error) setMessage(result.error);
    else setState("on");
  }

  async function turnOff() {
    const sub = await (await registration())?.pushManager.getSubscription();
    if (sub) {
      await turnOffReminderAction(sub.endpoint);
      await sub.unsubscribe();
    }
    setState("off");
  }

  async function toggle() {
    setBusy(true);
    setMessage(null);
    try {
      await (state === "on" ? turnOff() : turnOn());
    } catch {
      setMessage("That didn't work. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  if (state === "loading" || state === "unsupported") return null;

  return (
    <div className="mt-3 rounded-[14px] border border-[#CBD2D9] bg-white px-4 py-3">
      <div className="flex items-center gap-3">
        <Bell className="h-4 w-4 shrink-0 text-[#5B7185]" aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="block text-[14px] font-semibold text-brand-navy">Monday reminder</span>
          <span className="block text-[12.5px] text-[#5B7185]">
            {state === "install"
              ? "Add this app to your Home Screen to get a notification."
              : "A notification on this device at noon to reach out."}
          </span>
        </span>
        {state !== "install" && (
          <button
            type="button"
            role="switch"
            aria-checked={state === "on"}
            aria-label="Monday reminder"
            onClick={toggle}
            disabled={busy}
            className={`relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-50 ${
              state === "on" ? "bg-brand-navy" : "bg-[#CBD2D9]"
            }`}
          >
            <span
              className={`absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white transition-transform ${
                state === "on" ? "translate-x-5" : ""
              }`}
            />
          </button>
        )}
      </div>
      {message && (
        <p role="status" className="mt-2 text-[12.5px] text-status-inactive">
          {message}
        </p>
      )}
    </div>
  );
}
