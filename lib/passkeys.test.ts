import { beforeEach, describe, expect, it, vi } from "vitest";
import { CHALLENGE_TTL_MS, openChallenge, sealChallenge } from "./passkeyChallenge";
import { GOOGLE_RECHECK_DAYS, passkeyOwnerMayConnect } from "./passkeyAccess";
import { deletePasskey, insertPasskey, listPasskeys, markPasskeyUsed } from "./passkeyStore";

const { resolve, learners } = vi.hoisted(() => {
  process.env.AUTH_SECRET = "test-secret";
  process.env.CHURCH_GOOGLE_WORKSPACE_DOMAIN = "church.test";
  process.env.ADMIN_EMAILS = "admin@gmail.test";
  delete process.env.DATABASE_URL;
  return { resolve: vi.fn(), learners: vi.fn() };
});

vi.mock("./subsplash", () => ({ resolveProfileByEmail: resolve }));
vi.mock("./loginCode", () => ({ eligibleLearners: learners }));

const owner = (email: string, learnerProfileId: string | null = null) => ({ email, learnerProfileId });
const daysAgo = (n: number) => new Date(Date.now() - n * 24 * 60 * 60 * 1000);

beforeEach(() => {
  resolve.mockResolvedValue({ hasAccess: false });
  learners.mockResolvedValue([]);
  globalThis.__passkeyStore = [];
});

describe("passkeyOwnerMayConnect", () => {
  it("re-checks a volunteer's directory access", async () => {
    resolve.mockResolvedValue({ hasAccess: true });
    expect(await passkeyOwnerMayConnect(owner("v@gmail.test"), null)).toBe(true);
    resolve.mockResolvedValue({ hasAccess: false });
    expect(await passkeyOwnerMayConnect(owner("v@gmail.test"), null)).toBe(false);
  });

  it("needs a recent Google sign-in for a church account", async () => {
    expect(await passkeyOwnerMayConnect(owner("a@church.test"), daysAgo(1))).toBe(true);
    expect(await passkeyOwnerMayConnect(owner("a@church.test"), daysAgo(GOOGLE_RECHECK_DAYS + 1))).toBe(false);
    expect(await passkeyOwnerMayConnect(owner("a@church.test"), null)).toBe(false);
  });

  it("admits a listed admin", async () => {
    expect(await passkeyOwnerMayConnect(owner("admin@gmail.test"), null)).toBe(true);
  });

  it("only admits a learner who is still enrolled", async () => {
    learners.mockResolvedValue([{ profileId: "p1", name: "L" }]);
    expect(await passkeyOwnerMayConnect(owner("l@gmail.test", "p1"), null)).toBe(true);
    expect(await passkeyOwnerMayConnect(owner("l@gmail.test", "p2"), null)).toBe(false);
  });
});

describe("challenge cookie", () => {
  const value = { challenge: "abc", purpose: "register" as const, subject: "a@b|", issuedAt: Date.now() };

  it("opens only for the same purpose and person, before it expires", () => {
    const sealed = sealChallenge(value);
    expect(openChallenge(sealed, "register", "a@b|")?.challenge).toBe("abc");
    expect(openChallenge(sealed, "login", "a@b|")).toBeNull();
    expect(openChallenge(sealed, "register", "c@d|")).toBeNull();
    expect(openChallenge(sealed, "register", "a@b|", value.issuedAt + CHALLENGE_TTL_MS + 1)).toBeNull();
  });

  it("rejects an edited cookie", () => {
    const [, mac] = sealChallenge(value).split(".");
    const forged = Buffer.from(JSON.stringify({ ...value, subject: "c@d|" })).toString("base64url");
    expect(openChallenge(`${forged}.${mac}`, "register", "c@d|")).toBeNull();
  });
});

describe("passkey store", () => {
  const passkey = (id: string, email: string, learnerProfileId: string | null = null) => ({
    id,
    email,
    learnerProfileId,
    name: null,
    publicKey: "k",
    counter: 0,
    transports: [],
    label: "iPhone",
    googleVerifiedAt: null,
  });

  it("keeps each person to their own passkeys", async () => {
    await insertPasskey(passkey("one", "f@gmail.test", "p1"));
    await insertPasskey(passkey("two", "f@gmail.test", "p2"));
    expect((await listPasskeys(owner("f@gmail.test", "p1"))).map((p) => p.id)).toEqual(["one"]);
    await deletePasskey(owner("f@gmail.test", "p1"), "two");
    expect(await listPasskeys(owner("f@gmail.test", "p2"))).toHaveLength(1);
  });

  it("refuses a replayed sign-in", async () => {
    await insertPasskey(passkey("one", "a@gmail.test"));
    const issued = new Date(Date.now() - 1000);
    expect(await markPasskeyUsed("one", 0, issued)).toBe(true);
    expect(await markPasskeyUsed("one", 0, issued)).toBe(false);
  });
});
