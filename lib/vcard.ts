// A vCard 3.0 file, the format both iOS and Android open as "add contact".
// Callers pass only what the viewer is allowed to see.

import type { HouseholdAddress } from "@/types/household";
import { uniqueEmails } from "./emailList";

export interface ContactCard {
  first_name: string;
  last_name: string;
  emails?: (string | undefined)[];
  phones?: (string | undefined)[];
  address?: string;
  address_parts?: HouseholdAddress;
}

function escape(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/([,;])/g, "\\$1").replace(/\r\n|\r|\n/g, "\\n");
}

export function buildVCard(card: ContactCard): string {
  const name = `${card.first_name} ${card.last_name}`.trim();
  const lines = [
    "BEGIN:VCARD",
    "VERSION:3.0",
    `N:${escape(card.last_name)};${escape(card.first_name)};;;`,
    `FN:${escape(name)}`,
  ];
  for (const email of uniqueEmails(card.emails ?? [])) lines.push(`EMAIL;TYPE=INTERNET:${escape(email)}`);
  const phones = new Set((card.phones ?? []).map((p) => p?.trim()).filter((p): p is string => !!p));
  for (const phone of Array.from(phones)) lines.push(`TEL;TYPE=CELL:${escape(phone)}`);

  const parts = card.address_parts;
  const structured = parts && (parts.street || parts.city || parts.state || parts.postal_code);
  if (structured || card.address) {
    const [street, city, state, zip] = structured
      ? [parts.street, parts.city, parts.state, parts.postal_code]
      : [card.address];
    lines.push(`ADR;TYPE=HOME:;;${[street, city, state, zip].map((v) => escape(v ?? "")).join(";")};`);
  }
  lines.push("END:VCARD");
  return lines.join("\r\n") + "\r\n";
}

export function vcardFilename(firstName: string, lastName: string): string {
  const safe = `${firstName} ${lastName}`.replace(/[^A-Za-z0-9 _-]/g, "").trim().replace(/\s+/g, "-");
  return `${safe || "contact"}.vcf`;
}
