import { beforeEach, expect, it, vi } from "vitest";
import { GET } from "./route";

const { rpc, getClaims } = vi.hoisted(() => ({ rpc: vi.fn(), getClaims: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ rpc, auth: { getClaims } }) }));

const teamId = "a3000000-0000-0000-0000-000000000001";
const request = (monday = "2030-10-21") => new Request(`https://example.test/api/rotation-calendar?teamId=${teamId}&monday=${monday}`);
beforeEach(() => {
  vi.clearAllMocks();
  getClaims.mockResolvedValue({ data: { claims: { sub: "leader" } } });
});

it("requires a verified account and a valid week before fetching activities", async () => {
  getClaims.mockResolvedValueOnce({ data: null });
  expect((await GET(request())).status).toBe(401);
  expect((await GET(request("2030-10-22"))).status).toBe(400);
  expect(rpc).not.toHaveBeenCalled();
});

it("returns a private, account-bound week and propagates access failures", async () => {
  rpc.mockResolvedValueOnce({ data: [], error: null });
  const result = await GET(request());
  expect(rpc).toHaveBeenCalledWith("read_rotation_calendar", { target_team_id: teamId, first_day: "2030-10-21" });
  expect(result.headers.get("cache-control")).toBe("private, no-store");
  expect(await result.json()).toEqual({ accountId: "leader", activities: [] });
  rpc.mockResolvedValueOnce({ error: { code: "42501" } });
  expect((await GET(request())).status).toBe(403);
  rpc.mockResolvedValueOnce({ data: null });
  expect((await GET(request())).status).toBe(503);
});
