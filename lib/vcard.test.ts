import { describe, expect, it } from "vitest";
import { buildVCard, vcardFilename } from "./vcard";

describe("buildVCard", () => {
  it("writes name, contacts and a structured address", () => {
    const card = buildVCard({
      first_name: "Mina",
      last_name: "Aziz",
      emails: ["mina@example.com", "MINA@example.com", undefined],
      phones: ["(703) 555-0142", undefined],
      address_parts: { street: "1 Main St", city: "Leesburg", state: "VA", postal_code: "20175" },
    });
    expect(card).toContain("N:Aziz;Mina;;;\r\n");
    expect(card.match(/^EMAIL/gm)).toHaveLength(1);
    expect(card).toContain("TEL;TYPE=CELL:(703) 555-0142\r\n");
    expect(card).toContain("ADR;TYPE=HOME:;;1 Main St;Leesburg;VA;20175;\r\n");
  });

  it("falls back to the one-line address", () => {
    const card = buildVCard({ first_name: "A", last_name: "B", address: "1 Main St, Leesburg" });
    expect(card).toContain("ADR;TYPE=HOME:;;1 Main St\\, Leesburg;;;;\r\n");
  });

  it("stops a value from adding its own fields", () => {
    const card = buildVCard({ first_name: "A\r\nTEL:999", last_name: "B;C" });
    expect(card).not.toMatch(/^TEL/m);
    expect(card).toContain("N:B\\;C;A\\nTEL:999;;;");
  });

  it("names the file safely", () => {
    expect(vcardFilename('Mary "Jo"', "O'Neil")).toBe("Mary-Jo-ONeil.vcf");
    expect(vcardFilename("", "")).toBe("contact.vcf");
  });
});
