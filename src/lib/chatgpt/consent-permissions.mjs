import { scope, listScope, overviewScope, signalScope } from '../../../tools/mcp-issuer/scopes.mjs';
import { memberCanRead } from './membership.mjs';
import { canReadSignals } from './capability-signals.mjs';

// Query with the user's RLS session. Different teams may qualify for different scopes.
export async function grantableScopes(client, userId, requested) {
  const remaining = new Set(requested);
  let after;
  while (remaining.size) {
    let query = client.from('teams').select('id').order('id').limit(25);
    if (after) query = query.gt('id', after);
    const { data } = await query.throwOnError();
    for (const { id } of data) {
      const view = await client.rpc('has_team_permission', {
        target_team_id: id, target_permission: 'team.view',
      }).throwOnError();
      if (view.data !== true) continue;
      remaining.delete(listScope);
      remaining.delete(overviewScope);
      if (remaining.has(scope) && await memberCanRead(client, userId, id)) remaining.delete(scope);
      if (remaining.has(signalScope) && await canReadSignals(client, id)) remaining.delete(signalScope);
      if (!remaining.size) break;
    }
    if (data.length < 25) break;
    after = data.at(-1).id;
  }
  return requested.filter(item => !remaining.has(item));
}
