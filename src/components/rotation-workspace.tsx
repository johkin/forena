"use client";

import { useMemo, useState } from "react";
import type { PlaceCommand, PlaceData } from "@/lib/activity-places";
import { placeActions, type PlaceActions } from "./activity-place-client";
import { OfferPlaces } from "./activity-place-offers";
import { PlacePolicyEditor } from "./activity-place-policy";
import { ChoosePlayers } from "./activity-place-selection";

const views = [
  { id: "incoming", title: "Inkommande" },
  { id: "host", title: "Erbjud platser" },
  { id: "policy", title: "Urvalspolicy" },
] as const;

type Props = {
  teamId: string;
  initial: PlaceData;
  activityId?: string;
  rosterHref?: string;
  exampleActions?: PlaceActions;
};

export function RotationWorkspace({ teamId, initial, activityId, rosterHref, exampleActions }: Props) {
  const actions = useMemo(() => exampleActions ?? placeActions(teamId), [exampleActions, teamId]);
  const [data, setData] = useState(initial);
  const [view, setView] = useState<typeof views[number]["id"]>(activityId ? "host" : "incoming");
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState<{ failed: boolean; message: string }>();
  const incoming = data.offers.filter(offer => offer.host.id !== teamId);
  const hosted = data.offers.filter(offer => offer.host.id === teamId);

  async function update(command?: PlaceCommand, success = "Platserna är uppdaterade.") {
    if (busy) return false;
    setBusy(command ? "Sparar…" : "Hämtar platser…");
    setNotice(undefined);
    try {
      setData(await (command ? actions.write(command) : actions.read()));
      setNotice({ failed: false, message: success });
      return true;
    } catch (error) {
      const message = error instanceof Error ? error.message : "Det gick inte att uppdatera platserna.";
      setNotice({ failed: true, message });
      return false;
    } finally {
      setBusy("");
    }
  }

  return <section className="rotation-workspace">
    <fieldset disabled={!!busy} aria-busy={!!busy}>
      <div className="segmented-control" role="group" aria-label="Platser mellan lag">
        {views.map(item => <button key={item.id} type="button" aria-pressed={view === item.id}
          onClick={() => { setNotice(undefined); setView(item.id); }}>{item.title}</button>)}
      </div>
      {view !== "policy" && <div className="rotation-row">
        <h2>{view === "incoming" ? "Erbjudanden från andra lag" : "Erbjud platser till andra lag"}</h2>
        <button className="secondary" type="button" onClick={() => update()}>Uppdatera platser</button>
      </div>}
      <div hidden={view !== "incoming"}>
        <ChoosePlayers data={data} offers={incoming} rosterHref={rosterHref} save={update}
          suggest={actions.suggest} onBusy={setBusy} />
      </div>
      <div hidden={view !== "host"}>
        <OfferPlaces data={data} hosted={hosted} activityId={activityId} save={update} />
      </div>
      {view === "policy" && <PlacePolicyEditor data={data} save={update} feedback={actions.feedback} />}
    </fieldset>
    {busy ? <p className="rotation-feedback" role="status">{busy}</p> :
      notice && <p className="rotation-feedback rotation-row" role={notice.failed ? "alert" : "status"}>
        {notice.message}
        <button type="button" className="secondary" onClick={() => setNotice(undefined)}>Stäng</button>
      </p>}
  </section>;
}
