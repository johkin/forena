"use client";

import { useState } from "react";
import { footballPositions } from "@/disciplines/football/definition";
import type { PlaceData, PlaceOffer, SelectionResult } from "@/lib/activity-places";
import { activityDateKey } from "@/lib/activity-range";
import { localActivityTime } from "@/lib/activity-time-rules";
import { getFormatter } from "@/lib/date-time";
import { isoDateSchema } from "@/lib/iso-date";
import { rotationActivityTime } from "@/lib/rotation-calendar";
import { useActivityClock } from "@/lib/use-activity-clock";
import type { PlaceActions, SavePlaces } from "./activity-place-client";
import { dateTime, OfferCard } from "./activity-place-offers";
import { policyLabels } from "./activity-place-policy";
import { ActivityTimeStepper } from "./activity-time-stepper";
import { IsoDateInput } from "./iso-date-input";
import { PersonSelectionList } from "./person-selection-list";

type Props = {
  offers: PlaceOffer[]; data: PlaceData; rosterHref?: string; save: SavePlaces;
  suggest: PlaceActions["suggest"]; onBusy: (message: string) => void;
};

type Deadline = { date: string; time: string; confirmed: boolean };
type Choice = { personIds: string[]; count: string; deadline?: Deadline };
type Selection = SelectionResult["proposals"][number];

function eligiblePlayers(players: PlaceData["players"], offer: PlaceOffer) {
  const unavailable = new Set([...offer.reservations.map(item => item.personId), ...offer.unavailableIds ?? []]);
  return players.filter(person => !unavailable.has(person.id));
}

export function ChoosePlayers({ offers, data, rosterHref, save, suggest, onBusy }: Props) {
  const [choices, setChoices] = useState<Record<string, Choice>>({});
  const [groupId, setGroupId] = useState("");
  const [instructions, setInstructions] = useState("");
  const [result, setResult] = useState<SelectionResult>();
  const [error, setError] = useState("");
  const players = data.players.filter(player => !groupId || player.groupIds.includes(groupId));
  const selected = offers.filter(offer => offer.id in choices && offer.available > 0);
  const assignments = selected.map(offer => {
    const { personIds, deadline } = choices[offer.id];
    const valid = eligiblePlayers(players, offer);
    return {
      offerId: offer.id,
      personIds: personIds.filter(id => valid.some(player => player.id === id)),
      responseDueAt: deadline?.confirmed ? replacementTime(deadline, data.timeZone) : undefined,
    };
  });
  const total = assignments.reduce((sum, item) => sum + item.personIds.length, 0);
  const tooMany = selected.some((offer, index) => assignments[index].personIds.length > offer.available);

  function toggle(offer: PlaceOffer) {
    const next = { ...choices };
    if (offer.id in choices) delete next[offer.id];
    else next[offer.id] = { personIds: [], count: String(offer.available) };
    setChoices(next);
    setResult(undefined);
    setError("");
  }

  function changeGroup(id: string) {
    setGroupId(id);
    setResult(undefined);
    setError("");
    if (!id) return;
    const allowed = data.players.filter(player => player.groupIds.includes(id));
    setChoices(Object.fromEntries(selected.map(offer => {
      const choice = choices[offer.id];
      const personIds = choice.personIds.filter(personId => allowed.some(player => player.id === personId));
      return [offer.id, { ...choice, personIds }];
    })));
  }

  async function getSuggestion() {
    onBusy("AI:n tar fram ett förslag…");
    setError("");
    try {
      const requests = selected.map(offer => ({ offerId: offer.id, count: Number(choices[offer.id].count) }));
      const suggestion = await suggest({ op: "suggest", groupId, instructions, requests });
      const next = { ...choices };
      for (const offer of selected) {
        const proposal = suggestion.proposals.find(item => item.offerId === offer.id);
        const available = eligiblePlayers(players, offer);
        const personIds = proposal?.players.map(player => player.personId)
          .filter(id => available.some(player => player.id === id)) ?? [];
        next[offer.id] = { ...choices[offer.id], personIds };
      }
      setChoices(next);
      setResult(suggestion);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Förslaget kunde inte hämtas. Välj spelare manuellt eller försök igen.");
    } finally {
      onBusy("");
    }
  }

  async function confirm(now: number) {
    const filled = assignments.filter(item => item.personIds.length);
    if (!filled.length || tooMany) return;
    for (const offer of selected) {
      const assignment = filled.find(item => item.offerId === offer.id);
      if (!assignment) continue;
      const due = assignment.responseDueAt ?? offer.activity.responseDueAt;
      if (!due || Date.parse(due) <= now || Date.parse(due) > Date.parse(offer.activity.startsAt)) {
        setError("Välj och bekräfta en giltig sista svarstid för ersättaren.");
        return;
      }
    }
    setError("");
    if (await save({ op: "confirm", groupId: groupId || undefined, assignments: filled },
      "Platserna är reserverade. Spelarna och deras vårdnadshavare ser aktiviteterna i kalendern.")) {
      setChoices({});
      setResult(undefined);
      setInstructions("");
    }
  }

  if (!offers.length) return <p className="overview-empty">Inga inkommande erbjudanden just nu.</p>;
  const canSuggest = !!players.length && selected.every(offer => {
    const count = Number(choices[offer.id].count);
    return Number.isInteger(count) && count > 0 && count <= offer.available;
  });

  return <div className="rotation-stack">
    <p>Markera ett eller flera tillfällen för att välja spelare eller kalla ersättare.</p>
    <div className="rotation-grid">
      {offers.map(offer => <OfferCard key={offer.id} offer={offer} zone={data.timeZone}
        selected={selected.includes(offer)} onToggle={() => toggle(offer)} />)}
    </div>

    {selected.length > 0 && <form className="form-section" onSubmit={event => {
      event.preventDefault();
      void confirm(Date.now());
    }}>
      <h3>Välj spelare</h3>
      <label>Undergrupp
        <select value={groupId} onChange={event => changeGroup(event.target.value)}>
          <option value="">Hela truppen · manuellt urval</option>
          {data.groups.map(group => <option key={group.id} value={group.id}>{group.name}</option>)}
        </select>
      </label>
      {groupId ? <>
        <label>Tillfälliga instruktioner till AI:n (valfritt)
          <textarea rows={3} maxLength={2000} value={instructions} placeholder="Exempelvis ”Välj en målvakt och en back”"
            onChange={event => { setInstructions(event.target.value); setResult(undefined); }} />
        </label>
        <p className="rotation-note">Instruktionerna gäller bara den här uttagningen och går före lagets policy.
          Ett nytt förslag ersätter dina markeringar för valda tillfällen.</p>
        <div className="rotation-grid">
          {selected.map(offer => <label key={offer.id}>
            Antal förslag · {offer.activity.title} · {dateTime(offer.activity.startsAt, data.timeZone)}
            <input type="number" min={1} max={offer.available} value={choices[offer.id].count} onChange={event => {
              setChoices({ ...choices, [offer.id]: { ...choices[offer.id], count: event.target.value } });
              setResult(undefined);
            }} />
          </label>)}
        </div>
        <div><button className="secondary" type="button" disabled={!canSuggest} onClick={getSuggestion}>
          Föreslå spelare med AI
        </button></div>
        {result?.clarification && <p className="rotation-warning" role="status">{result.clarification}</p>}
      </> : <p className="rotation-note">Välj en undergrupp för att få AI-förslag.
        {!data.groups.length && rosterHref && <> <a href={rosterHref}>Skapa undergrupp i Truppen</a></>}</p>}

      {selected.map((offer, index) => <SelectionCard key={offer.id} offer={offer}
        data={data} players={eligiblePlayers(players, offer)} choice={choices[offer.id]}
        selectedIds={assignments[index].personIds} groupId={groupId}
        proposal={result?.proposals.find(item => item.offerId === offer.id)}
        onChange={choice => { setChoices({ ...choices, [offer.id]: choice }); setError(""); }} />)}
      {error && <p className="rotation-warning" role="alert">{error}</p>}
      <p className="rotation-info">Platser reserveras först när du bekräftar valet. Då syns aktiviteterna i familjens kalender.
        Platser utan vald spelare förblir lediga.</p>
      <div className="rotation-row">
        <strong>{total} {total === 1 ? "vald plats" : "valda platser"}</strong>
        <button className="primary" type="submit" disabled={!total || tooMany}>Bekräfta och reservera</button>
      </div>
    </form>}
  </div>;
}

function replacementTime(deadline: Deadline, zone: string) {
  if (!isoDateSchema.safeParse(deadline.date).success) return;
  try {
    return localActivityTime(deadline.date, deadline.time, zone).toISOString();
  } catch {
    // A local time may fall in a daylight saving gap.
    return;
  }
}

type SelectionProps = {
  offer: PlaceOffer; data: PlaceData; choice: Choice; onChange: (choice: Choice) => void;
  selectedIds: string[]; players: PlaceData["players"]; groupId: string; proposal?: Selection;
};

function SelectionCard({ offer, data, choice, onChange, selectedIds, players, groupId, proposal }: SelectionProps) {
  const { activity, host, conflicts, available } = offer;
  const { invitationSendAt, responseDueAt, startsAt } = activity;
  const zone = data.timeZone;
  const now = useActivityClock(startsAt, responseDueAt ?? startsAt, invitationSendAt ?? undefined);
  const sendingLater = invitationSendAt && Date.parse(invitationSendAt) > now;
  const expired = responseDueAt && Date.parse(responseDueAt) <= now;
  const selected = new Set(selectedIds);
  const policy = data.policies.find(item => item.typeId === activity.typeId);
  const people = players.map(player => ({
    ...player, role: "player",
    detail: player.positions.map(key => footballPositions.find(position => position.id === key)?.name ?? key).join(", "),
  }));
  const names = new Map(players.map(player => [player.id, player.name]));

  return <section className="rotation-stack form-section">
    <div className="rotation-copy">
      <h3>{activity.title} · {host.name}</h3>
      <p>{rotationActivityTime(activity, zone)}</p>
      <p>{sendingLater ? `Kallelsen skickas ${dateTime(invitationSendAt, zone)}.` : "Kallelsen skickas direkt när du bekräftar."}</p>
      {groupId && <p className="rotation-note">Lagets policy · {policyLabels[policy?.mode ?? "fair"]}
        {policy?.mode === "custom" && ` · ${policy.text}`}</p>}
    </div>
    {proposal && <div className="rotation-copy rotation-info" role="status">
      <strong>AI-förslag · {proposal.from} – {proposal.through}</strong>
      <p>{proposal.interpretation}</p>
      {proposal.players.map(player => names.has(player.personId) &&
        <p key={player.personId}><strong>{names.get(player.personId)}</strong> · {player.reason}</p>)}
      {proposal.warnings.map((warning, index) => <p key={index} className="rotation-warning">{warning}</p>)}
    </div>}
    <PersonSelectionList people={people} groups={[{ role: "player", label: "Spelare" }]} selected={selected}
      emptyMessage="Inga valbara spelare. Prova att byta undergrupp."
      onToggle={id => {
        const personIds = selected.has(id) ? selectedIds.filter(item => item !== id) : [...selectedIds, id];
        onChange({ ...choice, personIds });
      }} />
    <p className={selected.size > available ? "rotation-warning" : "rotation-note"} role="status">
      {selected.size} valda av {available} lediga. {selected.size > available && "Välj färre spelare."}
    </p>
    {conflicts.filter(conflict => selected.has(conflict.personId)).map((conflict, index) =>
      <p key={index} className="rotation-warning" role="alert">
        Tidskrock för {names.get(conflict.personId)} · {rotationActivityTime(conflict, zone)}.
        Spelaren har redan tackat ja eller har en reserverad plats då. Du kan ändå bekräfta valet.
      </p>)}
    {!!selected.size && expired && <ReplacementDeadline choice={choice} onChange={onChange}
      offer={offer} now={now} zone={zone} />}
  </section>;
}

type DeadlineProps = Pick<SelectionProps, "offer" | "choice" | "onChange"> & { now: number; zone: string };
function ReplacementDeadline({ offer, choice, onChange, zone, now }: DeadlineProps) {
  const { startsAt } = offer.activity;
  const startDate = activityDateKey(startsAt, zone);
  const deadline = choice.deadline ?? {
    date: startDate,
    time: getFormatter(zone, { hour: "2-digit", minute: "2-digit" }).format(new Date(startsAt)),
    confirmed: false,
  };
  const time = replacementTime(deadline, zone);
  const valid = time && Date.parse(time) > now && Date.parse(time) <= Date.parse(startsAt);
  function change(value: Partial<Deadline>) {
    onChange({ ...choice, deadline: { ...deadline, confirmed: false, ...value } });
  }
  return <div className="rotation-stack rotation-warning">
    <strong>Ordinarie svarstid har gått ut</strong>
    <p>Välj en ny sista svarstid för ersättare. Den gäller bara de nya kallelserna. Tider visas i {zone}.</p>
    <div className="rotation-grid">
      <label>Svarsdatum
        <IsoDateInput required value={deadline.date} min={activityDateKey(new Date(now).toISOString(), zone)} max={startDate}
          onChange={event => change({ date: event.target.value })} />
      </label>
      <ActivityTimeStepper name={`replacement-${offer.id}`} label="Klockslag" value={deadline.time}
        onChange={value => change({ time: value })} />
    </div>
    {!valid && <p role="alert">Ange en framtida tid senast vid aktivitetens start.</p>}
    <label className="rotation-check">
      <input type="checkbox" required checked={deadline.confirmed} disabled={!valid}
        onChange={event => change({ confirmed: event.target.checked })} />
      Bekräfta ersättarens svarstid
    </label>
  </div>;
}
