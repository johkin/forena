import { beforeAll, expect, it, vi } from 'vitest';
import { generateKeyPair, SignJWT } from 'jose';
import { createClient } from '@supabase/supabase-js';
import { POST } from './route';

const runtime = vi.hoisted(() => ({}));
vi.mock('@/lib/chatgpt/runtime.mjs', () => ({ getRuntime: () => runtime }));
const origin = 'https://example.invalid';
const teamId = '20000000-0000-4000-8000-000000000001';
let privateKey;
let scope;
let canView;
beforeAll(async () => {
  const keys = await generateKeyPair('RS256');
  privateKey = keys.privateKey;
  Object.assign(runtime, { origin, keys: keys.publicKey,
    bindings: { find: async () => ({ grantId: 'grant', resource: origin + '/api/mcp', scope,
      teamId: null, consentVersion: 3, activityPermissions: scope.split(' '), userId: 'user', clientId: 'client', accessToken: 'session' }) },
    userClient: session => createClient(origin, 'synthetic', { global: { headers: { Authorization: 'Bearer ' + session },
      fetch: async (input, init) => {
        const url = new URL(input);
        expect(new Headers(init.headers).get('authorization')).toBe('Bearer session');
        switch (url.pathname) {
          case '/auth/v1/user': return Response.json({ id: 'user' });
          case '/rest/v1/rpc/has_team_permission': {
            const params = JSON.parse(init.body);
            expect(params.target_team_id).toBe(teamId);
            return Response.json(params.target_permission === 'team.view' ? canView : params.target_permission === 'invitation.manage');
          }
          case '/rest/v1/teams':
            expect(url.searchParams.get('id')).toBe('eq.' + teamId);
            return Response.json({ name: 'Exempellaget', organizations: null, sections: { name: 'Fotboll' } });
          case '/rest/v1/activities':
            expect(url.searchParams.get('team_id')).toBe('eq.' + teamId);
            expect(url.searchParams.get('limit')).toBe('3');
            expect(url.searchParams.get('status')).toBe('neq.cancelled');
            expect(url.searchParams.get('starts_at')).toMatch(/^gte\./);
            return Response.json([{ id: 'activity', starts_at: '2030-01-01T10:00:00Z', activity_types: { system_category: 'session' } }]);
          default: throw new Error('Unexpected request');
        }
      } } }),
  });
});

async function overview() {
  const token = await new SignJWT({ scope, grant_id: 'grant', client_id: 'client' }).setSubject('user')
    .setAudience(origin + '/api/mcp').setIssuer(origin).setIssuedAt().setExpirationTime('5m')
    .setProtectedHeader({ alg: 'RS256', typ: 'at+jwt' }).sign(privateKey);
  const response = await POST(new Request(origin + '/api/mcp', { method: 'POST',
    headers: { host: 'example.invalid', Authorization: 'Bearer ' + token, Accept: 'application/json, text/event-stream',
      'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'call_tool', arguments: { name: 'get_team_overview', arguments: { teamId } } } }),
  }));
  expect(response.status).toBe(200);
  return (await response.json()).result;
}

it('reads the selected team and current permissions through the canonical endpoint', async () => {
  scope = 'user.read';
  canView = true;
  const result = await overview();
  expect(result.structuredContent).toEqual({ name: 'Exempellaget', club: null, section: 'Fotboll',
    activities: [{ activityId: 'activity', type: 'Träning', startsAt: '2030-01-01T10:00:00Z' }],
    permissions: { 'activity.manage': false, 'invitation.manage': true, 'roster.manage': false } });
  expect(result.content[0].text).toContain('invitation.manage: ja');
  canView = false;
  expect((await overview()).isError).toBe(true);
});

it.each(['user.write', 'rsvp.summary'])('requests separate consent for %s grants', async oldScope => {
  scope = oldScope;
  expect((await overview())._meta['mcp/www_authenticate'][0]).toContain('scope="user.read"');
});
