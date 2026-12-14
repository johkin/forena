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
const integrated = process.env.FORENA_SMOKE_TARGET === 'next';
const resourcePath = '/api/mcp';
const resource = origin + resourcePath;
const protectedMetadata = await fetch(origin + '/.well-known/oauth-protected-resource' + resourcePath).then(r => r.json());
assert.deepEqual(protectedMetadata.authorization_servers, [origin]);
assert.equal(protectedMetadata.resource, resource);
const discovery = await fetch(origin + '/.well-known/oauth-authorization-server').then(r => r.json());
const oidcDiscovery = await fetch(origin + '/.well-known/openid-configuration').then(r => r.json());
assert.deepEqual(protectedMetadata.scopes_supported, integrated ? ['teams.read', 'teams.list', 'teams.overview', 'signals.read', 'rsvp.summary', 'rsvp.invitees', 'clubs.setup.status', 'clubs.setup.preview', 'activities.read', 'activities.manage', 'attendance.read', 'attendance.write'] : ['teams.read']);
for (const metadata of [discovery, oidcDiscovery]) {
  assert.deepEqual(metadata.scopes_supported, integrated ? ['teams.read', 'teams.list', 'teams.overview', 'signals.read', 'rsvp.summary', 'rsvp.invitees', 'clubs.setup.status', 'clubs.setup.preview', 'activities.read', 'activities.manage', 'attendance.read', 'attendance.write'] : ['teams.read']);
  assert.equal(metadata.issuer, origin);
  assert.equal(metadata.authorization_response_iss_parameter_supported, true);
  assert.deepEqual(metadata.code_challenge_methods_supported, ['S256']);
}
const secondTeam = '20000000-0000-4000-8000-000000000099';
// Trust the loopback proxy certificate used by Node, also in Chromium.
const certificate = new X509Certificate(await readFile(process.env.FORENA_SMOKE_CERT ?? process.env.NODE_EXTRA_CA_CERTS));
const pin = createHash('sha256').update(certificate.publicKey.export({ type: 'spki', format: 'der' })).digest('base64');
const allScopes = 'teams.read teams.list';
const singleScope = integrated && process.argv.includes('--signals') ? 'signals.read'
  : process.argv.includes('--teams') ? 'teams.list' : 'teams.read';
const matrix = integrated && process.argv.includes('--matrix');
const scenarios = matrix ? [
  { teamId: firstTeam, requested: 'teams.read', approved: 'teams.read' },
  { teamId: firstTeam, requested: 'teams.overview', approved: 'teams.overview' },
  { teamId: firstTeam, requested: 'teams.overview signals.read', approved: 'teams.overview' },
  { teamId: firstTeam, requested: 'teams.overview signals.read', approved: 'teams.overview signals.read' },
  { teamId: firstTeam, requested: 'signals.read', approved: 'signals.read' },
  { teamId: firstTeam, requested: 'teams.list signals.read', approved: 'signals.read' },
  { teamId: firstTeam, requested: 'teams.list', approved: 'teams.list' },
  { teamId: firstTeam, requested: allScopes, approved: 'teams.list' },
  { teamId: secondTeam, requested: allScopes, approved: 'teams.read' },
  { teamId: secondTeam, requested: allScopes, approved: allScopes },
] : [{ teamId: firstTeam, requested: singleScope, approved: singleScope }];
const registration = await fetch(discovery.registration_endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ redirect_uris: matrix ? [callback, callback + '-b'] : [callback], grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'], token_endpoint_auth_method: 'none', scope: integrated ? allScopes + ' teams.overview signals.read' : 'teams.read' }) });
assert.equal(registration.status, 201);
const { client_id, client_secret } = await registration.json();
assert.ok(client_id && !client_secret);
let originalMemberRefresh;
for (const [index, scenario] of scenarios.entries()) {
  // Keep browser login, denial and consent requests within the issuer's per-minute budget.
  if (matrix && index > 0 && index % 5 === 0) await new Promise(resolve => setTimeout(resolve, 60_000));
  const { teamId, requested: requestedScope, approved: approvedScope } = scenario;
  const redirect = teamId === secondTeam ? callback + '-b' : callback;
  const choose = requestedScope.includes(' ');
  const both = approvedScope === allScopes;
  const overview = approvedScope.split(' ').includes('teams.overview');
  const signals = approvedScope.split(' ').includes('signals.read');
  const listing = approvedScope === 'teams.list';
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
          assert.ok(challenge.headers.get('www-authenticate').includes(origin + '/.well-known/oauth-protected-resource' + resourcePath));
        }
        const state = randomBytes(24).toString('base64url');
        auth.searchParams.set('state', state);
        await page.goto(auth.href);
        await page.getByLabel('E-postadress').fill('ledare@forena.test');
        await page.getByLabel('Lösenord', { exact: true }).fill('Forena-test-2026!');
        await page.getByRole('button', { name: 'Logga in', exact: true }).click();
        await page.getByRole('heading', { name: choose ? 'Vad vill du dela?' : approvedScope === 'signals.read' ? 'Dela lagets truppsignaler?' : overview ? 'Dela lagöversikter?' : listing ? 'Dela din laglista?' : 'Dela lagmedlemmarnas visningsnamn?' }).waitFor();
        const form = page.locator('.auth-card .auth-form');
        await form.waitFor();
        assert.equal(await form.evaluate(el => getComputedStyle(el).display), 'grid');
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        if (integrated) {
          assert.equal(await page.getByRole('combobox').count(), 0);
          for (const permission of requestedScope.split(' ')) {
            const option = form.locator('input[value="' + permission + '"]');
            assert.equal(await option.isChecked(), true);
            if (!approvedScope.split(' ').includes(permission)) await option.uncheck();
          }
        }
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
    assert.deepEqual(first.scope.split(' ').sort(), approvedScope.split(' ').sort());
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
    assert.deepEqual(payload.scope.split(' ').sort(), approvedScope.split(' ').sort());
    assert.ok(payload.exp - payload.iat <= 300);
    assert.ok(refresh_token && refresh_token !== first.refresh_token);
    const client = new Client({ name: 'synthetic-preview', version: '1' });
    try {
      await client.connect(new StreamableHTTPClientTransport(new URL(resource), { requestInit: { headers: { Authorization: 'Bearer ' + access_token } } }));
      const { tools } = await client.listTools();
      const readCatalog = (name, args) => client.callTool({ name: 'call_tool', arguments: { name, arguments: args } });
      if (integrated) {
        assert.deepEqual(tools.map(tool => tool.name).sort(), ['call_tool', 'search_tools', 'stage_tool']);
        const catalog = await client.callTool({ name: 'search_tools', arguments: { teamId } });
        const targets = catalog.structuredContent.tools;
        assert.deepEqual(targets.map(target => target.name).sort(), [
          ...(signals ? ['get_capability_signals'] : []), ...(overview ? ['get_team_overview'] : []), 'get_workflow_skill',
          ...(approvedScope.split(' ').includes('teams.read') ? ['get_team_member_names'] : []),
          ...(approvedScope.split(' ').includes('teams.list') ? ['list_my_teams'] : []),
        ].sort());
        for (const target of targets) {
          assert.equal(target.callable_via, 'call_tool');
          const args = target.name === 'get_workflow_skill' ? { skill: 'forena-aktiviteter' } : target.name === 'list_my_teams' ? {} : { teamId };
          const read = await client.callTool({ name: target.callable_via, arguments: { name: target.name, arguments: args } });
          if (target.name === 'get_workflow_skill') assert.match(read.content[0].text, /name: forena-aktiviteter/);
          else assert.ok(read.structuredContent);
        }
        for (const [name, permission] of [['get_team_overview', 'teams.overview'], ['get_capability_signals', 'signals.read'], ['list_my_teams', 'teams.list'], ['get_team_member_names', 'teams.read']]) {
          if (!approvedScope.split(' ').includes(permission)) {
            const denied = await readCatalog(name, permission === 'teams.list' ? {} : { teamId });
            assert.equal(denied.isError, true);
          }
        }
      }
      if (overview) {
        for (const id of [firstTeam, secondTeam]) {
          const result = await readCatalog('get_team_overview', { teamId: id });
          assert.ok(result.structuredContent.name);
          assert.ok(result.structuredContent.activities.length <= 3);
          assert.ok(result.content[0].text.includes(result.structuredContent.name));
        }
        if (!signals) continue;
      }
      if (signals) {
        const read = id => readCatalog('get_capability_signals', { teamId: id });
        const result = await read(teamId);
        assert.equal(result.structuredContent.teamId, teamId);
        assert.ok(Array.isArray(result.structuredContent.signals));
        assert.deepEqual(JSON.parse(result.content[0].text), result.structuredContent);
        assert.equal((await read(secondTeam)).structuredContent.teamId, secondTeam);
        console.log('Passed permission-based signal consent, refresh and MCP read');
        continue;
      }
      if (listing || both) {
        const result = await readCatalog('list_my_teams', {});
        const teams = result.structuredContent.teams;
        assert.ok([firstTeam, secondTeam].every(id => teams.some(team => team.id === id)));
        const found = await client.callTool({ name: 'search_tools', arguments: { query: 'list_my_teams' } });
        const { contents } = await client.readResource({ uri: found.structuredContent.tools[0].resourceUri });
        assert.equal(contents[0].mimeType, 'text/html;profile=mcp-app');
        const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
        await page.setContent('<iframe title="Mina lag" sandbox="allow-scripts" style="width:100%;border:0"></iframe>');
        await page.evaluate(({ html, result }) => {
          const frame = document.querySelector('iframe');
          window.addEventListener('message', event => {
            if (event.source !== frame.contentWindow) return;
            const { method, id, params } = event.data;
            if (method === 'ui/initialize') {
              frame.contentWindow.postMessage({ jsonrpc: '2.0', id, result: {
                protocolVersion: '2026-01-26', hostInfo: { name: 'Testvärd', version: '1' },
                hostCapabilities: { serverTools: {} }, hostContext: {},
              } }, '*');
            } else if (method === 'ui/notifications/initialized') {
              frame.contentWindow.postMessage({ jsonrpc: '2.0', method: 'ui/notifications/tool-result', params: result }, '*');
            } else if (method === 'tools/call' && params?.name === 'call_tool' &&
              params.arguments?.name === 'get_team_overview' && params.arguments.arguments?.teamId === result.structuredContent.teams[0]?.id) {
              frame.contentWindow.postMessage({ jsonrpc: '2.0', id, result: {
                content: [{ type: 'text', text: 'Syntetisk lagöversikt via katalogen' }],
              } }, '*');
            }
          });
          frame.srcdoc = html;
        }, { html: contents[0].text, result });
        const widget = page.frameLocator('iframe');
        await widget.getByText(teams[0].name, { exact: true }).first().waitFor();
        assert.equal(await widget.getByRole('listitem').count(), teams.length);
        await widget.getByRole('button', { name: /Visa lagöversikt/ }).first().click();
        await widget.getByText('Syntetisk lagöversikt via katalogen').waitFor();
        for (const width of [390, 1280]) {
          await page.setViewportSize({ width, height: 844 });
          assert.ok(await widget.locator('html').evaluate(el => el.scrollWidth <= el.clientWidth));
        }
        await page.evaluate(() => document.querySelector('iframe').contentWindow.postMessage({
          jsonrpc: '2.0', method: 'ui/notifications/tool-result', params: { structuredContent: { teams: [] } },
        }, '*'));
        await widget.getByText('Du har inga lag att visa just nu.').waitFor();
        console.log('Passed widget rendering on mobile and desktop, including empty state');
        console.log('Passed team list and UI resource for approved scope ' + approvedScope);
        if (!both) continue;
      }
      if (!integrated) assert.deepEqual(tools.map(tool => tool.name), ['get_team_member_names']);
      const read = id => integrated ? readCatalog('get_team_member_names', { teamId: id })
        : client.callTool({ name: 'get_team_member_names', arguments: { teamId: id } });
      const names = (await read(teamId)).structuredContent.names;
      assert.ok(names.length);
      assert.equal(names.includes('Elsa'), teamId === firstTeam);
      const otherTeam = await read(teamId === firstTeam ? secondTeam : firstTeam);
      if (integrated) assert.ok(Array.isArray(otherTeam.structuredContent.names));
      else assert.equal(otherTeam.isError, true);
      if (matrix && requestedScope === 'teams.read') {
        originalMemberRefresh = refresh_token;
      } else if (integrated) {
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

// The same client subsequently obtained both permissions through fresh consent.
// Its earlier grant must still rotate to a member-only token.
if (originalMemberRefresh) {
  const response = await fetch(discovery.token_endpoint, { method: 'POST', body: new URLSearchParams({
    grant_type: 'refresh_token', refresh_token: originalMemberRefresh, client_id, resource,
  }) });
  assert.equal(response.status, 200);
  const renewed = await response.json();
  assert.equal(renewed.scope, 'teams.read');
  const client = new Client({ name: 'original-member-grant', version: '1' });
  try {
    await client.connect(new StreamableHTTPClientTransport(new URL(resource), {
      requestInit: { headers: { Authorization: 'Bearer ' + renewed.access_token } },
    }));
    const readCatalog = (name, args) => client.callTool({ name: 'call_tool', arguments: { name, arguments: args } });
    const names = await readCatalog('get_team_member_names', { teamId: firstTeam });
    assert.ok(names.structuredContent.names.includes('Elsa'));
    const list = await readCatalog('list_my_teams', {});
    assert.equal(list.isError, true);
    const overview = await readCatalog('get_team_overview', { teamId: firstTeam });
    assert.equal(overview.isError, true);
    const signals = await readCatalog('get_capability_signals', { teamId: firstTeam });
    assert.equal(signals.isError, true);
    console.log('Original grant retained only its member scope after new consent for the same client');
  } finally { await client.close(); }
}
