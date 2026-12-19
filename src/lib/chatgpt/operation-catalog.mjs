import { z } from 'zod';
import { listScope, oauthScope } from '../../../tools/mcp-issuer/scopes.mjs';
import { grantableScopes } from './consent-permissions.mjs';

// A target is a business operation, not a separately advertised MCP tool.
export function catalogTarget(name, scope, config, handler) {
  return { name, scope, description: config.description, inputSchema: config.inputSchema, handler, callable_via: 'call_tool', consentChallenge: true };
}

const alternatives = target => Array.isArray(target.scope) ? target.scope : [target.scope];
const overlaps = (target, scopes) => alternatives(target).some(scope => scopes.includes(scope));

const annotations = { readOnlyHint: true, openWorldHint: false };
const invokeInput = z.strictObject({
  name: z.string().min(1).max(100),
  arguments: z.record(z.string(), z.unknown()),
});
const searchOutput = z.strictObject({ tools: z.array(z.strictObject({
  name: z.string(), callable_via: z.enum(['call_tool', 'stage_tool']), description: z.string(),
  inputSchema: z.record(z.string(), z.unknown()), resourceUri: z.string().optional(),
})) });
const unavailable = () => ({ isError: true, content: [{ type: 'text', text: 'Operationen är inte tillgänglig.' }] });

function describe({ name, callable_via, description, inputSchema, resourceUri }) {
  return { name, callable_via, description, inputSchema: z.toJSONSchema(inputSchema, { io: 'input' }), ...(resourceUri ? { resourceUri } : {}) };
}

export function registerOperationCatalog(server, client, binding, targets, guide, missingPermission) {
  // A consented laglista can still return a valid empty result. It checks team.view for each returned team.
  const unfiltered = target => target === guide || target.scope === listScope;
  const hasGrant = operation => binding.scopes.includes(oauthScope(operation));
  const hasTargetGrant = target => alternatives(target).some(hasGrant);
  const allowed = [...targets.filter(hasTargetGrant), guide];
  server.registerTool('search_tools', {
    description: 'Sök tillgängliga operationer med namn eller sökord. Ange teamId för ett visst lag. Sök på skill för arbetsinstruktioner.',
    inputSchema: z.strictObject({ query: z.string().trim().max(100).optional(), teamId: z.guid().optional() }),
    annotations, outputSchema: searchOutput,
  }, async ({ query = '', teamId }) => {
    const term = query.toLowerCase();
    const matches = allowed.filter(target => (target.name + ' ' + target.description).toLowerCase().includes(term));
    let tools = [];
    if (matches.length && (!binding.teamId || !teamId || binding.teamId === teamId)) {
      try {
        const identity = await client.auth.getUser(binding.accessToken);
        if (identity.error || identity.data.user?.id !== binding.userId) return unavailable();
        const required = [...new Set(matches.filter(target => !unfiltered(target))
          .flatMap(alternatives).filter(hasGrant))];
        const scopes = await grantableScopes(client, binding.userId, required, teamId ?? binding.teamId);
        tools = matches.filter(target => unfiltered(target) || overlaps(target, scopes)).map(describe);
      } catch {
        return unavailable();
      }
    }
    return { structuredContent: { tools }, content: [{ type: 'text', text: JSON.stringify({ tools }) }] };
  });

  function registerInvocation(name, description) {
    server.registerTool(name, { description, inputSchema: invokeInput, annotations: {
      ...annotations, readOnlyHint: name === 'stage_tool',
    } }, async input => {
      const target = allowed.find(item => item.name === input.name && item.callable_via === name)
        ?? targets.find(item => item.consentChallenge && item.name === input.name && item.callable_via === name);
      if (!target) return unavailable();
      const args = target.inputSchema.safeParse(input.arguments);
      if (!args.success) return unavailable();
      if (target === guide) {
        const identity = await client.auth.getUser(binding.accessToken);
        if (identity.error || identity.data.user?.id !== binding.userId) return unavailable();
      } else if (!target.teamIndependent && binding.teamId && args.data.teamId !== binding.teamId) return unavailable();
      if (target !== guide && !hasTargetGrant(target)) {
        const [primary, details] = alternatives(target);
        return missingPermission(args.data.include_invitees && details ? details : primary) ?? unavailable();
      }
      return target.handler(args.data);
    });
  }

  registerInvocation('call_tool', 'Kör vald katalogoperation. Spara närvaro endast på uttrycklig begäran.');
  registerInvocation('stage_tool', 'Förhandsvisa en operation som search_tools visar för stage_tool. Inget sparas eller skickas.');
}
