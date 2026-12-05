import { createClient } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';
import { registerActivityRsvp } from './activity-rsvp.mjs';
import { grantedScopes } from './grant-scopes.mjs';

const teamId = '20000000-0000-4000-8000-000000000001';
const activityId = '20000000-0000-4000-8000-000000000002';
const otherId = '20000000-0000-4000-8000-000000000003';
const states = ['accepted', 'pending', 'declined'];
const roster = Array.from({ length: 53 }, (_, i) => ({ display_name: 'Testperson ' + i }));
const invited = roster.slice(0, -1).map((people, i) => ({ people, response: states[i % 3] }));

function fixture({ scopes = ['rsvp.summary'], rows = invited, manage = true } = {}) {
  const requests = [];
  const fetch = async (input, init) => {
    const url = new URL(input);
    const params = url.searchParams;
    requests.push([init.method, url.pathname]);
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer session');
    if (url.pathname === '/rest/v1/rpc/has_team_permission') {
      const { target_team_id, target_permission } = JSON.parse(init.body);
      expect(['team.view', 'invitation.manage']).toContain(target_permission);
      return Response.json(target_team_id === teamId && (target_permission === 'team.view' || manage));
    }
    expect([init.method, url.pathname]).toEqual(['GET', '/rest/v1/activities']);
    expect(params.get('team_id')).toBe('eq.' + teamId);
    if (params.get('id') !== 'eq.' + activityId) return Response.json([]);
    const counts = {};
    for (const status of states) {
      expect(params.get(status + '.response')).toBe('eq.' + status);
      counts[status] = [{ count: rows.filter(row => row.response === status).length }];
    }
    const base = 'accepted:invitations(count),declined:invitations(count),pending:invitations(count)';
    if (params.has('invitees.limit')) {
      expect(params.get('select')).toBe(base + ',invitees:invitations(response,people(display_name))');
      expect(params.get('invitees.order')).toBe('id.asc');
      expect(params.get('invitees.limit')).toBe('50');
      const start = Number(params.get('invitees.offset'));
      counts.invitees = rows.slice(start, start + 50);
    } else expect(params.get('select')).toBe(base);
    return Response.json([counts]);
  };
  const client = createClient('https://example.invalid', 'synthetic', { global: { fetch, headers: { Authorization: 'Bearer session' } } });
  vi.spyOn(client.auth, 'getUser').mockResolvedValue({ data: { user: { id: 'leader' } } });
  const server = { registerTool: vi.fn() };
  registerActivityRsvp(server, client, { teamId: null, consentVersion: 2, userId: 'leader', accessToken: 'session' },
    required => scopes.includes(required) ? undefined : { isError: true, required });
  const handler = server.registerTool.mock.calls[0][2];
  return { read: args => handler({ teamId, activityId, ...args }), requests };
}

describe('activity RSVP', () => {
  it('returns totals by default and requires explicit consent before reading any names', async () => {
    const { read, requests } = fixture();
    expect((await read()).structuredContent).toEqual({ total: 52, accepted: 18, declined: 17, pending: 17 });
    expect(await read({ include_invitees: true })).toEqual({ isError: true, required: 'rsvp.invitees' });
    expect(requests).toHaveLength(3);
  });
  it('pages only invitees with their response and matches the totals without dispatching anything', async () => {
    const { read, requests } = fixture({ scopes: ['rsvp.invitees'] });
    const first = (await read({ include_invitees: true })).structuredContent;
    expect(first.nextOffset).toBe(50);
    const last = (await read({ include_invitees: true, offset: first.nextOffset })).structuredContent;
    expect(last.nextOffset).toBeNull();
    const people = [...first.invitees, ...last.invitees];
    expect(people).toEqual(invited.map(row => ({ displayName: row.people.display_name, response: row.response })));
    expect(people.some(row => row.displayName === roster.at(-1).display_name)).toBe(false);
    expect(people).toHaveLength(first.total);
    for (const status of states) expect(people.filter(row => row.response === status)).toHaveLength(first[status]);
    expect(requests).toEqual(Array(2).fill([['POST', '/rest/v1/rpc/has_team_permission'], ['POST', '/rest/v1/rpc/has_team_permission'], ['GET', '/rest/v1/activities']]).flat());
  });
  it('distinguishes zero invitations, outstanding responses and unavailable activities', async () => {
    expect((await fixture({ rows: [] }).read()).structuredContent).toEqual({ total: 0, accepted: 0, declined: 0, pending: 0 });
    expect((await fixture({ rows: [invited[1]] }).read()).structuredContent.pending).toBe(1);
    expect((await fixture().read({ activityId: otherId })).isError).toBe(true);
    expect((await fixture().read({ teamId: otherId })).isError).toBe(true);
    const denied = fixture({ manage: false, scopes: ['rsvp.invitees'] });
    expect((await denied.read({ include_invitees: true })).isError).toBe(true);
    expect(denied.requests).toHaveLength(2);
  });
  it.each(['rsvp.summary', 'rsvp.invitees'])('preserves old grant boundaries and accepts explicit dynamic consent for %s', scope => {
    const resource = 'https://example.invalid/api/mcp';
    for (const old of ['teams.read', 'teams.list', 'teams.overview', 'signals.read']) {
      expect(grantedScopes({ teamId, resource, scope: old }, resource, scope)).toEqual([]);
    }
    expect(grantedScopes({ teamId: null, consentVersion: 2, resource, scope }, resource, scope)).toEqual([scope]);
    expect(grantedScopes({ teamId: null, resource, scope }, resource, scope)).toEqual([]);
    expect(grantedScopes({ teamId, resource, scope }, resource, scope)).toEqual([scope]);
  });
});
