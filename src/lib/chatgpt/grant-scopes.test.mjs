import { describe, expect, it } from "vitest";
import { permitsTeam, grantedScopes } from "./grant-scopes.mjs";

const resource = "https://example.invalid/api/mcp";
const teamId = "20000000-0000-0000-0000-000000000001";

describe("stored team grants", () => {
  it.each([{ teamId }, { teamId, scope: "teams.read" }])("preserves the original member consent", record => {
    expect(grantedScopes(record, resource, "teams.read")).toEqual(["teams.read"]);
    expect(grantedScopes(record, resource, "teams.list")).toEqual([]);
    expect(grantedScopes(record, resource, "signals.read")).toEqual([]);
  });

  it("requires a team-bound signal grant at the canonical resource", () => {
    const record = { teamId, scope: "signals.read", resource };
    expect(grantedScopes(record, resource, "signals.read")).toEqual(["signals.read"]);
    expect(grantedScopes({ ...record, teamId: null }, resource, "signals.read")).toEqual([]);
    expect(grantedScopes({ ...record, scope: "teams.read" }, resource, "signals.read")).toEqual([]);
  });

  it("requires fresh consent on the canonical address for the list", () => {
    const record = { teamId: null, scope: "teams.list" };
    expect(grantedScopes(record, resource, "teams.list")).toEqual([]);
    expect(grantedScopes({ ...record, resource }, resource, "teams.list")).toEqual(["teams.list"]);
  });
});

it("requires explicit new consent for dynamic teams, including on refresh", () => {
  const other = "20000000-0000-4000-8000-000000000002";
  const grant = { resource, scope: "teams.read signals.read", teamId: null, consentVersion: 2 };
  expect(grantedScopes(grant, resource, grant.scope)).toEqual(["teams.read", "signals.read"]);
  expect(permitsTeam(grant, teamId)).toBe(true);
  expect(permitsTeam(grant, other)).toBe(true);
  expect(permitsTeam(grant, undefined)).toBe(false);
  for (const invalid of [{ consentVersion: undefined }, { consentVersion: 3 }, { teamId }, { resource: undefined }]) {
    expect(grantedScopes({ ...grant, ...invalid }, resource, grant.scope)).toEqual([]);
  }
  const old = { resource, scope: grant.scope, teamId };
  expect(grantedScopes(old, resource, old.scope)).toEqual(["teams.read", "signals.read"]);
  expect(permitsTeam(old, other)).toBe(false);
});
