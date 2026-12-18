import { expect, it, vi } from 'vitest';
import { generateKeyPair, SignJWT } from 'jose';
import { createClient } from '@supabase/supabase-js';
import { POST } from './route';

const runtime = vi.hoisted(() => ({}));
vi.mock('@/lib/chatgpt/runtime.mjs', () => ({ getRuntime: () => runtime }));

it('rejects legacy grants and applies current access to each team on new grants', async () => {
  const origin = 'https://example.invalid';
  const resource = origin + '/api/mcp';
  const first = '20000000-0000-4000-8000-000000000001';
  const second = '20000000-0000-4000-8000-000000000002';
  const readable = new Set([first, second]);
  const keys = await generateKeyPair('RS256');
  const original = { grantId: 'grant', userId: 'user', clientId: 'client', scope: 'teams.read', accessToken: 'session', resource, teamId: first };
  let grant = original;
  Object.assign(runtime, { origin, keys: keys.publicKey, bindings: { find: async () => grant },
    userClient: token => createClient(origin, 'synthetic', { global: { headers: { Authorization: 'Bearer ' + token }, fetch: async (input, init) => {
      const url = new URL(input);
      expect(new Headers(init.headers).get('authorization')).toBe('Bearer session');
      switch (url.pathname) {
        case '/auth/v1/user': return Response.json({ id: 'user' });
        case '/rest/v1/people': return Response.json(url.searchParams.get('select') === 'id' ? [{ id: 'person' }] : [{ display_name: 'Exempel' }]);
        case '/rest/v1/memberships': return Response.json([{ id: 'membership', person_id: 'person' }]);
        case '/rest/v1/rpc/has_team_permission': return Response.json(readable.has(JSON.parse(init.body).target_team_id));
        default: throw new Error('Unexpected read');
      }
    } } }),
  });
  const issue = async scope => new SignJWT({ scope, grant_id: 'grant', client_id: 'client' }).setSubject('user')
    .setAudience(resource).setIssuer(origin).setIssuedAt().setExpirationTime('5m')
    .setProtectedHeader({ alg: 'RS256', typ: 'at+jwt' }).sign(keys.privateKey);
  let token = await issue(original.scope);
  async function read(teamId) {
    const response = await POST(new Request(resource, { method: 'POST',
      headers: { host: 'example.invalid', Authorization: 'Bearer ' + token, Accept: 'application/json, text/event-stream', 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'call_tool', arguments: { name: 'get_team_member_names', arguments: { teamId } } } }),
    }));
    return response.status === 401 ? 401 : (await response.json()).result;
  }
  expect(await read(first)).toBe(401);
  grant = { ...original, teamId: null };
  expect(await read(second)).toBe(401);
  grant = { ...grant, consentVersion: 3, scope: 'user.read' };
  expect(await read(first)).toBe(401);
  token = await issue(grant.scope);
  for (const id of readable) expect((await read(id)).structuredContent.names).toEqual(['Exempel']);
  readable.delete(second);
  expect((await read(second)).isError).toBe(true);
  grant = undefined;
  expect(await read(first)).toBe(401);
});
