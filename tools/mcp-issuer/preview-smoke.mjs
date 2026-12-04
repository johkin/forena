// Opt-in browser verification for the disposable local Supabase seed only.
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { chromium } from '@playwright/test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const origin = 'https://127.0.0.1:44433';
const redirect = 'https://localhost:44435/callback';
const teamId = '20000000-0000-0000-0000-000000000001';
const resource = origin + '/api/mcp';
const protectedMetadata = await fetch(origin + '/.well-known/oauth-protected-resource/api/mcp').then(r => r.json());
assert.deepEqual(protectedMetadata.authorization_servers, [origin]);
assert.equal(protectedMetadata.resource, resource);
const discovery = await fetch(origin + '/.well-known/oauth-authorization-server').then(r => r.json());
const requestedScope = 'teams.read';
const oidcDiscovery = await fetch(origin + '/.well-known/openid-configuration').then(r => r.json());
for (const metadata of [protectedMetadata, discovery, oidcDiscovery]) {
  assert.deepEqual(metadata.scopes_supported, [requestedScope]);
}
const registration = await fetch(discovery.registration_endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ redirect_uris: [redirect], grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none', scope: requestedScope }) });
assert.equal(registration.status, 201);
const { client_id } = await registration.json();
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
try {
  const verifier = randomBytes(48).toString('base64url');
  const auth = new URL(discovery.authorization_endpoint);
  auth.search = new URLSearchParams({ response_type: 'code', client_id, redirect_uri: redirect, resource, scope: requestedScope,
    code_challenge_method: 'S256', code_challenge: createHash('sha256').update(verifier).digest('base64url') });
  async function authorize(approve) {
    const viewport = approve ? { width: 390, height: 844 } : { width: 1280, height: 800 };
    const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport });
    context.setDefaultTimeout(15000);
    try {
      const page = await context.newPage();
      const state = randomBytes(24).toString('base64url');
      auth.searchParams.set('state', state);
      await page.goto(auth.href);
      await page.getByLabel('E-postadress').fill('ledare@forena.test');
      await page.getByLabel('Lösenord', { exact: true }).fill('Forena-test-2026!');
      await page.getByRole('button', { name: 'Logga in', exact: true }).click();
      await page.getByRole('heading', { name: 'Dela de syntetiska lagmedlemmarnas visningsnamn med ChatGPT?' }).waitFor();
      const form = page.locator('.auth-card .auth-form');
      await form.waitFor();
      assert.equal(await form.evaluate(el => getComputedStyle(el).display), 'grid');
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      const [callbackResponse] = await Promise.all([
        page.waitForResponse(response => {
          const url = new URL(response.url());
          return response.request().isNavigationRequest() && url.origin + url.pathname === redirect;
        }),
        page.getByRole('button', { name: approve ? 'Godkänn läsåtkomst' : 'Avbryt' }).click(),
      ]);
      assert.equal(callbackResponse.status(), 200);
      await page.waitForURL(url => url.origin + url.pathname === redirect);
      const returned = new URL(page.url()).searchParams;
      assert.equal(returned.get('state'), state);
      return returned;
    } finally { await context.close(); }
  }
  assert.equal((await authorize(false)).get('error'), 'access_denied');
  const code = (await authorize(true)).get('code');
  assert.ok(code);
  const tokens = await fetch(discovery.token_endpoint, { method: 'POST',
    body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: redirect, client_id, code_verifier: verifier, resource }) });
  assert.equal(tokens.status, 200);
  const first = await tokens.json();
  assert.ok(first.refresh_token);
  const refreshed = await fetch(discovery.token_endpoint, { method: 'POST',
    body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: first.refresh_token, client_id, resource }) });
  assert.equal(refreshed.status, 200);
  const { access_token, refresh_token } = await refreshed.json();
  assert.ok(refresh_token && refresh_token !== first.refresh_token);
  const client = new Client({ name: 'synthetic-preview', version: '1' });
  try {
    await client.connect(new StreamableHTTPClientTransport(new URL(resource), { requestInit: { headers: { Authorization: 'Bearer ' + access_token } } }));
    assert.deepEqual((await client.listTools()).tools.map(tool => tool.name), ['get_team_member_names']);
    const read = id => client.callTool({ name: 'get_team_member_names', arguments: { teamId: id } });
    assert.ok((await read(teamId)).structuredContent.names.includes('Elsa'));
    assert.equal((await read('20000000-0000-4000-8000-000000000099')).isError, true);
    console.log('Passed password login, denial, consent, code exchange and team-scoped MCP reads');
  } finally { await client.close(); }
} finally { await browser.close(); }
