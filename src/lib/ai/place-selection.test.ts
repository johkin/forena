import { describe, expect, it } from "vitest";
import type { PlaceOffer } from "@/lib/activity-places";
import { selectPlayers, type Interpretation, type PlaceHistory } from "./place-selection";

const group = "grön";
const offer: PlaceOffer = {
  id: "träning", capacity: 3, available: 3, host: { id: "host", name: "F2015" },
  teams: [], conflicts: [], reservations: [],
  activity: {
    id: "träning", typeId: "träning", title: "Träning", location: "Plan 1",
    startsAt: "2026-10-18T16:00:00Z", endsAt: "2026-10-18T17:00:00Z",
    invitationSendAt: null, responseDueAt: "2026-10-17T10:00:00Z",
  },
};

type Stats = PlaceHistory["players"][number];
function player(personId: string, values: Partial<Stats> = {}, positions: string[] = [], member = true) {
  return {
    person: { id: personId, name: personId, positions, groupIds: member ? [group] : [] },
    stats: { personId, attended: 0, offers: 0, declines: 0, unknown: 0,
      trained: 0, sessions: 10, unreported: 0, played: 0, uncertainGames: 0, ...values },
  };
}

function rule(priority: Interpretation["priority"], positions: Interpretation["positions"] = []): Interpretation {
  return { priority, positions, interpretation: [priority, ...positions].join(" "), warning: "", suggestion: "" };
}

const period = { from: "2026-04-15", through: "2026-10-15" };
function choose(players: ReturnType<typeof player>[], options: {
  count?: number; policy?: Interpretation; instruction?: Interpretation;
} = {}) {
  const history = { ...period, players: players.map(item => item.stats) };
  const request = { offer, history, count: options.count ?? 1, policy: options.policy };
  const result = selectPlayers(players.map(item => item.person), group, [request], options.instruction);
  const proposal = result.proposals[0];
  return { ...proposal, clarification: result.clarification, ids: proposal.players.map(item => item.personId) };
}

describe("priority and evidence for guest places", () => {
  it("uses a temporary weekend instruction before policy and fairness", () => {
    const players = [player("Elsa", { played: 1, trained: 10 }), player("Tilda", { trained: 8 })];
    const rested = choose(players, { policy: rule("ratio"), instruction: rule("rested") });
    expect(rested.ids).toEqual(["Tilda"]);
    expect(rested.players[0].reason).toMatch(/matchdeltagande/i);
    expect(choose(players, { policy: rule("ratio") }).ids).toEqual(["Elsa"]);
  });

  it("uses the team's training attendance policy and falls back to actual guest participation on ties", () => {
    const elsa = player("Elsa", { attended: 1, offers: 3, trained: 8 });
    const tilda = player("Tilda", { attended: 2, offers: 3, trained: 9 });
    expect(choose([elsa, tilda]).ids).toEqual(["Elsa"]);
    expect(choose([elsa, tilda], { policy: rule("ratio") }).ids).toEqual(["Tilda"]);
    const tied = player("Elsa", { attended: 1, offers: 3, trained: 9 });
    expect(choose([tied, tilda], { policy: rule("ratio") }).ids).toEqual(["Elsa"]);
  });

  it("ranks fewer actual appearances above declines, then offers, then active declines", () => {
    const elsa = player("Elsa", { offers: 2, declines: 2 });
    const tilda = player("Tilda", { offers: 2, attended: 1 });
    expect(choose([elsa, tilda]).ids).toEqual(["Elsa"]);
    const alma = player("Alma", { attended: 1, offers: 2, declines: 1 });
    const saga = player("Saga", { attended: 1, offers: 2, declines: 0 });
    expect(choose([alma, saga]).ids).toEqual(["Saga"]);
  });

  it("explains the tie-breaking offer counts and comparison dates", () => {
    const tilda = player("Tilda", { attended: 1, offers: 2, declines: 1 });
    const alma = player("Alma", { attended: 1, offers: 3 });
    const result = choose([player("Saga", { attended: 3, offers: 3 }), tilda, alma]);
    expect(result).toMatchObject({ ...period, ids: ["Tilda"] });
    const reason = result.players[0].reason;
    expect(reason).toContain(period.from);
    expect(reason).toContain(period.through);
    expect(reason).toMatch(/Tilda.*1 deltagande.*2 erbjudanden/);
    expect(reason).toMatch(/Alma.*1 deltagande.*3 erbjudanden/);
    expect(reason).toMatch(/färre erbjudanden/i);
  });
});

describe("uncertainty and missing player information", () => {
  const alma = player("Alma");
  const elsa = player("Elsa", { attended: 1, unknown: 2, offers: 3 });

  it("holds only the seat that depends on missing attendance and names the alternatives", () => {
    const result = choose([alma, elsa, player("Tilda", { attended: 2, offers: 2 })], { count: 2 });
    expect(result.ids).toEqual(["Alma"]);
    expect(result.warnings).toContainEqual(expect.stringMatching(/Elsa.*okänd.*2/));
    expect(result.warnings).toContainEqual(expect.stringMatching(/Välj mellan.*Elsa.*Tilda/));
  });

  it("still reports missing attendance when it cannot change the choice", () => {
    const result = choose([alma, elsa, player("Tilda", { attended: 4, offers: 4 })], { count: 2 });
    expect(result.ids).toEqual(["Alma", "Elsa"]);
    expect(result.warnings).toContainEqual(expect.stringMatching(/Elsa.*okänd.*2/));
    expect(result.warnings.join(" ")).not.toContain("Välj mellan");
  });

  it("asks count or percentage only if that distinction changes the players", () => {
    const instruction = rule("ambiguous");
    const a = player("Elsa", { trained: 8, sessions: 10 });
    const unclear = choose([a, player("Tilda", { trained: 6, sessions: 6 })], { instruction });
    expect(unclear.ids).toEqual([]);
    expect(unclear.clarification).toMatch(/flest träningspass.*andel/i);
    const clear = choose([a, player("Tilda", { trained: 6, sessions: 10 })], { instruction });
    expect(clear.clarification).toBeUndefined();
    expect(clear.ids).toEqual(["Elsa"]);
    expect(clear.players[0].reason).toMatch(/flest pass.*andel/i);
  });

  it("never fills a missing position using someone outside the group or without registered positions", () => {
    const players = [player("Elsa", {}, ["defender"]), player("Tilda", {}, ["defender"]),
      player("Saga", {}, ["goalkeeper"], false), player("Alma")];
    const result = choose(players, { count: 3, instruction: rule("position", ["defender", "defender", "goalkeeper"]) });
    expect(result.ids).toEqual(["Elsa", "Tilda"]);
    expect(result.warnings.join(" ")).toContain("Ingen registrerad målvakt hittades i undergruppen");
    expect(offer.reservations).toEqual([]);
    expect(offer.available).toBe(3);
  });

  it("uses registered positions first, then attendance and fairness among the goalkeepers", () => {
    const playerA = player("Elsa", { trained: 10 }, ["defender"]);
    const playerB = player("Tilda", { trained: 9, attended: 2 }, ["goalkeeper"]);
    const playerC = player("Alma", { trained: 8, attended: 1 }, ["goalkeeper"]);
    const policy = rule("ratio");
    const instruction = rule("position", ["goalkeeper"]);
    const result = choose([playerA, playerB, playerC], { policy, instruction });
    expect(result.ids).toEqual(["Tilda"]);
    expect(result.players[0].reason).toMatch(/målvakt.*9\/10.*8\/10.*andel/i);
    const tied = player("Alma", { trained: 9, attended: 1 }, ["goalkeeper"]);
    expect(choose([playerA, playerB, tied], { policy, instruction }).ids).toEqual(["Alma"]);
  });
});

describe("several offers in one selection", () => {
  it("divides sixteen places evenly across eight players with no duplicate per event", () => {
    const players = Array.from({ length: 8 }, (_, i) => player(String(i)));
    const history = { ...period, players: players.map(item => item.stats) };
    const requests = players.map((_, i) => ({ offer: { ...offer, id: String(i) }, history, count: 2 }));
    const result = selectPlayers(players.map(item => item.person), group, requests);
    expect(result.proposals).toHaveLength(8);
    const ids = result.proposals.flatMap(proposal => {
      const pair = proposal.players.map(item => item.personId);
      expect(new Set(pair).size).toBe(2);
      return pair;
    });
    for (const { person } of players) expect(ids.filter(id => id === person.id)).toHaveLength(2);
    expect(history.players.every(item => !item.attended && !item.offers)).toBe(true);
  });

  it("excludes previous invitees and people already reserved when finding a replacement", () => {
    const players = [player("Alma"), player("Elsa"), player("Tilda")];
    const reserved = { personId: "Elsa", name: "Elsa", response: "reserved", responseDueAt: null };
    const history = { ...period, players: players.map(item => item.stats) };
    const result = selectPlayers(players.map(item => item.person), group, [{
      offer: { ...offer, unavailableIds: ["Alma"], reservations: [reserved] }, history, count: 2,
    }]);
    expect(result.proposals[0].players.map(item => item.personId)).toEqual(["Tilda"]);
  });
});
