import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { beforeAll, expect, it, vi } from 'vitest';
import { createClient } from '@supabase/supabase-js';
import { generateKeyPair, SignJWT } from 'jose';
import { POST } from './route';
import { createActivityReviews } from '@/lib/chatgpt/activity-review.mjs';

const runtime = vi.hoisted(() => ({}));
vi.mock('@/lib/chatgpt/runtime.mjs', () => ({ getRuntime: () => runtime }));
const runPlaceRequest = vi.hoisted(() => vi.fn());
vi.mock('@/lib/activity-places-service', () => ({ runPlaceRequest, PlaceError: class extends Error {} }));
const origin = 'https://example.invalid';
const resource = origin + '/api/mcp';
const example = (name) =>
  JSON.parse(
    readFileSync(
      new URL('../../../../tools/forena-skills/skills/forena-' + name + '/SKILL.md', import.meta.url),
      'utf8',
    )
      .split('```json\n')[1]
      .split('\n```')[0],
  );
const create = example('aktiviteter');
const save = example('narvaro');
const { teamId, activityTypeId } = create.arguments;
const { activityId } = save.arguments;
const seriesId = '60000000-0000-4000-8000-000000000001';
const scopes = ['user.read', 'user.write', 'attendance.read', 'attendance.write'];
let keys;
beforeAll(async () => {
  keys = await generateKeyPair('RS256');
});

async function fixture(granted = scopes) {
  const state = {
    actor: 'manager',
    zone: 'Europe/Stockholm',
    permitted: true,
    receipt: null,
    approvals: [],
    writes: [],
    binding: {
      grantId: 'grant',
      clientId: 'client',
      accessToken: 'session',
      userId: 'manager',
      resource,
      scope: granted.join(' '),
      activityPermissions: granted,
      consentVersion: 3,
      teamId: null,
    },
  };
  const row = {
    id: activityId,
    team_id: teamId,
    title: 'Träning',
    location: 'Hall',
    description_markdown: '',
    series_id: seriesId,
    activity_type_id: activityTypeId,
    source_kind: 'manual',
    status: 'published',
    starts_at: '2027-03-21T17:00:00Z',
    ends_at: '2027-03-21T18:00:00Z',
    gathering_at: null,
    updated_at: '2026-03-01T00:00:00Z',
  };
  const client = createClient(origin, 'synthetic', {
    global: {
      fetch: async (input, init) => {
        const url = new URL(input);
        const select = url.searchParams.get('select');
        const args = init.body ? JSON.parse(init.body) : {};
        switch (url.pathname) {
          case '/auth/v1/user':
            return Response.json({ id: state.actor });
          case '/rest/v1/rpc/has_team_permission':
            return Response.json(state.permitted && args.target_permission !== state.denied && (args.target_team_id === teamId ||
              (args.target_team_id === seriesId && args.target_permission === 'team.view')));
          case '/rest/v1/people':
            expect(init.method).toBe('GET');
            expect(select).toBe('id');
            return Response.json([]);
          case '/rest/v1/teams': {
            if (select === 'id') return Response.json([{ id: teamId }]);
            if (select.includes('organizations!inner'))
              return Response.json({
                name: 'Testlag',
                organizations: { name: 'Testklubb', time_zone: state.zone },
              });
            return Response.json({ id: teamId, section_id: teamId, organization_id: teamId });
          }
          case '/rest/v1/organizations':
            return Response.json({ time_zone: state.zone });
          case '/rest/v1/sections':
            return Response.json({ discipline_id: null });
          case '/rest/v1/disciplines':
          case '/rest/v1/section_discipline_defaults':
          case '/rest/v1/team_discipline_defaults':
            return Response.json([]);
          case '/rest/v1/activity_types':
            return Response.json([
              {
                id: activityTypeId,
                name: 'Träning',
                slug: 'traning',
                active: true,
                system_category: 'session',
              },
            ]);
          case '/rest/v1/activities':
            return Response.json(url.searchParams.has('id') ? row : [row]);
          case '/rest/v1/activity_series':
            return Response.json({ id: seriesId, title: 'Träning' });
          case '/rest/v1/rpc/edit_activity_series_from':
          case '/rest/v1/rpc/delete_activity_series_from':
            expect(args.preview_only).toBe(true);
            return Response.json({
              count: 1,
              skipped: 1,
              token: 'current',
              activities: [{ id: row.id, startsAt: row.starts_at, endsAt: row.ends_at }],
            });
          case '/rest/v1/rpc/activity_review_effects':
            return Response.json([
              {
                id: activityId,
                canDelete: false,
                hasDuties: false,
                hasInvitations: true,
                hasAttendance: false,
              },
            ]);
          case '/rest/v1/rpc/read_activity_attendance':
            return Response.json({
              teamId,
              activityId,
              nextOffset: null,
              roster: [
                {
                  personId: save.arguments.changes[0].personId,
                  displayName: 'Testperson',
                  role: 'participant',
                  rsvp: 'accepted',
                  attendance: 'unknown',
                },
              ],
            });
          case '/rest/v1/rpc/save_activity_attendance_marks':
            state.writes.push(args);
            return Response.json({ activityId, count: args.changes.length });
          case '/rest/v1/rpc/activity_review_receipt':
            return Response.json(state.receipt);
          case '/rest/v1/rpc/apply_activity_place_review': {
            const approval = state.approvals.at(-1);
            expect(approval.review_id).toBe(args.review_id);
            const { command } = approval.details.plan;
            state.writes.push(command);
            if (command.op === 'policy') state.places.policies = [command.policy];
            state.receipt = { ok: true };
            return Response.json(state.receipt);
          }
          case '/rest/v1/rpc/apply_activity_review':
            expect(state.approvals.at(-1).review_id).toBe(args.review_id);
            state.writes.push(args);
            state.receipt = { activities: [{ id: activityId }] };
            return Response.json(state.receipt);
          default:
            throw new Error('Unexpected synthetic request ' + url.pathname);
        }
      },
    },
  });
  // Browser and transport identities are independently verified by the approval service.
  const browser = {
    from: client.from.bind(client),
    rpc: client.rpc.bind(client),
    auth: { getUser: async () => ({ data: { user: { id: state.browserActor ?? 'manager' } } }) },
  };
  const bindings = { find: async () => state.binding };
  const reviews = createActivityReviews({
    secret: 'synthetic-signing-secret',
    origin,
    namespace: 'a'.repeat(64),
    bindings,
    userClient: () => client,
    authorize: async (args) => state.approvals.push(args),
  });
  Object.assign(runtime, { origin, keys: keys.publicKey, bindings, userClient: () => client, reviews });
  const token = await new SignJWT({ scope: granted.join(' '), grant_id: 'grant', client_id: 'client' })
    .setSubject('manager')
    .setAudience(resource)
    .setIssuer(origin)
    .setIssuedAt()
    .setExpirationTime('5m')
    .setProtectedHeader({ alg: 'RS256', typ: 'at+jwt' })
    .sign(keys.privateKey);
  async function rpc(method, params, headers = {}) {
    const response = await POST(
      new Request(resource, {
        method: 'POST',
        headers: {
          host: 'example.invalid',
          Authorization: 'Bearer ' + token,
          Accept: 'application/json, text/event-stream',
          'Content-Type': 'application/json',
          ...headers,
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method, params,
        }),
      }),
    );
    if (response.status !== 200) return { status: response.status };
    const message = await response.json();
    return message.result ?? message.error;
  }
  const call = (name, args) => rpc('tools/call', { name, arguments: args });
  return { state, browser, reviews, call, rpc };
}

it('keeps read and write independent and checks management in the selected team', async () => {
  const read = await fixture(['user.read']);
  expect((await read.call('stage_tool', create)).isError).toBe(true);
  const write = await fixture(['user.write']);
  expect((await write.call('call_tool', { name: 'list_activity_types', arguments: { teamId } })).isError).toBe(true);
  expect((await write.call('stage_tool', create)).structuredContent.count).toBeGreaterThan(0);
  expect((await write.call('stage_tool', { ...create, arguments: { ...create.arguments, teamId: seriesId } })).isError).toBe(true);
  expect(write.state.writes).toEqual([]);
});

it('discovers the current schemas and stages the documented single/series workflow without writing', async () => {
  const { state, call, browser, reviews } = await fixture();
  const catalog = (await call('search_tools', { teamId })).structuredContent.tools;
  for (const name of ['create_activity', 'update_activity', 'delete_activity']) {
    expect(catalog.find((t) => t.name === name)?.callable_via).toBe('stage_tool');
  }
  expect((await call('call_tool', create)).isError).toBe(true);
  expect(
    (await call('stage_tool', { ...create, arguments: { ...create.arguments, confirmed: true } })).isError,
  ).toBe(true);
  const single = { ...create.arguments };
  delete single.weekly;
  expect(
    (await call('stage_tool', { name: 'create_activity', arguments: single })).structuredContent.count,
  ).toBe(1);
  const preview = (await call('stage_tool', create)).structuredContent;
  expect(preview.count).toBe(3);
  expect(preview.occurrences.map((o) => o.startsAt)).toEqual([
    '2027-03-21T17:00:00.000Z',
    '2027-03-28T16:00:00.000Z',
    '2027-04-04T16:00:00.000Z',
  ]);
  const proposal = new URL(preview.reviewUrl).searchParams.get('proposal');
  expect((await reviews.review(browser, proposal)).lines).toEqual(preview.preview.lines);
  expect(state.writes).toEqual([]);
  expect(state.approvals).toEqual([]);
  state.browserActor = 'different';
  await expect(reviews.review(browser, proposal, true)).rejects.toThrow();
  state.browserActor = 'manager';
  state.zone = 'Europe/London';
  await expect(reviews.review(browser, proposal, true)).rejects.toThrow();
  state.zone = 'Europe/Stockholm';
  state.permitted = false;
  await expect(reviews.review(browser, proposal, true)).rejects.toThrow();
  state.permitted = true;
  expect(state.writes).toHaveLength(0);
  expect((await reviews.review(browser, proposal, true)).saved).toBe(true);
  expect((await reviews.review(browser, proposal, true)).saved).toBe(true);
  expect(state.writes).toHaveLength(1);
  state.binding = undefined;
  await expect(reviews.review(browser, proposal, true)).rejects.toThrow();
});

it('reads activities and series, and previews occurrence and following edits/removals on the same endpoint', async () => {
  const { state, call } = await fixture();
  const run = (name, args) => call('call_tool', { name, arguments: { teamId, ...args } });
  expect((await run('list_activity_types', {})).structuredContent.types[0].id).toBe(activityTypeId);
  expect((await run('list_activities', {})).structuredContent.activities[0].id).toBe(activityId);
  expect((await run('get_activity', { activityId })).structuredContent.seriesId).toBe(seriesId);
  expect((await run('get_activity_series', { seriesId })).structuredContent.occurrences[0].id).toBe(
    activityId,
  );
  for (const extent of ['occurrence', 'following']) {
    for (const name of ['update_activity', 'delete_activity']) {
      const args = {
        teamId,
        activityId,
        extent,
        ...(name === 'update_activity' ? { changes: { title: 'Ny titel' } } : {}),
      };
      const preview = (await call('stage_tool', { name, arguments: args })).structuredContent;
      expect(preview.count).toBe(1);
      if (name === 'delete_activity')
        expect(preview.preview.lines.join(' ')).toContain('Ställ in och bevara');
    }
  }
  expect(
    (await call('stage_tool', { name: 'delete_activity', arguments: { teamId, activityId } })).isError,
  ).toBe(true);
  expect(state.writes).toHaveLength(0);
});

it('uses the documented attendance call, leaves RSVP private, enforces current scope and team', async () => {
  const { state, call } = await fixture();
  const attendance = (
    await call('call_tool', { name: 'get_activity_attendance', arguments: { teamId, activityId } })
  ).structuredContent;
  expect(attendance.requestId).toMatch(/^[a-f0-9]{8}-[a-f0-9]{4}-7[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/);
  const selected = { ...save, arguments: { ...save.arguments, requestId: attendance.requestId } };
  const roster = attendance.roster;
  expect(roster[0].attendance).toBe('unknown');
  expect(roster[0]).not.toHaveProperty('rsvp');
  expect((await call('stage_tool', save)).isError).toBe(true);
  expect(
    (await call('call_tool', { ...save, arguments: { ...save.arguments, teamId: seriesId } })).isError,
  ).toBe(true);
  expect(state.writes).toHaveLength(0);
  expect((await call('call_tool', selected)).structuredContent.count).toBe(1);
  expect(state.writes[0].changes).toEqual(save.arguments.changes);
  state.permitted = false;
  expect((await call('call_tool', save)).isError).toBe(true);
  state.binding.activityPermissions = undefined;
  expect(await call('call_tool', save)).toEqual({ status: 401 });
});

it('serves canonical skills through negotiated MCP, resources and catalog reads', async () => {
  const { rpc, call, state } = await fixture();
  const version = '2026-07-28';
  const meta = {
    'io.modelcontextprotocol/protocolVersion': version,
    'io.modelcontextprotocol/clientInfo': { name: 'fixture', version: '1' },
    'io.modelcontextprotocol/clientCapabilities': { extensions: { 'io.modelcontextprotocol/skills': {} } },
  };
  const modern = (method, params = {}) => rpc(method, { ...params, _meta: meta },
    { 'MCP-Protocol-Version': version, 'Mcp-Method': method, ...(params.uri ? { 'Mcp-Name': params.uri } : {}) });
  const discovery = await modern('server/discover');
  expect(discovery.capabilities?.extensions?.['io.modelcontextprotocol/skills'], JSON.stringify(discovery)).toBeDefined();
  const manifest = await modern('skills/list');
  expect(manifest.skills.map(entry => entry.frontmatter.name)).toEqual(['forena-aktiviteter', 'forena-narvaro']);
  const resources = await rpc('resources/list', {});
  const catalog = await call('search_tools', { query: 'skill' });
  expect(catalog.structuredContent.tools).toContainEqual(expect.objectContaining({ name: 'get_workflow_skill', callable_via: 'call_tool' }));
  for (const entry of manifest.skills) {
    const skill = entry.frontmatter.name;
    const uri = entry.uri;
    const source = readFileSync(new URL('../../../../tools/forena-skills/skills/' + skill + '/SKILL.md', import.meta.url));
    expect(entry.resources).toContainEqual({ uri, size: source.length, digest: 'sha256:' + createHash('sha256').update(source).digest('hex') });
    expect((await modern('skills/get', { uri })).skill).toEqual(entry);
    expect(resources.resources.map(item => item.uri)).toContain(uri);
    expect((await modern('resources/read', { uri })).contents[0].text).toBe(source.toString('utf8'));
    expect((await rpc('resources/read', { uri })).contents[0].text).toBe(source.toString('utf8'));
    expect((await call('call_tool', { name: 'get_workflow_skill', arguments: { skill } })).content[0].text).toBe(source.toString('utf8'));
  }
  expect((await call('stage_tool', { name: 'get_workflow_skill', arguments: { skill: 'forena-narvaro' } })).isError).toBe(true);
  expect((await call('call_tool', { name: 'get_workflow_skill', arguments: { skill: 'unknown' } })).isError).toBe(true);
  state.binding = undefined;
  expect(await rpc('resources/read', { uri: manifest.skills[0].uri })).toEqual({ status: 401 });
  expect(await modern('skills/list')).toEqual({ status: 401 });
  expect(await call('call_tool', { name: 'get_workflow_skill', arguments: { skill: 'forena-narvaro' } })).toEqual({ status: 401 });
  expect(state.writes).toEqual([]);
  expect(state.approvals).toEqual([]);
});

const placeScopes = ['user.read', 'user.write', 'rsvp.invitees', 'attendance.read'];
const otherTeam = { id: 'a0000000-0000-4000-8000-000000000001', name: 'F2015' };
const groupId = 'a0000000-0000-4000-8000-000000000002';
const offerId = 'a0000000-0000-4000-8000-000000000003';
const personId = 'a0000000-0000-4000-8000-000000000004';
const typeId = activityTypeId;
const feedback = { interpretation: 'Flest pass', warning: 'Högst andel kan ge annat urval.', suggestion: 'Ange antal pass.' };
const selection = { teamId, groupId, assignments: [{ offerId, personIds: [personId] }] };
const suggest = { teamId, groupId, instructions: '', requests: [{ offerId, count: 1 }] };

async function placesFixture(granted = placeScopes) {
  const { call, state, browser, reviews } = await fixture(granted);
  const activity = {
    id: activityId, title: 'Träning', typeId, startsAt: '2040-03-26T17:00:00Z', endsAt: '2040-03-26T18:00:00Z',
    responseDueAt: '2040-03-26T15:00:00Z', invitationSendAt: null, location: 'Hallen',
  };
  state.places = {
    timeZone: state.zone, teams: [otherTeam], types: [{ id: typeId, name: 'Träning' }],
    groups: [{ id: groupId, name: 'Blå' }], policies: [], activities: [activity],
    players: [{ id: personId, name: 'Elsa', groupIds: [groupId], positions: [] }],
    offers: [{
      id: offerId, host: otherTeam, activity, available: 1, capacity: 2,
      teams: [{ id: teamId, name: 'F2016', booked: 1, capacity: null }],
      reservations: [{ name: 'Dold deltagare', response: 'accepted' }],
      conflicts: [{ personId, startsAt: activity.startsAt, endsAt: activity.endsAt }],
    }],
  };
  runPlaceRequest.mockReset().mockImplementation(async (_client, team, args) => {
    expect(team).toBe(teamId);
    if (args.op === 'feedback') return feedback;
    if (args.op === 'read') return state.places;
    if (args.op === 'suggest') return {
      proposals: [{ offerId, from: '2039-09-25', through: '2040-03-25', interpretation: 'Rättvis fördelning',
        players: [{ personId, reason: 'Ett tidigare erbjudande.' }], warnings: ['Tidskrock'] }],
    };
    throw new Error('Review must not call a write command');
  });
  const read = (name, args) => call('call_tool', { name, arguments: args });
  const stage = async (name, args) => {
    const { structuredContent } = await call('stage_tool', { name, arguments: args });
    expect(structuredContent.status).toBe('awaiting_approval');
    const token = new URL(structuredContent.reviewUrl).searchParams.get('proposal');
    expect((await reviews.review(browser, token)).lines).toEqual(structuredContent.preview.lines);
    expect(state.writes).toEqual([]);
    expect(state.approvals).toEqual([]);
    return { preview: structuredContent.preview, approve: () => reviews.review(browser, token, true) };
  };
  return { call, read, stage, state };
}

it('discovers and reviews a place policy without storing it, then denies cached calls after role loss', async () => {
  const { call, read, state } = await placesFixture(['user.read']);
  const catalog = (await call('search_tools', { query: 'place', teamId })).structuredContent.tools;
  expect(catalog.map(t => t.name)).toEqual([
    'get_activity_place_policy', 'review_activity_place_policy', 'list_activity_place_offers',
  ]);
  const draft = { teamId, typeId, text: 'Prioritera dem som tränat mest' };
  const review = () => read('review_activity_place_policy', draft);
  expect((await review()).structuredContent).toEqual(feedback);
  expect(runPlaceRequest).toHaveBeenCalledTimes(1);
  expect(runPlaceRequest).toHaveBeenCalledWith(expect.anything(), teamId, { op: 'feedback', typeId, text: draft.text });
  expect((await read('review_activity_place_policy', { ...draft, op: 'policy' })).isError).toBe(true);
  state.denied = 'invitation.manage';
  expect((await review()).isError).toBe(true);
  expect(runPlaceRequest).toHaveBeenCalledTimes(1);
  expect(state.writes).toEqual([]);
  expect(state.approvals).toEqual([]);
});

it('applies a place policy only through explicit review and includes the period on later reads', async () => {
  const { read, stage, state } = await placesFixture();
  const current = async () => (await read('get_activity_place_policy', { teamId, typeId })).structuredContent.policies[0];
  const policy = { typeId, mode: 'custom', months: 3, text: 'Fördela rättvist' };
  const proposal = await stage('set_activity_place_policy', { teamId, policy });
  expect(await current()).toMatchObject({ mode: 'fair', months: 6 });
  expect(proposal.preview.lines.join(' ')).toContain(policy.text);
  await proposal.approve();
  expect(await current()).toMatchObject(policy);
  expect(state.writes).toEqual([{ op: 'policy', policy }]);
});

it('limits offer reads to scheduling and capacity and gates suggestions on separate grants in the same team', async () => {
  for (const missing of ['rsvp.invitees', 'attendance.read']) {
    const { read, call } = await placesFixture(placeScopes.filter(grant => grant !== missing));
    const offers = (await read('list_activity_place_offers', { teamId })).structuredContent;
    expect(offers.offers[0]).toMatchObject({ id: offerId, available: 1, activity: { responseDueAt: '2040-03-26T15:00:00Z' } });
    expect(JSON.stringify(offers)).not.toMatch(/Dold deltagare|Elsa|reservations|conflicts|accepted/);
    expect((await read('suggest_activity_place_players', suggest)).isError).toBe(true);
    if (missing === 'rsvp.invitees')
      expect((await call('stage_tool', { name: 'confirm_activity_places', arguments: selection })).isError).toBe(true);
  }
  const { read, state } = await placesFixture();
  const propose = () => read('suggest_activity_place_players', suggest);
  const result = (await propose()).structuredContent;
  expect(result.proposals[0]).toMatchObject({
    warnings: ['Tidskrock'], from: '2039-09-25', through: '2040-03-25',
    players: [{ personId, name: 'Elsa', reason: 'Ett tidigare erbjudande.' }],
  });
  expect(result.proposals[0].players[0].conflicts).toHaveLength(1);
  expect(state.writes).toEqual([]);
  state.denied = 'attendance.manage';
  expect((await propose()).isError).toBe(true);
});

it('stages an offer with a shared pool and checks current leadership before committing', async () => {
  const { stage, state } = await placesFixture(['user.write']);
  const offer = { activityIds: [activityId], teams: [{ teamId: otherTeam.id, capacity: null }], capacity: 2 };
  const proposal = await stage('offer_activity_places', { teamId, ...offer });
  expect(proposal.preview.lines.join(' ')).toMatch(/2 gemensamma platser.*F2015/);
  state.denied = 'invitation.manage';
  await expect(proposal.approve()).rejects.toThrow('Åtkomst saknas');
  state.denied = undefined;
  await proposal.approve();
  expect(state.writes).toEqual([{ op: 'offer', ...offer }]);
});

const withdrawal = { name: 'withdraw_activity_place_offer', arguments: { teamId, offerId } };

function hostedOffer(state) {
  const offer = state.places.offers[0];
  offer.host = { id: teamId, name: 'Testlag' };
  offer.teams = [{ ...otherTeam, booked: 1, capacity: null }];
  offer.reservations = [{ name: 'Elsa', personId, response: 'accepted' }];
  return offer;
}

it('allows only the host to stage a withdrawal and requires separate invitee consent', async () => {
  const unauthorized = await placesFixture(['user.write']);
  const catalog = await unauthorized.call('search_tools', { query: 'place', teamId });
  expect(catalog.structuredContent.tools.map(tool => tool.name)).not.toContain(withdrawal.name);
  expect((await unauthorized.call('stage_tool', withdrawal)).isError).toBe(true);
  const { call, state } = await placesFixture();
  const allowed = await call('search_tools', { query: withdrawal.name, teamId });
  expect(allowed.structuredContent.tools).toMatchObject([{
    name: withdrawal.name, callable_via: 'stage_tool',
    inputSchema: { required: ['teamId', 'offerId'], additionalProperties: false },
  }]);
  expect((await call('stage_tool', withdrawal)).isError).toBe(true);
  hostedOffer(state);
  expect((await call('call_tool', withdrawal)).isError).toBe(true);
  expect((await call('stage_tool', { ...withdrawal, arguments: { teamId, offerId, personIds: [] } })).isError).toBe(true);
  expect(state.approvals).toEqual([]);
  expect(state.writes).toEqual([]);
});

it('requires a new withdrawal preview if the guests change, even at the same headcount', async () => {
  const { stage, state } = await placesFixture();
  const offer = hostedOffer(state);
  const { approve, preview } = await stage(withdrawal.name, withdrawal.arguments);
  expect(preview.title).toContain('avboka gästerna');
  expect(preview.lines.join(' ')).toMatch(/Träning.*2040-03-26.*F2015.*ordinarie kallelser.*tackat ja.*vårdnadshavare aviseras.*Elsa/);
  state.binding.scope = 'user.write';
  await expect(approve()).rejects.toThrow('Åtkomst saknas');
  state.binding.scope = placeScopes.join(' ');
  offer.reservations[0].personId = 'a0000000-0000-4000-8000-000000000005';
  expect((await approve()).blocked).toContain('ändrats');
  expect(state.approvals).toEqual([]);
  expect(state.writes).toEqual([]);
});

it.each([true, false])('withdraws a hosted offer only once after approval, with guests = %s', async withGuests => {
  const { stage, state } = await placesFixture(['user.write', 'rsvp.invitees']);
  const offer = hostedOffer(state);
  if (!withGuests) offer.reservations = [];
  const { approve, preview } = await stage(withdrawal.name, withdrawal.arguments);
  if (!withGuests) expect(preview.lines).toContain('Inga gäster har reserverade platser.');
  const saved = await approve();
  expect(saved).toMatchObject({ saved: true, message: expect.stringContaining('Aktiviteten finns kvar') });
  state.places.offers = [];
  expect(await approve()).toEqual(saved);
  expect(state.approvals[0].details.plan.occurrences).toEqual([offer.activity]);
  expect(state.writes).toEqual([{ op: 'withdraw', offerId, personIds: withGuests ? [personId] : [] }]);
});

it('rechecks group membership, deadline and the last shared place on approval', async () => {
  const { stage, state } = await placesFixture();
  const { approve, preview } = await stage('confirm_activity_places', selection);
  expect(preview.lines.join(' ')).toMatch(/Kallelse direkt.*Sista svarstid.*Elsa.*Tidskrock/);
  state.places.players[0].groupIds = [];
  expect((await approve()).blocked).toContain('Spelaren');
  state.places.players[0].groupIds = [groupId];
  const offer = state.places.offers[0];
  offer.available = 0;
  expect((await approve()).blocked).toContain('lediga platser');
  offer.available = 1;
  offer.activity.responseDueAt = '2020-03-26T15:00:00Z';
  expect((await approve()).blocked).toContain('svarstid');
  expect(state.approvals).toEqual([]);
  expect(state.writes).toEqual([]);
});

it('returns a single receipt when approving a replacement with an individual deadline twice', async () => {
  const { stage, state } = await placesFixture();
  state.places.offers[0].activity.responseDueAt = '2020-03-26T12:00:00Z';
  const assignments = [{ ...selection.assignments[0], responseDueAt: '2040-03-26T15:00:00Z' }];
  const { approve } = await stage('confirm_activity_places', { teamId, groupId, assignments });
  const result = await approve();
  expect(result.saved).toBe(true);
  state.places.offers[0].available = 0;
  expect(await approve()).toEqual(result);
  expect(state.writes).toEqual([{ op: 'confirm', groupId, assignments }]);
});

it('previews the configured deadline per occurrence and permits a single deadline edit before approval', async () => {
  const { call, state } = await fixture();
  const staged = (args) => call('stage_tool', args);
  const series = await staged({ ...create, arguments: { ...create.arguments, responseDueRule: 'start-2h' } });
  expect(series.structuredContent.occurrences.map(o => o.responseDueAt)).toEqual([
    '2027-03-21T15:00:00.000Z',
    '2027-03-28T14:00:00.000Z',
    '2027-04-04T14:00:00.000Z',
  ]);
  expect(series.structuredContent.preview.lines.filter(line => line.includes('Svara senast'))).toHaveLength(3);
  const update = (responseDueAt, extent = 'occurrence') =>
    staged({ name: 'update_activity', arguments: { teamId, activityId, extent, changes: { responseDueAt } } });
  expect((await update('2027-03-21T15:00:00Z')).structuredContent.occurrences[0].responseDueAt).toBe('2027-03-21T15:00:00Z');
  expect((await update('2027-03-21T15:00:00Z', 'following')).isError).toBe(true);
  expect((await update('2027-03-21T18:00:00Z')).isError).toBe(true);
  expect(state.writes).toEqual([]);
});
