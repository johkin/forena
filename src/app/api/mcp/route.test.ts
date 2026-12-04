import { generateKeyPairSync, randomBytes } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const origin = "https://127.0.0.1:44433";
const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const key = { ...privateKey.export({ format: "jwk" }), alg: "RS256", kid: "unit-test" };

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv("VERCEL", "");
  vi.stubEnv("SITE_URL", origin);
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://127.0.0.1:44434");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_unit");
  vi.stubEnv("FORENA_CHATGPT_JWKS", JSON.stringify({ keys: [key] }));
  vi.stubEnv("FORENA_CHATGPT_COOKIE_KEYS", JSON.stringify([randomBytes(32).toString("hex")]));
  vi.stubEnv("SUPABASE_SECRET_KEY", "sb_secret_unit");
});
afterEach(() => vi.unstubAllEnvs());

async function initialize() {
  const { POST } = await import("./route");
  return POST(new Request(origin + "/api/mcp", { method: "POST", headers: { host: new URL(origin).host } }));
}

async function metadataResponses() {
  const root = await import("@/app/.well-known/oauth-protected-resource/route");
  const path = await import("@/app/.well-known/oauth-protected-resource/api/mcp/route");
  return [root.GET(), path.GET()];
}

it.each(["SITE_URL", "NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
  "FORENA_CHATGPT_JWKS", "FORENA_CHATGPT_COOKIE_KEYS", "SUPABASE_SECRET_KEY"])(
  "serves only a safe availability error when %s is missing", async name => {
    vi.stubEnv(name, "");
    for (const response of [await initialize(), ...await metadataResponses()]) {
      expect(response.status).toBe(503);
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(await response.json()).toEqual({
        error: "temporarily_unavailable",
        error_description: "Förenas OAuth-anslutning är inte tillgänglig. Kontakta driftansvarig.",
      });
    }
  });

it("advertises the configured issuer and requires authentication", async () => {
  const response = await initialize();
  expect(response.status).toBe(401);
  expect(response.headers.get("www-authenticate")).toContain(origin + "/.well-known/oauth-protected-resource/api/mcp");
  for (const metadata of await metadataResponses()) {
    expect(await metadata.json()).toEqual({ resource: origin + "/api/mcp", authorization_servers: [origin],
      scopes_supported: ["teams.read"], bearer_methods_supported: ["header"] });
  }
});

it("only supports POST", async () => {
  const { GET, DELETE } = await import("./route");
  expect(GET().status).toBe(405);
  expect(DELETE().headers.get("allow")).toBe("POST");
});

it("discovers a list-only resource without changing the member resource", async () => {
  const { POST } = await import("./teams/route");
  const { GET } = await import("@/app/.well-known/oauth-protected-resource/api/mcp/teams/route");
  const resource = origin + "/api/mcp/teams";
  const response = await POST(new Request(resource, { method: "POST", headers: { host: new URL(origin).host } }));
  expect(response.status).toBe(401);
  expect(response.headers.get("www-authenticate")).toBe(
    `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource/api/mcp/teams", scope="teams.list"`);
  expect(await GET().json()).toEqual({ resource, authorization_servers: [origin],
    scopes_supported: ["teams.list"], bearer_methods_supported: ["header"] });
});
