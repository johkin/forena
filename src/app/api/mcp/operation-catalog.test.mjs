import { beforeAll, expect, it, vi } from 'vitest';
import { generateKeyPair, SignJWT } from 'jose';
import { createClient } from '@supabase/supabase-js';
import { POST } from './route';

const runtime = vi.hoisted(() => ({}));
vi.mock('@/lib/chatgpt/runtime.mjs', () => ({ getRuntime: () => runtime }));

const origin = 'https://example.invalid';
const resource = origin + '/api/mcp';
const first = '20000000-0000-4000-8000-000000000001';
const second = '20000000-0000-4000-8000-000000000002';
const overview = 'get_team_overview';
const signals = 'get_capability_signals';
let keys;
beforeAll(async () => { keys = await generateKeyPair('RS256'); });

async function fixture(scope, teamId = null) {
  const view = new Set([first, second]);
  const manage = new Set([first]);
  const reads = [];
  const state = { userId: 'actor', binding: { grantId: 'grant', resource, userId: 'actor', clientId: 'client',
    accessToken: 'session', scope, teamId, ...(teamId ? {} : { consentVersion: 2 }) } };
  Object.assign(runtime, { origin, keys: keys.publicKey, bindings: { find: async () => state.binding },
    userClient: token => createClient(origin, 'synthetic', { global: { headers: { Authorization: 'Bearer ' + token },
      fetch: async (input, init) => {
        const url = new URL(input);
        expect(new Headers(init.headers).get('authorization')).toBe('Bearer session');
        const id = url.searchParams.get('id')?.slice(3);
        switch (url.pathname) {
          case '/auth/v1/user': return Response.json({ id: state.userId });
          case '/rest/v1/rpc/has_team_permission': {
            const { target_permission, target_team_id } = JSON.parse(init.body);
            const allowed = target_permission === 'team.view' ? view : target_permission === 'invitation.manage' ? manage : new Set();
            return Response.json(allowed.has(target_team_id));
          }
          case '/rest/v1/teams':
            reads.push(url.pathname);
            if (url.searchParams.get('select') === 'id') {
              return Response.json([...view].filter(item => !id || item === id).map(item => ({ id: item })));
            }
            if (url.searchParams.get('select').startsWith('sections!inner')) {
              return Response.json([{ sections: { disciplines: { key: 'test' } } }]);
            }
            return Response.json({ name: id === first ? 'Lag A' : 'Lag B', organizations: null, sections: null });
          case '/rest/v1/activities':
          case '/rest/v1/capability_signals':
            reads.push(url.pathname);
            return Response.json([]);
          default: throw new Error('Unexpected request');
        }
      } } }),
  });
  const token = await new SignJWT({ scope, grant_id: 'grant', client_id: 'client' }).setSubject('actor')
    .setAudience(resource).setIssuer(origin).setIssuedAt().setExpirationTime('5m')
    .setProtectedHeader({ alg: 'RS256', typ: 'at+jwt' }).sign(keys.privateKey);
  async function rpc(method, params) {
    const response = await POST(new Request(resource, { method: 'POST', headers: { host: 'example.invalid',
      Authorization: 'Bearer ' + token, Accept: 'application/json, text/event-stream', 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    }));
    if (response.status === 401) return 401;
    expect(response.status).toBe(200);
    const body = await response.json();
    return body.result ?? body.error;
  }
  const call = (name, args) => rpc('tools/call', { name, arguments: args });
  const read = (name, teamId) => call('call_tool', { name, arguments: { teamId } });
  const search = async args => (await call('search_tools', args)).structuredContent.tools.map(tool => tool.name);
  return { rpc, call, read, search, view, manage, reads, state };
}

it('discovers and calls only current team operations on the canonical MCP endpoint', async () => {
  const { rpc, call, read, search, view, manage, reads, state } = await fixture('teams.overview signals.read');
  const list = (await rpc('tools/list', {})).tools;
  expect(list.map(tool => tool.name)).toEqual(expect.arrayContaining([overview, signals, 'search_tools', 'call_tool', 'stage_tool']));
  expect(JSON.stringify(list)).not.toContain('preview_create_club');
  const found = (await call('search_tools', { query: 'TRUPP', teamId: first })).structuredContent.tools;
  expect(found).toEqual([{ name: signals, callable_via: 'call_tool', description: expect.any(String),
    inputSchema: expect.objectContaining({ required: ['teamId'], additionalProperties: false }) }]);
  expect(await search({})).toEqual([overview, signals, 'get_workflow_skill']);
  expect(await search({ teamId: second })).toEqual([overview, 'get_workflow_skill']);
  expect(await read(overview, second)).toEqual(await call(overview, { teamId: second }));
  expect((await read(signals, first)).structuredContent).toEqual({ teamId: first, signals: [] });
  reads.length = 0;
  expect((await read(signals, second)).isError).toBe(true);
  expect(reads).toEqual([]);
  manage.clear();
  view.delete(second);
  expect(await search({})).toEqual([overview, 'get_workflow_skill']);
  expect(await search({ teamId: second })).toEqual(['get_workflow_skill']);
  reads.length = 0;
  expect((await read(signals, first)).isError).toBe(true);
  expect((await read(overview, second)).isError).toBe(true);
  state.userId = 'other';
  expect((await call('search_tools', {})).isError).toBe(true);
  expect((await read(overview, first)).isError).toBe(true);
  expect(reads).toEqual([]);
  state.binding.scope = 'teams.overview';
  expect(await read(overview, first)).toBe(401);
  state.binding = undefined;
  expect(await call('search_tools', {})).toBe(401);
});

it('pins legacy discovery and reads even when both teams currently qualify', async () => {
  const { search, read, manage } = await fixture('teams.overview signals.read', first);
  manage.add(second);
  expect(await search({})).toEqual([overview, signals, 'get_workflow_skill']);
  expect(await search({ teamId: second })).toEqual([]);
  for (const target of [overview, signals]) {
    expect((await read(target, first)).structuredContent).toBeDefined();
    expect((await read(target, second)).isError).toBe(true);
  }
});

it('preserves member-only grants and rejects unlisted targets and malformed arguments', async () => {
  const member = await fixture('teams.read', first);
  expect(await member.search({})).toEqual(['get_workflow_skill']);
  expect((await member.read(overview, first)).isError).toBe(true);
  const { call, reads } = await fixture('teams.overview');
  for (const [wrapper, args] of [
    ['call_tool', { name: 'list_my_teams', arguments: {} }],
    ['call_tool', { name: 'unknown', arguments: {} }],
    ['stage_tool', { name: overview, arguments: { teamId: first } }],
    ['call_tool', { name: overview, arguments: { teamId: 'invalid' } }],
    ['call_tool', { name: overview, arguments: { teamId: first, extra: true } }],
    ['call_tool', { name: overview, arguments: [first] }],
    ['call_tool', { name: overview, arguments: { teamId: first }, callable_via: 'stage_tool' }],
    ['search_tools', { other: 'value' }],
  ]) {
    const result = await call(wrapper, args);
    expect(result.isError || result.code === -32602).toBe(true);
  }
  expect(reads).toHaveLength(0);
});
