import { z } from "zod";
import type { PlaceData, PlaceOffer, SelectionResult } from "@/lib/activity-places";
import { policyFeedback } from "@/lib/activity-places";
import { footballPositions } from "@/disciplines/football/definition";

const position = z.enum(footballPositions.map(item => item.id));
export const interpretation = policyFeedback.extend({
  priority: z.enum(["fair", "count", "ratio", "ambiguous", "rested", "position", "unsupported"]),
  positions: z.array(position),
});
export type Interpretation = z.infer<typeof interpretation>;
const count = z.int().nonnegative();
export const placeHistory = z.object({
  from: z.iso.date(), through: z.iso.date(),
  players: z.array(z.object({
    personId: z.guid(), attended: count, offers: count, declines: count, unknown: count,
    sessions: count, trained: count, unreported: count, played: count, uncertainGames: count,
  })),
});
export type PlaceHistory = z.infer<typeof placeHistory>;
type Priority = Interpretation["priority"];
type Candidate = PlaceHistory["players"][number] & {
  name: string; positions: string[]; projected: number;
};
type Request = {
  offer: PlaceOffer; count: number; history: PlaceHistory; policy?: Interpretation;
};

function positionName(id: string) {
  return footballPositions.find(item => item.id === id)?.name.toLocaleLowerCase("sv") ?? id;
}

function criteria(player: Candidate, priority: Priority, best: boolean) {
  const trained = player.trained + (best ? player.unreported : 0);
  switch (priority) {
    case "count": return [-trained];
    case "ratio": return [player.sessions ? -trained / player.sessions : 0];
    case "rested": return [Number(player.played + (best ? 0 : player.uncertainGames) > 0)];
    case "fair": return [
      player.attended + (best ? 0 : player.unknown) + player.projected,
      player.offers, player.declines,
    ];
    default: return [];
  }
}

// Compare the least and most favourable possible positions of each player.
// Only decide a seat if the player fits even when every rival ranks best.
function rank(pool: Candidate[], priorities: Priority[], seats: number) {
  const bounds = pool.map(player => ({
    player, best: priorities.flatMap(p => criteria(player, p, true)),
    worst: priorities.flatMap(p => criteria(player, p, false)),
  }));
  function ahead(a: number[], b: number[], left: Candidate, right: Candidate) {
    const index = a.findIndex((value, i) => value !== b[i]);
    return index < 0 ? left.personId < right.personId : a[index] < b[index];
  }
  const certain: Candidate[] = [];
  const possible: Candidate[] = [];
  for (const candidate of bounds) {
    const others = bounds.filter(item => item !== candidate);
    const better = others.filter(item => ahead(item.worst, candidate.best, item.player, candidate.player));
    const potential = others.filter(item => ahead(item.best, candidate.worst, item.player, candidate.player));
    if (potential.length < seats) certain.push(candidate.player);
    if (better.length < seats) possible.push(candidate.player);
  }
  return { certain, possible };
}

function evidence(player: Candidate, priorities: Priority[]) {
  const appearances = player.attended === 1 ? "1 deltagande" : player.attended + " deltaganden";
  const offers = player.offers === 1 ? "1 erbjudande" : player.offers + " erbjudanden";
  const parts = [player.name + " – " + appearances, offers, player.declines + " återbud"];
  if (player.projected) parts.push(player.projected + " tidigare förslag i detta urval");
  if (priorities.some(p => ["count", "ratio", "ambiguous"].includes(p))) {
    parts.push(player.sessions ? "träningar " + player.trained + "/" + player.sessions +
      " (" + Math.round(100 * player.trained / player.sessions) + " %)" : "inga egna träningar registrerade");
  }
  if (priorities.includes("rested")) parts.push(player.played + " spelade matcher i helgen");
  return parts.join(", ");
}

function compareReason(player: Candidate, other: Candidate, priorities: Priority[]) {
  for (const priority of priorities) {
    if (priority === "ambiguous") return "Flest pass och högst närvaroandel ger samma urval.";
    const values = criteria(player, priority, true);
    const comparison = criteria(other, priority, true);
    const index = values.findIndex((value, i) => value !== comparison[i]);
    if (index < 0) continue;
    if (priority === "fair") return [
      "Antal deltaganden och fördelningen i detta förslag avgjorde.",
      "Färre erbjudanden avgjorde.", "Färre återbud avgjorde.",
    ][index];
    if (priority === "rested") return "Helgens matchdeltagande avgjorde.";
    return priority === "count" ? "Antalet träningar avgjorde." : "Andelen träningspass avgjorde.";
  }
  return "Lika prioritet enligt urvalsreglerna.";
}

export function selectPlayers(
  roster: PlaceData["players"], groupId: string, requests: Request[], instruction?: Interpretation,
): SelectionResult {
  const result: SelectionResult = { proposals: [] };
  const proposed = new Map<string, number>();
  for (const { offer, history, count, policy } of requests) {
    const { from, through } = history;
    const rules = [instruction, policy].filter(rule => rule !== undefined);
    const priorities: Priority[] = [...rules.map(rule => rule.priority), "fair"];
    const summary = [
      instruction && "För denna uttagning gäller " + instruction.interpretation,
      policy && "Lagets policy är " + policy.interpretation,
      "Rättvis fördelning avgör vid lika prioritet.",
    ].filter(Boolean).join(" ");
    const proposal: SelectionResult["proposals"][number] = {
      offerId: offer.id, from, through, interpretation: summary, players: [], warnings: [],
    };
    result.proposals.push(proposal);
    const unsupported = rules.find(rule => rule.priority === "unsupported");
    if (unsupported) {
      result.clarification = unsupported.warning || "Förtydliga vilka registrerade uppgifter som ska styra urvalet.";
      proposal.warnings.push(result.clarification);
      continue;
    }
    const blocked = new Set([...(offer.unavailableIds ?? []), ...offer.reservations.map(item => item.personId)]);
    const pool: Candidate[] = [];
    for (const player of roster) {
      if (!player.groupIds.includes(groupId) || blocked.has(player.id)) continue;
      const stats = history.players.find(p => p.personId === player.id);
      if (!stats) continue;
      const projected = proposed.get(offer.activity.typeId + player.id) ?? 0;
      pool.push({ ...stats, name: player.name, positions: player.positions, projected });
      const unknown = stats.unknown + (priorities.includes("rested") ? stats.uncertainGames : 0)
        + (priorities.some(p => ["count", "ratio", "ambiguous"].includes(p)) ? stats.unreported : 0);
      if (unknown) proposal.warnings.push(player.name + " har okänd närvaro vid " +
        (unknown === 1 ? "1 tillfälle." : unknown + " tillfällen."));
    }

    const positions = instruction?.positions.length ? instruction.positions : policy?.positions ?? [];
    const slots = new Map<string, number>();
    for (const role of positions.slice(0, count)) slots.set(role, (slots.get(role) ?? 0) + 1);
    if (count > positions.length) slots.set("", count - positions.length);
    // Fill scarce positions before open slots. Never infer a missing position.
    const eligible = (role: string) => pool.filter(p => !role || p.positions.includes(role));
    const groups = [...slots].sort(([a], [b]) => !a ? 1 : !b ? -1 : eligible(a).length - eligible(b).length);
    for (const [role, seats] of groups) {
      const candidates = eligible(role).filter(player => !blocked.has(player.personId));
      if (candidates.length < seats) {
        const missing = seats - candidates.length;
        const reason = role ? "Ingen registrerad " + positionName(role) + " hittades i undergruppen."
          : "Det saknas fler valbara spelare i undergruppen.";
        proposal.warnings.push(missing + (missing === 1 ? " plats öppen. " : " platser öppna. ") + reason);
      }
      const variants: Priority[][] = priorities.includes("ambiguous")
        ? (["ratio", "count"] as const).map(method => priorities.map(p => p === "ambiguous" ? method : p))
        : [priorities];
      const rankings = variants.map(variant => rank(candidates, variant, seats));
      const certain = candidates.filter(p => rankings.every(r => r.certain.includes(p)));
      const possible = candidates.filter(p => rankings.some(r => r.possible.includes(p)));
      const alternatives = possible.filter(p => !certain.includes(p));
      if (alternatives.length) {
        proposal.warnings.push("Välj mellan " + alternatives.map(p => evidence(p, priorities)).join(" och ") + ".");
        if (rankings.length > 1 && candidates.some(p => rankings[0].certain.includes(p) !== rankings[1].certain.includes(p))) {
          result.clarification = "Menar du flest träningspass eller högst andel genomförda träningar?";
        }
      }
      for (const candidate of possible) blocked.add(candidate.personId);
      const rival = candidates.filter(p => !certain.includes(p)).sort((a, b) => {
        for (const priority of variants[0]) {
          const left = criteria(a, priority, true);
          const right = criteria(b, priority, true);
          const difference = left.findIndex((value, i) => value !== right[i]);
          if (difference >= 0) return left[difference] - right[difference];
        }
        return 0;
      })[0];
      for (const player of certain) {
        proposal.players.push({ personId: player.personId, reason: [
          from + "–" + through + ".", role && "Registrerad " + positionName(role) + ".",
          evidence(player, priorities) + ".", rival && evidence(rival, priorities) + ".",
          rival && compareReason(player, rival, priorities),
        ].filter(Boolean).join(" ") });
        proposed.set(offer.activity.typeId + player.personId, player.projected + 1);
      }
    }
  }
  return result;
}
