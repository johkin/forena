import { workflowSkills } from './workflow-skills.mjs';
import { activityCatalog } from './activity-operations.mjs';
import { placeCatalog } from './activity-place-operations.mjs';
import { permitsTeam, grantedScopes } from './grant-scopes.mjs';
import { scope, oauthScope } from '../../../tools/mcp-issuer/scopes.mjs';
import { errors, jwtVerify } from 'jose';
import { createMcpHandler, isLegacyRequest, McpServer, WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { readTeamMemberNames } from '../mcp/member-names';
import { memberCanRead } from './membership.mjs';
import { capabilitySignalsTarget } from './capability-signals.mjs';
import { activityRsvpTarget } from './activity-rsvp.mjs';
import { teamOverviewTarget } from './team-overview.mjs';
import { catalogTarget, registerOperationCatalog } from './operation-catalog.mjs';
import { clubSetupTargets } from './club-setup.mjs';
import { registerTeamListResource, teamListTarget } from './team-list.mjs';

export async function serveResource(request, { origin, keys, bindings, userClient, reviews }) {
  const resource = origin + '/api/mcp';
  const metadata = origin + '/.well-known/oauth-protected-resource/api/mcp';
  const token = /^Bearer ([^\s]+)$/i.exec(request.headers.get('authorization') ?? '')?.[1];
  let binding;
  if (token) {
    try {
      const { payload } = await jwtVerify(token, keys, {
        issuer: origin, audience: resource, algorithms: ['RS256'], typ: 'at+jwt', maxTokenAge: 300,
        requiredClaims: ['exp', 'iat', 'scope', 'sub', 'client_id', 'grant_id'],
      });
      if (payload.aud === resource && payload.exp - payload.iat <= 300
          && typeof payload.grant_id === 'string') {
        const record = await bindings.find(payload.grant_id);
        const scopes = grantedScopes(record, resource, payload.scope);
        if (scopes.length && record.grantId === payload.grant_id &&
            record.userId === payload.sub && record.clientId === payload.client_id) {
          binding = { ...record, scopes };
        }
      }
    } catch (error) {
      if (!(error instanceof errors.JOSEError)) throw error;
    }
  }
  if (!binding) return new Response(null, { status: 401, headers: { 'Cache-Control': 'no-store', 'WWW-Authenticate': `Bearer resource_metadata="${metadata}"` } });
  const teamId = binding.teamId;
  const client = userClient(binding.accessToken);
  const server = new McpServer({ name: 'forena', version: '0.1.0' });
  function missingPermission(required) {
    if (binding.scopes.includes(oauthScope(required))) return;
    return { isError: true, content: [{ type: 'text', text: 'Godkänn behörigheten i Förena.' }],
      _meta: { 'mcp/www_authenticate': [`Bearer error="insufficient_scope", scope="${oauthScope(required)}", resource_metadata="${metadata}"`] } };
  }
  const { extension, guide } = await workflowSkills();
  extension.attach(server);
  registerTeamListResource(server);
  const memberNames = catalogTarget('get_team_member_names', scope, {
    description: teamId ? 'Hämta medlemmarnas visningsnamn i det godkända laget ' + teamId : 'Hämta medlemmarnas visningsnamn i ett godkänt lag',
    inputSchema: z.strictObject({ teamId: z.guid() }),
  }, async ({ teamId: requested }) => {
    const challenge = missingPermission(scope);
    if (challenge) return challenge;
    if (permitsTeam(binding, requested)) {
      const { data, error } = await client.auth.getUser(binding.accessToken);
      if (!error && data.user?.id === binding.userId && await memberCanRead(client, binding.userId, requested)) {
        const output = await readTeamMemberNames(client, requested);
        return { structuredContent: output, content: [{ type: 'text', text: JSON.stringify(output) }] };
      }
    }
    return { isError: true, content: [{ type: 'text', text: 'Åtkomst saknas.' }] };
  });
  registerOperationCatalog(server, client, binding, [
    ...activityCatalog(client, binding, reviews),
    ...placeCatalog(client, binding, reviews),
    teamOverviewTarget(client, binding, missingPermission),
    capabilitySignalsTarget(client, binding, missingPermission),
    teamListTarget(client, binding, missingPermission),
    memberNames,
    activityRsvpTarget(client, binding, missingPermission),
    ...await clubSetupTargets(client, binding),
  ], guide, missingPermission);
  // Keep legacy JSON responses and let the SDK negotiate the 2026 request envelope.
  const maxRequestBodySize = 65536;
  if (!await isLegacyRequest(request, undefined, { maxRequestBodySize })) {
    const handler = createMcpHandler(() => server, { legacy: 'reject', responseMode: 'auto', maxSubscriptions: 0, maxRequestBodySize });
    try {
      const response = await handler.fetch(request);
      response.headers.set('Cache-Control', 'no-store');
      return response;
    } finally { await handler.close(); }
  }
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true, maxRequestBodySize });
  try {
    await server.connect(transport);
    const response = await transport.handleRequest(request);
    const body = await response.arrayBuffer();
    const headers = new Headers(response.headers);
    headers.set('Cache-Control', 'no-store');
    return new Response(body.byteLength ? body : null, { status: response.status, headers });
  } finally { await server.close(); }
}
