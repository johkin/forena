"use client";

import { useEffect, useRef, useState } from "react";
import { attendanceSnapshotSchema, type AttendanceSnapshot } from "@/lib/activity-attendance";
import { notifyPersonalChange } from "@/lib/personal-changes";
import { PersonSelectionList } from "./person-selection-list";
import { useModalScrollLock } from "@/lib/use-modal-scroll-lock";

type Props = {
  activityId: string;
  onClose: () => void;
  onSaved?: () => void;
  request?: (path: string, init?: RequestInit) => Promise<Response>;
};
const defaultRequest = (path: string, init?: RequestInit) => fetch(path, init);
const roles = [
  { role: "participant", label: "Spelare" },
  { role: "leader", label: "Ledare" },
  { role: "guardian", label: "Målsmän" },
  { role: "volunteer", label: "Funktionärer" },
];

async function requestError(response: Response, fallback: string) {
  const body: unknown = await response.json().catch(() => null);
  return new Error(body && typeof body === "object" && "error" in body && typeof body.error === "string" ? body.error : fallback);
}

async function readSnapshot(response: Response) {
  if (!response.ok) throw await requestError(response, "Närvaron kunde inte hämtas.");
  const snapshot = attendanceSnapshotSchema.safeParse(await response.json());
  if (!snapshot.success) throw new Error("Närvarolistan kunde inte läsas.");
  return snapshot.data;
}

function presentIds(snapshot: AttendanceSnapshot) {
  return new Set(snapshot.roster.filter(row => row.present).map(row => row.personId));
}

/** Load permitted attendance rows and edit a controlled selection before saving. */
export function AttendanceModal({ activityId, onClose, onSaved, request = defaultRequest }: Props) {
  useModalScrollLock();
  const path = `/api/activities/${activityId}/attendance`;
  const [snapshot, setSnapshot] = useState<AttendanceSnapshot | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [filter, setFilter] = useState<"all" | "present" | "absent">("all");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [conflict, setConflict] = useState(false);
  const [latest, setLatest] = useState<AttendanceSnapshot | null>(null);
  const [confirmEmpty, setConfirmEmpty] = useState(false);
  const [retry, setRetry] = useState(0);
  const dialogRef = useRef<HTMLElement>(null);
  // Disabled or removed action buttons can otherwise leave focus on the document body.
  const focusDialog = () => requestAnimationFrame(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.contains(document.activeElement)) dialog.focus();
  });

  useEffect(() => {
    const dialog = dialogRef.current;
    const previous = document.activeElement;
    dialog?.querySelector<HTMLElement>("button")?.focus();
    const containFocus = (event: KeyboardEvent) => {
      if (event.key !== "Tab" || !dialog) return;
      const controls = [...dialog.querySelectorAll<HTMLElement>("button:not(:disabled), input:not(:disabled), summary, [href]")]
        .filter(element => element.getClientRects().length > 0);
      const first = controls[0];
      const last = controls.at(-1);
      const active = document.activeElement;
      const atContainer = active === dialog || !dialog.contains(active);
      if (!first || !last) {
        event.preventDefault();
        dialog.focus();
      } else if (event.shiftKey && (atContainer || active === first)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (atContainer || active === last)) {
        event.preventDefault();
        first.focus();
      }
    };
    // Listen on the document so a disabled or removed control cannot strand focus outside the dialog.
    document.addEventListener("keydown", containFocus);
    return () => {
      document.removeEventListener("keydown", containFocus);
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus();
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    request(path, { signal: controller.signal }).then(readSnapshot).then(body => {
      if (controller.signal.aborted) return;
      setSelected(presentIds(body));
      setSnapshot(body);
      setError(body.groupsError ?? "");
    }).catch((reason: unknown) => {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Närvaron kunde inte hämtas");
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [path, request, retry]);

  const rows = snapshot?.roster ?? [];
  const reportedAt = snapshot?.reportedAt;
  const requiresReview = snapshot?.partial || snapshot?.needsReview;
  const disabled = saving || loading || !snapshot;

  async function loadLatest() {
    setSaving(true);
    try {
      const response = await request(path);
      setLatest(await readSnapshot(response));
      setError("");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Rapporten kunde inte hämtas."); }
    finally { setSaving(false); focusDialog(); }
  }

  function reconcile() {
    if (!latest) return;
    // Apply only local edits to the new roster, preserving other leaders' changes.
    const eligible = new Set(latest.roster.map(row => row.personId));
    setSnapshot(latest);
    setSelected(current => {
      const selections = presentIds(latest);
      for (const row of rows) {
        if (!eligible.has(row.personId) || current.has(row.personId) === Boolean(row.present)) continue;
        if (current.has(row.personId)) selections.add(row.personId);
        else selections.delete(row.personId);
      }
      return selections;
    });
    setError(latest.groupsError ?? "");
    setConflict(false);
    setLatest(null);
    focusDialog();
  }

  const accepted = rows.filter(row => row.response === "accepted");
  const presentLeaders = rows.filter(row => row.role === "leader" && selected.has(row.personId)).length;
  const unselected = rows.length - selected.size;
  const toggle = (id: string) => setSelected((current) => {
    const next = new Set(current);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  const addAccepted = () => setSelected((current) => new Set([...current, ...accepted.map((row) => row.personId)]));

  const query = search.trim().toLocaleLowerCase("sv-SE");
  const visibleRows = rows
    .filter(row => filter === "all" || selected.has(row.personId) === (filter === "present"))
    .filter(row => !query || row.displayName.toLocaleLowerCase("sv-SE").includes(query))
    .map(row => ({ id: row.personId, name: row.displayName, role: row.role,
      detail: [requiresReview ? (row.present === null ? "Okänd närvaro" : row.present ? "Närvarande" : "Frånvarande") : null,
        row.response === "accepted" ? "Anmäld" : row.response === "declined" ? "Tackat nej" : row.response === "pending" ? "Ej svarat" : "Ej kallad"].filter(Boolean).join(" · ") }));

  /** Persist the full selection, including people hidden by active filters. */
  async function save(emptyConfirmed = false) {
    if (!snapshot || disabled || conflict) return;
    if (!selected.size && !emptyConfirmed) { setConfirmEmpty(true); return; }
    setConfirmEmpty(false);
    setSaving(true); setError("");
    try {
      const response = await request(path, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ personIds: [...selected], reportedAt, rosterVersion: snapshot.rosterVersion }),
      });
      if (!response.ok) {
        if (response.status === 409) setConflict(true);
        throw await requestError(response, "Närvaron kunde inte sparas");
      }
      if (request === defaultRequest) notifyPersonalChange("activities");
      onSaved?.(); onClose();
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Närvaron kunde inte sparas"); }
    finally { setSaving(false); focusDialog(); }
  }

  return <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (!saving && event.target === event.currentTarget) onClose(); }}>
    <section ref={dialogRef} className="modal attendance-modal" role="dialog" aria-modal="true" aria-labelledby="attendance-title" tabIndex={-1}
      onKeyDown={event => {
        if (event.key === "Escape" && !saving) { event.preventDefault(); onClose(); }
      }}>
      <div className="card-heading"><div><p className="eyebrow">Aktivitet</p><h2 id="attendance-title">Rapportera närvaro</h2></div><button className="icon-button" onClick={onClose} aria-label="Stäng" disabled={saving} type="button">✕</button></div>
      {loading ? <p role="status">Laddar närvaron…</p> : null}
      <p className="overview-empty">{requiresReview
        ? <>{snapshot?.partial ? "Närvaron är delvis registrerad." : "Den tidigare helrapporten behöver granskas igen."} Gå igenom hela listan innan du sparar. Då blir alla omarkerade frånvarande.</>
        : reportedAt
          ? "Närvaron är redan rapporterad. Du kan justera den nedan."
          : "Närvaron är okänd tills rapporten sparas. Markera närvarande personer. Spara bekräftar att hela listan är genomgången. Övriga registreras som frånvarande."}</p>
      {error ? <div className="auth-error" role="alert">{error}</div> : null}
      {!loading && !snapshot ? <button type="button" className="secondary" onClick={() => { setLoading(true); setRetry(value => value + 1); }}>Försök igen</button> : null}
      {conflict ? <div role="alert"><p>Rapporten kunde inte sparas. Dina val finns kvar.</p><button type="button" className="secondary" disabled={disabled} onClick={loadLatest}>Läs in senaste rapporten för avstämning</button></div> : null}
      {latest ? <section aria-label="Stäm av senaste rapporten"><h3>Senaste rapporten</h3>
        <p>Dina markeringar finns kvar i listan. Jämför med den senast sparade rapporten nedan och justera dina val innan du sparar igen.</p>
        <ul>{latest.roster.map(row => <li key={row.personId}>{row.displayName}: {row.present === null ? "Okänd" : row.present ? "Närvarande" : "Frånvarande"}</li>)}</ul>
        <button type="button" className="secondary" onClick={reconcile}>Använd senaste versionen och behåll mina val</button>
      </section> : null}
      <div className="attendance-summary" aria-label="Närvarosammanfattning">
        <div><strong>{selected.size}</strong><span>Närvarande</span></div>
        <div><strong>{unselected}</strong><span>{requiresReview ? "Ej markerade" : reportedAt ? "Ej närvarande" : "Ej markerade · okänd närvaro"}</span></div>
        <div><strong>{presentLeaders}</strong><span>Ledare på plats</span></div>
      </div>
      <div className="attendance-actions"><button className="secondary" type="button" onClick={addAccepted} disabled={disabled}>Lägg till alla anmälda ({accepted.length})</button></div>
      <label className="attendance-search">Sök deltagare<input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Sök på namn" /></label>
      <div className="attendance-list-filter segmented-control" role="group" aria-label="Filtrera närvaro">
        {([
          { value: "all", label: "Alla", count: rows.length },
          { value: "present", label: "Närvarande", count: selected.size },
          { value: "absent", label: "Ej närvarande", count: unselected },
        ] as const).map(item =>
          <button key={item.value} type="button" className={filter === item.value ? "selected" : ""}
            aria-pressed={filter === item.value} onClick={() => setFilter(item.value)}>
            {item.label} ({item.count})
          </button>)}
      </div>
      <PersonSelectionList people={visibleRows} groups={roles} selected={selected} onToggle={toggle}
        quickGroups={snapshot?.groups} onSelectionChange={setSelected} disabled={disabled}
        emptyMessage="Inga deltagare matchar filtret eller sökningen." />
      {confirmEmpty ? <div role="group" aria-label="Bekräfta 0 närvarande"><p>Du rapporterar 0 närvarande. Alla i listan registreras som frånvarande.</p>
        <button type="button" className="secondary" onClick={() => { setConfirmEmpty(false); focusDialog(); }}>Avbryt bekräftelse</button>
        <button type="button" className="primary" disabled={disabled || conflict} onClick={() => save(true)}>Bekräfta 0 närvarande</button>
      </div> : null}
      <div className="modal-actions">
        <button className="secondary" disabled={saving} onClick={onClose} type="button">Avbryt</button>
        <button className="primary" disabled={disabled || conflict} onClick={() => save()} type="button">
          {saving ? "Sparar…" : "Spara närvaro"}
        </button>
      </div>
    </section>
  </div>;
}
