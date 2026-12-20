import { beforeEach, expect, it, vi } from "vitest";
import type { PersonalDashboardData } from "@/data/personal-dashboard";
import { agendaSchema } from "@/lib/personal-context";
import { GET } from "./route";

const load = vi.hoisted(() => vi.fn<() => Promise<PersonalDashboardData | null>>());
vi.mock("@/data/personal-dashboard", () => ({ getPersonalDashboard: load }));

beforeEach(() => { load.mockReset(); });

it("requires a session and prevents caching the response", async () => {
  load.mockResolvedValue(null);
  const response = await GET();
  expect(response.status).toBe(401);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(await response.json()).toEqual({ error: "Du måste logga in." });
});

it("returns the caller's agenda, filter options and navigation without exposing the account email", async () => {
  const organization = { id: "club", name: "Klubben", slug: "klubben", assistantName: "Assistent", timeZone: "Europe/Stockholm" };
  const team = { id: "team", organizationId: "club", name: "Barnets lag", slug: "barnets-lag", sectionId: "sport", season: "2026" };
  const member = { id: "person", organizationId: "club", displayName: "Kim" };
  const calendarScope = {
    people: [{ id: "person", displayName: "Kim", isSelf: false, teamIds: ["team"] }],
    teams: [{ id: "team", name: "Klubben · Barnets lag" }],
  };
  const dashboard: PersonalDashboardData = {
    accountId: "parent", accountEmail: "private@example.invalid", referenceTime: "2026-10-12T10:00:00.000Z",
    calendarScope,
    organizations: [{ ...organization, role: "member" }],
    teams: [{ team, organization, roles: ["Målsman"] }],
    activities: [{
      organization, team, member,
      activity: {
        id: "training", organizationId: "club", teamId: "team", title: "Träning", location: "Plan 1",
        startsAt: "2026-10-14T16:00:00Z", endsAt: "2026-10-14T17:00:00Z", seriesId: "series",
      },
      invitation: { id: "invite", organizationId: "club", activityId: "training", memberId: "person", response: "pending" },
    }],
  };
  load.mockResolvedValue(dashboard);
  const response = await GET();
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  const body: unknown = await response.json();
  expect(body).toEqual(agendaSchema.parse(body));
  expect(body).toEqual({
    context: {
      accountId: dashboard.accountId, referenceTime: dashboard.referenceTime, calendarScope,
      organizations: [{ id: "club", name: "Klubben", role: "member", href: "/o/klubben", timeZone: "Europe/Stockholm" }],
      teams: [{ id: "team", organizationId: "club", name: "Barnets lag", roles: ["Målsman"], href: "/o/klubben/t/barnets-lag" }],
    },
    items: dashboard.activities,
  });
});

it("does not publish an empty agenda or database details when a read fails", async () => {
  load.mockRejectedValue(new Error("private database detail"));
  const response = await GET();
  expect(response.status).toBe(503);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(await response.json()).toEqual({ error: "Din översikt kunde inte hämtas." });
});
