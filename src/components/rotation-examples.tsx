"use client";

import { useState } from "react";
import type { PlaceCommand, PlaceData, PlaceOffer } from "@/lib/activity-places";
import type { PlaceActions } from "./activity-place-client";
import { RotationWorkspace } from "./rotation-workspace";
import { TeamMenu } from "./team-menu";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const home = { id: id(1), name: "F2016" };
const host = { id: id(2), name: "F2015" };
const group = { id: id(3), name: "Grupp Grön" };
const training = { id: id(4), name: "Träning" };
const match = { id: id(5), name: "Match" };

function activity(n: number, title: string, typeId = training.id): PlaceOffer["activity"] {
  return {
    id: id(n), title, typeId, startsAt: `2099-10-${n}T15:00:00Z`, endsAt: `2099-10-${n}T16:30:00Z`,
    responseDueAt: `2099-10-${n}T09:00:00Z`, invitationSendAt: null, location: "Idrottsplatsen · Plan 1",
  };
}

export function rotationExample(mode: string): PlaceData {
  const practice = { ...activity(12, "Teknikträning"), invitationSendAt: "2099-10-10T12:00:00Z" };
  const shared: PlaceOffer = {
    id: id(6), host, capacity: 3, available: 2, teams: [{ ...home, capacity: null, booked: 1 }],
    activity: practice, reservations: [{ personId: id(24), name: "Saga Exempel", response: "reserved", responseDueAt: practice.responseDueAt }],
    conflicts: [{ personId: id(21), startsAt: "2099-10-12T14:30:00Z", endsAt: "2099-10-12T15:30:00Z" }],
  };
  const quota: PlaceOffer = {
    id: id(7), host, capacity: null, available: 1, teams: [{ ...home, capacity: 1, booked: 0 }],
    activity: { ...activity(13, "Hemmamatch", match.id), responseDueAt: "2020-10-09T14:00:00Z" },
    reservations: [], conflicts: [], stopped: true,
  };
  const hosted: PlaceOffer = {
    id: id(9), host: home, capacity: 2, available: 0, teams: [{ ...host, capacity: null, booked: 2 }],
    activity: activity(15, "Spelträning"), conflicts: [],
    reservations: [
      { personId: id(25), name: "Alma Exempel", response: "accepted", responseDueAt: null },
      { personId: id(26), name: "Lova Exempel", response: "pending", responseDueAt: "2099-10-15T09:00:00Z" },
    ],
  };
  return {
    timeZone: "Europe/Stockholm", types: [training, match], policies: [],
    teams: [host, { id: id(8), name: "F2017" }], groups: [group],
    players: [
      { id: id(21), name: "Elsa Exempel", positions: ["goalkeeper"], groupIds: [group.id] },
      { id: id(22), name: "Tilda Exempel", positions: ["defender"], groupIds: [group.id] },
      { id: id(23), name: "Maja Exempel", positions: [], groupIds: [] },
      { id: id(24), name: "Saga Exempel", positions: [], groupIds: [group.id] },
    ],
    activities: mode === "empty" ? [] : [activity(14, "Passningsspel"), activity(17, "Bortamatch", match.id)],
    offers: mode === "empty" ? [] : mode === "withdraw" ? [shared, quota, hosted] : [shared, quota],
  };
}

function preview(data: PlaceData, command: PlaceCommand): PlaceData {
  if (command.op === "withdraw") {
    const offer = data.offers.find(item => item.id === command.offerId && item.host.id === home.id);
    if (!offer || offer.reservations.length !== command.personIds.length ||
      offer.reservations.some(item => !command.personIds.includes(item.personId))) {
      throw new Error("Gästplatserna har ändrats. Uppdatera platserna och försök igen.");
    }
    return { ...data, offers: data.offers.filter(item => item !== offer), activities: [...data.activities, offer.activity] };
  }
  if (command.op === "policy") {
    return { ...data, policies: [...data.policies.filter(policy => policy.typeId !== command.policy.typeId), command.policy] };
  }
  if (command.op === "offer") {
    const teams = command.teams.map(item => ({
      id: item.teamId, name: data.teams.find(team => team.id === item.teamId)?.name ?? "", capacity: item.capacity, booked: 0,
    }));
    const available = command.capacity ?? teams.reduce((sum, team) => sum + (team.capacity ?? 0), 0);
    const offers = data.activities.filter(item => command.activityIds.includes(item.id)).map(item => ({
      id: item.id, activity: item, host: home, teams, capacity: command.capacity, available, reservations: [], conflicts: [],
    }));
    return { ...data, offers: [...data.offers, ...offers],
      activities: data.activities.filter(item => !command.activityIds.includes(item.id)) };
  }
  const offers = data.offers.map(offer => {
    const assignment = command.assignments.find(item => item.offerId === offer.id);
    if (!assignment) return offer;
    const added = data.players.filter(player => assignment.personIds.includes(player.id)).map(player => ({
      name: player.name, personId: player.id, response: offer.activity.invitationSendAt ? "reserved" : "pending",
      responseDueAt: assignment.responseDueAt ?? offer.activity.responseDueAt,
    }));
    return { ...offer, available: offer.available - added.length, reservations: [...offer.reservations, ...added] };
  });
  return { ...data, offers };
}

const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
function exampleActions(data: PlaceData, mode: string, setData: (data: PlaceData) => void): PlaceActions {
  return {
    read: async () => data,
    async write(command) {
      if (mode === "error") throw new Error("Platsen är redan upptagen. Uppdatera platserna och välj igen.");
      if (mode === "slow") await pause(1800);
      const next = preview(data, command);
      setData(next);
      return next;
    },
    async feedback(_typeId, text) {
      if (mode === "error") throw new Error();
      const ambiguous = text.includes("mest");
      if (mode === "slow" || ambiguous) await pause(1600);
      return {
        interpretation: ambiguous ? "Tränat mest kan betyda två saker." : "Högre träningsnärvaro ger förtur.",
        warning: ambiguous ? "Flest pass och högst närvaroprocent kan ge olika urval." : "",
        suggestion: ambiguous ? "Prioritera den som deltagit i flest träningar med vårt lag." : "",
      };
    },
    async suggest(command) {
      if (mode === "slow") await pause(1800);
      if (command.instructions.includes("mest")) return {
        clarification: "Menar du flest träningspass eller högst närvaroprocent?", proposals: [],
      };
      return { proposals: command.requests.map(({ offerId, count }, index) => {
        const offer = data.offers.find(item => item.id === offerId);
        const candidates = data.players.filter(player => player.groupIds.includes(command.groupId)
          && !offer?.reservations.some(person => person.personId === player.id));
        const partial = mode === "partial";
        return {
          offerId, from: "2099-04-01", through: "2099-10-01", interpretation: "Rättvis fördelning för samma aktivitetstyp.",
          players: candidates.slice(index, index + (partial ? 1 : count)).map(player => ({
            personId: player.id, reason: "Inga tidigare deltaganden eller erbjudanden under perioden.",
          })),
          warnings: partial ? ["En plats är öppen. Ingen i undergruppen har anfallare som registrerad position."] : [],
        };
      }) };
    },
  };
}

export function RotationExamples() {
  const [mode, setMode] = useState("leader");
  const [data, setData] = useState(() => rotationExample(mode));
  return <section id="rotation-example">
    <h2>Platser mellan lag</h2>
    <details>
      <summary>Platser mellan lag i lagmenyn</summary>
      <div className="header-menu-navigation" onClick={event => event.preventDefault()}>
        <TeamMenu organizationSlug="exempel" teamSlug="f2016" teamName={home.name}
          canManageRoster leaderView navigationOnly activeItem="rotation" />
      </div>
    </details>
    <label>Exempel på aktivitetsplatser
      <select value={mode} onChange={event => {
        setMode(event.target.value);
        setData(rotationExample(event.target.value));
      }}>
        <option value="leader">Ledare</option>
        <option value="withdraw">Ta bort erbjudande med bokade gäster</option>
        <option value="partial">Delvis bemannat förslag</option>
        <option value="empty">Inga erbjudanden</option>
        <option value="slow">Långsam sparning</option>
        <option value="error">Sparfel och utebliven AI-återkoppling</option>
      </select>
    </label>
    <RotationWorkspace key={mode} teamId={home.id} initial={data} activityId={mode === "withdraw" ? id(15) : undefined}
      exampleActions={exampleActions(data, mode, setData)} />
  </section>;
}
