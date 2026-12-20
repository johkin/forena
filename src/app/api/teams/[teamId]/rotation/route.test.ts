import { beforeEach, expect, it, vi } from "vitest";
import { POST } from "./route";

const client = vi.hoisted(() => ({ auth: { getUser: vi.fn() }, rpc: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => client }));

const teamId = "a0000000-0000-0000-0000-000000000001";
const command = { op: "accept", swapId: "a0000000-0000-0000-0000-000000000002" };
const schedule = {
  canManage: false, timeZone: "Europe/Stockholm", teams: [], players: [],
  groups: [], sessions: [], offers: [], periods: [], family: [],
};

function submit(data: unknown, origin = "https://forena.test") {
  const request = new Request(`https://forena.test/api/teams/${teamId}/rotation`, {
    method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify(data),
  });
  return POST(request, { params: Promise.resolve({ teamId }) });
}

beforeEach(() => {
  vi.resetAllMocks();
  client.auth.getUser.mockResolvedValue({ data: { user: { id: "guardian" } } });
});

it("requires a same-origin request and a verified session", async () => {
  expect((await submit(command, "https://elsewhere.test")).status).toBe(403);
  client.auth.getUser.mockResolvedValue({ data: { user: null } });
  expect((await submit(command)).status).toBe(401);
  expect(client.rpc).not.toHaveBeenCalled();
});

it("does not accept an actor or a partial week from the browser", async () => {
  expect((await submit({ ...command, acceptedBy: teamId })).status).toBe(400);
  expect((await submit({ op: "offer", homeTeamId: teamId, firstId: teamId, capacity: 1, enabled: true })).status).toBe(400);
  expect(client.rpc).not.toHaveBeenCalled();
});

it.each([["23514", 409], ["40001", 409], ["42501", 403], ["55000", 409]])(
  "does not report success or expose database details on %s", async (code, status) => {
    client.rpc.mockResolvedValue({ error: { code, message: "private details" } });
    const result = await submit(command);
    expect(result.status).toBe(status);
    expect(await result.text()).not.toContain("private details");
    expect(client.rpc).toHaveBeenCalledTimes(1);
  },
);

it("returns a freshly authorized view after the atomic command", async () => {
  client.rpc.mockResolvedValueOnce({ error: null }).mockResolvedValueOnce({ data: schedule });
  const result = await submit(command);
  expect(client.rpc.mock.calls).toEqual([
    ["command_rotation", { target_team_id: teamId, command }],
    ["read_rotation", { target_team_id: teamId }],
  ]);
  expect(result.headers.get("cache-control")).toContain("no-store");
  expect(await result.json()).toEqual({ data: schedule });
});

it("distinguishes a saved change from a failed refresh", async () => {
  client.rpc.mockResolvedValueOnce({ error: null }).mockResolvedValueOnce({ data: null });
  const result = await submit(command);
  expect(result.status).toBe(503);
  expect((await result.json()).error).toMatch(/sparades/);
});
