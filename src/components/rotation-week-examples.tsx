"use client";

import { useState } from "react";
import { RotationWarning } from "./capability-signal-list";
import { rotationSignals, type RotationActivity } from "@/lib/rotation-calendar";
import { CalendarViews, RotationWeek } from "./rotation-week";
import { TeamCalendar } from "./team-calendar";

const timeZone = "Europe/Stockholm";
const currentMonday = "2030-10-21";
const elsa = { personId: "e", name: "Elsa Exempel", response: "accepted" as const };
const training: RotationActivity = {
  id: "training", title: "Teknikträning", teamName: "F2016", location: "Plan 1", status: "published",
  startsAt: "2030-10-22T16:00:00Z", endsAt: "2030-10-22T17:30:00Z", players: [elsa],
};
const match: RotationActivity = {
  ...training, id: "match", title: "Hemmamatch mot Exempelstad", teamName: "F2015", location: "Stora planen",
  startsAt: "2030-10-22T17:00:00Z", endsAt: "2030-10-22T18:00:00Z",
  players: [elsa, { personId: "t", name: "Tilda Exempel", response: "declined" },
    { personId: "s", name: "Sam Exempel", response: "pending" }],
};

export function RotationWeekExamples() {
  const [monday, setMonday] = useState(currentMonday);
  const [mode, setMode] = useState("ready");
  const [selected, setSelected] = useState(false);
  const activities = mode === "empty" || monday !== currentMonday ? [] : [
    training, mode === "cancelled" ? { ...match, status: "cancelled" as const } : match,
  ];
  return <section>
    <h2>Lagkalender för ledare</h2>
    <label>Veckovyns tillstånd
      <select value={mode} onChange={event => { setMode(event.target.value); setMonday(currentMonday); }}>
        <option value="ready">Tidskrock</option>
        <option value="cancelled">Inställd match</option>
        <option value="empty">Tom vecka</option>
        <option value="loading">Laddar</option>
        <option value="error">Hämtfel</option>
      </select>
    </label>
    {mode === "ready" && rotationSignals(activities, timeZone, new Date(currentMonday)).map(signal =>
      <RotationWarning key={signal.title} signal={signal} />)}
    <CalendarViews initialWeek month={<>
      <TeamCalendar timeZone={timeZone} referenceTime={training.startsAt} onSelectActivity={() => setSelected(true)}
        activities={[{ ...training, organizationId: "club", teamId: "home" }]} />
      {selected && <p>{training.title} · {training.location}</p>}
    </>} week={<RotationWeek timeZone={timeZone} monday={monday} onChange={setMonday} currentMonday={currentMonday}
      result={mode === "loading" ? { state: "loading" } : mode === "error"
        ? { state: "error", retry: () => setMode("ready") } : { state: "success", activities }} />} />
  </section>;
}
