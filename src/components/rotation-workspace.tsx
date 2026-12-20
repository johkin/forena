"use client";

import { useState } from "react";
import { rotationActivityTime } from "@/lib/rotation-calendar";
import { getFormatter } from "@/lib/date-time";
import { activityDateKey } from "@/lib/activity-range";
import { notifyPersonalChange } from "@/lib/personal-changes";
import {
  rotationData, type RotationCommand, type RotationData, type RotationTraining,
  type RotationFamilyWeek, type RotationOption, type RotationOffer,
  type RotationAssignment, type RotationPeriod,
} from "@/lib/rotation";
import { shiftCalendarDate, weekDates } from "./activity-date-picker";
import { PersonSelectionList } from "./person-selection-list";

type Save = (command: RotationCommand, success: string) => Promise<boolean>;
type Props = {
  teamId: string;
  initial: RotationData;
  rosterHref?: string;
  submitAction?: (command: RotationCommand) => Promise<RotationData>;
};

async function write(teamId: string, command: RotationCommand): Promise<RotationData> {
  const response = await fetch(`/api/teams/${teamId}/rotation`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(command),
  });
  const result = await response.json();
  if (!response.ok || !result.data) {
    throw new Error(result.error || "Ändringen kunde inte bekräftas. Läs in schemat igen.");
  }
  const updated = rotationData.parse(result.data);
  notifyPersonalChange("activities");
  return updated;
}

function weekLabel(start: string) {
  const formatter = getFormatter("UTC", { day: "numeric", month: "short", year: "numeric" });
  return formatter.formatRange(new Date(start), new Date(shiftCalendarDate(start, 6)));
}

export function RotationWorkspace({ teamId, initial, rosterHref, submitAction }: Props) {
  const [data, setData] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ error: boolean; message: string }>();

  const save: Save = async (command, success) => {
    if (saving) return false;
    setSaving(true);
    setFeedback(undefined);
    try {
      const updated = await (submitAction ? submitAction(command) : write(teamId, command));
      setData(updated);
      setFeedback({ error: false, message: success });
      return true;
    } catch (reason) {
      setFeedback({
        error: true,
        message: reason instanceof Error ? reason.message : "Ändringen kunde inte bekräftas.",
      });
      return false;
    } finally {
      setSaving(false);
    }
  };

  return <div className="rotation-workspace">
    <fieldset disabled={saving} aria-label="Rotationsträning" aria-busy={saving}>
      <Family data={data} save={save} />
      {data.canManage && <>
        <Planner teamId={teamId} data={data} save={save} rosterHref={rosterHref} />
        <Host teamId={teamId} data={data} save={save} />
      </>}
    </fieldset>
    {saving && <p className="rotation-feedback" role="status">Sparar…</p>}
    {feedback && <div className="rotation-feedback rotation-row" role={feedback.error ? "alert" : "status"}>
      {feedback.message}
      <button className="secondary" type="button" onClick={() => setFeedback(undefined)}>Stäng</button>
    </div>}
  </div>;
}

type View = { data: RotationData; save: Save };
type ManagerView = View & { teamId: string };
type Week = RotationPeriod["weeks"][number];

function Sessions({ sessions, zone }: { sessions: RotationTraining[]; zone: string }) {
  return <div className="rotation-grid">
    {sessions.map(item => <div key={item.id} className="rotation-session">
      <strong>{rotationActivityTime(item, zone)}</strong>
      <span>{item.title}{item.cancelled && " · Inställd"}</span>
      <span className="rotation-note">{item.location || "Plats inte angiven"}</span>
    </div>)}
  </div>;
}

function ExchangePreview({ option, zone }: { option: RotationOption; zone: string }) {
  return <>
    <Sessions sessions={option.sessions} zone={zone} />
    {option.conflicts.map(({ sessionId, activity }) => {
      const session = option.sessions.find(item => item.id === sessionId);
      return <p className="rotation-warning" role="alert" key={sessionId + activity.id}>
        <strong>Tidskrock</strong> · {session?.title} {session && rotationActivityTime(session, zone)}
        {" överlappar "}{activity.title} {rotationActivityTime(activity, zone)}.
        Du kan ändå genomföra bytet.
      </p>;
    })}
    <p className="rotation-note">
      Bytet gäller båda träningarna. Efter bytet behöver du svara på de nya kallelserna.
    </p>
  </>;
}

function FamilyActions({ week, zone, save }: { week: RotationFamilyWeek; zone: string; save: Save }) {
  const [selectedId, setSelectedId] = useState("");
  const options = week.options.filter(option =>
    !week.swaps.some(swap => swap.other.assignmentId === option.assignmentId));
  const selected = options.find(option => option.assignmentId === selectedId);
  return <>
    {week.swaps.map(({ id, incoming, other }) => <div className="rotation-info rotation-stack" key={id}>
      <strong>{incoming ? "Förslag från en annan familj" : "Väntar på den andra familjens svar"}</strong>
      <p>Byt {weekLabel(week.weekStart)} mot {weekLabel(other.weekStart)}.</p>
      {incoming && <ExchangePreview option={other} zone={zone} />}
      <div className="rotation-controls">
        {incoming && <button className="primary" type="button" onClick={() =>
          save({ op: "accept", swapId: id }, "Bytet är genomfört. Kontrollera de nya kallelserna.")}>
          Acceptera veckobyte
        </button>}
        <button className="secondary" type="button" onClick={() =>
          save({ op: "close", swapId: id }, "Bytesförslaget är stängt.")}>
          {incoming ? "Tacka nej till bytet" : "Ta tillbaka förslaget"}
        </button>
      </div>
    </div>)}
    {options.length > 0 && <details className="overview-details">
      <summary>Föreslå veckobyte</summary>
      <div className="form-section">
        <label>Önskad vecka
          <select value={selected?.assignmentId ?? ""} onChange={event => setSelectedId(event.target.value)}>
            <option value="">Välj en annan familjs plats</option>
            {options.map((option, index) => <option value={option.assignmentId} key={option.assignmentId}>
              {weekLabel(option.weekStart)} · Alternativ {index + 1}
            </option>)}
          </select>
        </label>
        {selected && <>
          <ExchangePreview option={selected} zone={zone} />
          <p>Du godkänner bytet när du skickar förslaget. Schemat ändras när den andra familjen också godkänt.</p>
          <button className="primary" type="button" onClick={() =>
            save({ op: "propose", offeredId: week.assignmentId, requestedId: selected.assignmentId },
              "Förslaget är skickat. Din vecka ligger kvar tills den andra familjen godkänner.")}>
            Godkänn och skicka förslag
          </button>
        </>}
      </div>
    </details>}
    <details className="overview-details">
      <summary>Lämna återbud</summary>
      <div className="rotation-stack">
        <p>Du lämnar tillbaka {week.person.name}s plats på båda träningarna. Ledaren väljer eventuell ersättare.</p>
        <div><button className="danger" type="button" onClick={() =>
          save({ op: "withdraw", assignmentId: week.assignmentId }, "Återbudet är registrerat. Platsen är ledig.")}>
          Bekräfta återbud för hela veckan
        </button></div>
      </div>
    </details>
  </>;
}

function Family({ data, save }: View) {
  if (data.canManage && !data.family.length) return null;
  return <section className="card rotation-stack">
    <h2>Familjens rotationsveckor</h2>
    {!data.family.length && <p>Familjen har inga publicerade rotationsveckor.</p>}
    {data.family.map(week => <article key={week.assignmentId} className="rotation-week rotation-stack">
      <div>
        <p className="eyebrow">{week.period.name} · {week.host.name}</p>
        <h3>{week.person.name} · {weekLabel(week.weekStart)}</h3>
      </div>
      <Sessions sessions={week.sessions} zone={data.timeZone} />
      {!week.started && <>
        <p className="rotation-note">
          Svara på kallelserna som vanligt. För att lämna tillbaka veckans plats behöver du också lämna återbud här.
        </p>
        <FamilyActions week={week} zone={data.timeZone} save={save} />
      </>}
    </article>)}
  </section>;
}

function OfferFields({ offer }: { offer?: RotationOffer }) {
  return <>
    <label>Antal platser under veckan
      <input type="number" inputMode="numeric" name="capacity" min={1} max={2147483647}
        defaultValue={offer?.capacity ?? 1} required />
    </label>
    <label className="rotation-check">
      <input type="checkbox" name="enabled" defaultChecked={offer?.enabled ?? false} />
      Ta med tilldelade spelare i lagets schemalagda kallelser
    </label>
  </>;
}

function EditOffer({ offer, save, zone }: { offer: RotationOffer; save: Save; zone: string }) {
  return <details className="overview-details">
    <summary>{weekLabel(offer.weekStart)} · {offer.home.name} · {places(offer.capacity)}</summary>
    <Sessions sessions={offer.sessions} zone={zone} />
    {!offer.started && <form className="form-section" onSubmit={event => {
      event.preventDefault();
      const fields = new FormData(event.currentTarget);
      void save({
        op: "updateOffer", weekId: offer.id, revision: offer.revision,
        capacity: Number(fields.get("capacity")), enabled: fields.has("enabled"),
      }, "Veckans erbjudande är sparat.");
    }}>
      <OfferFields offer={offer} />
      <button className="secondary">Spara erbjudande</button>
    </form>}
  </details>;
}

function places(count: number) {
  return count === 1 ? "1 plats" : `${count} platser`;
}

function Host({ teamId, data, save }: ManagerView) {
  const [selectedWeek, setSelectedWeek] = useState("");
  const offers = data.offers.filter(offer => offer.host.id === teamId);
  const weeks = new Map<string, RotationTraining[]>();
  for (const session of data.sessions) {
    const monday = weekDates(activityDateKey(session.startsAt, data.timeZone))[0];
    const current = weeks.get(monday) ?? [];
    current.push(session);
    weeks.set(monday, current);
  }
  const available = [...weeks.keys()].filter(start => (weeks.get(start)?.length ?? 0) >= 2);
  const start = available.includes(selectedWeek) ? selectedWeek : available[0];
  const sessions = weeks.get(start) ?? [];
  const teams = data.teams.filter(team => !offers.some(offer => offer.home.id === team.id && offer.weekStart === start));

  return <section className="card rotation-stack">
    <div>
      <p className="eyebrow">Arrangerande lag</p>
      <h2>Erbjud platser till andra lag</h2>
    </div>
    {offers.map(offer => <EditOffer key={offer.id + offer.revision} offer={offer} save={save} zone={data.timeZone} />)}
    {!available.length ? <p className="rotation-note">Publicera två träningar under samma kommande vecka för att erbjuda platser.</p> :
      <details className="overview-details">
        <summary>Nytt erbjudande</summary>
        <form className="form-section" onSubmit={event => {
          event.preventDefault();
          const fields = new FormData(event.currentTarget);
          const selected = fields.getAll("session");
          if (selected.length !== 2) {
            const field = event.currentTarget.querySelector<HTMLInputElement>("[name=session]");
            field?.setCustomValidity("Välj två träningar.");
            field?.reportValidity();
            return;
          }
          void save({
            op: "offer", homeTeamId: String(fields.get("home")),
            firstId: String(selected[0]), secondId: String(selected[1]),
            capacity: Number(fields.get("capacity")), enabled: fields.has("enabled"),
          }, "Veckans platser är erbjudna till det ordinarie laget.");
        }} onChange={event => event.currentTarget.querySelector<HTMLInputElement>("[name=session]")?.setCustomValidity("")}>
          <label>Rotationsvecka
            <select value={start} onChange={event => setSelectedWeek(event.target.value)}>
              {available.map(date => <option key={date} value={date}>{weekLabel(date)}</option>)}
            </select>
          </label>
          {!teams.length ? <p>Det finns inga fler lag att erbjuda platser den här veckan.</p> : <>
            <label>Ordinarie lag
              <select name="home" required defaultValue="" key={start}>
                <option value="">Välj lag</option>
                {teams.map(team => <option key={team.id} value={team.id}>{team.name}</option>)}
              </select>
            </label>
            <div>
              <strong>Välj två träningar</strong>
              {sessions.map(item => <label key={item.id} className="rotation-check">
                <input type="checkbox" name="session" value={item.id} defaultChecked={sessions.length === 2} />
                {rotationActivityTime(item, data.timeZone)} · {item.title} · {item.location}
              </label>)}
            </div>
            <OfferFields key={start} />
            <button className="primary">Erbjud platser</button>
          </>}
        </form>
      </details>}
  </section>;
}

function NewPeriod({ teamId, data, save, rosterHref }: ManagerView & { rosterHref?: string }) {
  const [selectedHost, setSelectedHost] = useState("");
  const offers = data.offers.filter(offer => offer.home.id === teamId && !offer.periodId &&
    !offer.started && !offer.sessions.some(item => item.cancelled));
  const hosts = new Map(offers.map(({ host }) => [host.id, host.name]));
  const hostId = hosts.has(selectedHost) ? selectedHost : offers[0]?.host.id;

  return <details className="overview-details">
    <summary>Ny rotationsperiod</summary>
    <div className="rotation-stack">
      <p>En undergrupp i truppen blir periodens deltagarlista. Ändringar i gruppen påverkar inte sparade perioder.</p>
      {rosterHref && <div><a className="secondary" href={rosterHref}>Hantera undergrupper</a></div>}
      {!data.groups.length && <p>Skapa först en undergrupp med spelare i truppen.</p>}
      {!offers.length && <p>Inga lediga veckor. Det arrangerande laget behöver erbjuda platser.</p>}
      {!!data.groups.length && !!offers.length && <form className="form-section" onSubmit={async event => {
        event.preventDefault();
        const form = event.currentTarget;
        const fields = new FormData(form);
        const weekIds = fields.getAll("week").map(String);
        if (!weekIds.length) {
          const field = form.querySelector<HTMLInputElement>("[name=week]");
          field?.setCustomValidity("Välj minst en vecka.");
          field?.reportValidity();
          return;
        }
        if (await save({
          op: "create", name: String(fields.get("name")), groupId: String(fields.get("group")), weekIds,
        }, "Utkastet är sparat. Fördela platserna och granska schemat.")) form.reset();
      }} onChange={event => event.currentTarget.querySelector<HTMLInputElement>("[name=week]")?.setCustomValidity("")}>
        <label>Periodens namn
          <input required name="name" maxLength={100} placeholder="Exempelvis vårterminen" />
        </label>
        <div className="rotation-grid">
          <label>Rotationsgrupp
            <select name="group" required defaultValue="">
              <option value="">Välj undergrupp</option>
              {data.groups.map(group => <option value={group.id} key={group.id}>{group.name}</option>)}
            </select>
          </label>
          <label>Arrangerande lag
            <select value={hostId} onChange={event => setSelectedHost(event.target.value)}>
              {[...hosts].map(([id, name]) => <option value={id} key={id}>{name}</option>)}
            </select>
          </label>
        </div>
        <strong>Välj veckor</strong>
        {offers.filter(offer => offer.host.id === hostId).map(offer =>
          <label key={offer.id} className="rotation-check">
            <input type="checkbox" name="week" value={offer.id} />
            {weekLabel(offer.weekStart)} · {places(offer.capacity)}
          </label>)}
        <button className="primary">Skapa utkast</button>
      </form>}
    </div>
  </details>;
}

function Planner(props: ManagerView & { rosterHref?: string }) {
  const { data, save } = props;
  return <>
    <section className="card rotation-stack">
      <div>
        <p className="eyebrow">Ordinarie lag</p>
        <h2>Planera rotationsträning</h2>
      </div>
      <NewPeriod {...props} />
    </section>
    {data.periods.map(period => <Period key={period.id} data={data} period={period} save={save} />)}
  </>;
}

function Members({ data, period, save }: View & { period: RotationPeriod }) {
  const additional = data.players.filter(player => !period.members.some(person => person.id === player.id));
  const assigned = new Set(period.weeks.filter(week => !week.started)
    .flatMap(week => week.assignments.map(item => item.person.id)));
  const update = (personId: string, active: boolean) => save({
    op: "member", periodId: period.id, revision: period.revision, personId, active,
  }, "Periodens deltagarlista är uppdaterad.");

  return <details className="overview-details">
    <summary>Periodens deltagare ({period.members.length})</summary>
    <div className="rotation-stack">
      <p className="rotation-note">Ändringarna gäller bara den här perioden. Ta bort kommande tilldelningar innan du tar bort en spelare.</p>
      {period.members.map(person => <div key={person.id} className="rotation-row">
        <strong>{person.name}</strong>
        <button className="secondary" type="button" disabled={assigned.has(person.id)}
          aria-label={`Ta bort ${person.name} från perioden`} onClick={() => update(person.id, false)}>
          Ta bort
        </button>
      </div>)}
      {!!additional.length && <form className="form-section" onSubmit={event => {
        event.preventDefault();
        void update(String(new FormData(event.currentTarget).get("player")), true);
      }}>
        <label>Lägg till spelare i perioden
          <select name="player" required defaultValue="">
            <option value="">Välj spelare</option>
            {additional.map(person => <option value={person.id} key={person.id}>{person.name}</option>)}
          </select>
        </label>
        <button className="secondary">Lägg till i perioden</button>
      </form>}
    </div>
  </details>;
}

const answers = { accepted: "Kommer", declined: "Kan ej", maybe: "Kanske", pending: "Ej svarat" };
const attendanceLabels = { present: "Närvarande", absent: "Frånvarande", unknown: "Närvaro ej registrerad" };

function participation(outcomes: RotationAssignment["outcomes"][number][]) {
  const recorded = outcomes.filter(item => item.attendance !== "unknown");
  const count = recorded.filter(item => item.attendance === "present").length;
  return recorded.length ? `${count} av ${recorded.length} ${recorded.length === 1 ? "träning" : "träningar"}` : null;
}

function Outcome({ week, assignment, save, zone }: {
  week: Week; assignment: RotationAssignment; save: Save; zone: string;
}) {
  const actual = participation(assignment.outcomes.filter((_, index) => !week.sessions[index].cancelled));
  return <div className="rotation-stack">
    <strong>{assignment.person.name}{actual && ` · ${actual} med registrerad närvaro`}</strong>
    <div className="rotation-grid">
      {week.sessions.map((session, index) => {
        const { response, attendance } = assignment.outcomes[index];
        return <div className="rotation-session" key={session.id}>
          <span>{rotationActivityTime(session, zone)}</span>
          {session.cancelled ? <span>Inställd</span> : <>
            <span>{response ? `Kallad · ${answers[response]}` : "Ingen kallelse"}</span>
            {week.started && <strong>{attendanceLabels[attendance]}</strong>}
          </>}
        </div>;
      })}
    </div>
    {(assignment.missed || assignment.offerAgain) && <label className="rotation-check">
      <input type="checkbox" checked={assignment.offerAgain} onChange={event => save({
        op: "flag", assignmentId: assignment.id, offerAgain: event.target.checked,
      }, "Markeringen är sparad. Ingen plats har tilldelats.")} />
      Erbjud nytt tillfälle
    </label>}
  </div>;
}

function previousParticipation(periods: RotationPeriod[], personId: string, before: string) {
  const previous = periods.filter(period => period.published).flatMap(period => period.weeks)
    .filter(week => week.started && week.weekStart < before)
    .flatMap(week => week.assignments.filter(item => item.person.id === personId).map(item => ({ item, week })));
  const registered = participation(previous.flatMap(({ item, week }) =>
    item.outcomes.filter((_, index) => !week.sessions[index].cancelled)));
  const reminder = previous.some(({ item }) => item.offerAgain);
  return [registered ? `Tidigare närvaro · ${registered} med registrerad närvaro` : "Ingen tidigare närvaro registrerad",
    reminder && "Erbjud nytt tillfälle"].filter(Boolean).join(" · ");
}

function Assign({ data, period, week, save, close }: View & {
  period: RotationPeriod; week: Week; close: () => void;
}) {
  const [selected, setSelected] = useState(() => new Set(week.assignments.map(item => item.person.id)));
  const [review, setReview] = useState(false);
  const changed = selected.size !== week.assignments.length ||
    week.assignments.some(item => !selected.has(item.person.id));
  const people = period.members.map(person => ({
    ...person, role: "player", detail: previousParticipation(data.periods, person.id, week.weekStart),
  }));
  const overflow = selected.size > week.capacity;
  const commit = async () => {
    if (await save({
      op: "assign", periodId: period.id, revision: period.revision, weekId: week.id, personIds: [...selected],
    }, period.published ? "Veckan är uppdaterad." : "Veckan är sparad i utkastet.")) close();
  };

  return <div className="rotation-stack">
    {review ? <>
      <strong>Ny fördelning för båda träningarna</strong>
      <p>{people.filter(person => selected.has(person.id)).map(person => person.name).join(", ") || "Inga spelare"}</p>
      <p>Berörda familjer meddelas om ändringen.</p>
    </> : <>
      <p>Välj samma spelare till båda träningarna.</p>
      <PersonSelectionList people={people} groups={[{ role: "player", label: "Spelare" }]}
        selected={selected} emptyMessage="Lägg till spelare i perioden först." onToggle={id => {
          const next = new Set(selected);
          if (next.has(id)) next.delete(id);
          else next.add(id);
          setSelected(next);
        }} />
      <p className={overflow ? "rotation-warning" : "rotation-info"} role="status">
        {selected.size} av {week.capacity} platser valda.{overflow && " Ta bort spelare för att spara."}
      </p>
    </>}
    <div className="rotation-controls">
      <button className="secondary" type="button" onClick={review ? () => setReview(false) : close}>
        {review ? "Tillbaka" : "Avbryt"}
      </button>
      <button className="primary" type="button" disabled={overflow || !changed}
        onClick={period.published && !review ? () => setReview(true) : commit}>
        {!period.published ? "Spara vecka" : review ? "Bekräfta ändring" : "Granska ändring"}
      </button>
    </div>
  </div>;
}

function Period({ period, data, save }: View & { period: RotationPeriod }) {
  const [editing, setEditing] = useState<string>();
  const [review, setReview] = useState(false);
  const started = period.weeks.some(week => week.started);
  const hasAssignments = period.weeks.some(week => week.assignments.length);
  const available = period.weeks.some(week => !week.started);
  const publish = () => save({ op: "publish", periodId: period.id, revision: period.revision },
    "Schemat är publicerat. Familjerna kan nu se sina veckor.");

  return <section className="card rotation-stack">
    <div className="rotation-row">
      <div>
        <p className="eyebrow">{period.host.name}</p>
        <h2>{period.name}</h2>
      </div>
      <span className={period.published ? "status accepted" : "status maybe"}>
        {period.published ? "Publicerad" : "Utkast"}
      </span>
    </div>
    {review && !period.published ? <p className="rotation-info">
      Granska alla veckor före publicering. Familjerna får besked om sina veckor. Kallelser skickas separat.
    </p> : available && !editing && <Members data={data} period={period} save={save} />}
    {period.weeks.map(week => {
      const remaining = week.capacity - week.assignments.length;
      return <article className="rotation-week rotation-stack" key={week.id}>
        <div className="rotation-row">
          <h3>{weekLabel(week.weekStart)}</h3>
          <strong>{remaining === 1 ? "1 ledig plats" : remaining ? `${remaining} lediga platser` : "Fullt"}</strong>
        </div>
        <Sessions sessions={week.sessions} zone={data.timeZone} />
        <p className="rotation-note">Schemalagda kallelser · {week.enabled ? "Aktiverade" : "Ej aktiverade"}</p>
        {editing === week.id
          ? <Assign key={period.revision} data={data} week={week} period={period} save={save} close={() => setEditing(undefined)} />
          : <>
            {period.published ? week.assignments.map(assignment =>
              <Outcome key={assignment.id} week={week} assignment={assignment} save={save} zone={data.timeZone} />)
              : <p>{week.assignments.map(item => item.person.name).join(", ") || "Inga spelare tilldelade"}</p>}
            {!editing && !review && !week.started && <div>
              <button type="button" className="secondary" onClick={() => setEditing(week.id)}>
                {week.assignments.length ? "Ändra fördelning" : "Fördela platser"}
              </button>
            </div>}
          </>}
      </article>;
    })}
    {!period.published && !editing && (started
      ? <p className="rotation-warning">En vecka har börjat och schemat kan inte publiceras.</p>
      : review ? <div className="rotation-controls">
        <button type="button" className="secondary" onClick={() => setReview(false)}>Tillbaka</button>
        <button type="button" className="primary" onClick={publish}>Publicera hela schemat</button>
      </div> : <button type="button" className="primary" disabled={!hasAssignments}
        onClick={() => setReview(true)}>Granska schema</button>)}
  </section>;
}
