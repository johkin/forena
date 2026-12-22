import { hasCurrentSystemAdminRole } from './club-permissions.mjs';
import { clubScopes, scope, listScope, overviewScope, signalScope, summaryScope, inviteesScope } from '../../../tools/mcp-issuer/scopes.mjs';
import { memberCanRead, canManageInvitations } from './membership.mjs';

export const activityPermissions = {
  'user.read': 'team.view',
  'activity.types': 'activity.manage',
  'user.write': 'activity.manage',
  'activities.read': 'team.view',
  'activities.manage': 'activity.manage',
  'attendance.read': 'attendance.manage',
  'attendance.write': 'attendance.manage',
};

const invitationScopes = [signalScope, summaryScope, inviteesScope, 'places.read', 'places.manage', 'user.write'];

// Query with the user's RLS session. Different teams may qualify for different scopes.
export async function grantableScopes(client, userId, requested, teamId) {
  const remaining = new Set(requested);
  const adminScopes = requested.filter(item => clubScopes.includes(item));
  const allowed = new Set();
  if (adminScopes.length) {
    const isAdmin = await hasCurrentSystemAdminRole(client, userId);
    for (const item of adminScopes) {
      remaining.delete(item);
      if (isAdmin) allowed.add(item);
    }
  }
  let after;
  while (remaining.size) {
    let query = client.from('teams').select('id').order('id').limit(25);
    if (teamId) query = query.eq('id', teamId);
    if (after) query = query.gt('id', after);
    const { data } = await query.throwOnError();
    for (const { id } of data) {
      if (teamId && id !== teamId) continue;
      const view = await client.rpc('has_team_permission', {
        target_team_id: id, target_permission: 'team.view',
      }).throwOnError();
      if (view.data !== true) continue;
      for (const permission of new Set([...remaining].map(item => activityPermissions[item]).filter(Boolean))) {
        if (permission === 'team.view' || (await client.rpc('has_team_permission', {
          target_team_id: id, target_permission: permission,
        }).throwOnError()).data === true) {
          for (const item of remaining) if (activityPermissions[item] === permission) remaining.delete(item);
        }
      }
      remaining.delete(listScope);
      remaining.delete(overviewScope);
      if (remaining.has(scope) && await memberCanRead(client, userId, id)) remaining.delete(scope);
      if ((remaining.has('places.suggest') || invitationScopes.some(item => remaining.has(item))) &&
          await canManageInvitations(client, id)) {
        for (const item of invitationScopes) remaining.delete(item);
        // A suggestion combines RSVP and attendance. Both must be available on this same team.
        if (remaining.has('places.suggest') && (await client.rpc('has_team_permission', {
          target_team_id: id, target_permission: 'attendance.manage',
        }).throwOnError()).data === true) remaining.delete('places.suggest');
      }
      if (!remaining.size) break;
    }
    if (data.length < 25) break;
    after = data.at(-1).id;
  }
  return requested.filter(item => clubScopes.includes(item) ? allowed.has(item) : !remaining.has(item));
}
