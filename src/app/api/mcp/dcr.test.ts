import { afterEach, expect, it, vi } from "vitest";
import { POST } from "./route";

const auth = vi.hoisted(() => ({ getClaims: vi.fn(), getUser: vi.fn() }));
vi.mock("@supabase/supabase-js", () => ({ createClient: () => ({ auth }) }));
vi.mock("@/lib/supabase/env", () => ({ getSupabaseEnvironment: () => ({
  url: "http://localhost:54321", publishableKey: "synthetic",
}) }));

afterEach(() => { vi.clearAllMocks(); vi.unstubAllEnvs(); });
it.each([
  ["fresh-client", "authenticated", true, 401],
  ["fresh-client", "https://forena.example/api/mcp", true, 401],
  ["known-client", "authenticated", true, 401],
  ["known-client", "https://forena.example/api/mcp", false, 401],
  ["known-client", "https://forena.example/api/mcp", true, 200],
] as const)("tools/list checks client %s, audience %s and active user %s", async (client, aud, active, status) => {
  vi.stubEnv("SITE_URL", "https://forena.example");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://issuer.example");
  vi.stubEnv("FORENA_MCP_OAUTH_CLIENT_IDS", "known-client");
  vi.stubEnv("FORENA_MCP_OAUTH_ENABLED", "true");
  auth.getClaims.mockResolvedValue({ data: { claims: { sub: "synthetic", role: "authenticated", client_id: client, aud } } });
  auth.getUser.mockResolvedValue({ data: { user: active ? { id: "synthetic" } : null } });
  const response = await POST(new Request("https://forena.example/api/mcp", {
    method: "POST", headers: { authorization: "Bearer synthetic", "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
  }));
  expect(response.status).toBe(status);
  if (status === 200) expect((await response.json()).result.tools.length).toBeGreaterThan(0);
});
