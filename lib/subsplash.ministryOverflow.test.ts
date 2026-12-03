import { afterEach, describe, expect, it, vi } from "vitest";

// Team spans "Ministry" and "Ministry 2" (ADR-0032).
const DEFINITIONS = [
  {
    id: "d-min",
    name: "Ministry",
    revision_id: "r-min",
    choices: [
      { id: "c-welcome", name: "Welcome" },
      { id: "c-worship", name: "Worship" },
    ],
  },
  { id: "d-min2", name: "Ministry 2", revision_id: "r-min2", choices: [{ id: "c-ushers", name: "Ushers" }] },
];

const PROFILE = {
  id: "p1",
  first_name: "Pat",
  last_name: "Lee",
  custom_fields: [
    {
      custom_field_definition: { id: "d-min", name: "Ministry", revision_id: "r-min" },
      value: { choices: [{ id: "c-welcome", name: "Welcome" }] },
    },
    {
      custom_field_definition: { id: "d-min2", name: "Ministry 2", revision_id: "r-min2" },
      value: { choices: [{ id: "c-ushers", name: "Ushers" }] },
    },
  ],
};

async function loadModule() {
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
      const body = u.includes("/tokens/")
        ? { access_token: "t", expires_in: 3600 }
        : u.includes("custom-field-definitions")
          ? { _embedded: { "custom-field-definitions": DEFINITIONS } }
          : u.includes("page[number]")
            ? { _embedded: { profiles: [PROFILE] } }
            : PROFILE;
      return new Response(JSON.stringify(body), { status: 200 });
    })
  );
  return import("./subsplash");
}

vi.mock("next/cache", () => ({
  unstable_cache: <T>(fn: T) => fn,
  revalidateTag: () => {},
}));

describe("Ministry overflow fields", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("reads teams from every Ministry field as one list", async () => {
    const { mapProfile } = await loadModule();
    const raw = { ...PROFILE, email: "", created_at: "", updated_at: "" };
    expect(mapProfile(raw).teams).toEqual(["Welcome", "Ushers"]);
  });

  it("writes each team to the field that owns it", async () => {
    const { buildTeamFieldInputs } = await loadModule();
    expect(await buildTeamFieldInputs("p1", ["Worship", "Ushers"])).toEqual([
      { custom_field_definition: { id: "d-min", revision_id: "r-min" }, value: { choices: [{ id: "c-worship" }] } },
      { custom_field_definition: { id: "d-min2", revision_id: "r-min2" }, value: { choices: [{ id: "c-ushers" }] } },
    ]);
  });

  it("clears a field that no longer holds any team", async () => {
    const { buildTeamFieldInputs } = await loadModule();
    expect(await buildTeamFieldInputs("p1", ["Welcome"])).toEqual([
      { custom_field_definition: { id: "d-min", revision_id: "r-min" }, value: { choices: [{ id: "c-welcome" }] } },
      { custom_field_definition: { id: "d-min2" }, clear: true },
    ]);
  });

  it("rejects a team no field offers", async () => {
    const { buildTeamFieldInputs, CustomFieldUpdateError } = await loadModule();
    await expect(buildTeamFieldInputs("p1", ["Nope"])).rejects.toBeInstanceOf(CustomFieldUpdateError);
  });
});
