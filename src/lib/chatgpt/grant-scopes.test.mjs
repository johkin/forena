import { expect, it } from "vitest";
import { grantedScopes } from "./grant-scopes.mjs";

const resource = "https://example.invalid/api/mcp";
const teamId = "20000000-0000-0000-0000-000000000001";

it.each(['user.read', 'user.write', 'user.read user.write'])('requires a fresh matching binding for %s', scope => {
  const binding = { scope, activityPermissions: scope.split(' '), resource, teamId: null, consentVersion: 3 };
  expect(grantedScopes(binding, resource, scope)).toEqual(scope.split(' '));
  for (const change of [{ scope: 'teams.read' }, { scope: 'activities.manage' }, { scope: undefined },
    { consentVersion: 2 }, { teamId }, { resource: undefined }]) {
    expect(grantedScopes({ ...binding, ...change }, resource, scope)).toEqual([]);
  }
  expect(grantedScopes(binding, resource, 'teams.list')).toEqual([]);
});
