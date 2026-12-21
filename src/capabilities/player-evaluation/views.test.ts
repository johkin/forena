import { assert, expect, it } from "vitest";
import { readContributionSchema } from "@/extensions/contract";
import { assess, propose } from "./groups";
import { evaluationView } from "./views";

function fixture(n = 20) {
  const players = Array.from({ length: n }, (_, i) => ({
    id: crypto.randomUUID(),
    name: "Spelare " + i,
  }));
  const metrics = (
    [
      "ability",
      "ability",
      "ability",
      "development",
      "development",
      "development",
    ] as const
  ).map((kind, i) => ({
    id: crypto.randomUUID(),
    name: "Mätpunkt " + i,
    kind,
  }));
  return {
    enabled: true,
    canConfigure: false,
    defaultGroups: 3,
    threshold: 7,
    revision: crypto.randomUUID(),
    players,
    metrics,
    accepted: players.slice(0, 4).map((p) => p.id),
    scores: players.flatMap((p, i) =>
      metrics.map((m, j) => ({
        personId: p.id,
        metricId: m.id,
        value: [6, 7, 8, 7, 7, 7][j] - (j < 3 ? i % 7 : 0),
      })),
    ),
  };
}

it("partitions tied scores deterministically, independent of indicators", () => {
  const data = fixture();
  const players = assess(data);
  expect(players[0].ability).toBe(7);
  for (const balanced of [true, false]) {
    const { groups } = propose(players, 3, balanced);
    expect(groups.map((g) => g.length).sort()).toEqual([6, 7, 7]);
    expect(new Set(groups.flat().map((p) => p.id)).size).toBe(20);
    const ids = groups.flat().map((p) => p.id);
    expect(
      propose(
        players.map((p) => ({ ...p, development: null })).reverse(),
        3,
        balanced,
      )
        .groups.flat()
        .map((p) => p.id),
    ).toEqual(ids);
    if (!balanced)
      expect(groups.flat().map((p) => p.ability)).toEqual(
        players.flatMap((p) => p.ability ?? []).sort((a, b) => b - a),
      );
  }
});

it("uses complete means and the unrounded threshold, never moves candidates", () => {
  const data = fixture(4);
  data.defaultGroups = 2;
  data.scores[15].value = 6;
  const report = evaluationView(data, false, new URLSearchParams());
  const table = readContributionSchema
    .parse(report)
    .views.find((v) => v.type === "table");
  assert(table);
  expect(table.rows.map((r) => r.markers.length)).toEqual([0, 0, 0, 1]);
  data.scores.pop();
  expect(assess(data)[3].development).toBeNull();
  const balanced = evaluationView(
    data,
    true,
    new URLSearchParams("mode=balanced"),
  );
  assert(balanced);
  expect(JSON.stringify(balanced)).not.toContain("Kan prova");
  const groups = balanced.views.find((v) => v.type === "groupedList");
  assert(groups);
  expect(groups.groups[0].summary).toEqual(groups.groups[1].summary);
});

it("keeps missing values separate and rejects invalid counts and foreign people", () => {
  const data = fixture(8);
  data.scores.splice(36);
  expect(propose(assess(data), 3, false).groups.map((g) => g.length)).toEqual([
    2, 2, 2,
  ]);
  for (const groups of ["1", "2.5", "7"])
    expect(() =>
      evaluationView(data, false, new URLSearchParams({ groups })),
    ).toThrow();
  expect(() =>
    evaluationView(
      data,
      true,
      new URLSearchParams({ people: crypto.randomUUID() }),
    ),
  ).toThrow();
  const training = evaluationView(data, true, new URLSearchParams());
  assert(training);
  expect(training.views[0]).toMatchObject({ type: "groupedList" });
  expect(JSON.stringify(training.views)).not.toContain("Spelare 4");
  const empty = evaluationView(data, true, new URLSearchParams("people="));
  assert(empty);
  expect(empty.views.map((v) => v.type)).toEqual(["information"]);
  data.metrics = [];
  expect(
    evaluationView(data, false, new URLSearchParams())?.views.map(
      (v) => v.type,
    ),
  ).toEqual(["information", "list", "table"]);
  data.enabled = false;
  expect(evaluationView(data, false, new URLSearchParams())).toBeNull();
});
