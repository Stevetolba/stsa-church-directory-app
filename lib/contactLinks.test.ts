import { describe, expect, it } from "vitest";
import { dialNumber, mailHref, mapsHref, smsHref, telHref } from "./contactLinks";

describe("contact links", () => {
  it("dials only the number", () => {
    expect(telHref("(703) 555-0142")).toBe("tel:7035550142");
    expect(smsHref("+1 703.555.0142")).toBe("sms:+17035550142");
    expect(dialNumber("703-555-0142 ext. 12")).toBe("7035550142");
  });

  it("makes no phone link without digits", () => {
    expect(telHref("unlisted")).toBeUndefined();
    expect(smsHref("")).toBeUndefined();
  });

  it("does not let an email value add mail headers", () => {
    expect(mailHref(" a.b@example.com ")).toBe("mailto:a.b@example.com");
    expect(mailHref("a@example.com?bcc=x@example.com")).toBe("mailto:a@example.com%3Fbcc%3Dx@example.com");
  });

  it("searches maps for the address", () => {
    expect(mapsHref("1 Main St, Leesburg & Co")).toContain("query=1%20Main%20St%2C%20Leesburg%20%26%20Co");
  });
});
