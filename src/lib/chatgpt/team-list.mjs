import { listScope, oauthScope } from '../../../tools/mcp-issuer/scopes.mjs';
import { z } from 'zod';
import { widgetHtml } from './team-list-widget';

export const widgetUri = 'ui://forena/mina-lag-v1.html';
const mimeType = 'text/html;profile=mcp-app';

export async function visibleTeams(client) {
  const teams = [];
  let after;
  while (true) {
    let query = client.from('teams').select('id,name,organizations(name),sections(name)').order('id').limit(25);
    if (after) query = query.gt('id', after);
    const { data } = await query.throwOnError();
    if (!data.length) break;
    const permitted = await Promise.all(data.map(async team => {
      const permission = await client.rpc('has_team_permission', {
        target_team_id: team.id, target_permission: 'team.view',
      }).throwOnError();
      return permission.data === true ? { id: team.id, name: team.name,
        club: team.organizations?.name ?? null, section: team.sections?.name ?? null } : null;
    }));
    teams.push(...permitted.filter(Boolean));
    after = data.at(-1).id;
  }
  return teams.sort((a, b) => a.name.localeCompare(b.name, 'sv'));
}

export function registerTeamList(server, client, binding, missingPermission) {
  const ui = { csp: { connectDomains: [], resourceDomains: [] } };
  server.registerResource('Mina lag', widgetUri, { mimeType, _meta: { ui } }, async () => ({
    contents: [{ uri: widgetUri, mimeType, text: widgetHtml, _meta: { ui } }],
  }));
  server.registerTool('list_my_teams', {
    description: 'Visa en översikt över de lag du har läsbehörighet till i Förena.',
    inputSchema: z.strictObject({}), annotations: { readOnlyHint: true, openWorldHint: false },
    _meta: { securitySchemes: [{ type: 'oauth2', scopes: [oauthScope(listScope)] }], ui: { resourceUri: widgetUri } },
  }, async () => {
    const challenge = missingPermission(listScope);
    if (challenge) return challenge;
    try {
      const { data, error } = await client.auth.getUser(binding.accessToken);
      if (error || data.user?.id !== binding.userId) throw new Error('Session unavailable');
      const teams = await visibleTeams(client);
      const text = teams.map(team => [team.name, team.club, team.section].filter(Boolean).join(' · ')).join('\n');
      return { structuredContent: { teams }, content: [{ type: 'text', text: text || 'Du har inga lag att visa just nu.' }] };
    } catch {
      return { isError: true, content: [{ type: 'text', text: 'Laglistan kunde inte hämtas.' }] };
    }
  });
}
