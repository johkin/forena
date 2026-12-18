import { beforeAll, expect, it, vi } from 'vitest';
import { generateKeyPair, SignJWT } from 'jose';
import { createClient } from '@supabase/supabase-js';
import { POST } from './route';

const runtime = vi.hoisted(() => ({}));
vi.mock('@/lib/chatgpt/runtime.mjs', () => ({ getRuntime: () => runtime }));
const origin = 'https://example.invalid';
let privateKey;
let scope;
let isAdmin;
const requests = [];
const status = { club: { name: 'Testklubb', slug: 'testklubb' }, firstSection: { name: 'Testsektion', slug: 'testsektion' },
  hasAdmin: false, invitationPending: true };
beforeAll(async () => {
  const keys = await generateKeyPair('RS256');
  privateKey = keys.privateKey;
  Object.assign(runtime, { origin, keys: keys.publicKey,
    bindings: { find: async () => ({ grantId: 'grant', resource: origin + '/api/mcp', scope,
      consentVersion: 3, activityPermissions: scope.split(' '), teamId: null, userId: 'user', clientId: 'client', accessToken: 'session' }) },
    userClient: session => createClient(origin, 'synthetic', { global: { headers: { Authorization: 'Bearer ' + session },
      fetch: async (input, init) => {
        const url = new URL(input);
        expect(new Headers(init.headers).get('authorization')).toBe('Bearer session');
        requests.push([init.method, url.pathname]);
        switch (url.pathname) {
          case '/rest/v1/teams': return Response.json([]);
          case '/auth/v1/user': return Response.json({ id: 'user' });
          case '/rest/v1/rpc/has_platform_role':
            expect(JSON.parse(init.body)).toEqual({ allowed_roles: ['system_admin'], target_user_id: 'user' });
            return Response.json(isAdmin);
          case '/rest/v1/rpc/club_setup_status':
            expect(JSON.parse(init.body)).toEqual({ requested_slug: 'testklubb' });
            return Response.json(status);
          case '/rest/v1/disciplines':
            expect(init.method).toBe('GET');
            return Response.json([{ id: '20000000-0000-4000-8000-000000000001', key: 'fotboll', name: 'Fotboll' }]);
          case '/rest/v1/rpc/club_slug_available':
            expect(JSON.parse(init.body)).toEqual({ requested_slug: 'testklubb' });
            return Response.json(true);
          default: throw new Error('Unexpected request');
        }
      } } }),
  });
});

async function request(method, params) {
  const token = await new SignJWT({ scope, grant_id: 'grant', client_id: 'client' }).setSubject('user')
    .setAudience(origin + '/api/mcp').setIssuer(origin).setIssuedAt().setExpirationTime('5m')
    .setProtectedHeader({ alg: 'RS256', typ: 'at+jwt' }).sign(privateKey);
  const response = await POST(new Request(origin + '/api/mcp', { method: 'POST',
    headers: { host: 'example.invalid', Authorization: 'Bearer ' + token, Accept: 'application/json, text/event-stream',
      'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  }));
  expect(response.status).toBe(200);
  return response.json();
}


const list = async () => (await request('tools/list')).result.tools.map(tool => tool.name);
const call = (name, args) => request('tools/call', { name, arguments: args });
const read = (name, args) => call('call_tool', { name, arguments: args });
const discover = async () => (await call('search_tools', {})).result.structuredContent.tools.map(tool => tool.name);
const publicTools = ['search_tools', 'call_tool', 'stage_tool'];

it('lists only consented administrative tools and rechecks the role on a subsequent call', async () => {
  scope = 'clubs.setup.status';
  isAdmin = true;
  expect(await list()).toEqual(publicTools);
  const names = await discover();
  expect(names).toContain('get_club_setup_status');
  expect(names).not.toContain('preview_create_club');
  expect(names).not.toContain('create_club');
  expect((await read('get_club_setup_status', { slug: 'testklubb' })).result.structuredContent).toEqual(status);
  isAdmin = false;
  expect(await discover()).not.toContain('get_club_setup_status');
  const denied = await read('get_club_setup_status', { slug: 'testklubb' });
  expect(denied.error || denied.result?.isError).toBeTruthy();
});

it('previews the canonical setup using only catalogue and availability reads', async () => {
  scope = 'clubs.setup.preview';
  isAdmin = true;
  expect(await discover()).not.toContain('get_club_setup_status');
  const args = { organizationName: ' Testklubb ', organizationSlug: 'testklubb', sectionName: 'Ås IF',
    discipline: 'fotboll', timeZone: 'Europe/Stockholm' };
  expect((await call('stage_tool', { name: 'preview_create_club', arguments: args })).result.structuredContent).toEqual({
    club: status.club, firstSection: { name: 'Ås IF', slug: 'as-if' },
    discipline: { key: 'fotboll', name: 'Fotboll' }, timeZone: args.timeZone,
  });
  scope = 'user.write';
  expect(await discover()).not.toContain('preview_create_club');
});

it.each(['identity', 'role'])('isolates a rejected club %s lookup on the MCP endpoint', async lookup => {
  scope = 'user.read clubs.setup.status clubs.setup.preview';
  const client = runtime.userClient('session');
  const factory = vi.spyOn(runtime, 'userClient').mockReturnValue(client);
  try {
    const failure = new Error('Synthetic service outage');
    expect(await list()).toEqual(publicTools);
    if (lookup === 'identity') vi.spyOn(client.auth, 'getUser').mockRejectedValueOnce(failure);
    else vi.spyOn(client, 'rpc').mockRejectedValue(failure);
    const names = await discover();
    expect(names).toContain('list_my_teams');
    expect(names).not.toContain('get_club_setup_status');
    expect(names).not.toContain('preview_create_club');
    if (lookup === 'role') {
      expect((await read('list_my_teams', {})).result.structuredContent).toEqual({ teams: [] });
    }
  } finally {
    factory.mockRestore();
  }
});

it('stages only the consented preview and hides its name and schema after loss of access', async () => {
  const name = 'preview_create_club';
  const args = { organizationName: ' Testklubb ', organizationSlug: 'testklubb', sectionName: 'Testsektion',
    discipline: 'fotboll', timeZone: 'Europe/Stockholm' };
  const stage = () => call('stage_tool', { name, arguments: args });
  scope = 'clubs.setup.preview';
  isAdmin = true;
  const search = () => call('search_tools', { query: name });
  const targets = (await search()).result.structuredContent.tools;
  expect(targets).toEqual([expect.objectContaining({ name, callable_via: 'stage_tool',
    inputSchema: expect.objectContaining({ required: expect.arrayContaining(Object.keys(args)), additionalProperties: false }) })]);
  requests.length = 0;
  expect((await call('call_tool', { name, arguments: args })).result.isError).toBe(true);
  expect(requests).toEqual([['GET', '/auth/v1/user'], ['POST', '/rest/v1/rpc/has_platform_role']]);
  const direct = await call(name, args);
  expect(direct.error || direct.result?.isError).toBeTruthy();
  const staged = (await stage()).result;
  expect(staged.structuredContent).toEqual({ club: status.club, firstSection: status.firstSection,
    discipline: { key: 'fotboll', name: 'Fotboll' }, timeZone: args.timeZone });
  requests.length = 0;
  for (let attempt = 0; attempt < 2; attempt++) expect((await stage()).result).toEqual(staged);
  const previewReads = [['GET', '/auth/v1/user'], ['POST', '/rest/v1/rpc/has_platform_role'],
    ['GET', '/rest/v1/disciplines'], ['POST', '/rest/v1/rpc/club_slug_available']];
  expect(requests).toEqual([...previewReads, ...previewReads]);
  for (const [admin, grant] of [[false, 'clubs.setup.preview'], [true, 'clubs.setup.status']]) {
    isAdmin = admin;
    scope = grant;
    const found = await search();
    expect(found.result.structuredContent.tools).toEqual([]);
    expect(JSON.stringify(await request('tools/list'))).not.toContain(name);
    expect(JSON.stringify(found)).not.toContain('organizationSlug');
    const denied = await stage();
    expect(denied.result.isError).toBe(true);
    expect(denied).toEqual(await call('stage_tool', { name: 'unknown', arguments: args }));
  }
});
