"use client";

import { useState } from "react";
import type { PlaceData, PlaceOffer } from "@/lib/activity-places";
import { getFormatter } from "@/lib/date-time";
import { rotationActivityTime } from "@/lib/rotation-calendar";
import type { SavePlaces } from "./activity-place-client";

export function dateTime(value: string, timeZone: string) {
  return getFormatter(timeZone, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
    .format(new Date(value));
}

function ActivityInfo({ activity, zone }: { activity: PlaceOffer["activity"]; zone: string }) {
  return <span className="rotation-copy">
    <strong>{activity.title}</strong>
    <span>{rotationActivityTime(activity, zone)}{activity.location && ` · ${activity.location}`}</span>
    <small>{activity.responseDueAt ? `Svara senast ${dateTime(activity.responseDueAt, zone)}` : "Sista svarstid saknas"}</small>
  </span>;
}

const responses: Record<string, string> = {
  reserved: "Plats reserverad", pending: "Väntar på svar", accepted: "Ja", maybe: "Kanske",
};

type OfferProps = { offer: PlaceOffer; zone: string; selected?: boolean; onToggle?: () => void };
export function OfferCard({ offer, zone, selected, onToggle }: OfferProps) {
  const { activity, host, teams, capacity, available, reservations } = offer;
  const status = available === 0 ? "Fullt" : available === 1 ? "1 ledig plats" : `${available} lediga platser`;
  return <section className="rotation-session" data-selected={selected}>
    <div className="rotation-row">
      <strong>{host.name} · {capacity === null ? "Platser per lag" : "Gemensam pott"}</strong>
      <span className="rotation-status" data-full={!available}>{status}</span>
    </div>
    {onToggle && available > 0 ? <label className="rotation-check">
      <input type="checkbox" checked={selected} onChange={onToggle} />
      <ActivityInfo activity={activity} zone={zone} />
    </label> : <ActivityInfo activity={activity} zone={zone} />}
    {!onToggle && <p className="rotation-note">{teams.map(team =>
      `${team.name} (${team.booked}${team.capacity === null ? "" : ` av ${team.capacity}`})`).join(" · ")}</p>}
    {offer.stopped && <p className="rotation-warning">En plats har frigjorts. Kallelsen skickades aldrig eftersom svarstiden gick ut.</p>}
    {reservations.length > 0 && <ul className="rotation-note">
      {reservations.map(person => <li key={person.personId}>
        {person.name} · {responses[person.response] ?? person.response}
        {person.response !== "accepted" && person.responseDueAt && ` · Svara senast ${dateTime(person.responseDueAt, zone)}`}
      </li>)}
    </ul>}
  </section>;
}

type OfferFormProps = { data: PlaceData; hosted: PlaceOffer[]; activityId?: string; save: SavePlaces };
export function OfferPlaces({ data, hosted, activityId, save }: OfferFormProps) {
  const [checked, setChecked] = useState(activityId ? [activityId] : []);
  const [quotas, setQuotas] = useState<Record<string, string>>({});
  const [shared, setShared] = useState(true);
  const [total, setTotal] = useState("1");
  const activities = data.activities.filter(activity => !hosted.some(offer => offer.activity.id === activity.id));
  const activityIds = activities.filter(activity => checked.includes(activity.id)).map(activity => activity.id);
  const teams = data.teams.filter(team => team.id in quotas).map(({ id }) =>
    ({ teamId: id, capacity: shared ? null : Number(quotas[id]) }));
  const places = shared ? Number(total) : teams.reduce((sum, team) => sum + (team.capacity ?? 0), 0);
  const canOffer = data.teams.length > 0 && activities.length > 0;
  const highlighted = activityId && hosted.find(offer => offer.activity.id === activityId);

  return <div className="rotation-stack">
    {highlighted && <>
      <h3>Redan erbjudna platser</h3>
      <OfferCard offer={highlighted} zone={data.timeZone} />
    </>}
    {canOffer ? <form className="form-section" onSubmit={async event => {
      event.preventDefault();
      if (await save({ op: "offer", activityIds, capacity: shared ? Number(total) : null, teams },
        "De inbjudna lagens ledare kan nu välja spelare.")) {
        setChecked([]);
        setQuotas({});
      }
    }}>
      <h3>Välj ett eller flera tillfällen</h3>
      <div className="rotation-grid">
        {activities.map(activity => <label key={activity.id} className="rotation-session rotation-check"
          data-selected={checked.includes(activity.id)}>
          <input type="checkbox" checked={checked.includes(activity.id)} onChange={event => {
            setChecked(event.target.checked ? [...checked, activity.id] : checked.filter(id => id !== activity.id));
          }} />
          <ActivityInfo activity={activity} zone={data.timeZone} />
        </label>)}
      </div>

      <h3>Fördela platser vid varje tillfälle</h3>
      <div className="rotation-grid">
        <label className="rotation-check">
          <input type="radio" name="allocation" checked={shared} onChange={() => setShared(true)} />Gemensam pott
        </label>
        <label className="rotation-check">
          <input type="radio" name="allocation" checked={!shared} onChange={() => setShared(false)} />Platser per lag
        </label>
      </div>
      <p className="rotation-note">{shared
        ? "Alla inbjudna lag delar på platserna. Vid återbud blir platsen direkt ledig för alla lag."
        : "Varje lag får ett eget antal platser. Vid återbud får samma lag välja en ersättare."}</p>
      {shared && <label>Gemensamma platser per tillfälle
        <input type="number" min={1} required value={total} onChange={event => setTotal(event.target.value)} />
      </label>}

      <h3>Lag att bjuda in</h3>
      <div className="rotation-grid">
        {data.teams.map(team => <div key={team.id} className="rotation-session" data-selected={team.id in quotas}>
          <label className="rotation-check">
            <input type="checkbox" checked={team.id in quotas} onChange={event => {
              const next = { ...quotas };
              if (event.target.checked) next[team.id] = "1";
              else delete next[team.id];
              setQuotas(next);
            }} />{team.name}
          </label>
          {!shared && team.id in quotas && <label>Platser för {team.name}
            <input type="number" min={1} required value={quotas[team.id]}
              onChange={event => setQuotas({ ...quotas, [team.id]: event.target.value })} />
          </label>}
        </div>)}
      </div>

      <p className="rotation-note">Gästspelare och deras familjer får inga arbetsuppgifter genom erbjudandet.</p>
      <div className="rotation-row">
        <strong>{activityIds.length} {activityIds.length === 1 ? "tillfälle" : "tillfällen"} · {teams.length} lag · {places} {places === 1 ? "plats" : "platser"} per tillfälle</strong>
        <button type="submit" className="primary" disabled={!activityIds.length || !teams.length || !places}>
          Skicka erbjudande
        </button>
      </div>
    </form> : <p className="overview-empty">{data.teams.length
      ? "Det finns inga fler kommande aktiviteter att erbjuda platser på."
      : "Det finns inga andra lag att bjuda in."}</p>}
    {hosted.some(offer => offer !== highlighted) && <>
      <h3>Skickade erbjudanden</h3>
      <div className="rotation-grid">
        {hosted.filter(offer => offer !== highlighted).map(offer =>
          <OfferCard key={offer.id} offer={offer} zone={data.timeZone} />)}
      </div>
    </>}
  </div>;
}
