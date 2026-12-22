import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { POST } from "./route";

const { client } = vi.hoisted(() => ({ client: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: client }));

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-10-06T14:00:00Z"));
});
afterEach(() => vi.useRealTimers());

it.each([null, "2026-10-06T14:00:00Z", "2026-10-06T16:01:00Z"])(
  "blocks an immediate invitation with invalid saved deadline %s before touching people or sending",
  async responseDueAt => {
    const activity = {
      id: "activity", team_id: "team", organization_id: "club",
      starts_at: "2026-10-06T16:00:00Z", response_due_at: responseDueAt,
    };
    const from = vi.fn(() => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: activity }) }) }),
    }));
    const rpc = vi.fn(async () => ({ data: true }));
    client.mockResolvedValue({ auth: { getUser: async () => ({ data: { user: { id: "leader" } } }) }, from, rpc });
    const response = await POST(new Request("https://example.test/api/activities/activity/invitations", {
      method: "POST", body: JSON.stringify({ mode: "now", personIds: ["person"] }),
    }), { params: Promise.resolve({ activityId: activity.id }) });
    expect(response.status).toBe(400);
    expect((await response.json()).error).toContain("sista svarstid");
    expect(from).toHaveBeenCalledExactlyOnceWith("activities");
    expect(rpc).toHaveBeenCalledExactlyOnceWith("has_team_permission", {
      target_team_id: "team", target_permission: "invitation.manage",
    });
  },
);
