import { registerCatalogTarget } from './operation-catalog.mjs';
import { z } from 'zod';
import { overviewScope } from '../../../tools/mcp-issuer/scopes.mjs';

const management = ['activity.manage', 'invitation.manage', 'roster.manage'];
const labels = { session: 'Träning', competition: 'Tävling/match', work: 'Arbetspass', meeting: 'Möte', education: 'Utbildning' };

export function registerTeamOverview(server, client, binding, missingPermission) {
  return registerCatalogTarget(server, 'get_team_overview', overviewScope, {
    description: 'Visa valt lags översikt, tre kommande aktiviteter och dina aktuella hanteringsrättigheter.',
    inputSchema: z.strictObject({ teamId: z.guid() }),
    annotations: { readOnlyHint: true, openWorldHint: false },
    _meta: { ui: { visibility: ['model', 'app'] } },
  }, async ({ teamId }) => {
    const challenge = missingPermission(overviewScope);
    if (challenge) return challenge;
    async function permitted(permission) {
      const { data } = await client.rpc('has_team_permission', {
        target_team_id: teamId, target_permission: permission,
      }).throwOnError();
      return data === true;
    }
    try {
      const identity = await client.auth.getUser(binding.accessToken);
      if (identity.error || identity.data.user?.id !== binding.userId || !await permitted('team.view')) {
        throw new Error('Team unavailable');
      }
      const [team, upcoming, rights] = await Promise.all([
        client.from('teams').select('name,organizations(name),sections(name)').eq('id', teamId).single().throwOnError(),
        client.from('activities').select('id,starts_at,activity_types(system_category)').eq('team_id', teamId)
          .neq('status', 'cancelled').gte('starts_at', new Date().toISOString()).order('starts_at').order('id').limit(3).throwOnError(),
        Promise.all(management.map(async permission => [permission, await permitted(permission)])),
      ]);
      const activities = upcoming.data.map(row => ({
        activityId: row.id, type: labels[row.activity_types?.system_category] ?? 'Aktivitet', startsAt: row.starts_at,
      }));
      const overview = { name: team.data.name, club: team.data.organizations?.name ?? null,
        section: team.data.sections?.name ?? null, activities, permissions: Object.fromEntries(rights) };
      const text = [[overview.name, overview.club, overview.section].filter(Boolean).join(' · '),
        ...activities.map(activity => activity.type + ' · ' + activity.startsAt),
        ...(activities.length ? [] : ['Inga kommande aktiviteter.']),
        ...rights.map(([permission, allowed]) => permission + ': ' + (allowed ? 'ja' : 'nej'))].join('\n');
      return { structuredContent: overview, content: [{ type: 'text', text }] };
    } catch {
      return { isError: true, content: [{ type: 'text', text: 'Lagöversikten är inte tillgänglig.' }] };
    }
  });
}
