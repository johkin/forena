"use client";

import { useEffect, useState } from "react";
import type { PlaceData, PlacePolicy, PolicyFeedback } from "@/lib/activity-places";
import type { PlaceActions, SavePlaces } from "./activity-place-client";

export const policyLabels = {
  fair: "Rättvis fördelning",
  attendance: "Prioritera träningsnärvaro",
  custom: "Egen policy",
};

type Props = { data: PlaceData; save: SavePlaces; feedback: PlaceActions["feedback"] };

export function PlacePolicyEditor({ data, save, feedback }: Props) {
  const [typeId, setTypeId] = useState(data.types[0]?.id ?? "");
  if (!typeId) return <p className="overview-empty">Laget saknar aktivitetstyper.</p>;
  const policy = data.policies.find(item => item.typeId === typeId)
    ?? { typeId, mode: "fair", text: "", months: 6 };

  return <section className="form-section">
    <h2>Lagets urvalspolicy</h2>
    <p>Policyn gäller för alla ledare i laget. Välj hur AI:n ska föreslå spelare från en undergrupp.</p>
    <label>Aktivitetstyp
      <select value={typeId} onChange={event => setTypeId(event.target.value)}>
        {data.types.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select>
    </label>
    <PolicyForm key={typeId} initial={policy} save={save} feedback={feedback} />
  </section>;
}

type FormProps = Omit<Props, "data"> & { initial: PlacePolicy };
function PolicyForm({ initial, save, feedback }: FormProps) {
  const [mode, setMode] = useState(initial.mode);
  const [months, setMonths] = useState(initial.months);
  const [text, setText] = useState(initial.text);
  const policy = { typeId: initial.typeId, mode, months, text: mode === "custom" ? text.trim() : "" };

  return <form className="rotation-stack" onSubmit={event => {
    event.preventDefault();
    void save({ op: "policy", policy }, "Lagets urvalspolicy är sparad.");
  }}>
    <div role="radiogroup" aria-label="Huvudprincip">
      {(["fair", "attendance", "custom"] as const).map(value => <label className="rotation-check" key={value}>
        <input type="radio" name="principle" checked={mode === value} onChange={() => setMode(value)} />
        {policyLabels[value]}
      </label>)}
    </div>
    {mode === "attendance" && <p>Spelare med högst registrerad närvaro på lagets egna träningar går först.</p>}
    {mode === "custom" && <>
      <label>Beskriv hur spelare ska väljas
        <textarea value={text} onChange={event => setText(event.target.value)} rows={4} maxLength={2000}
          placeholder="Exempelvis ”Vi vill att alla ska få möjlighet att rotationsträna”" required />
      </label>
      <div aria-live="polite">
        {policy.text && <DraftFeedback key={policy.text} typeId={policy.typeId} text={policy.text} feedback={feedback} />}
      </div>
    </>}
    <h3>Jämförelse för rättvis fördelning</h3>
    <p>För samma aktivitetstyp hos föreningens övriga lag går den med färst deltaganden först.
      Vid lika antal avgör färre erbjudanden och därefter färre återbud.</p>
    <p className="rotation-note">Tillfälliga instruktioner går före lagets policy. Rättvis fördelning avgör vid lika prioritet.</p>
    <label>Jämförelseperiod
      <select value={months} onChange={event => setMonths(Number(event.target.value))}>
        {Array.from({ length: 12 }, (_, i) =>
          <option value={i + 1} key={i}>{i === 0 ? "Senaste månaden" : `Senaste ${i + 1} månaderna`}</option>)}
      </select>
    </label>
    <div><button className="primary" type="submit" disabled={mode === "custom" && !policy.text}>Spara policy</button></div>
  </form>;
}

type DraftProps = { typeId: string; text: string; feedback: PlaceActions["feedback"] };
function DraftFeedback({ typeId, text, feedback }: DraftProps) {
  const [result, setResult] = useState<PolicyFeedback | null>();
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(20000)]);
        const response = await feedback(typeId, text, signal);
        if (!controller.signal.aborted) setResult(response);
      } catch {
        if (!controller.signal.aborted) setResult(null);
      }
    }, 500);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [typeId, text, feedback]);

  if (result === undefined) return <p className="rotation-note">AI:n granskar din text…</p>;
  if (!result) return <p className="rotation-warning">AI-återkopplingen är inte tillgänglig. Du kan fortsätta skriva och spara.</p>;
  return <div className="rotation-info rotation-copy">
    <strong>Så tolkar AI:n din policy</strong>
    <p>{result.interpretation}</p>
    {result.warning && <p>{result.warning}</p>}
    {result.suggestion && <p>Förslag på förtydligande · {result.suggestion}</p>}
  </div>;
}
