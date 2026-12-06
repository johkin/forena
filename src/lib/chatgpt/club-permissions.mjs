export async function hasCurrentSystemAdminRole(client, userId) {
  try {
    const { data, error } = await client.rpc('has_platform_role', {
      allowed_roles: ['system_admin'], target_user_id: userId,
    });
    return !error && data === true;
  } catch {
    return false;
  }
}
