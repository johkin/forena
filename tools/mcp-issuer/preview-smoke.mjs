// Opt-in browser verification for the disposable local Supabase seed only.
import assert from 'node:assert/strict';
import { createHash, randomBytes, X509Certificate } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createLocalJWKSet, jwtVerify } from 'jose';
import { chromium } from '@playwright/test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const origin = 'https://127.0.0.1:44433';
const callback = 'https://localhost:44435/callback';
const firstTeam = '20000000-0000-0000-0000-000000000001';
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
for (const metadata of [discovery, oidcDiscovery]) {
  assert.equal(metadata.issuer, origin);
  assert.equal(metadata.authorization_response_iss_parameter_supported, true);
  assert.deepEqual(metadata.code_challenge_methods_supported, ['S256']);
}
const integrated = process.env.FORENA_SMOKE_TARGET === 'next';
const secondTeam = '20000000-0000-4000-8000-000000000099';
const scenarios = integrated ? [[callback, firstTeam], [callback + '-b', secondTeam]] : [[callback, firstTeam]];
// Trust the loopback proxy certificate used by Node, also in Chromium.
const certificate = new X509Certificate(await readFile(process.env.FORENA_SMOKE_CERT ?? process.env.NODE_EXTRA_CA_CERTS));
const pin = createHash('sha256').update(certificate.publicKey.export({ type: 'spki', format: 'der' })).digest('base64');
for (const [redirect, teamId] of scenarios) {
  const registration = await fetch(discovery.registration_endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ redirect_uris: [redirect], grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none', scope: requestedScope }) });
  assert.equal(registration.status, 201);
  const { client_id, client_secret } = await registration.json();
  assert.ok(client_id && !client_secret);
  const browser = await chromium.launch({ args: ['--ignore-certificate-errors-spki-list=' + pin], executablePath: process.env.CHROMIUM_PATH || undefined });
  try {
    const verifier = randomBytes(48).toString('base64url');
    const auth = new URL(discovery.authorization_endpoint);
    auth.search = new URLSearchParams({ response_type: 'code', client_id, redirect_uri: redirect, resource, scope: requestedScope,
      code_challenge_method: 'S256', code_challenge: createHash('sha256').update(verifier).digest('base64url') });
    async function authorize(approve) {
      const viewport = approve ? { width: 390, height: 844 } : { width: 1280, height: 800 };
      const context = await browser.newContext({ viewport });
      context.setDefaultTimeout(15000);
      try {
        const page = await context.newPage();
        if (integrated) {
          await page.goto(origin + '/connect');
          const address = await page.getByLabel('MCP-adress', { exact: true }).inputValue();
          assert.equal(address, resource);
          const challenge = await fetch(address, { method: 'POST' });
          assert.equal(challenge.status, 401);
          assert.ok(challenge.headers.get('www-authenticate').includes(origin + '/.well-known/oauth-protected-resource/api/mcp'));
        }
        const state = randomBytes(24).toString('base64url');
        auth.searchParams.set('state', state);
        await page.goto(auth.href);
        await page.getByLabel('E-postadress').fill('ledare@forena.test');
        await page.getByLabel('Lösenord', { exact: true }).fill('Forena-test-2026!');
        await page.getByRole('button', { name: 'Logga in', exact: true }).click();
        await page.getByRole('heading', { name: 'Dela lagmedlemmarnas visningsnamn?' }).waitFor();
        const form = page.locator('.auth-card .auth-form');
        await form.waitFor();
        assert.equal(await form.evaluate(el => getComputedStyle(el).display), 'grid');
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        if (integrated) await page.getByRole('combobox', { name: 'Lag' }).selectOption(teamId);
        await page.getByText('Mottagarens returadress: ' + redirect, { exact: true }).waitFor();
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
        assert.equal(returned.get('iss'), origin);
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
    const jwks = await fetch(discovery.jwks_uri).then(response => response.json());
    const { payload } = await jwtVerify(access_token, createLocalJWKSet(jwks), {
      issuer: origin, audience: resource, algorithms: ['RS256'], typ: 'at+jwt',
    });
    assert.equal(payload.aud, resource);
    assert.equal(payload.client_id, client_id);
    assert.equal(payload.scope, requestedScope);
    assert.ok(payload.exp - payload.iat <= 300);
    assert.ok(refresh_token && refresh_token !== first.refresh_token);
    const client = new Client({ name: 'synthetic-preview', version: '1' });
    try {
      await client.connect(new StreamableHTTPClientTransport(new URL(resource), { requestInit: { headers: { Authorization: 'Bearer ' + access_token } } }));
      assert.deepEqual((await client.listTools()).tools.map(tool => tool.name), ['get_team_member_names']);
      const read = id => client.callTool({ name: 'get_team_member_names', arguments: { teamId: id } });
      const names = (await read(teamId)).structuredContent.names;
      assert.ok(names.length);
      assert.equal(names.includes('Elsa'), teamId === firstTeam);
      assert.equal((await read(teamId === firstTeam ? secondTeam : firstTeam)).isError, true);
      if (integrated) {
        const revoked = await fetch(discovery.revocation_endpoint, { method: 'POST',
          body: new URLSearchParams({ token: refresh_token, token_type_hint: 'refresh_token', client_id }) });
        assert.equal(revoked.status, 200);
        const disconnected = await fetch(resource, { method: 'POST', headers: { Authorization: 'Bearer ' + access_token } });
        assert.equal(disconnected.status, 401);
      }
      console.log('Passed browser consent, token rotation, scoped MCP reads and disconnect');
    } finally { await client.close(); }
  } finally { await browser.close(); }
}
