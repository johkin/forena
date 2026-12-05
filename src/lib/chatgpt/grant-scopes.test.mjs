import { describe, expect, it } from "vitest";
import { grantedScopes } from "./grant-scopes.mjs";

const resource = "https://example.invalid/api/mcp";
const teamId = "20000000-0000-0000-0000-000000000001";

describe("stored team grants", () => {
  it.each([{ teamId }, { teamId, scope: "teams.read" }])("preserves the original member consent", record => {
    expect(grantedScopes(record, resource, "teams.read")).toEqual(["teams.read"]);
    expect(grantedScopes(record, resource, "teams.list")).toEqual([]);
  });

  it("requires fresh consent on the canonical address for the list", () => {
    const record = { teamId: null, scope: "teams.list" };
    expect(grantedScopes(record, resource, "teams.list")).toEqual([]);
    expect(grantedScopes({ ...record, resource }, resource, "teams.list")).toEqual(["teams.list"]);
  });
});
