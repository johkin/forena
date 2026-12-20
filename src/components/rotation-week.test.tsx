import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { rotationConflicts, rotationSignals, type RotationActivity } from "@/lib/rotation-calendar";
import { RotationWeek } from "./rotation-week";

const timeZone = "Europe/Stockholm";
const now = new Date("2031-02-01T10:00:00Z");
const base: RotationActivity = {
  id: "a", teamName: "F2016", title: "Teknikträning", location: "Privat plats", status: "published",
  startsAt: "2031-02-05T14:00:00Z", endsAt: "2031-02-05T15:00:00Z",
  players: [{ personId: "private-id", name: "Elsa", response: "accepted" }],
};
const other: RotationActivity = {
  ...base, id: "b", teamName: "F2015", title: "Match", startsAt: "2031-02-05T15:59:00+01:00", endsAt: "2031-02-05T16:30:00Z",
  players: [...base.players, { personId: "other-id", name: "Tilda", response: "declined" }],
};

describe("rotation calendar conflicts", () => {
  it("marks both activities with the player's name and keeps declined answers", () => {
    const html = renderToStaticMarkup(<RotationWeek timeZone={timeZone} monday="2031-02-03" currentMonday="2031-02-03"
      onChange={() => {}} result={{ state: "success", activities: [base, other] }} />);
    expect(html.match(/data-severity="warning"/g)).toHaveLength(2);
    expect(html.match(/Elsa · Ja/g)).toHaveLength(2);
    expect(html).toContain("Tidskrock med Match (F2015");
    expect(html).toContain("Tidskrock med Teknikträning (F2016");
    expect(html).toContain("Tilda · Nej");
    expect(html).toContain("Privat plats");
  });

  it("limits the structured alert to the pair and affected player", () => {
    const signals = rotationSignals([other, base], timeZone, now);
    expect(signals).toMatchObject([{
      type: "accepted_time_conflict", actions: [],
      facts: { player: "Elsa", activities: [{ title: "Teknikträning", team: "F2016" }, { title: "Match", team: "F2015" }] },
    }]);
    expect(JSON.stringify(signals)).not.toMatch(/Tilda|private-id|Privat plats/);
    expect(rotationSignals([other, base], timeZone, new Date(base.endsAt))).toEqual([]);
  });

  it("excludes adjacent times, travel, unaccepted offers, other people and cancellations", () => {
    const examples: RotationActivity[] = [
      { ...other, startsAt: base.endsAt },
      { ...other, startsAt: "2031-02-05T15:01:00Z" },
      { ...other, players: [{ ...base.players[0], response: "pending" }] },
      { ...other, players: [{ ...base.players[0], response: "declined" }] },
      { ...other, players: [{ ...base.players[0], personId: "namesake" }] },
      { ...other, status: "cancelled" },
    ];
    for (const example of examples) expect(rotationConflicts([base, example])).toEqual([]);
  });
});
