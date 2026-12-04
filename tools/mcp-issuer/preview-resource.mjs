import { jwtVerify } from 'jose';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';
import { readTeamMemberNames } from '../../src/lib/mcp/member-names.ts';
import { scope } from './issuer.mjs';

export async function memberCanRead(client, userId, teamId) {
  const today = new Date().toISOString().slice(0, 10);
  const people = await client.from('people').select('id').eq('user_id', userId);
  if (people.error || !people.data.length) return false;
  const membership = await client.from('memberships').select('id').eq('team_id', teamId)
    .in('person_id', people.data.map(person => person.id)).in('role', ['leader', 'participant'])
    .lte('starts_on', today).or(`ends_on.is.null,ends_on.gte.${today}`).limit(1);
  if (membership.error || !membership.data.length) return false;
  const permission = await client.rpc('has_team_permission', { target_team_id: teamId, target_permission: 'team.view' });
  return !permission.error && permission.data === true;
}

export async function serveResource(req, res, { origin, keys, bindings, userClient, teamId }) {
  const resource = origin + '/api/mcp';
  const token = /^Bearer ([^\s]+)$/i.exec(req.headers.authorization ?? '')?.[1];
  let binding;
  if (token) {
    try {
      const { payload } = await jwtVerify(token, keys, {
        issuer: origin, audience: resource, algorithms: ['RS256'], typ: 'at+jwt', maxTokenAge: 300,
        requiredClaims: ['exp', 'iat', 'scope', 'sub', 'client_id', 'grant_id'],
      });
      if (payload.aud === resource && payload.scope === scope && payload.exp - payload.iat <= 300
          && typeof payload.grant_id === 'string') {
        const record = bindings.find(payload.grant_id);
        if (record && record.userId === payload.sub && record.clientId === payload.client_id && record.teamId === teamId) binding = record;
      }
    } catch { /* Invalid or expired bearer. */ }
  }
  if (!binding) return res.writeHead(401, { 'WWW-Authenticate': `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource/api/mcp", scope="${scope}"` }).end();
  if (req.method !== 'POST') return res.writeHead(405, { Allow: 'POST' }).end();
  const client = userClient(binding.accessToken);
  const server = new McpServer({ name: 'forena', version: '0.1.0' });
  server.registerTool('get_team_member_names', {
    description: 'Hämta medlemmarnas visningsnamn i det godkända testlaget ' + teamId,
    inputSchema: { teamId: z.guid() }, annotations: { readOnlyHint: true, openWorldHint: false },
  }, async ({ teamId: requested }) => {
    if (requested === teamId) {
      const { data, error } = await client.auth.getUser(binding.accessToken);
      if (!error && data.user?.id === binding.userId && await memberCanRead(client, binding.userId, teamId)) {
        const output = await readTeamMemberNames(client, teamId);
        return { structuredContent: output, content: [{ type: 'text', text: JSON.stringify(output) }] };
      }
    }
    return { isError: true, content: [{ type: 'text', text: 'Åtkomst saknas.' }] };
  });
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  try {
    await server.connect(transport);
    await transport.handleRequest(req, res);
  } finally { await server.close(); }
}
