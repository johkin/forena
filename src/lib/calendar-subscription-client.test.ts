import { afterEach, expect, it, vi } from "vitest";
import { requestCalendarSubscription } from "./calendar-subscription-client";

const endpoint = "/api/me/calendar/subscription";
const url = "http://localhost:3000/api/me/calendar.ics?token=example";

afterEach(() => vi.unstubAllGlobals());

it("uses the current profile account for every operation and never rotates on first creation", async () => {
  const request = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ active: false, url }))
    .mockResolvedValueOnce(Response.json({ url }))
    .mockResolvedValueOnce(Response.json({ url }))
    .mockResolvedValueOnce(new Response(null, { status: 204 }));
  vi.stubGlobal("fetch", request);

  expect(await requestCalendarSubscription("owner", "status")).toEqual({ status: "inactive" });
  expect(await requestCalendarSubscription("owner", "create")).toEqual({ status: "created", url });
  expect(await requestCalendarSubscription("owner", "replace")).toEqual({ status: "created", url });
  expect(await requestCalendarSubscription("owner", "revoke")).toEqual({ status: "revoked" });

  expect(request.mock.calls.map(([path, init]) => {
    const headers = new Headers(init?.headers);
    expect(path).toBe(endpoint);
    expect(headers.get("X-Forena-Account")).toBe("owner");
    expect(init?.cache).toBe("no-store");
    return [init?.method, headers.get("If-None-Match")];
  })).toEqual([["GET", null], ["POST", "*"], ["POST", null], ["DELETE", null]]);
});

it("keeps a concurrent subscription and handles a changed login without retrying", async () => {
  const request = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(new Response(null, { status: 409 }))
    .mockResolvedValueOnce(new Response(null, { status: 401 }));
  vi.stubGlobal("fetch", request);

  expect(await requestCalendarSubscription("owner", "create")).toEqual({ status: "conflict" });
  expect(await requestCalendarSubscription("owner", "revoke")).toEqual({ status: "unauthorized" });
  expect(request).toHaveBeenCalledTimes(2);
});

it("never displays a link from a status response or assumes a failed mutation succeeded", async () => {
  const request = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ active: true, url }))
    .mockResolvedValueOnce(Response.json({ active: "false" }))
    .mockResolvedValueOnce(Response.json({ url: "javascript:alert(1)" }))
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockRejectedValueOnce(new Error("offline"));
  vi.stubGlobal("fetch", request);

  expect(await requestCalendarSubscription("owner", "status")).toEqual({ status: "active" });
  expect(await requestCalendarSubscription("owner", "status")).toEqual({ status: "error" });
  expect(await requestCalendarSubscription("owner", "create")).toEqual({ status: "error" });
  expect(await requestCalendarSubscription("owner", "replace")).toEqual({ status: "error" });
  expect(await requestCalendarSubscription("owner", "revoke")).toEqual({ status: "error" });
  expect(request).toHaveBeenCalledTimes(5);
});
