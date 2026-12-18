import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { beforeAll, expect, it, vi } from 'vitest';
import { createClient } from '@supabase/supabase-js';
import { generateKeyPair, SignJWT } from 'jose';
import { POST } from './route';
import { createActivityReviews } from '@/lib/chatgpt/activity-review.mjs';

const runtime = vi.hoisted(() => ({}));
vi.mock('@/lib/chatgpt/runtime.mjs', () => ({ getRuntime: () => runtime }));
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
            return Response.json(state.permitted && (args.target_team_id === teamId ||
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
