"use client";

import { useState, type ReactNode } from "react";
import { Check, Copy } from "lucide-react";
import { ContactActions, ContactText, type ContactKind } from "@/components/ContactLinks";

// `icon` takes a rendered element (e.g. <Mail />), not a component
// reference — component/function references from a Server Component parent
// aren't serializable across the client-component boundary.
//
// `kind` turns the value into a link and adds its call/text, email or map
// buttons. They sit beside the copy button — an <a> can't nest inside a <button>.
export function CopyableField({ icon, value, kind }: { icon: ReactNode; value: string; kind: ContactKind }) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard API unavailable (e.g. insecure context) — nothing to do.
    }
  }

  return (
    <div className="flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-[14px] text-[#3E5670] transition-colors hover:bg-[#F5F7F9]">
      {icon}
      <ContactText kind={kind} text={value} className="flex-1 truncate" />
      <ContactActions kind={kind} text={value} />
      <button
        type="button"
        onClick={handleCopy}
        aria-label={copied ? "Copied" : `Copy ${value}`}
        className="shrink-0"
      >
        {copied ? (
          <Check className="h-3.5 w-3.5 shrink-0 text-green-600" />
        ) : (
          <Copy className="h-3.5 w-3.5 shrink-0 text-[#97A9B8]" />
        )}
      </button>
    </div>
  );
}
