import type { Snapshot } from "./contract";

export function assess(snapshot: Snapshot) {
  const values = new Map(
    snapshot.scores.map((s) => [s.personId + s.metricId, s.value]),
  );
  return snapshot.players.map((player) => {
    const scores = snapshot.metrics.map((metric) =>
      values.get(player.id + metric.id),
    );
    function mean(kind: "ability" | "development") {
      const relevant = scores.filter(
        (_, i) => snapshot.metrics[i].kind === kind,
      );
      if (!relevant.length) return null;
      let total = 0;
      for (const value of relevant) {
        if (value === undefined) return null;
        total += value;
      }
      return total / relevant.length;
    }
    return {
      ...player,
      scores,
      ability: mean("ability"),
      development: mean("development"),
    };
  });
}

type Player = ReturnType<typeof assess>[number] & { ability: number };
export function average(group: Player[]) {
  return (
    group.reduce((total, player) => total + player.ability, 0) / group.length
  );
}

// Start from alternating rounds, then swap pairs only when the sum of
// squared deviations from the overall mean decreases. Sizes stay fixed.
function balance(groups: Player[][], target: number) {
  const limit = groups.flat().length;
  for (let pass = 0; pass < limit; pass++) {
    let bestGain = 1e-10;
    let swap: (() => void) | undefined;
    const means = groups.map(average);
    groups.forEach((left, i) =>
      groups.forEach((right, j) => {
        if (j <= i) return;
        const a = means[i] - target,
          b = means[j] - target;
        left.forEach((p, x) =>
          right.forEach((q, y) => {
            const change = q.ability - p.ability;
            const gain =
              a * a +
              b * b -
              (a + change / left.length) ** 2 -
              (b - change / right.length) ** 2;
            if (gain > bestGain) {
              bestGain = gain;
              swap = () => {
                left[x] = q;
                right[y] = p;
              };
            }
          }),
        );
      }),
    );
    if (!swap) break;
    swap();
  }
}

export function propose(
  players: ReturnType<typeof assess>,
  count: number,
  balanced: boolean,
) {
  const rated = players
    .filter((p): p is Player => p.ability !== null)
    .sort((a, b) => b.ability - a.ability || a.id.localeCompare(b.id));
  const groups: Player[][] = [];
  if (Number.isInteger(count) && count >= 2 && count <= rated.length) {
    for (let i = 0; i < count; i++) groups.push([]);
    if (balanced) {
      rated.forEach((p, i) => {
        const reverse = Math.floor(i / count) % 2;
        groups[reverse ? count - 1 - (i % count) : i % count].push(p);
      });
      balance(groups, average(rated));
    } else {
      let start = 0;
      groups.forEach((group, i) => {
        const size =
          Math.floor(rated.length / count) + Number(i < rated.length % count);
        group.push(...rated.slice(start, start + size));
        start += size;
      });
    }
  }
  return {
    groups,
    rated: rated.length,
    missing: players.filter((p) => p.ability === null),
  };
}
