import { expect, it } from 'vitest';
import { createClient } from '@supabase/supabase-js';
import { grantableScopes } from './consent-permissions.mjs';

it('allows requested reads across independently eligible teams and follows current access', async () => {
  const teams = [{ id: 'a' }, { id: 'b' }];
  const readable = new Set(['a', 'b']);
  const client = createClient('https://example.invalid', 'synthetic', { global: { fetch: async (input, init) => {
    const url = new URL(input);
    switch (url.pathname) {
      case '/rest/v1/teams': return Response.json(teams);
      case '/rest/v1/people': return Response.json([{ id: 'person' }]);
      case '/rest/v1/memberships': return Response.json(url.searchParams.get('team_id') === 'eq.a' ? [{ id: 'member' }] : []);
      case '/rest/v1/rpc/has_team_permission': {
        const { target_permission, target_team_id } = JSON.parse(init.body);
        return Response.json(readable.has(target_team_id) && (target_permission === 'team.view' || target_team_id === 'b'));
      }
      default: throw new Error('Unexpected query');
    }
  } } });
  const requested = ['user.read', 'user.write', 'teams.overview', 'teams.read', 'signals.read', 'rsvp.summary', 'rsvp.invitees'];
  expect(await grantableScopes(client, 'user', requested)).toEqual(requested);
  readable.delete('b');
  expect(await grantableScopes(client, 'user', requested)).toEqual(['user.read', 'teams.overview', 'teams.read']);
  readable.clear();
  expect(await grantableScopes(client, 'user', requested)).toEqual([]);
});

it('checks club grants independently of team membership', async () => {
  let isAdmin = true;
  const client = createClient('https://example.invalid', 'synthetic', { global: { fetch: async (input, init) => {
    expect(new URL(input).pathname).toBe('/rest/v1/rpc/has_platform_role');
    expect(JSON.parse(init.body)).toEqual({ allowed_roles: ['system_admin'], target_user_id: 'user' });
    return Response.json(isAdmin);
  } } });
  const requested = ['clubs.setup.status', 'clubs.setup.preview'];
  expect(await grantableScopes(client, 'user', requested)).toEqual(requested);
  isAdmin = false;
  expect(await grantableScopes(client, 'user', requested)).toEqual([]);
});

it('preserves eligible team scopes when the club role service fails', async () => {
  const client = createClient('https://example.invalid', 'synthetic', { global: { fetch: async input => {
    switch (new URL(input).pathname) {
      case '/rest/v1/rpc/has_platform_role': return new Response(null, { status: 503 });
      case '/rest/v1/teams': return Response.json([{ id: 'team' }]);
      case '/rest/v1/rpc/has_team_permission': return Response.json(true);
      default: throw new Error('Unexpected query');
    }
  } } });
  expect(await grantableScopes(client, 'user', ['clubs.setup.status', 'teams.list', 'clubs.setup.preview']))
    .toEqual(['teams.list']);
});
