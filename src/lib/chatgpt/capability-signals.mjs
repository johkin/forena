import { registerCatalogTarget } from './operation-catalog.mjs';
import { permitsTeam } from './grant-scopes.mjs';
import { z } from 'zod';
import { signalScope } from '../../../tools/mcp-issuer/scopes.mjs';

import { canManageInvitations } from './membership.mjs';

const signal = z.object({
  activityId: z.guid(), targetTeamSize: z.number().int(), acceptedPlayers: z.number().int(),
  severity: z.enum(['info', 'warning']),
});

async function readCurrentSignals(client, teamId) {
  const { data: team } = await client.from('teams')
    .select('sections!inner(disciplines!inner(key))').eq('id', teamId).maybeSingle().throwOnError();
  if (!team) return [];
  const discipline = team.sections.disciplines.key;
  // Match the current-task view even while an input change awaits its worker.
  // Recheck the section discipline in the signal query before applying the limit.
  const { data } = await client.from('capability_signals').select([
    'activityId:activity_id', 'targetTeamSize:facts->targetTeamSize', 'acceptedPlayers:facts->acceptedPlayers',
    'severity', 'activities!inner(teams!inner(sections!inner(disciplines!inner())))',
  ].join(','))
    .eq('team_id', teamId).eq('discipline_key', discipline).eq('activities.teams.sections.disciplines.key', discipline)
    .eq('capability_id', 'targetTeamSize').eq('type', 'team_size_shortage').eq('status', 'active')
    .eq('activities.status', 'published').gt('activities.starts_at', 'now').neq('activities.source_kind', 'imported')
    .order('detected_at', { ascending: false }).order('id').limit(25).throwOnError();
  return z.array(signal).parse(data);
}

export function registerCapabilitySignals(server, client, binding, missingPermission) {
  return registerCatalogTarget(server, 'get_capability_signals', signalScope, {
    description: 'Visa högst 25 aktiva truppsignaler i det godkända laget' + (binding.teamId ? ' ' + binding.teamId : '') + '.',
    inputSchema: z.strictObject({ teamId: z.guid() }),
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, async ({ teamId }) => {
    const challenge = missingPermission(signalScope);
    if (challenge) return challenge;
    try {
      const { data, error } = await client.auth.getUser(binding.accessToken);
      if (!permitsTeam(binding, teamId) || error || data.user?.id !== binding.userId || !await canManageInvitations(client, teamId)) {
        return { isError: true, content: [{ type: 'text', text: 'Åtkomst saknas.' }] };
      }
      const signals = await readCurrentSignals(client, teamId);
      const output = { teamId, signals };
      return { structuredContent: output, content: [{ type: 'text', text: JSON.stringify(output) }] };
    } catch {
      return { isError: true, content: [{ type: 'text', text: 'Truppsignalerna kunde inte hämtas.' }] };
    }
  });
}
