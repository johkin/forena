import { z } from 'zod';
import { reviewedActivityScopes, parseScopes, userScopes } from '../../../tools/mcp-issuer/scopes.mjs';

export function grantedScopes(record, resource, tokenScope) {
  if (record?.consentVersion !== 3 || record.resource !== resource || record.teamId !== null) return [];
  const approved = parseScopes(record.scope, userScopes);
  if (approved.some(item => reviewedActivityScopes.includes(item) &&
      (!Array.isArray(record.activityPermissions) || !record.activityPermissions.includes(item)))) return [];
  const issued = parseScopes(tokenScope, userScopes);
  return issued.join(' ') === approved.join(' ') ? issued : [];
}

export function permitsTeam(binding, teamId) {
  return z.guid().safeParse(teamId).success && binding.consentVersion === 3 && binding.teamId === null;
}
