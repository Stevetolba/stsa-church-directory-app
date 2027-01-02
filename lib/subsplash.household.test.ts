import { afterEach, describe, expect, it, vi } from "vitest";

const MEMBERS = ["p1", "p2"];

async function loadModule(urls: string[]) {
  vi.resetModules();
  vi.stubEnv("SUBSPLASH_USE_MOCK", "false");
  vi.stubEnv("SUBSPLASH_ORG_KEY", "ORG");
  vi.stubEnv("SUBSPLASH_BASE_URL", "https://subsplash.test");
  vi.stubEnv("SUBSPLASH_CLIENT_ID", "id");
  vi.stubEnv("SUBSPLASH_CLIENT_SECRET", "secret");
  vi.stubEnv("DATABASE_URL", "");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      const u = String(url);
      urls.push(u);
      const id = u.match(/\/people\/v1\/profiles\/(p\d)/)?.[1];
      const body = u.includes("/tokens/")
        ? { access_token: "t", expires_in: 3600 }
        : id
          ? { id, first_name: id, last_name: "Lee" }
          : { id: "h1", name: "Lee Household", _embedded: { members: MEMBERS.map((m) => ({ id: m })) } };
      return new Response(JSON.stringify(body), { status: 200 });
    })
  );
  return import("./subsplash");
}

vi.mock("next/cache", () => ({
  unstable_cache: <T>(fn: T) => fn,
  revalidateTag: () => {},
}));

describe("getHousehold", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("reads only the household's members, never the whole roster", async () => {
    const urls: string[] = [];
    const { getHousehold } = await loadModule(urls);
    const household = await getHousehold("h1");
    expect(household?.members?.map((m) => [m.first_name, m.household_name])).toEqual([
      ["p1", "Lee Household"],
      ["p2", "Lee Household"],
    ]);
    expect(urls.filter((u) => u.includes("page[number]"))).toEqual([]);
  });
});
