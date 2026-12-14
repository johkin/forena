"use client";

import { useState } from "react";

type Props = {
  requestedScopes?: string[];
  eligible?: string[];
  teamId?: string;
  clientId: string;
  redirectUri: string;
  action?: string;
};

export function TeamReadConsent({ requestedScopes: requested = ["teams.read"], eligible = requested, teamId, clientId, redirectUri, action }: Props) {
  const hasActivityScope = requested.some(scope => /^(activities|attendance)\./.test(scope));
  const multiple = requested.length > 1;
  const [selected, setSelected] = useState<string[]>(() => eligible.filter(scope => !scope.startsWith("activities.") && !scope.startsWith("attendance.") && !scope.startsWith("clubs.setup.") && scope !== "rsvp.summary" && scope !== "rsvp.invitees"));
  const descriptions: Record<string, string> = {
    "activities.read": "Läs lagets kalender med aktivitetsnamn, tider, platser och beskrivningar.",
    "activities.manage": "Förbered enskilda aktiviteter och serier för skapande, ändring eller borttagning. Du granskar och godkänner varje förslag i Förena.",
    "attendance.read": "Läs deltagarnas namn och registrerade närvaro för en aktivitet i lag där du får hantera närvaro.",
    "attendance.write": "Registrera eller rätta uttryckligt valda personers närvaro direkt i en aktivitet i lag där du får hantera närvaro.",
    "clubs.setup.status": "Visa klubb, första sektion och om klubben har administratör eller väntande inbjudan.",
    "clubs.setup.preview": "Förhandsvisa ett klubbupplägg utan att skapa klubben eller skicka en inbjudan.",
    "teams.overview": "Visa lagnamn, klubb, sektion, kommande aktivitetstyper och tider samt om du får hantera aktiviteter, kallelser och trupp i alla lag du får läsa, även framtida lag (teams.overview).",
    "teams.read": "Visa medlemsnamn i alla lag där du är aktiv ledare eller deltagare och får läsa laget (teams.read).",
    "teams.list": "Visa namn, klubb och sektion för alla lag du får läsa, även framtida lag (teams.list).",
    "rsvp.summary": "Visa antal kallade, ja, nej och ej svarat i alla läsbara lag där du får hantera kallelser.",
    "rsvp.invitees": "Visa totalsiffror samt de kallades visningsnamn och svar i alla läsbara lag där du får hantera kallelser.",
    "signals.read": "Visa aktiva truppsignaler i alla läsbara lag där du får hantera kallelser med aktivitet, målantal, antal ja och varningsnivå (signals.read).",
  };
  const headings: Record<string, string> = {
    "activities.read": "Dela aktivitetskalendern?",
    "activities.manage": "Tillåt aktivitetsförslag?",
    "attendance.read": "Dela intern närvaro?",
    "attendance.write": "Tillåt registrering av närvaro?",
    "clubs.setup.status": "Dela klubbens startstatus?",
    "clubs.setup.preview": "Tillåt förhandsvisning av klubbstart?",
    "teams.overview": "Dela lagöversikter?",
    "teams.read": "Dela lagmedlemmarnas visningsnamn?",
    "teams.list": "Dela din laglista?",
    "rsvp.summary": "Dela kallelsestatistik?",
    "rsvp.invitees": "Dela de kallades namn och svar?",
    "signals.read": "Dela lagets truppsignaler?",
  };
  const buttonType = action ? "submit" : "button";
  return <section className="auth-card">
    <h1>{multiple ? "Vad vill du dela?" : headings[requested[0]]}</h1>
    <p>{hasActivityScope ? "Välj vilka behörigheter du vill ge mottagaren." : multiple ? "Välj vilka läsbehörigheter du vill ge mottagaren." : "Välj om du vill dela dessa uppgifter."}</p>
    <p>Mottagare <strong><bdi>{new URL(redirectUri).host}</bdi></strong></p>
    <p>Klient {clientId}</p>
    <p>Mottagarens returadress: {redirectUri}</p>
    {teamId ? <p>Visa medlemsnamn i lag {teamId}.</p> : <p>Valda behörigheter gäller även framtida lag där du får motsvarande åtkomst. Du kan koppla från Förena i klienten. Klienten kan återkalla åtkomsten via OAuth.</p>}
    <form className="auth-form" method="post" action={action}>
      {!teamId && <input type="hidden" name="consentVersion" value="2" />}
      {!teamId && <fieldset>
        <legend>Behörigheter</legend>
        {requested.map(permission => <label key={permission}>
          <input type="checkbox" name="permission" value={permission} disabled={!eligible.includes(permission)} checked={selected.includes(permission)}
            onChange={event => setSelected(event.target.checked
              ? [...selected, permission] : selected.filter(item => item !== permission))} />
          {descriptions[permission]}{!eligible.includes(permission) && " – aktuell behörighet saknas"}
        </label>)}
      </fieldset>}
      <button disabled={selected.length === 0} className="primary" type={buttonType} name="decision" value="approve">{hasActivityScope ? "Godkänn valda behörigheter" : "Godkänn läsåtkomst"}</button>
      <button formNoValidate className="secondary" type={buttonType} name="decision" value="deny">Avbryt</button>
    </form>
  </section>;
}
