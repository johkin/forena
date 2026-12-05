export async function memberCanRead(client, userId, teamId) {
  const today = new Date().toISOString().slice(0, 10);
  const people = await client.from('people').select('id').eq('user_id', userId);
  if (people.error || !people.data.length) return false;
  const membership = await client.from('memberships').select('id').eq('team_id', teamId)
    .in('person_id', people.data.map(person => person.id)).in('role', ['leader', 'participant'])
    .lte('starts_on', today).or(`ends_on.is.null,ends_on.gte.${today}`).limit(1);
  if (membership.error || !membership.data.length) return false;
  const permission = await client.rpc('has_team_permission', { target_team_id: teamId, target_permission: 'team.view' });
  return !permission.error && permission.data === true;
}

export async function canManageInvitations(client, teamId) {
  const view = await client.rpc('has_team_permission', { target_team_id: teamId, target_permission: 'team.view' });
  if (view.error || view.data !== true) return false;
  const { data, error } = await client.rpc('has_team_permission', {
    target_team_id: teamId, target_permission: 'invitation.manage',
  });
  return !error && data === true;
}
