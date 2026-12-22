import { beforeEach, describe, expect, it, vi } from "vitest";
import { getPersonalDashboard, getPersonalTeams, createPersonalPageReader } from "./personal-dashboard";

const reads: string[] = [];

const state = vi.hoisted(() => ({ user: { id: "user", email: "parent@example.test" } as { id: string; email: string } | null, pageError: null as unknown, tables: {} as Record<string, Record<string, unknown>[]>, calls: [] as { table: string; field: string; value: unknown }[] }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({
  auth: { getUser: async () => ({ data: { user: state.user } }) },
  from: (table: string) => query(table),
  rpc: (name: string, args: { target_organization_id?: string; target_activity_ids?: string[] }) => name === "my_activity_places"
    ? Promise.resolve({ data: state.tables.places ?? [], error: null })
    : name === "calendar_activity_audiences" ? query("audiences").in("activity_id", args.target_activity_ids ?? []) : query("duties").eq("organization_id", args.target_organization_id),
}) }));

function query(table: string) {
  let rows = state.tables[table] ?? [];
  const builder = {
    select: () => builder,
    eq: (field: string, value: unknown) => { state.calls.push({ table, field, value }); rows = rows.filter(row => row[field] === value); return builder; },
    in: (field: string, values: unknown[]) => { state.calls.push({ table, field, value: values }); rows = rows.filter(row => values.includes(row[field])); return builder; },
    gte: (field: string, value: string) => { rows = rows.filter(row => String(row[field]) >= value); return builder; },
    gt: (field: string, value: string) => { rows = rows.filter(row => String(row[field]) > value); return builder; },
    lt: (field: string, value: string) => { rows = rows.filter(row => String(row[field]) < value); return builder; },
    order: () => builder,
    range: async (from: number, to: number) => {
      reads.push(table);
      return { data: rows.slice(from, to + 1), count: rows.length, error: state.pageError };
    },
  };
  return builder;
}

const person = (id: string, org: string, user_id: string | null = null) => ({ id, organization_id: org, display_name: id, user_id });
const activity = (id: string, org: string, team: string) => ({ id, organization_id: org, team_id: team, title: id, starts_at: "2030-01-01T10:00:00Z", ends_at: "2030-01-01T12:00:00Z", status: "published", location: "Pitch", invitation_send_at: "2020-01-01T10:00:00Z" });

beforeEach(() => {
  reads.length = 0;
  state.user = { id: "user", email: "parent@example.test" };
  state.calls = [];
  state.pageError = null;
  state.tables = {
    people: [person("parent", "uik", "user"), person("child1", "uik"), person("child2", "aik"), person("other", "aik")],
    person_guardians: [ { person_id: "child1", organization_id: "uik", guardian_user_id: "user" }, { person_id: "child2", organization_id: "aik", guardian_user_id: "user" }, { person_id: "other", organization_id: "aik", guardian_user_id: "someone" } ],
    organization_members: [{ organization_id: "uik", user_id: "user", role: "member" }],
    organizations: [ { id: "uik", name: "UIK", slug: "uik", time_zone: "Europe/Stockholm" }, { id: "aik", name: "AIK", slug: "aik", time_zone: "Europe/Stockholm" }, { id: "secret", name: "Secret" } ],
    teams: [{ id: "football", organization_id: "uik", section_id: "football", name: "F2016", slug: "f2016" }, { id: "floorball", organization_id: "aik", section_id: "floorball", name: "F2013", slug: "f2013" }, { id: "guest", organization_id: "aik", name: "F2015" }],
    memberships: [{ id: "m1", person_id: "child1", team_id: "football", role: "participant", starts_on: "2020-01-01", ends_on: null }, { id: "m2", person_id: "child2", team_id: "floorball", role: "participant", starts_on: "2020-01-01", ends_on: null }, { id: "m3", person_id: "parent", team_id: "football", role: "leader", starts_on: "2020-01-01", ends_on: null }],
    invitations: [{ id: "i1", organization_id: "uik", person_id: "child1", activity_id: "training", response: "pending" }, { id: "i2", organization_id: "uik", person_id: "parent", activity_id: "training", response: "accepted" }, { id: "i3", organization_id: "aik", person_id: "child2", activity_id: "match", response: "declined" }, { id: "private", organization_id: "aik", person_id: "other", activity_id: "match", response: "accepted" }],
    activities: [activity("training", "uik", "football"), activity("match", "aik", "floorball"), activity("uncalled", "uik", "football")],
    duties: [],
  };
});

describe("personal team navigation", () => {
  it("matches the dashboard's active teams without reading activities, invitations or duties", async ({ onTestFinished }) => {
    const referenceTime = "2026-10-12T10:00:00.000Z";
    vi.useFakeTimers({ toFake: ["Date"] });
    onTestFinished(() => { vi.useRealTimers(); });
    vi.setSystemTime(new Date(referenceTime));
    state.tables.team_access_assignments = [{ id: "access", person_id: "parent", team_id: "football", starts_on: "2020-01-01", ends_on: null }];
    state.tables.memberships.push({ id: "old", person_id: "child2", team_id: "guest", role: "participant", starts_on: "2020-01-01", ends_on: "2021-01-01" });
    state.tables.activities.push(activity("guest-match", "aik", "guest"));
    state.tables.duties.push({ organization_id: "aik", person_id: "child2", activity_id: "guest-match", team_id: "guest" });
    const dashboard = await getPersonalDashboard();
    reads.length = 0;

    const navigation = await getPersonalTeams();
    expect(dashboard).toMatchObject({ accountId: "user", referenceTime });
    expect(navigation).toEqual({
      accountId: dashboard?.accountId,
      referenceTime: dashboard?.referenceTime,
      organizations: dashboard?.organizations,
      teams: dashboard?.teams,
    });
    expect(navigation?.teams.map(({ team, roles }) => [team.id, roles])).toEqual([
      ["floorball", ["Målsman"]],
      ["football", ["Målsman", "Ledare", "Lagåtkomst"]],
    ]);
    expect(reads.sort()).toEqual([
      "memberships", "organization_members", "organizations", "people", "person_guardians", "team_access_assignments", "teams",
    ]);
  });

  it("skips all reads when signed out", async () => {
    state.user = null;
    expect(await getPersonalTeams()).toBeNull();
    expect(reads).toEqual([]);
  });
});

describe("personal cross-club dashboard", () => {
  it("preserves a club role without a team role and does not infer roles from guardian links", async () => {
    state.tables.organization_members = [{ organization_id: "uik", user_id: "user", role: "admin" }];
    state.tables.memberships = [];
    const data = await getPersonalDashboard();
    expect(data?.teams).toEqual([]);
    expect(data?.organizations.find(o => o.id === "uik")?.role).toBe("admin");
    expect(data?.organizations.find(o => o.id === "aik")?.role).toBeUndefined();
  });
  it("loads own and guarded people's activities across clubs, never teammates' responses", async () => {
    const data = await getPersonalDashboard();
    expect(data?.organizations.map(o => o.name)).toEqual(["AIK", "UIK"]);
    expect(data?.activities.map(a => a.member.id).sort()).toEqual(["child1", "child1", "child2", "parent", "parent"]);
    expect(data?.activities.find(a => a.member.id === "child2")?.invitation?.response).toBe("declined");
    const training = data?.activities.filter(item => item.activity.id === "training") ?? [];
    expect(training).toHaveLength(2);
    expect(training[0].activity).toBe(training[1].activity);
    expect(training.map(item => item.invitation?.response).sort()).toEqual(["accepted", "pending"]);
    expect(data?.teams.find(t => t.team.id === "football")?.roles).toEqual(["Målsman", "Ledare"]);
    expect(state.calls).toContainEqual({ table: "invitations", field: "person_id", value: ["parent", "child1", "child2"] });
    expect(data?.activities.filter(a => a.activity.id === "uncalled").map(a => a.member.id).sort()).toEqual(["child1", "parent"]);
  });
  it("includes a cross-team invitation and duty-only activity without granting team membership", async () => {
    state.tables.invitations.push({ id: "guest-invite", person_id: "child2", organization_id: "aik", activity_id: "guest-match", response: "pending" });
    state.tables.activities.push(activity("guest-match", "aik", "guest"), activity("cafe", "uik", "football"));
    state.tables.duties.push({ organization_id: "uik", person_id: "child1", activity_id: "cafe", team_id: "football" });
    const data = await getPersonalDashboard();
    expect(data?.activities.find(a => a.activity.id === "cafe" && a.member.id === "child1")).toMatchObject({ hasDutyAssignment: true, invitation: undefined });
    expect(data?.activities.find(a => a.activity.id === "guest-match")?.team.id).toBe("guest");
    expect(data?.teams.some(t => t.team.id === "guest")).toBe(false);
  });
  it("shows future activities without exposing unsent replies; hides drafts, cancelled and ended activities", async () => {
    state.tables.activities.push({ ...activity("future", "uik", "football"), invitation_send_at: "2031-01-01T10:00:00Z" }, { ...activity("draft", "uik", "football"), status: "draft" }, { ...activity("cancelled", "uik", "football"), status: "cancelled" }, { ...activity("ended", "uik", "football"), ends_at: "2020-01-01T12:00:00Z" });
    for (const id of ["future", "draft", "cancelled", "ended"]) state.tables.invitations.push({ id, person_id: "child1", activity_id: id, organization_id: "uik", response: "pending" });
    const data = await getPersonalDashboard();
    expect(new Set(data?.activities.map(a => a.activity.id))).toEqual(new Set(["training", "match", "uncalled", "future"]));
    expect(data?.activities.filter(a => a.activity.id === "future").every(a => !a.invitation)).toBe(true);
  });
  it("does not include unrelated teams or memberships outside the activity date", async () => {
    state.tables.activities.push(activity("unrelated", "aik", "guest"));
    state.tables.memberships = state.tables.memberships.map(m => m.person_id === "child1" ? {...m, ends_on:"2029-12-31"} : m.person_id === "parent" ? {...m, starts_on:"2030-01-02"} : m);
    const data = await getPersonalDashboard();
    expect(data?.activities.some(a => a.activity.id === "unrelated" || a.activity.id === "uncalled")).toBe(false);
    // Explicit invitations still connect a person even after leaving the team.
    expect(data?.activities.some(a => a.activity.id === "training")).toBe(true);
  });
  it("uses the club-local activity day for membership boundaries", async () => {
    state.tables.organizations[0].time_zone="America/Los_Angeles";
    state.tables.memberships=state.tables.memberships.filter(m => m.person_id!=="parent").map(m => m.person_id==="child1" ? {...m,ends_on:"2029-12-31"} : m);
    state.tables.activities.push({...activity("last-local-day","uik","football"),starts_at:"2030-01-01T02:00:00Z"}, {...activity("after-local-day","uik","football"),starts_at:"2030-01-01T12:00:00Z"});
    const data=await getPersonalDashboard();
    expect(data?.activities.filter(a=>a.activity.id==="last-local-day").map(a=>a.member.id)).toEqual(["child1"]);
    expect(data?.activities.some(a=>a.activity.id==="after-local-day")).toBe(false);
  });
  it("includes future team memberships only for activities within their dates", async () => {
    state.tables.memberships=[{id:"future",person_id:"child1",team_id:"football",role:"participant",starts_on:"2030-01-01",ends_on:"2030-01-31"}];
    const data=await getPersonalDashboard();
    expect(data?.activities.filter(a=>a.activity.id==="uncalled").map(a=>a.member.id)).toEqual(["child1"]);
    expect(data?.teams).toEqual([]);
  });
  it("includes own team-access activities without inventing invitations", async () => {
    state.tables.memberships = [];
    state.tables.team_access_assignments = [{id:"access",person_id:"parent",team_id:"football",starts_on:"2020-01-01",ends_on:null}];
    const data = await getPersonalDashboard();
    expect(data?.activities.filter(a => a.activity.id === "uncalled")).toMatchObject([{member:{id:"parent"},invitation:undefined}]);
  });
  it("returns an empty personal page for a new account and does not read private data when signed out", async () => {
    state.tables = {};
    expect(await getPersonalDashboard()).toMatchObject({ activities: [], teams: [], organizations: [] });
    state.user = null;
    state.calls = [];
    expect(await getPersonalDashboard()).toBeNull();
    expect(state.calls).toEqual([]);
  });
  it("does not list ended or not-yet-started memberships as my teams", async () => {
    state.tables.memberships = [{ id: "old", person_id: "child1", team_id: "football", role: "participant", starts_on: "2020-01-01", ends_on: "2021-01-01" }, { id: "future", person_id: "child2", team_id: "floorball", role: "participant", starts_on: "2030-01-01", ends_on: null }];
    expect((await getPersonalDashboard())?.teams).toEqual([]);
  });
});

it("paginates even when the server returns fewer rows than requested", async () => {
  const page = vi.fn(async (from: number) => ({ data: [from], count: 3, error: null }));
  expect(await createPersonalPageReader()(page)).toEqual([0, 1, 2]);
  expect(page.mock.calls.map(args => args[0])).toEqual([0, 1, 2]);
});
it("fails closed on a failed or incomplete read instead of showing an empty family calendar", async () => {
  await expect(createPersonalPageReader()(async () => ({ data: [], count: 1, error: null }))).rejects.toThrow("fullständigt");
  await expect(createPersonalPageReader()(async () => ({ data: null, count: null, error: new Error() }))).rejects.toThrow("kunde inte hämtas");
});


it("reads one Stockholm month including previous teams and cancellations without changing agenda", async () => {
  const past = { ...activity("past", "uik", "football"), starts_at: "2026-10-12T10:00:00Z", ends_at: "2026-10-12T12:00:00Z" };
  state.tables.activities.push(past, { ...past, id: "cancelled-past", status: "cancelled" }, { ...past, id: "draft-past", status: "draft" });
  state.tables.memberships = state.tables.memberships.map(m => m.person_id === "child1" ? { ...m, ends_on: "2026-10-13" } : m);
  state.tables.activity_attendance_reports = [{ id: "report", activity_id: "past" }];
  state.tables.activity_attendance_records = [{ report_id: "report", person_id: "parent" }];
  const data = await getPersonalDashboard("2026-10");
  expect(new Set(data?.activities.map(item => item.activity.id))).toEqual(new Set(["past", "cancelled-past"]));
  expect(data?.activities.find(item => item.activity.id === "past" && item.member.id === "child1")?.attendance).toBe("absent");
  expect(data?.activities.find(item => item.activity.id === "past" && item.member.id === "parent")?.attendance).toBe("present");
  expect(data?.activities.find(item => item.activity.id === "cancelled-past")?.attendance).toBe("unknown");
  expect((await getPersonalDashboard())?.activities.some(item => item.activity.id === "past")).toBe(false);
});

it("keeps unsent training for children and leaders, but excludes children from leader-only meetings", async () => {
  state.tables.activities.push({ ...activity("meeting", "uik", "football"), invitation_audience_kind: "leaders", invitation_send_at: null });
  const data = await getPersonalDashboard("2030-01");
  expect(data?.activities.filter(item => item.activity.id === "uncalled").map(item => item.member.id).sort()).toEqual(["child1", "parent"]);
  expect(data?.activities.filter(item => item.activity.id === "meeting").map(item => item.member.id)).toEqual(["parent"]);
  expect(data?.calendarScope?.people.find(person => person.id === "parent")?.isSelf).toBe(true);
  expect(data?.activities.some(item => item.member.id === "other")).toBe(false);
});

describe("dashboard JWT diagnostics", () => {
  it.each([
    ["JWT not in audience", "audience"],
    ["JWT issued at future", "iat"],
    ["JWT not yet valid", "nbf"],
    ["JWT expired", "exp"],
    ["Parsing claims failed", "parse"],
    ["The JWT 'aud' claim must be a string or an array of strings", "parse"],
    ["JWT expired: synthetic-private-marker", "unknown"],
    [undefined, "unknown"],
  ])("logs only the allowed category for %s, once per concurrent dashboard", async (message, category) => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      state.pageError = { code: "PGRST303", message, details: "synthetic-private-marker" };
      await Promise.all([1, 2].map(() =>
        expect(getPersonalDashboard()).rejects.toThrow("Din översikt kunde inte hämtas."),
      ));
      expect(warn.mock.calls).toEqual([["PGRST303", category], ["PGRST303", category]]);
    } finally {
      warn.mockRestore();
    }
  });

  it("keeps other errors out of the diagnostic log", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      state.pageError = { code: "42501", message: "JWT expired" };
      await expect(getPersonalDashboard()).rejects.toThrow("Din översikt kunde inte hämtas.");
      expect(warn).not.toHaveBeenCalled();
    } finally {
      warn.mockRestore();
    }
  });
});

describe("personal activity places", () => {
  const guest = {
    activityId: "away", teamId: "host", organizationId: "uik", sectionId: "football",
    teamName: "F2015", teamSlug: "f2015", season: "2030",
    title: "Match", startsAt: "2030-01-05T13:00:00Z", endsAt: "2030-01-05T14:00:00Z", location: "IP",
    invitationSendAt: "2030-01-02T17:00:00Z", responseDueAt: "2030-01-04T17:00:00Z", invited: false, released: false,
  };
  it.each(["child1", "parent"])("shows a reservation before invitation to the guardian or player for %s", async personId => {
    state.tables.places = [{ ...guest, personId }, { ...guest, personId: "other" }, { ...guest, personId: "child2" }];
    for (const month of [undefined, "2030-01"]) {
      const dashboard = await getPersonalDashboard(month);
      expect(dashboard?.activities.filter(item => item.activity.id === guest.activityId)).toMatchObject([{
        placeStatus: "reserved", member: { id: personId }, team: { id: guest.teamId, name: "F2015" },
        invitation: undefined, activity: { startsAt: guest.startsAt, location: "IP", invitationSendAt: guest.invitationSendAt },
      }]);
      expect(dashboard?.teams.some(t => t.team.id === guest.teamId)).toBe(false);
      expect(dashboard?.calendarScope?.people.find(p => p.id === personId)?.teamIds).toContain(guest.teamId);
    }
    const february = await getPersonalDashboard("2030-02");
    expect(february?.activities.some(item => item.activity.id === guest.activityId)).toBe(false);
  });

  it("merges the invitation by person, keeping the replacement deadline separate from the original", async () => {
    const original = "2020-01-01T10:00:00Z";
    state.tables.activities[0].response_due_at = original;
    const invited = { ...guest, activityId: "training", teamId: "football", invited: true, invitationSendAt: null };
    state.tables.places = [
      { ...invited, personId: "child1" }, { ...invited, personId: "parent", responseDueAt: original, released: true },
    ];
    const dashboard = await getPersonalDashboard("2030-01");
    const training = dashboard?.activities.filter(item => item.activity.id === "training") ?? [];
    expect(training).toHaveLength(2);
    expect(training.find(item => item.member.id === "child1")).toMatchObject({
      placeStatus: "invited", activity: { responseDueAt: guest.responseDueAt }, invitation: { id: "i1", response: "pending" },
    });
    expect(training.find(item => item.member.id === "parent")).toMatchObject({
      placeStatus: "released", activity: { responseDueAt: original }, invitation: { id: "i2" },
    });
  });
});
