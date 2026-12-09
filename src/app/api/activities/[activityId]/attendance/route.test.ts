import { beforeEach, expect, it, vi } from "vitest";
import { GET, PUT } from "./route";

const mocks = vi.hoisted(() => ({ client: vi.fn(), rpc: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: mocks.client }));
vi.mock("@/lib/team-selection-groups", () => ({ loadTeamSelectionGroups: async () => [] }));

const activityId = "00000000-0000-4000-8000-000000000010";
const params = { params: Promise.resolve({ activityId }) };
const url = "https://example.invalid/api/activities/" + activityId + "/attendance";
beforeEach(() => {
  mocks.rpc.mockReset().mockResolvedValueOnce({ data: true });
  const activity = { id: activityId, organization_id: "org", team_id: "team", starts_at: "2020-01-01T10:00:00Z" };
  mocks.client.mockResolvedValue({
    auth: { getUser: async () => ({ data: { user: { id: "leader" } } }) },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: activity }) }) }) }),
    rpc: mocks.rpc,
  });
});

it.each([
  ["40001", 409], ["42501", 403], ["23514", 400], ["55000", 422], ["XX000", 500],
])("maps a save failure with SQLSTATE %s to HTTP %i", async (code, status) => {
  mocks.rpc.mockResolvedValueOnce({ error: { code, message: "internal detail" } });
  const response = await PUT(new Request(url, { method: "PUT", body: JSON.stringify({ personIds: [] }) }), params);
  expect(response.status).toBe(status);
  const { error } = await response.json();
  expect(error.includes("Läs in listan igen")).toBe(status === 409);
  expect(error).not.toContain("internal detail");
});

it.each([[true, true], [false, true], [false, false]])("passes report mode %s and review state %s separately", async (partial, needsReview) => {
  mocks.rpc.mockResolvedValueOnce({ data: { partial, needsReview, rosterVersion: "a".repeat(32),
    reportedAt: "2030-01-01T11:00:00Z", nextOffset: null, roster: [] } });
  const response = await GET(new Request(url), params);
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ partial, needsReview });
});
