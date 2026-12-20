import { createHash } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { GET } from "./route";
import { DELETE, POST } from "../calendar/subscription/route";

const mocks = vi.hoisted(() => ({ user: vi.fn(), rpc: vi.fn(), readLink: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { getUser: mocks.user }, rpc: mocks.rpc }) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ rpc: mocks.readLink }) }));

const origin = "https://forena.example";
const url = origin + "/api/me/calendar.ics";
const change = (method: string, from = origin) => new Request(origin + "/api/me/calendar/subscription", { method, headers: { origin: from } });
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
