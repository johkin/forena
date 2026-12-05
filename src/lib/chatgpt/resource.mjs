import { errors, jwtVerify } from 'jose';
import { McpServer, WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { readTeamMemberNames } from '../mcp/member-names';
import { memberCanRead } from './membership.mjs';
import { registerTeamList } from './team-list.mjs';

export async function serveResource(request, { origin, keys, bindings, userClient }, listing = false) {
  const resource = origin + (listing ? '/api/mcp/teams' : '/api/mcp');
  const scope = listing ? 'teams.list' : 'teams.read';
  const token = /^Bearer ([^\s]+)$/i.exec(request.headers.get('authorization') ?? '')?.[1];
  let binding;
  if (token) {
    try {
      const { payload } = await jwtVerify(token, keys, {
        issuer: origin, audience: resource, algorithms: ['RS256'], typ: 'at+jwt', maxTokenAge: 300,
        requiredClaims: ['exp', 'iat', 'scope', 'sub', 'client_id', 'grant_id'],
      });
      if (payload.aud === resource && payload.scope === scope && payload.exp - payload.iat <= 300
          && typeof payload.grant_id === 'string') {
        const record = await bindings.find(payload.grant_id);
        if (record && (record.scope ?? 'teams.read') === scope && record.userId === payload.sub && record.clientId === payload.client_id) binding = record;
      }
    } catch (error) {
      if (!(error instanceof errors.JOSEError)) throw error;
    }
  }
  if (!binding) return new Response(null, { status: 401, headers: { 'Cache-Control': 'no-store', 'WWW-Authenticate': `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource${new URL(resource).pathname}", scope="${scope}"` } });
  const teamId = binding.teamId;
  const client = userClient(binding.accessToken);
  const server = new McpServer({ name: 'forena', version: '0.1.0' });
  if (listing) registerTeamList(server, client, binding);
  else server.registerTool('get_team_member_names', {
    description: 'Hämta medlemmarnas visningsnamn i det godkända laget ' + teamId,
    inputSchema: z.object({ teamId: z.guid() }), annotations: { readOnlyHint: true, openWorldHint: false },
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
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true, maxRequestBodySize: 65536 });
  try {
    await server.connect(transport);
    const response = await transport.handleRequest(request);
    const body = await response.arrayBuffer();
    const headers = new Headers(response.headers);
    headers.set('Cache-Control', 'no-store');
    return new Response(body.byteLength ? body : null, { status: response.status, headers });
  } finally { await server.close(); }
}
