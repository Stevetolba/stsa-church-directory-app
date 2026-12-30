import { describe, expect, it } from "vitest";
import { listCanceledDates, setClassCanceled } from "./canceledClasses";

describe("canceled classes (in-memory)", () => {
  it("marks and restores dates per series", async () => {
    await setClassCanceled("a", "2026-12-27", true, "admin@x.org");
    await setClassCanceled("b", "2026-12-20", true, "admin@x.org");
    expect(Array.from(await listCanceledDates("a"))).toEqual(["2026-12-27"]);
    await setClassCanceled("a", "2026-12-27", false, "admin@x.org");
    expect((await listCanceledDates("a")).size).toBe(0);
  });
});
