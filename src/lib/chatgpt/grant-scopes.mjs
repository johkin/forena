import { z } from 'zod';
import { summaryScope, inviteesScope, parseScopes, scope, signalScope } from '../../../tools/mcp-issuer/scopes.mjs';

// Before the canonical resource was stored, only member-name grants belonged
// to /api/mcp. The original format also omitted the scope field.
export function grantedScopes(record, resource, tokenScope) {
  if (!record) return [];
  const legacy = record.resource === undefined;
  const approved = parseScopes(legacy && record.scope === undefined ? scope : record.scope);
  if (legacy ? approved.join(' ') !== scope : record.resource !== resource) return [];
  const teamBound = [scope, signalScope, summaryScope, inviteesScope].some(item => approved.includes(item));
  if (teamBound ? !z.guid().safeParse(record.teamId).success : record.teamId !== null) return [];
  const issued = parseScopes(tokenScope);
  return issued.join(' ') === approved.join(' ') ? issued : [];
}
