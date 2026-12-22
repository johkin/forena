import { beforeEach, expect, it, vi } from "vitest";
import { GET, POST } from "./route";

const { rpc, getUser, generateText } = vi.hoisted(() => ({ rpc: vi.fn(), getUser: vi.fn(), generateText: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: () => ({ rpc, auth: { getUser } }) }));
vi.mock("ai", () => ({ generateText, Output: { object: vi.fn() } }));

const teamId = crypto.randomUUID();
const typeId = crypto.randomUUID();
const groupId = crypto.randomUUID();
const personId = crypto.randomUUID();
const offerId = crypto.randomUUID();
const props = { params: Promise.resolve({ teamId }) };
const url = "https://forena.test/api/teams/" + teamId + "/activity-places";
const feedback = { op: "feedback", typeId, text: "Prioritera dem som tränat mest" };
const draft = { interpretation: "Hög närvaro", warning: "Antal eller andel?", suggestion: "Ange andel" };
const data = {
  timeZone: "Europe/Stockholm", teams: [], types: [{ id: typeId, name: "Match" }],
  groups: [{ id: groupId, name: "Grön" }], activities: [], policies: [],
  players: [{ id: personId, name: "Elsa", groupIds: [groupId], positions: ["goalkeeper"] }],
  offers: [{ id: offerId, capacity: 1, available: 1, host: { id: crypto.randomUUID(), name: "Värd" },
    teams: [{ id: teamId, name: "Gäst", capacity: null, booked: 0 }], reservations: [], conflicts: [],
    activity: { id: offerId, typeId, title: "Match", startsAt: "2030-10-12T12:00Z",
      endsAt: "2030-10-12T14:00Z", location: "Plan", responseDueAt: null, invitationSendAt: null } }],
};

beforeEach(() => {
  vi.resetAllMocks();
  getUser.mockResolvedValue({ data: { user: { id: crypto.randomUUID() } } });
  rpc.mockResolvedValue({ data });
  generateText.mockResolvedValue({ output: { ...draft, priority: "ambiguous", positions: [] } });
});

function post(body: unknown, origin = "https://forena.test") {
  return POST(new Request(url, { method: "POST", headers: { origin }, body: JSON.stringify(body) }), props);
}

it("checks session, origin, input and team rights before calling a model", async () => {
  expect((await post(feedback, "https://other.test")).status).toBe(403);
  expect((await post({ ...feedback, op: "create", players: [] })).status).toBe(400);
  getUser.mockResolvedValueOnce({ data: { user: null } });
  expect((await GET(new Request(url), props)).status).toBe(401);
  expect(rpc).not.toHaveBeenCalled();
  rpc.mockResolvedValueOnce({ error: { code: "42501" } });
  expect((await post(feedback)).status).toBe(403);
  expect(generateText).not.toHaveBeenCalled();
});

it("reviews a draft independently of the roster, without persisting it", async () => {
  expect(await (await post(feedback)).json()).toEqual({ data: draft });
  expect(generateText.mock.calls[0][0].prompt).toBe(JSON.stringify({ urvalsregel: feedback.text }));
  expect(rpc.mock.calls).toEqual([["read_activity_places", { target_team_id: teamId }]]);
  generateText.mockRejectedValueOnce(new Error("provider details"));
  expect((await post(feedback)).status).toBe(503);
});

it("suggests from one authorized subgroup with only two reads and no side effects", async () => {
  rpc.mockResolvedValueOnce({ data }).mockResolvedValueOnce({ data: {
    from: "2026-04-15", through: "2026-10-15", players: [{ personId, attended: 0, offers: 0,
      declines: 0, unknown: 0, trained: 8, sessions: 10, unreported: 0, played: 0, uncertainGames: 0 }],
  } });
  const result = await post({ op: "suggest", groupId, instructions: "", requests: [{ offerId, count: 1 }] });
  expect(await result.json()).toMatchObject({ data: { proposals: [{ offerId, players: [{ personId }] }] } });
  expect(rpc.mock.calls.map(call => call[0])).toEqual(["read_activity_places", "activity_place_history"]);
  expect(generateText).not.toHaveBeenCalled();
});

it("reports a lost race without a second write", async () => {
  rpc.mockResolvedValueOnce({ error: { code: "P0001", message: "Det finns inga lediga platser." } });
  const result = await post({ op: "confirm", assignments: [{ offerId, personIds: [personId] }] });
  expect(result.status).toBe(409);
  expect(await result.json()).toEqual({ error: "Det finns inga lediga platser." });
  expect(rpc).toHaveBeenCalledTimes(1);
});

it("requires the reviewed guest list, including for an empty offer", async () => {
  const remove = { op: "withdraw", offerId };
  expect((await post(remove)).status).toBe(400);
  expect((await post({ ...remove, personIds: [personId, personId] })).status).toBe(400);
  expect(rpc).not.toHaveBeenCalled();
  const command = { ...remove, personIds: [] };
  rpc.mockResolvedValueOnce({ data: { ok: true } }).mockResolvedValueOnce({ data: { ...data, offers: [] } });
  expect(await (await post(command)).json()).toMatchObject({ data: { offers: [] } });
  expect(rpc.mock.calls).toEqual([
    ["command_activity_places", { target_team_id: teamId, command }],
    ["read_activity_places", { target_team_id: teamId }],
  ]);
});

it("does not retry a withdrawal if the guest list changed", async () => {
  const message = "Gästlistan har ändrats. Uppdatera platserna och granska listan igen.";
  rpc.mockResolvedValueOnce({ error: { code: "P0001", message } });
  const result = await post({ op: "withdraw", offerId, personIds: [personId] });
  expect(result.status).toBe(409);
  expect(await result.json()).toEqual({ error: message });
  expect(rpc).toHaveBeenCalledTimes(1);
});
