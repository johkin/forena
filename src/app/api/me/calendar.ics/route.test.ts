import { createHash } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { GET } from "./route";
import { DELETE, GET as getSubscription, POST } from "../calendar/subscription/route";

const mocks = vi.hoisted(() => ({ user: vi.fn(), rpc: vi.fn(), readLink: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { getUser: mocks.user }, rpc: mocks.rpc }) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ rpc: mocks.readLink }) }));

const origin = "https://forena.example";
const url = origin + "/api/me/calendar.ics";
const subscriptionUrl = origin + "/api/me/calendar/subscription";
const change = (method: string, from = origin) => new Request(subscriptionUrl, { method, headers: { origin: from } });
const hash = (token: string) => createHash("sha256").update(token).digest("hex");

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("SITE_URL", origin);
  mocks.user.mockResolvedValue({ data: { user: { id: "owner" } } });
  mocks.rpc.mockResolvedValue({ data: [], error: null });
  mocks.readLink.mockResolvedValue({ data: [], error: null });
});

afterEach(() => vi.unstubAllEnvs());

it("requires a session when no subscription token is provided", async () => {
  mocks.user.mockResolvedValueOnce({ data: { user: null } });
  expect((await GET(new Request(url))).status).toBe(401);
  expect(mocks.rpc).not.toHaveBeenCalled();
  const response = await GET(new Request(url));
  expect(response.status).toBe(200);
  expect(response.headers.get("content-type")).toBe("text/calendar; charset=utf-8");
  expect(response.headers.get("cache-control")).toContain("private, no-store");
  expect(await response.text()).toContain("BEGIN:VCALENDAR");
  expect(mocks.rpc).toHaveBeenCalledWith("read_personal_calendar");
  expect(mocks.readLink).not.toHaveBeenCalled();
});

it("issues a secret link, reads only by digest without a session and revokes it", async () => {
  const created = await POST(change("POST"));
  expect(created.headers.get("cache-control")).toContain("no-store");
  const link = (await created.json()).url;
  expect(link).toMatch(/^https:\/\/forena\.example\/api\/me\/calendar\.ics\?token=[a-f0-9]{64}$/);
  const digest = hash(new URL(link).searchParams.get("token") ?? "");
  expect(mocks.rpc).toHaveBeenCalledWith("set_calendar_subscription", { token_hash: digest });
  mocks.user.mockClear();
  const response = await GET(new Request(link));
  expect(response.status).toBe(200);
  expect(mocks.user).not.toHaveBeenCalled();
  expect(mocks.readLink).toHaveBeenCalledWith("read_calendar_subscription", { token_hash: digest });
  expect((await DELETE(change("DELETE"))).status).toBe(204);
  expect(mocks.rpc).toHaveBeenLastCalledWith("set_calendar_subscription", { token_hash: null });
});

it.each([true, false])("returns only the caller's subscription status when active is %s", async (active) => {
  mocks.rpc.mockResolvedValueOnce({ data: active, error: null });
  const response = await getSubscription(new Request(subscriptionUrl, { headers: { "X-Forena-Account": "owner" } }));
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(await response.json()).toEqual({ active });
  expect(mocks.rpc).toHaveBeenCalledWith("has_calendar_subscription");
  expect(mocks.readLink).not.toHaveBeenCalled();
});

it("requires a logged-in user and never interprets a failed lookup as an inactive link", async () => {
  mocks.user.mockResolvedValueOnce({ data: { user: null } });
  expect((await getSubscription(new Request(subscriptionUrl))).status).toBe(401);
  expect(mocks.rpc).not.toHaveBeenCalled();
  for (const result of [{ data: null, error: { code: "failure" } }, { data: { token_hash: "private" }, error: null }]) {
    mocks.rpc.mockResolvedValueOnce(result);
    const response = await getSubscription(new Request(subscriptionUrl));
    expect(response.status).toBe(503);
    expect(await response.text()).toBe("");
  }
});

it("rejects status reads and mutations when the profile no longer matches the session", async () => {
  const headers = { origin, "X-Forena-Account": "previous-account" };
  expect((await getSubscription(new Request(subscriptionUrl, { headers }))).status).toBe(401);
  expect((await POST(new Request(subscriptionUrl, { method: "POST", headers }))).status).toBe(401);
  expect((await DELETE(new Request(subscriptionUrl, { method: "DELETE", headers }))).status).toBe(401);
  expect(mocks.rpc).not.toHaveBeenCalled();
});

it("creates a link only when none exists and never rotates on a stale first request", async () => {
  const headers = { origin, "X-Forena-Account": "owner", "If-None-Match": "*" };
  const create = () => POST(new Request(subscriptionUrl, { method: "POST", headers }));
  mocks.rpc.mockResolvedValueOnce({ data: true, error: null });
  const created = await create();
  expect(created.status).toBe(200);
  const link = new URL((await created.json()).url);
  const token = link.searchParams.get("token") ?? "";
  expect(token).toMatch(/^[a-f0-9]{64}$/);
  expect(mocks.rpc).toHaveBeenCalledWith("create_calendar_subscription", { token_hash: hash(token) });

  mocks.rpc.mockResolvedValueOnce({ data: false, error: null });
  const conflict = await create();
  expect(conflict.status).toBe(409);
  expect(conflict.headers.get("cache-control")).toBe("private, no-store");
  expect(await conflict.text()).toBe("");
  expect(mocks.rpc).toHaveBeenCalledTimes(2);
  expect(mocks.rpc).toHaveBeenLastCalledWith("create_calendar_subscription", { token_hash: expect.any(String) });
});

it("does not rotate when an unsupported condition is supplied", async () => {
  const headers = { origin, "If-None-Match": '"unknown"' };
  expect((await POST(new Request(subscriptionUrl, { method: "POST", headers }))).status).toBe(400);
  expect(mocks.rpc).not.toHaveBeenCalled();
});

it("preserves the browser origin when Next normalizes a loopback address", async () => {
  vi.stubEnv("SITE_URL", "");
  const local = "http://127.0.0.1:3000";
  const request = (from: string) => new Request("http://localhost:3000/api/me/calendar/subscription", {
    method: "POST", headers: { origin: from, host: "127.0.0.1:3000" },
  });
  expect((await POST(request("http://localhost:3000"))).status).toBe(403);
  expect((await POST(request("http://127.0.0.1:3001"))).status).toBe(403);
  expect(mocks.rpc).not.toHaveBeenCalled();
  const response = await POST(request(local));
  expect(response.status).toBe(200);
  expect(new URL((await response.json()).url).origin).toBe(local);
});

it("rejects cross-origin and unauthenticated changes", async () => {
  mocks.user.mockResolvedValue({ data: { user: null } });
  expect((await POST(change("POST", "https://other.example"))).status).toBe(403);
  expect((await DELETE(change("DELETE", "https://other.example"))).status).toBe(403);
  expect((await POST(change("POST"))).status).toBe(401);
  expect((await DELETE(change("DELETE"))).status).toBe(401);
  expect(mocks.rpc).not.toHaveBeenCalled();
});

it("never falls back to cookies for malformed or revoked links", async () => {
  mocks.readLink.mockResolvedValue({ data: null, error: null });
  for (const token of ["", "invalid", "a".repeat(64) + "&token=b", "b".repeat(64)]) {
    expect((await GET(new Request(url + "?token=" + token))).status).toBe(404);
  }
  expect(mocks.readLink).toHaveBeenCalledTimes(1);
  expect(mocks.user).not.toHaveBeenCalled();
});

it("does not replace calendars with empty feeds on errors or invalid data", async () => {
  mocks.rpc.mockResolvedValue({ data: null, error: { code: "failure" } });
  expect((await POST(change("POST"))).status).toBe(503);
  expect((await GET(new Request(url))).status).toBe(503);
  mocks.readLink.mockResolvedValue({ data: [{}], error: null });
  expect((await GET(new Request(url + "?token=" + "a".repeat(64)))).status).toBe(503);
});
