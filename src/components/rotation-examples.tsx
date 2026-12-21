"use client";

import { useState } from "react";
import type {
  RotationAssignment, RotationCommand, RotationData, RotationOffer, RotationOption, RotationTraining,
} from "@/lib/rotation";
import { shiftCalendarDate } from "./activity-date-picker";
import { TeamMenu } from "./team-menu";
import { RotationWorkspace } from "./rotation-workspace";

const home = { id: "home", name: "F2016" };
const host = { id: "host", name: "F2015" };
const elsa = { id: "elsa", name: "Elsa Exempel" };
const tilda = { id: "tilda", name: "Tilda Exempel" };
const players = [elsa, tilda, { id: "maja", name: "Maja Exempel" }];

function training(day: string): RotationTraining {
  return {
    id: day, title: "Teknikträning", startsAt: day + "T16:00:00Z", endsAt: day + "T17:00:00Z",
    location: "Idrottsplatsen · Plan 1", cancelled: false,
  };
}

function offer(weekStart: string): RotationOffer {
  return {
    id: weekStart, weekStart, home, host, started: false, capacity: 2, enabled: true, revision: 1,
    periodId: null, sessions: [training(weekStart), training(shiftCalendarDate(weekStart, 2))],
  };
}

function assigned(person: typeof elsa): RotationAssignment {
  return {
    id: person.id, person, missed: false, offerAgain: false,
    outcomes: [{ response: null, attendance: "unknown" }, { response: null, attendance: "unknown" }],
  };
}

export function rotationExample(mode: string): RotationData {
  const empty: RotationData = {
    timeZone: "Europe/Stockholm", canManage: false, teams: [], groups: [], sessions: [],
    players: [], offers: [], periods: [], family: [],
  };
  if (mode === "empty") return empty;
  const period = { id: "spring", name: "Vårträning" };
  const week = offer("2030-04-08");
  if (mode === "family" || mode === "incoming") {
    const other = offer("2030-04-15");
    const option: RotationOption = {
      ...other, assignmentId: "other", conflicts: [{
        sessionId: other.sessions[0].id, activity: { ...training(other.weekStart), id: "match", title: "Hemmamatch" },
      }],
    };
    return { ...empty, family: [{
      ...week, host, period, assignmentId: "own", person: elsa, options: [option],
      swaps: mode === "incoming" ? [{ id: "swap", incoming: true, other: option }] : [],
    }] };
  }
  return {
    ...empty, canManage: true, players, teams: [host], sessions: offer("2030-04-29").sessions,
    groups: [{ id: "group", name: "Rotationsgruppen" }], offers: [offer("2030-04-22")],
    periods: [
      { ...period, host, revision: 1, published: false, members: players,
        weeks: [{ ...week, assignments: [assigned(elsa)] }] },
      { id: "history", name: "Tidigare veckor", host, revision: 1, published: true, members: players,
        weeks: [{ ...offer("2030-03-25"), started: true, assignments: [
          { ...assigned(elsa), missed: true, outcomes: [
            { response: "accepted", attendance: "present" }, { response: "accepted", attendance: "absent" },
          ] },
          { ...assigned(tilda), outcomes: [
            { response: "declined", attendance: "unknown" }, { response: null, attendance: "unknown" },
          ] },
        ] }] },
    ],
  };
}

// The component gallery has no transport and never sends invitations.
function preview(previous: RotationData, command: RotationCommand) {
  const data = structuredClone(previous);
  const family = data.family[0];
  const period = data.periods.find(item => "periodId" in command && item.id === command.periodId);
  switch (command.op) {
    case "withdraw": data.family = []; break;
    case "propose": family.swaps.push({ id: "proposal", incoming: false, other: family.options[0] }); break;
    case "close": family.swaps = []; break;
    case "accept":
      data.family = [{ ...family, ...family.swaps[0].other, swaps: [], options: [] }];
      break;
    case "flag":
      for (const plan of data.periods) {
        for (const week of plan.weeks) {
          const item = week.assignments.find(item => item.id === command.assignmentId && item.missed);
          if (item) item.offerAgain = command.offerAgain;
        }
      }
      break;
    case "assign": {
      const week = period?.weeks.find(item => item.id === command.weekId);
      if (week) week.assignments = players.filter(person => command.personIds.includes(person.id)).map(assigned);
      break;
    }
    case "publish":
      if (period) period.published = true;
      break;
    case "member":
      if (period) period.members = players.filter(person => command.personId === person.id
        ? command.active : period.members.some(member => member.id === person.id));
      break;
    case "create":
      data.periods.unshift({
        id: "new", name: command.name, members: players, published: false, host, revision: 1,
        weeks: data.offers.filter(item => command.weekIds.includes(item.id)).map(item => ({ ...item, assignments: [] })),
      });
      data.offers = data.offers.filter(item => !command.weekIds.includes(item.id));
      break;
    case "offer":
      data.offers.push({ ...offer(command.firstId), home: host, host: home, capacity: command.capacity, enabled: command.enabled });
      break;
    case "updateOffer":
      data.offers = data.offers.map(item => item.id === command.weekId ?
        { ...item, revision: item.revision + 1, capacity: command.capacity, enabled: command.enabled } : item);
      break;
  }
  return data;
}

export function RotationExamples() {
  const [mode, setMode] = useState("leader");
  const [data, setData] = useState(() => rotationExample(mode));
  return <section id="rotation-example">
    <h2>Rotationsträning</h2>
    <details>
      <summary>Rotationsträning i lagmenyn</summary>
      <div className="header-menu-navigation" onClick={event => event.preventDefault()}>
        <TeamMenu organizationSlug="exempel" teamSlug="f2016" teamName={home.name}
          canEvaluate={data.canManage} canManageRoster={data.canManage} leaderView={data.canManage} navigationOnly activeItem="rotation" />
      </div>
    </details>
    <label>Exempel på rotationsschema
      <select value={mode} onChange={event => {
        setMode(event.target.value);
        setData(rotationExample(event.target.value));
      }}>
        <option value="leader">Ledare</option>
        <option value="family">Familj</option>
        <option value="incoming">Bytesförslag</option>
        <option value="empty">Inga veckor</option>
        <option value="slow">Långsam sparning</option>
        <option value="error">Sparfel</option>
      </select>
    </label>
    <RotationWorkspace key={mode} teamId={home.id} initial={data} submitAction={async command => {
      if (mode === "error") throw new Error("Schemat har ändrats. Läs in det igen.");
      if (mode === "slow") await new Promise(resolve => setTimeout(resolve, 2000));
      const next = preview(data, command);
      setData(next);
      return next;
    }} />
  </section>;
}
