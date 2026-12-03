import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { SignJWT, generateKeyPair } from 'jose';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { serveResource } from './preview-resource.mjs';

test('MCP read stays within the approved team and requires current membership', async t => {
  const teamId = '10000000-0000-4000-8000-000000000001';
  const other = '20000000-0000-4000-8000-000000000002';
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  let member = true;
  let nameReads = 0;
  const user = { auth: { getUser: async () => ({ data: { user: { id: 'synthetic' } } }) },
    rpc: async () => ({ data: true }),
    from(table) {
      let columns;
      const query = {
        select(value) { columns = value; return this; }, eq() { return this; }, or() { return this; },
        lte() { return this; }, in() { return this; }, is() { return this; }, limit() { return this; }, order() { return this; },
        then(resolve) {
          if (table === 'people' && columns === 'display_name') { nameReads++; return resolve({ data: [{ display_name: 'Testperson' }] }); }
          if (table === 'people') return resolve({ data: [{ id: 'self' }] });
          return resolve({ data: member ? [{ id: 'active', person_id: 'self' }] : [] });
        },
      };
      return query;
    },
  };
  const userClient = token => { assert.equal(token, 'web-session'); return user; };
  const bindings = { find: id => id === 'approved' && { userId: 'synthetic', teamId, clientId: 'client', accessToken: 'web-session' } };
  const server = createServer((req, res) => serveResource(req, res, { origin, keys: publicKey, bindings, userClient, teamId }));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const origin = 'http://127.0.0.1:' + server.address().port;
  const url = new URL('/api/mcp', origin);
  const claims = { iss: origin, aud: url.href, scope: 'teams.read', sub: 'synthetic', client_id: 'client', grant_id: 'approved' };
  const sign = (overrides, expiry = '5m') => new SignJWT({ ...claims, ...overrides }).setIssuedAt().setExpirationTime(expiry)
    .setProtectedHeader({ alg: 'RS256', typ: 'at+jwt' }).sign(privateKey);
  for (const override of [{ iss: 'other' }, { aud: origin }, { scope: 'other' }, { grant_id: 'absent' }]) {
    const response = await fetch(url, { method: 'POST', headers: { authorization: 'Bearer ' + await sign(override) } });
    assert.equal(response.status, 401);
  }
  for (const expiry of [Math.floor(Date.now() / 1000) - 1, '10m']) {
    const response = await fetch(url, { method: 'POST', headers: { authorization: 'Bearer ' + await sign({}, expiry) } });
    assert.equal(response.status, 401);
  }
  const client = new Client({ name: 'test', version: '1' });
  await client.connect(new StreamableHTTPClientTransport(url, { requestInit: { headers: { authorization: 'Bearer ' + await sign({}) } } }));
  t.after(() => client.close());
  assert.deepEqual((await client.listTools()).tools.map(tool => tool.name), ['get_team_member_names']);
  const read = requested => client.callTool({ name: 'get_team_member_names', arguments: { teamId: requested } });
  assert.deepEqual((await read(teamId)).structuredContent.names, ['Testperson']);
  assert.equal((await read(other)).isError, true);
  member = false;
  assert.equal((await read(teamId)).isError, true);
  assert.equal(nameReads, 1);
});
