"use client";

import { useRef, useState } from "react";
import type { AttendanceSnapshot } from "@/lib/activity-attendance";
import { AttendanceModal } from "./attendance-modal";

const example: AttendanceSnapshot = {
  started: true, partial: false, needsReview: false, reportedAt: null, rosterVersion: "a".repeat(32),
  roster: [
    { personId: "coach", displayName: "Alex Andersson", role: "leader", response: "accepted", present: null },
    { personId: "player", displayName: "Alva Lind", role: "participant", response: "declined", present: null },
    { personId: "guest", displayName: "Kim Alexandra Berg Andersson", role: "participant", response: "pending", present: null },
  ],
  groups: [{ id: "green", label: "Grupp Grön", personIds: ["coach", "player"] }],
  groupsError: null,
};
const recorded: AttendanceSnapshot = {
  ...example, reportedAt: "2026-10-26T18:00:00Z",
  roster: example.roster.map(row => ({ ...row, present: row.personId === "coach" })),
};
const modes = ["Ny rapport", "Sparad rapport", "Delvis registrerad", "Återöppnad rapport", "Konflikt", "Sparfel", "Laddar", "Tom lista", "Läsfel"] as const;
type Mode = typeof modes[number];

export function AttendanceExamples() {
  const [mode, setMode] = useState<Mode>("Ny rapport");
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState(false);
  const conflictShown = useRef(false);
  // The transport is local to this gallery; it never writes business data.
  const request = async (_path: string, init?: RequestInit): Promise<Response> => {
    if (mode === "Laddar") return new Promise(() => {});
    if (mode === "Läsfel") return Response.json({ error: "Närvaron kunde inte hämtas." }, { status: 503 });
    if (init?.method === "PUT") {
      if (mode === "Konflikt" && !conflictShown.current) {
        conflictShown.current = true;
        return Response.json({ error: "En annan ledare har ändrat rapporten. Dina val finns kvar." }, { status: 409 });
      }
      if (mode === "Sparfel") return Response.json({ error: "Närvaron kunde inte sparas. Försök igen." }, { status: 503 });
      return new Response(null, { status: 204 });
    }
    if (mode === "Delvis registrerad" || mode === "Återöppnad rapport") return Response.json({
      ...recorded, partial: mode === "Delvis registrerad", needsReview: true,
      roster: recorded.roster.map(row => row.personId === "guest" ? { ...row, present: null } : row) });
    if (mode === "Konflikt" && conflictShown.current) return Response.json({
      ...recorded, reportedAt: "2026-10-26T18:15:00Z",
      roster: recorded.roster.map(row => row.personId === "guest" ? { ...row, present: true } : row),
    });
    if (mode === "Sparad rapport" || mode === "Konflikt") return Response.json(recorded);
    if (mode === "Tom lista") return Response.json({ ...example, roster: [], groups: [] });
    return Response.json(example);
  };
  return <section id="attendance-example"><h2>Närvaroregistrering</h2>
    <p>Prova att registrera närvaro, justera en rapport eller stämma av ändringar från en annan ledare. Inga uppgifter skickas till servern.</p>
    <label>Närvaroläge<select value={mode} onChange={event => {
      const value = modes.find(value => value === event.target.value);
      if (value) setMode(value);
    }}>{modes.map(value => <option key={value}>{value}</option>)}</select></label>
    <div className="activity-details">
      <button type="button" className="primary" onClick={() => { conflictShown.current = false; setSaved(false); setOpen(true); }}>Öppna närvaro</button>
      {saved ? <p role="status">Närvaron sparades i exemplet.</p> : null}
      {open ? <AttendanceModal activityId="example" request={request} onClose={() => setOpen(false)} onSaved={() => setSaved(true)} /> : null}
    </div>
  </section>;
}
