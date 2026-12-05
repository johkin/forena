export const scope = 'teams.read';
export const listScope = 'teams.list';
export const overviewScope = 'teams.overview';
export const signalScope = 'signals.read';
export const summaryScope = 'rsvp.summary';
export const inviteesScope = 'rsvp.invitees';
export const supportedScopes = [scope, listScope, overviewScope, signalScope, summaryScope, inviteesScope];

export function parseScopes(value) {
  if (typeof value !== 'string') return [];
  const values = value.split(' ');
  if (!values.every(item => supportedScopes.includes(item)) || new Set(values).size !== values.length) return [];
  return supportedScopes.filter(item => values.includes(item));
}
