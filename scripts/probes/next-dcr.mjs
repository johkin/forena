// Run inside the disposable issuer's network namespace. No external endpoints.
import { getMcpOAuthConfig, isAllowedOAuthToken } from "../../src/lib/mcp/oauth.ts";
import assert from "node:assert/strict";
import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";

const issuer = "http://127.0.0.1:9999";
const resource = "http://localhost:3000/api/mcp";
const callback = "http://127.0.0.1:3100/callback";
async function request(url, options = {}) {
  const target = new URL(url, issuer);
  assert.equal(target.origin, issuer);
  return fetch(target, { ...options, redirect: "manual" });
}
async function json(url, options) {
  const response = await request(url, options);
  assert.ok(response.ok, `${new URL(url, issuer).pathname}: HTTP ${response.status}`);
  return response.json();
}
function post(body, headers = {}) {
  return { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) };
}
const discovery = await json("/.well-known/oauth-authorization-server");
assert.equal(discovery.issuer, issuer);
const client = await json(discovery.registration_endpoint, post({
  client_name: "Synthetic MCP reader", redirect_uris: [callback], token_endpoint_auth_method: "none",
  grant_types: ["authorization_code"], response_types: ["code"],
}));
assert.ok(client.client_id);
const user = await json("/signup", post({ email: `probe-${randomUUID()}@example.test`, password: randomBytes(32).toString("hex") }));
assert.ok(user.access_token);
const headers = { authorization: `Bearer ${user.access_token}`, origin: "http://localhost:3000" };
const verifier = randomBytes(40).toString("base64url");
const state = randomUUID();
const params = new URLSearchParams({
  client_id: client.client_id, redirect_uri: callback, response_type: "code", scope: "email profile",
  state, resource, code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256",
});
const authorization = await request(discovery.authorization_endpoint + "?" + params);
assert.equal(authorization.status, 302);
const consent = new URL(authorization.headers.get("location"));
assert.equal(consent.origin + consent.pathname, "http://localhost:3000/oauth/consent");
const id = consent.searchParams.get("authorization_id");
assert.ok(id);
const path = "/oauth/authorizations/" + encodeURIComponent(id);
const details = await json(path, { headers });
assert.equal(details.client.id, client.client_id);
assert.equal(details.redirect_uri, callback);
const decision = await json(path + "/consent", post({ action: "approve" }, headers));
const result = new URL(decision.redirect_url);
assert.equal(result.origin + result.pathname, callback);
assert.equal(result.searchParams.get("state"), state);
const grant = { grant_type: "authorization_code", code: result.searchParams.get("code"), redirect_uri: callback,
  code_verifier: verifier, resource, client_id: client.client_id };
const exchange = fields => request(discovery.token_endpoint, { method: "POST", body: new URLSearchParams(fields) });

const response = await exchange(grant);
assert.equal(response.status, 200);
const token = await response.json();
const [header, payload, signature] = token.access_token.split(".");
assert.equal(JSON.parse(Buffer.from(header, "base64url")).alg, "HS256");
assert.equal(createHmac("sha256", "synthetic-only-no-real-secret-0000000000000000000000")
  .update(header + "." + payload).digest("base64url"), signature);
const claims = JSON.parse(Buffer.from(payload, "base64url"));
assert.equal(claims.client_id, client.client_id);
assert.equal(claims.iss, issuer);
console.log("Real local issuer: discovery, DCR, user consent, code + S256 passed.");
console.log("Issued access-token audience:", claims.aud);
const config = getMcpOAuthConfig();
assert.equal(config?.resource, resource);
const blockers = [];
if (![claims.aud].flat().includes(resource)) blockers.push("issuer did not sign the MCP resource into aud");
// Isolate client trust using a hypothetical audience. The signed token above stays intact.
if (!isAllowedOAuthToken({ ...claims, aud: resource })) {
  blockers.push("Next rejects the newly registered client even with the exact resource audience");
}
if (blockers.length) {
  for (const blocker of blockers) console.error("DCR gate:", blocker);
  process.exitCode = 1;
}
