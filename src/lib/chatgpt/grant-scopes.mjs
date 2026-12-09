import { z } from 'zod';
import { activityScopes, clubScopes, parseScopes, scope, signalScope, summaryScope, inviteesScope } from '../../../tools/mcp-issuer/scopes.mjs';

// Before the canonical resource was stored, only member-name grants belonged
// to /api/mcp. The original format also omitted the scope field.
export function grantedScopes(record, resource, tokenScope) {
  if (!record) return [];
  const legacy = record.resource === undefined;
  const approved = parseScopes(legacy && record.scope === undefined ? scope : record.scope);
  if (legacy ? approved.join(' ') !== scope : record.resource !== resource) return [];
  if (record.consentVersion !== undefined) {
    if (record.consentVersion !== 2 || legacy || record.teamId !== null) return [];
  } else {
    if (approved.some(item => clubScopes.includes(item) || activityScopes.includes(item))) return [];
    const teamBound = [scope, signalScope, summaryScope, inviteesScope].some(item => approved.includes(item));
    if (teamBound ? !z.guid().safeParse(record.teamId).success : record.teamId !== null) return [];
  }
  if (approved.some(item => activityScopes.includes(item) && (!Array.isArray(record.activityPermissions) || !record.activityPermissions.includes(item)))) return [];
  const issued = parseScopes(tokenScope);
  return issued.join(' ') === approved.join(' ') ? issued : [];
}

export function permitsTeam(binding, teamId) {
  return z.guid().safeParse(teamId).success && (binding.consentVersion === 2 ? binding.teamId === null : binding.teamId === teamId);
}
