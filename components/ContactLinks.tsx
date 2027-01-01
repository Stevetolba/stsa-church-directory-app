import { Mail, MapPin, MessageSquare, Phone } from "lucide-react";
import { mailHref, mapsHref, smsHref, telHref } from "@/lib/contactLinks";

export type ContactKind = "email" | "phone" | "address";

// `relative z-10` keeps these clickable on cards whose whole surface is a link.
const value = "relative z-10 min-w-0 hover:text-brand-sky hover:underline";
const action =
  "relative z-10 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-[#CBD2D9] bg-white text-brand-navy hover:bg-[#EEF2F6]";

// The icon buttons for one value: call and text, email, or map.
export function ContactActions({ kind, text, name }: { kind: ContactKind; text: string; name?: string }) {
  const who = name || text;
  const links =
    kind === "phone"
      ? [
          { href: telHref(text), label: `Call ${who}`, Icon: Phone },
          { href: smsHref(text), label: `Text ${who}`, Icon: MessageSquare },
        ]
      : kind === "email"
        ? [{ href: mailHref(text), label: `Email ${who}`, Icon: Mail }]
        : [{ href: mapsHref(text), label: `Map ${who}`, Icon: MapPin }];
  return (
    <span className="inline-flex shrink-0 gap-1.5">
      {links.map(
        ({ href, label, Icon }) =>
          href && (
            <a
              key={label}
              href={href}
              aria-label={label}
              title={label}
              className={action}
              {...(kind === "address" ? { target: "_blank", rel: "noopener noreferrer" } : {})}
            >
              <Icon className="h-3.5 w-3.5" aria-hidden />
            </a>
          )
      )}
    </span>
  );
}

// The value itself as a link (tap to call, email or open the map).
export function ContactText({ kind, text, className = "" }: { kind: ContactKind; text: string; className?: string }) {
  const href = kind === "phone" ? telHref(text) : kind === "email" ? mailHref(text) : mapsHref(text);
  if (!href) return <span className={className}>{text}</span>;
  return (
    <a
      href={href}
      className={`${value} ${className}`}
      {...(kind === "address" ? { target: "_blank", rel: "noopener noreferrer" } : {})}
    >
      {text}
    </a>
  );
}
