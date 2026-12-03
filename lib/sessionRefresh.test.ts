import { beforeEach, describe, expect, it, vi } from "vitest";
import { ACCESS_REFRESH_MS, currentResolution } from "./sessionRefresh";

const lookup = vi.hoisted(() => vi.fn());
vi.mock("./subsplash", () => ({ lookupProfileByEmail: lookup }));

describe("currentResolution", () => {
  beforeEach(() => {
    lookup.mockReset();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("reuses an answer for 15 minutes, then checks again", async () => {
    lookup.mockResolvedValueOnce({ hasAccess: true, role: "Team Lead" });
    lookup.mockResolvedValueOnce({ hasAccess: false });
    expect(await currentResolution("A@x.test", 0)).toMatchObject({ role: "Team Lead" });
    expect(await currentResolution("a@x.test", ACCESS_REFRESH_MS - 1)).toMatchObject({ role: "Team Lead" });
    expect(await currentResolution("a@x.test", ACCESS_REFRESH_MS)).toEqual({ hasAccess: false });
    expect(lookup).toHaveBeenCalledTimes(2);
  });

  it("keeps the last good answer when the lookup fails", async () => {
    lookup.mockResolvedValueOnce({ hasAccess: true });
    lookup.mockRejectedValue(new Error("down"));
    await currentResolution("b@x.test", 0);
    expect(await currentResolution("b@x.test", ACCESS_REFRESH_MS)).toEqual({ hasAccess: true });
  });

  it("returns undefined when there has never been an answer", async () => {
    lookup.mockRejectedValue(new Error("down"));
    expect(await currentResolution("c@x.test", 0)).toBeUndefined();
  });
});
