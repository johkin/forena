import { createClient } from '@supabase/supabase-js';
import { expect, it } from 'vitest';
import { visibleTeams } from './team-list.mjs';

it('pages through visible candidates and rechecks team.view on each read', async () => {
  const teams = Array.from({ length: 27 }, (_, i) => ({
    id: String(i).padStart(2, '0'), name: 'Testlag ' + i,
    organizations: { name: 'Testklubb' }, sections: null,
  }));
  const allowed = new Set(['26']);
  const client = createClient('https://example.invalid', 'synthetic-key', {
    global: { headers: { Authorization: 'Bearer synthetic-user' }, fetch: async (input, init) => {
      const url = new URL(input);
      expect(new Headers(init.headers).get('authorization')).toBe('Bearer synthetic-user');
      if (url.pathname === '/rest/v1/teams') {
        expect(url.searchParams.get('select')).toBe('id,name,organizations(name),sections(name)');
        expect(url.searchParams.get('order')).toBe('id.asc');
        const after = url.searchParams.get('id')?.slice(3) ?? '';
        return Response.json(teams.filter(team => team.id > after).slice(0, Number(url.searchParams.get('limit'))));
      }
      expect(url.pathname).toBe('/rest/v1/rpc/has_team_permission');
      const { target_permission, target_team_id } = JSON.parse(init.body);
      expect(target_permission).toBe('team.view');
      return Response.json(allowed.has(target_team_id));
    } },
  });
  expect(await visibleTeams(client)).toEqual([{ id: '26', name: 'Testlag 26', club: 'Testklubb', section: null }]);
  allowed.clear();
  expect(await visibleTeams(client)).toEqual([]);
});
