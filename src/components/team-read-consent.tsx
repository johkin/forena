"use client";

import { useState } from "react";

type Props = {
  requestedScopes?: string[];
  signalTeams?: { id: string; name: string }[];
  choosePermissions?: boolean;
  listing?: boolean;
  teamId?: string;
  teams?: { id: string; name: string }[];
  clientId: string;
  redirectUri: string;
  action?: string;
};

export function TeamReadConsent({ requestedScopes, signalTeams, choosePermissions, listing, teams, teamId, clientId, redirectUri, action }: Props) {
  const requested = requestedScopes ?? (choosePermissions ? ["teams.read", "teams.list", "teams.overview"] : [listing ? "teams.list" : "teams.read"]);
  const multiple = requested.length > 1;
  const chooseScopes = multiple || requested.some(scope => scope === "rsvp.summary" || scope === "rsvp.invitees");
  const [selected, setSelected] = useState<string[]>([]);
  const approved = chooseScopes ? selected : requested;
  const readNames = approved.includes("teams.read");
  const needsInvitationPermission = ["signals.read", "rsvp.summary", "rsvp.invitees"].some(scope => approved.includes(scope));
  const showTeams = readNames || needsInvitationPermission;
  const candidates = needsInvitationPermission
    ? signalTeams?.filter(team => !readNames || teams?.some(memberTeam => memberTeam.id === team.id))
    : teams;
  const descriptions: Record<string, string> = {
    "teams.overview": "Visa lagnamn, klubb, sektion, kommande aktivitetstyper och tider samt om du får hantera aktiviteter, kallelser och trupp i alla lag du får läsa, även framtida lag (teams.overview).",
    "teams.read": "Visa medlemsnamn i ett valt lag (teams.read).",
    "teams.list": "Visa namn, klubb och sektion för alla lag du får läsa, även framtida lag (teams.list).",
    "rsvp.summary": "Visa antal kallade, ja, nej och ej svarat för aktiviteter i ett valt lag.",
    "rsvp.invitees": "Visa totalsiffror samt de kallades visningsnamn och kallelsesvar för aktiviteter i ett valt lag.",
    "signals.read": "Visa aktiva truppsignaler för ett valt lag med aktivitet, målantal, antal ja och varningsnivå (signals.read).",
  };
  const headings: Record<string, string> = {
    "teams.overview": "Dela lagöversikter?",
    "teams.read": "Dela lagmedlemmarnas visningsnamn?",
    "teams.list": "Dela din laglista?",
    "rsvp.summary": "Dela lagets kallelsestatistik?",
    "rsvp.invitees": "Dela de kallades namn och svar?",
    "signals.read": "Dela lagets truppsignaler?",
  };
  const buttonType = action ? "submit" : "button";
  return <section className="auth-card">
    <h1>{multiple ? "Vad vill du dela?" : headings[requested[0]]}</h1>
    <p>{chooseScopes ? "Välj vilka läsbehörigheter du vill ge mottagaren." : descriptions[requested[0]]}</p>
    <p>Mottagare <strong><bdi>{new URL(redirectUri).host}</bdi></strong></p>
    <p>Klient {clientId}</p>
    <p>Mottagarens returadress: {redirectUri}</p>
    {showTeams && candidates?.length === 0 && <p>Inga lag är tillgängliga för valda behörigheter.</p>}
    <form className="auth-form" method="post" action={action}>
      {chooseScopes && <fieldset>
        <legend>Behörigheter</legend>
        {requested.map(permission => <label key={permission}>
          <input type="checkbox" name="permission" value={permission} checked={selected.includes(permission)}
            onChange={event => setSelected(event.target.checked
              ? [...selected, permission] : selected.filter(item => item !== permission))} />
          {descriptions[permission]}
        </label>)}
      </fieldset>}
      {showTeams && (candidates ? <label>Lag<select name="teamId" required defaultValue="">
        <option disabled value="">Välj lag</option>
        {candidates.map(team => <option key={team.id} value={team.id}>{team.name}</option>)}
      </select></label> : <p>Lag {teamId}</p>)}
      <button disabled={(showTeams && candidates?.length === 0) || approved.length === 0} className="primary" type={buttonType} name="decision" value="approve">Godkänn läsåtkomst</button>
      <button formNoValidate className="secondary" type={buttonType} name="decision" value="deny">Avbryt</button>
    </form>
  </section>;
}
