export const scope = 'teams.read';
export const listScope = 'teams.list';
export const overviewScope = 'teams.overview';
export const signalScope = 'signals.read';
export const summaryScope = 'rsvp.summary';
export const inviteesScope = 'rsvp.invitees';
export const statusScope = 'clubs.setup.status';
export const previewScope = 'clubs.setup.preview';
export const clubScopes = [statusScope, previewScope];
export const activityScopes = ['activities.read', 'activities.manage', 'attendance.read', 'attendance.write'];
export const supportedScopes = [scope, listScope, overviewScope, signalScope, summaryScope, inviteesScope, ...clubScopes, ...activityScopes];

export function parseScopes(value) {
  if (typeof value !== 'string') return [];
  const values = value.split(' ');
  if (!values.every(item => supportedScopes.includes(item)) || new Set(values).size !== values.length) return [];
  return supportedScopes.filter(item => values.includes(item));
}
