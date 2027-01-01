import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Session } from "next-auth";
import { contactCardFor } from "./contactCard";

const { scope, visible, profile } = vi.hoisted(() => ({
  scope: { childrenView: false, adultView: false },
  visible: vi.fn(async () => false),
  profile: {
    id: "p1",
    first_name: "Mina",
    last_name: "Aziz",
    email: "mina@example.com",
    phone_number: "7035550142",
    address: "1 Main St",
    status: "Member",
  },
}));

vi.mock("./viewerScope", () => ({ getScope: async () => scope }));
vi.mock("./subsplash", () => ({
  FULL_ROSTER_PAGE_SIZE: 20000,
  searchProfiles: vi.fn(),
  getProfile: async (id: string) => (id === "p1" ? profile : null),
  getHousehold: async () => null,
  profileVisibleToVolunteer: () => visible(),
}));

const user = (role: string) => ({ role, ministries: [] }) as unknown as Session["user"];

beforeEach(() => {
  scope.childrenView = false;
  scope.adultView = false;
  visible.mockResolvedValue(false);
});

describe("contactCardFor", () => {
  it("gives an admin the full record", async () => {
    expect((await contactCardFor(user("admin"), "p1"))?.address).toBe("1 Main St");
  });

  it("gives a learner nothing", async () => {
    scope.adultView = true;
    expect(await contactCardFor(user("learner"), "p1")).toBeNull();
  });

  it("refuses a volunteer an adult outside their scope", async () => {
    scope.childrenView = true;
    expect(await contactCardFor(user("volunteer"), "p1")).toBeNull();
  });

  it("gives a volunteer a child's family in full", async () => {
    scope.childrenView = true;
    visible.mockResolvedValue(true);
    expect((await contactCardFor(user("volunteer"), "p1"))?.address).toBe("1 Main St");
  });

  it("leaves the address out for a directory-only viewer", async () => {
    scope.adultView = true;
    const card = await contactCardFor(user("volunteer"), "p1");
    expect(card?.emails).toEqual(["mina@example.com"]);
    expect(card?.address).toBeUndefined();
  });

  it("returns null for an unknown id", async () => {
    expect(await contactCardFor(user("admin"), "nope")).toBeNull();
  });
});
