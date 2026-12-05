import { z } from 'zod';
import { signalScope } from '../../../tools/mcp-issuer/scopes.mjs';

export async function canReadSignals(client, teamId) {
  const { data, error } = await client.rpc('has_team_permission', {
    target_team_id: teamId, target_permission: 'invitation.manage',
  });
  return !error && data === true;
}

const signal = z.object({
  activityId: z.guid(), targetTeamSize: z.number().int(), acceptedPlayers: z.number().int(),
  severity: z.enum(['info', 'warning']),
});

export function registerCapabilitySignals(server, client, binding, missingPermission) {
  server.registerTool('get_capability_signals', {
    description: 'Visa högst 25 aktiva truppsignaler i det godkända laget' + (binding.teamId ? ' ' + binding.teamId : '') + '.',
    inputSchema: z.strictObject({ teamId: z.guid() }),
    annotations: { readOnlyHint: true, openWorldHint: false },
    _meta: { securitySchemes: [{ type: 'oauth2', scopes: [signalScope] }] },
  }, async ({ teamId }) => {
    const challenge = missingPermission(signalScope);
    if (challenge) return challenge;
    try {
      const { data, error } = await client.auth.getUser(binding.accessToken);
      if (teamId !== binding.teamId || error || data.user?.id !== binding.userId || !await canReadSignals(client, teamId)) {
        return { isError: true, content: [{ type: 'text', text: 'Åtkomst saknas.' }] };
      }
      const rows = await client.from('capability_signals')
        .select('activityId:activity_id,targetTeamSize:facts->targetTeamSize,acceptedPlayers:facts->acceptedPlayers,severity')
        .eq('team_id', teamId).eq('capability_id', 'targetTeamSize').eq('type', 'team_size_shortage')
        .eq('status', 'active').order('detected_at', { ascending: false }).order('id').limit(25).throwOnError();
      const signals = z.array(signal).parse(rows.data);
      const output = { teamId, signals };
      return { structuredContent: output, content: [{ type: 'text', text: JSON.stringify(output) }] };
    } catch {
      return { isError: true, content: [{ type: 'text', text: 'Truppsignalerna kunde inte hämtas.' }] };
    }
  });
}
