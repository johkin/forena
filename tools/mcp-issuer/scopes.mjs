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

// These are operation identifiers inside the resource. Only the mapped values
// cross the OAuth boundary of the integrated server.
const operationGrants = new Map([
  [scope, 'user.read'], [listScope, 'user.read'], [overviewScope, 'user.read'],
  [signalScope, 'user.read'], ['activities.read', 'user.read'],
  ['activity.types', 'user.read'], ['activities.manage', 'user.write'],
  ['places.read', 'user.read'], ['places.suggest', 'user.read'], ['places.manage', 'user.write'],
]);
export const userScopes = ['user.read', 'user.write', summaryScope, inviteesScope,
  ...clubScopes, 'attendance.read', 'attendance.write'];
export const reviewedActivityScopes = ['user.write', 'attendance.read', 'attendance.write'];

export function oauthScope(operation) {
  return operationGrants.get(operation) ?? operation;
}

export function parseScopes(value, supported = supportedScopes) {
  if (typeof value !== 'string') return [];
  const values = value.split(' ');
  if (!values.every(item => supported.includes(item)) || new Set(values).size !== values.length) return [];
  return supported.filter(item => values.includes(item));
}
