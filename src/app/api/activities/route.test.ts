import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { BASE_DISCIPLINE_DEFAULTS } from "@/lib/discipline-defaults";

const mocks = vi.hoisted(() => ({ client: vi.fn(), type: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: mocks.client }));
vi.mock("@/lib/activity-configuration", () => ({ requireActivityType: mocks.type }));
import { POST } from "./route";

function setup() {
  const inserts: Record<string, unknown[]> = {};
  const from = vi.fn((table: string) => {
    let inserted: unknown;
    const result = () => ({ data: table === "teams" ? { id: "team", organization_id: "org" }
      : table === "organizations" ? { time_zone: "Europe/Stockholm" }
      : table === "memberships" ? [{ person_id: "person" }]
      : table === "activities" ? { ...(inserted as object), id: "activity" } : [], error: null });
    const builder = {
      select: vi.fn(), eq: vi.fn(), in: vi.fn(), is: vi.fn(),
      upsert: vi.fn((value: unknown) => { (inserts[table] ??= []).push(value); return builder; }),
      insert: vi.fn((value: unknown) => { inserted = value; (inserts[table] ??= []).push(value); return builder; }),
      maybeSingle: vi.fn(async () => result()), single: vi.fn(async () => result()),
      then: (resolve: (value: unknown) => unknown) => Promise.resolve(result()).then(resolve),
    };
    builder.select.mockReturnValue(builder); builder.eq.mockReturnValue(builder); builder.in.mockReturnValue(builder); builder.is.mockReturnValue(builder);
    return builder;
  });
  mocks.client.mockResolvedValue({ auth: { getUser: async () => ({ data: { user: { id: "user" } } }) },
    from, rpc: vi.fn(async (name: string, args: object) => {
      if (name === "create_team_activities") {
        inserts[name] = [args];
        return { data: { seriesId: null, activities: [{ id: "activity" }] }, error: null };
      }
      return { data: true, error: null };
    }) });
  mocks.type.mockResolvedValue({ id: "training", defaults: { rules: { responseDueRule: "start-2h" } } });
  return inserts;
}
const body = { teamId: "team", activityTypeId: "training", title: "Träning", startsAt: "2026-10-09T14:15:00Z", endsAt: "2026-10-09T15:15:00Z",
  invitationMode: "schedule", invitationAudience: "players", timingRules: { ...BASE_DISCIPLINE_DEFAULTS,
    duration: "PT60M", gatheringRule: "start", invitationRule: "start-6d", responseDueRule: "start-6h", reminderRules: ["deadline-5d", "deadline-2d"] } };
const request = (value: object) => new Request("http://localhost/api/activities", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(value) });
beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date("2026-10-06T10:00:00Z")); });
afterEach(() => vi.useRealTimers());

it("creates a single activity with a due-now invitation and only future reminders", async () => {
  const inserts = setup();
  const response = await POST(request(body));
  expect(response.status).toBe(201);
  expect(inserts.activities[0]).toMatchObject({ invitation_send_at: "2026-10-06T10:00:00.000Z", response_due_at: "2026-10-09T08:15:00.000Z",
    reminder_send_ats: ["2026-10-07T08:15:00.000Z"], invitation_audience_kind: "players" });
  expect((await response.json()).activity.invitation_send_at).toBe("2026-10-06T10:00:00.000Z");
});
it("keeps a future invitation time unchanged", async () => {
  const inserts = setup();
  vi.setSystemTime(new Date("2026-10-01T10:00:00Z"));
  expect((await POST(request(body))).status).toBe(201);
  expect(inserts.activities[0]).toMatchObject({ invitation_send_at: "2026-10-03T14:15:00.000Z", reminder_send_ats: ["2026-10-04T08:15:00.000Z", "2026-10-07T08:15:00.000Z"] });
});
it("rejects an elapsed answer deadline before creating the activity", async () => {
  const inserts = setup();
  vi.setSystemTime(new Date("2026-10-09T08:15:00Z"));
  const response = await POST(request(body));
  expect(response.status).toBe(400);
  expect(await response.json()).toHaveProperty("error", expect.stringContaining("Sista svarstid har passerat"));
  expect(inserts).toEqual({});
});

it.each(["none", "now", "schedule"])("persists the team's two-hour default for %s", async invitationMode => {
  const inserts = setup();
  const response = await POST(request({ ...body, timingRules: undefined, invitationMode, personIds: ["person"] }));
  expect(response.status).toBe(201);
  if (invitationMode === "none") {
    expect(inserts.create_team_activities[0]).toMatchObject({ occurrences: [{ responseDueAt: "2026-10-09T12:15:00.000Z" }] });
    expect(inserts.invitations).toBeUndefined();
    expect(inserts.activity_events).toBeUndefined();
  } else {
    expect(inserts.activities[0]).toMatchObject({ response_due_at: "2026-10-09T12:15:00.000Z" });
  }
});
it("rejects a send at the deadline until a future time is explicitly selected", async () => {
  const inserts = setup();
  vi.setSystemTime(new Date("2026-10-09T12:15:00Z"));
  const direct = { ...body, timingRules: undefined, invitationMode: "now", personIds: ["person"] };
  expect((await POST(request(direct))).status).toBe(400);
  expect(inserts).toEqual({});
  expect((await POST(request({ ...direct, responseDueRule: "start-30m" }))).status).toBe(201);
  expect(inserts.activities[0]).toMatchObject({ response_due_at: "2026-10-09T13:45:00.000Z" });
});
