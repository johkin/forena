import { oauthScope } from '../../../tools/mcp-issuer/scopes.mjs';
import { z } from 'zod';
import { grantableScopes } from './consent-permissions.mjs';

// Keep the direct tool and the explicitly selected catalog target on the same handler and schema.
export function registerCatalogTarget(server, name, scope, config, handler) {
  const securitySchemes = [{ type: 'oauth2', scopes: [oauthScope(scope)] }];
  server.registerTool(name, { ...config, _meta: { ...config._meta, securitySchemes } }, handler);
  return { name, scope, description: config.description, inputSchema: config.inputSchema, handler };
}

const annotations = { readOnlyHint: true, openWorldHint: false };
const invokeInput = z.strictObject({
  name: z.string().min(1).max(100),
  arguments: z.record(z.string(), z.unknown()),
});
const searchOutput = z.strictObject({ tools: z.array(z.strictObject({
  name: z.string(), callable_via: z.enum(['call_tool', 'stage_tool']), description: z.string(),
  inputSchema: z.record(z.string(), z.unknown()),
})) });
const unavailable = () => ({ isError: true, content: [{ type: 'text', text: 'Operationen är inte tillgänglig.' }] });

function describe({ name, callable_via, description, inputSchema }) {
  return { name, callable_via, description, inputSchema: z.toJSONSchema(inputSchema, { io: 'input' }) };
}

export function registerOperationCatalog(server, client, binding, targets, guide) {
  const allowed = [...targets.filter(target => binding.scopes.includes(oauthScope(target.scope))), guide];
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
        const scopes = await grantableScopes(client, binding.userId, matches.filter(target => target !== guide).map(target => target.scope), teamId ?? binding.teamId);
        tools = matches.filter(target => target === guide || scopes.includes(target.scope)).map(describe);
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
      const target = allowed.find(item => item.name === input.name && item.callable_via === name);
      if (!target) return unavailable();
      const args = target.inputSchema.safeParse(input.arguments);
      if (!args.success) return unavailable();
      if (target === guide) {
        const identity = await client.auth.getUser(binding.accessToken);
        if (identity.error || identity.data.user?.id !== binding.userId) return unavailable();
      } else if (binding.teamId && args.data.teamId !== binding.teamId) return unavailable();
      return target.handler(args.data);
    });
  }

  registerInvocation('call_tool', 'Kör vald katalogoperation. Spara närvaro endast på uttrycklig begäran.');
  registerInvocation('stage_tool', 'Förhandsvisa en operation som search_tools visar för stage_tool. Inget sparas eller skickas.');
}
