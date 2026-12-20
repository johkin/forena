import { beforeEach, expect, it, vi } from "vitest";
import { personalContextSchema } from "@/lib/personal-context";

const load = vi.hoisted(() => vi.fn());
vi.mock("@/data/personal-dashboard", () => ({ getPersonalTeams: load }));
import { GET } from "./route";

beforeEach(() => { load.mockReset(); });

it("requires the caller's session and prevents caching", async () => {
  load.mockResolvedValue(null);
  const response = await GET();
  expect(response.status).toBe(401);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(await response.json()).toEqual({ error: "Du måste logga in." });
});

it("returns only navigation data for the caller's own and represented teams", async () => {
  const organization = { id: "club", name: "Klubben", slug: "klubben", role: "admin", timeZone: "Europe/Stockholm", assistantName: "Assistent" };
  const referenceTime = "2026-10-12T10:00:00.000Z";
  load.mockResolvedValue({
    accountId: "parent", referenceTime,
    accountEmail: "private@example.invalid", activities: [{ title: "Privat aktivitet" }],
    organizations: [organization],
    teams: [
      { organization, team: { id: "own", name: "Mitt lag", slug: "mitt-lag" }, roles: ["Ledare"] },
      { organization, team: { id: "child", name: "Barnets lag", slug: "barnets-lag" }, roles: ["Målsman"] },
    ],
  });
  const response = await GET();
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  const body: unknown = await response.json();
  expect(body).toEqual(personalContextSchema.parse(body));
  expect(body).toEqual({
    accountId: "parent", referenceTime,
    organizations: [{ id: "club", name: "Klubben", role: "admin", timeZone: "Europe/Stockholm", href: "/o/klubben" }],
    teams: [
      { id: "own", organizationId: "club", name: "Mitt lag", roles: ["Ledare"], href: "/o/klubben/t/mitt-lag" },
      { id: "child", organizationId: "club", name: "Barnets lag", roles: ["Målsman"], href: "/o/klubben/t/barnets-lag" },
    ],
  });
});

it("reports a read failure without publishing an empty list or internal errors", async () => {
  load.mockRejectedValue(new Error("private database detail"));
  const response = await GET();
  expect(response.status).toBe(503);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(await response.json()).toEqual({ error: "Dina lag kunde inte hämtas." });
});
