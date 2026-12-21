import { beforeEach, expect, it, vi } from "vitest";
import { evaluationHandler } from "./server";

const client = vi.hoisted(() => ({ auth: { getUser: vi.fn() }, rpc: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => client }));
const teamId = crypto.randomUUID();
const revision = crypto.randomUUID();
const params = Promise.resolve({ teamId });
const grade = {
  personId: crypto.randomUUID(),
  metricId: crypto.randomUUID(),
  value: 10,
};

function submit(body: unknown, origin = "http://127.0.0.1:3112") {
  return evaluationHandler("rate")(
    new Request("http://localhost:3112/api", {
      method: "PUT",
      headers: { origin, host: "127.0.0.1:3112" },
      body: JSON.stringify(body),
    }),
    { params },
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  client.auth.getUser.mockResolvedValue({ data: { user: { id: "leader" } } });
});

it("requires the same origin and a verified session before writing", async () => {
  const body = { revision, scores: [grade] };
  expect((await submit(body, "https://other.invalid")).status).toBe(403);
  client.auth.getUser.mockResolvedValue({ data: { user: null } });
  expect((await submit(body)).status).toBe(401);
  expect(client.rpc).not.toHaveBeenCalled();
});
it("separates score commands from administration and rejects invalid integer scores", async () => {
  for (const value of [-1, 11, 2.5, null, "4"]) {
    expect(
      (await submit({ revision, scores: [{ ...grade, value }] })).status,
    ).toBe(400);
  }
  expect((await submit({ revision, scores: [], enabled: false })).status).toBe(
    400,
  );
  expect(client.rpc).not.toHaveBeenCalled();
});
it("returns a conflict without retrying a stale revision", async () => {
  client.rpc.mockResolvedValue({ error: { code: "PT409" } });
  const command = { revision, scores: [grade] };
  expect((await submit(command)).status).toBe(409);
  expect(client.rpc).toHaveBeenCalledExactlyOnceWith("player_evaluation", {
    target_team_id: teamId,
    command,
  });
});
