import { QueryClient } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { PersonalContext } from "./personal-context";
import { reservationRefresh, agendaQuery, applyInvitationResponse, contextQuery, loadPersonalMonth, personalKeys, PersonalSessionError, seedPersonalContext } from "./personal-queries";

const context: PersonalContext = {
  accountId: "parent",
  referenceTime: "2026-03-29T12:00:00.000Z",
  organizations: [{ id: "club", name: "Klubben", href: "/o/club", timeZone: "Europe/Stockholm" }],
  teams: [{ id: "team", organizationId: "club", name: "F2016", href: "/o/club/t/f2016", roles: ["Målsman"] }],
};
const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
const request = vi.fn<typeof fetch>();
const at = (minutes: number) => vi.setSystemTime(Date.parse(context.referenceTime) + minutes * 60_000);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  at(0);
  request.mockReset();
  vi.stubGlobal("fetch", request);
});
afterEach(() => {
  client.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("reuses the overview for fifteen minutes, then shares one refresh between menu readers", async () => {
  seedPersonalContext(client, context);
  const options = contextQuery("parent");
  at(14);
  expect(await client.fetchQuery(options)).toEqual(context);
  expect(request).not.toHaveBeenCalled();
  at(15);
  const fresh = { ...context, referenceTime: new Date().toISOString(), teams: [] };
  request.mockResolvedValueOnce(Response.json(fresh));
  await Promise.all([client.fetchQuery(options), client.fetchQuery(options)]);
  expect(request).toHaveBeenCalledExactlyOnceWith("/api/me/teams", expect.objectContaining({ cache: "no-store" }));
  seedPersonalContext(client, context);
  expect(client.getQueryData(options.queryKey)).toEqual(fresh);
});

it("refreshes on a club's local date change even within fifteen minutes", async () => {
  const late = { ...context, referenceTime: "2026-03-29T21:59:50.000Z" };
  seedPersonalContext(client, late);
  vi.setSystemTime(new Date("2026-03-29T22:00:00.000Z"));
  request.mockResolvedValueOnce(Response.json({ ...context, teams: [], referenceTime: new Date().toISOString() }));
  expect((await client.fetchQuery(contextQuery("parent"))).teams).toEqual([]);
  expect(request).toHaveBeenCalledOnce();
});

it("refreshes the agenda after two minutes without expiring navigation", async () => {
  seedPersonalContext(client, context);
  const options = agendaQuery("parent");
  client.setQueryData(options.queryKey, { context, items: [] });
  at(1);
  await client.fetchQuery(options);
  expect(request).not.toHaveBeenCalled();
  at(2);
  request.mockResolvedValueOnce(Response.json({ context, items: [] }));
  await client.fetchQuery(options);
  await client.fetchQuery(contextQuery("parent"));
  expect(request).toHaveBeenCalledExactlyOnceWith("/api/me/agenda", expect.objectContaining({ cache: "no-store" }));
});

it("never reuses another account's data or accepts a response from a switched session", async () => {
  seedPersonalContext(client, context);
  request.mockResolvedValueOnce(Response.json(context));
  await expect(client.fetchQuery(contextQuery("other"))).rejects.toThrow(PersonalSessionError);
  expect(client.getQueryData(personalKeys.context("other"))).toBeUndefined();
  request.mockResolvedValueOnce(Response.json({ context, items: [] }));
  await expect(client.fetchQuery(agendaQuery("other"))).rejects.toThrow(PersonalSessionError);
  request.mockResolvedValueOnce(Response.json({ accountId: "parent", people: [], teams: [], items: [], activities: [] }));
  await expect(loadPersonalMonth("other", "2026-03", new AbortController().signal)).rejects.toThrow(PersonalSessionError);
});

it.each([401, 403])("reports session failure on HTTP %s", async status => {
  request.mockResolvedValueOnce(new Response(null, { status }));
  await expect(client.fetchQuery(contextQuery("parent"))).rejects.toThrow(PersonalSessionError);
});

it("updates just the answered invitation in this account's agenda and months without renewing their lifetime", () => {
  const snapshot = { items: ["one", "two"].map(id => ({ invitation: { id, response: "pending" } })) };
  const agenda = personalKeys.agenda("parent");
  const calendar = personalKeys.calendar("parent", "2026-03");
  const other = personalKeys.agenda("other");
  for (const key of [agenda, calendar, other]) client.setQueryData(key, snapshot);
  at(1);
  applyInvitationResponse(client, "parent", "two", "accepted");
  for (const key of [agenda, calendar]) {
    expect(client.getQueryData(key)).toEqual({ items: [snapshot.items[0], { invitation: { id: "two", response: "accepted" } }] });
    expect(client.getQueryState(key)?.dataUpdatedAt).toBe(Date.parse(context.referenceTime));
  }
  expect(client.getQueryData(other)).toEqual(snapshot);
  expect(request).not.toHaveBeenCalled();
});

it("keeps a confirmed answer when an earlier calendar request is still in flight", async () => {
  const queryKey = personalKeys.calendar("parent", "2026-03");
  const old = { items: [{ invitation: { id: "two", response: "pending" } }] };
  client.setQueryData(queryKey, old);
  const aborted = vi.fn();
  const read = client.fetchQuery({ queryKey, queryFn: async ({ signal }) => {
    signal.addEventListener("abort", aborted);
    return old;
  } });
  applyInvitationResponse(client, "parent", "two", "declined");
  await read;
  expect(aborted).toHaveBeenCalledOnce();
  expect(client.getQueryData(queryKey)).toEqual({ items: [{ invitation: { id: "two", response: "declined" } }] });
  expect(client.getQueryState(queryKey)?.isInvalidated).toBe(true);
});

it("waits for the scheduled invitation, retries a delayed dispatch and stops on delivery", () => {
  const item = { team: { name: "F2015" }, member: { id: "p", displayName: "Elsa" }, placeStatus: "reserved" as const,
    activity: { id: "a", title: "Match", location: "IP", startsAt: "2030-01-03T13:00Z", endsAt: "2030-01-03T14:00Z",
      invitationSendAt: "2030-01-02T17:00Z" } };
  const sent = Date.parse(item.activity.invitationSendAt);
  expect(reservationRefresh([item], sent - 10_000)).toBe(10_000);
  expect(reservationRefresh([item], sent + 1)).toBe(60_000);
  expect(reservationRefresh([{ ...item, placeStatus: "invited" }], sent + 1)).toBe(false);
  expect(reservationRefresh([])).toBe(false);
});
