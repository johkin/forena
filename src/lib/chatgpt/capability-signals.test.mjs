import { expect, it, vi } from 'vitest';
import { createClient } from '@supabase/supabase-js';
import { registerCapabilitySignals } from './capability-signals.mjs';

it('reads only active squad facts with the approved user session and current invitation permission', async () => {
  const teamId = '20000000-0000-4000-8000-000000000001';
  const activityId = 'fc600000-0000-4000-8000-000000000001';
  const row = { activityId, targetTeamSize: 6, acceptedPlayers: 4, severity: 'warning' };
  let permitted = true;
  let reads = 0;
  const client = createClient('https://example.invalid', 'synthetic-key', {
    global: { headers: { Authorization: 'Bearer web-session' }, fetch: async (input, init) => {
      const url = new URL(input);
      expect(new Headers(init.headers).get('authorization')).toBe('Bearer web-session');
      if (url.pathname === '/rest/v1/rpc/has_team_permission') {
        if (JSON.parse(init.body).target_permission === 'team.view') return Response.json(true);
        expect(JSON.parse(init.body)).toEqual({ target_team_id: teamId, target_permission: 'invitation.manage' });
        return Response.json(permitted);
      }
      if (url.pathname === '/rest/v1/teams') {
        expect(url.searchParams.get('id')).toBe('eq.' + teamId);
        return Response.json([{ sections: { disciplines: { key: 'football' } } }]);
      }
      expect(url.pathname).toBe('/rest/v1/capability_signals');
      expect(Object.fromEntries(url.searchParams)).toMatchObject({
        team_id: 'eq.' + teamId, capability_id: 'eq.targetTeamSize', type: 'eq.team_size_shortage',
        status: 'eq.active', limit: '25', discipline_key: 'eq.football',
        'activities.teams.sections.disciplines.key': 'eq.football',
        'activities.status': 'eq.published', 'activities.starts_at': 'gt.now', 'activities.source_kind': 'neq.imported',
      });
      reads++;
      return Response.json([row]);
    } },
  });
  vi.spyOn(client.auth, 'getUser').mockResolvedValue({ data: { user: { id: 'synthetic' } }, error: null });
  const server = { registerTool: vi.fn() };
  registerCapabilitySignals(server, client, { teamId: null, consentVersion: 3, userId: 'synthetic', accessToken: 'web-session' }, () => undefined);
  const [name, , read] = server.registerTool.mock.calls[0];
  expect(name).toBe('get_capability_signals');
  const result = await read({ teamId });
  expect(result.structuredContent).toEqual({ teamId, signals: [row] });
  expect(JSON.parse(result.content[0].text)).toEqual(result.structuredContent);
  expect((await read({ teamId: activityId })).isError).toBe(true);
  permitted = false;
  expect((await read({ teamId })).isError).toBe(true);
  expect(reads).toBe(1);
});
