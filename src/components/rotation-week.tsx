"use client";

import { useId, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { activityDateKey } from "@/lib/activity-range";
import { getFormatter } from "@/lib/date-time";
import { PersonalSessionError } from "@/lib/personal-queries";
import { rotationActivityTime, rotationCalendarSchema, rotationConflicts, type RotationActivity } from "@/lib/rotation-calendar";
import { shiftCalendarDate, weekDates } from "./activity-date-picker";
import { usePersonalAccount } from "./personal-query-provider";

const responseLabels = { pending: "Ej svarat", accepted: "Ja", declined: "Nej" };
const weekSchema = z.object({ accountId: z.string(), activities: rotationCalendarSchema });

type WeekProps = {
  monday: string;
  timeZone: string;
  onChange: (monday: string) => void;
  currentMonday: string;
  result:
    | { state: "loading" }
    | { state: "error"; retry: () => void }
    | { state: "success"; activities: RotationActivity[] };
};

function WeekActivities({ activities, timeZone }: { activities: RotationActivity[]; timeZone: string }) {
  if (!activities.length) return <p className="overview-empty">Inga aktiviteter den här veckan.</p>;
  const conflicts = rotationConflicts(activities);
  return <div className="capability-signal-list">
    {activities.map(item => {
      const collisions = conflicts.filter(pair => pair.first === item || pair.second === item);
      return <article className="capability-signal" key={item.id} data-severity={collisions.length ? "warning" : undefined}>
        <small>{rotationActivityTime(item, timeZone)} · {item.teamName}</small>
        <details className="overview-details" open={collisions.length > 0}>
          <summary className="card-heading">
            <strong>{collisions.length > 0 && "Tidskrock · "}{item.status === "cancelled" ? "Inställd · " : ""}{item.title}</strong>
            <span>{item.players.length} {item.players.length === 1 ? "kallad" : "kallade"} i laget</span>
          </summary>
          <p>{item.location || "Plats saknas"}</p>
          {item.players.length > 0 && <ul>
            {item.players.map(player => <li key={player.personId}>
              {player.name} · {responseLabels[player.response]}
              {collisions.filter(pair => pair.personId === player.personId).map(pair => {
                const other = pair.first === item ? pair.second : pair.first;
                return <strong key={other.id}> · Tidskrock med {other.title} ({other.teamName}, {rotationActivityTime(other, timeZone)})</strong>;
              })}
            </li>)}
          </ul>}
        </details>
      </article>;
    })}
  </div>;
}

export function RotationWeek({ monday, timeZone, onChange, currentMonday, result }: WeekProps) {
  const titleId = useId();
  const dates = getFormatter("UTC", { day: "numeric", month: "short", year: "numeric" });
  return <section className="card team-calendar calendar-page" aria-labelledby={titleId} aria-busy={result.state === "loading"}>
    <div className="calendar-heading">
      <div>
        <p className="eyebrow">Lagets vecka</p>
        <h2 id={titleId}>{dates.formatRange(new Date(monday), new Date(shiftCalendarDate(monday, 6)))}</h2>
      </div>
      <div>
        <button className="secondary" type="button" onClick={() => onChange(currentMonday)}>I dag</button>
        <button className="secondary" type="button" onClick={() => onChange(shiftCalendarDate(monday, -7))} aria-label="Föregående vecka">←</button>
        <button className="secondary" type="button" onClick={() => onChange(shiftCalendarDate(monday, 7))} aria-label="Nästa vecka">→</button>
      </div>
    </div>
    <p className="overview-empty">Här visas även andra klubblags träningar och matcher som lagets spelare är kallade till.</p>
    {result.state === "loading" && <p role="status">Hämtar veckan…</p>}
    {result.state === "error" && <div role="alert">
      <p>Veckans aktiviteter kunde inte hämtas.</p>
      <button className="secondary" type="button" onClick={result.retry}>Försök igen</button>
    </div>}
    {result.state === "success" && <WeekActivities activities={result.activities} timeZone={timeZone} />}
  </section>;
}

type CalendarProps = { teamId: string; timeZone: string; referenceTime: string };

function LiveWeek({ teamId, timeZone, referenceTime }: CalendarProps) {
  const accountId = usePersonalAccount();
  const currentMonday = weekDates(activityDateKey(referenceTime, timeZone))[0];
  const [monday, setMonday] = useState(currentMonday);
  const query = useQuery({
    queryKey: ["personal", accountId, "rotation-calendar", teamId, monday],
    enabled: Boolean(accountId),
    gcTime: 0,
    queryFn: async ({ signal }) => {
      const url = new URLSearchParams({ teamId, monday });
      const response = await fetch(`/api/rotation-calendar?${url}`, { signal, cache: "no-store" });
      if (response.status === 401 || response.status === 403) throw new PersonalSessionError();
      if (!response.ok) throw new Error("Veckan kunde inte hämtas.");
      const result = weekSchema.parse(await response.json());
      if (result.accountId !== accountId) throw new PersonalSessionError();
      return result.activities;
    },
  });
  const result: WeekProps["result"] = query.isError || accountId === null
    ? { state: "error", retry: () => void query.refetch() }
    : query.isPending ? { state: "loading" } : { state: "success", activities: query.data };
  return <RotationWeek monday={monday} onChange={setMonday} timeZone={timeZone} currentMonday={currentMonday} result={result} />;
}

export function CalendarViews({ month, week, initialWeek = false }: { month: ReactNode; week: ReactNode; initialWeek?: boolean }) {
  const [weekly, setWeekly] = useState(initialWeek);
  return <div className="rotation-stack">
    <div className="segmented-control" role="group" aria-label="Kalendervy">
      <button type="button" aria-pressed={!weekly} onClick={() => setWeekly(false)}>Månad</button>
      <button type="button" aria-pressed={weekly} onClick={() => setWeekly(true)}>Vecka</button>
    </div>
    {weekly ? week : month}
  </div>;
}

export function LeaderCalendar({ month, ...props }: CalendarProps & { month: ReactNode }) {
  return <CalendarViews month={month} week={<LiveWeek {...props} />} />;
}
