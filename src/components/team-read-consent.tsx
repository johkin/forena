"use client";

import { useState } from "react";

type Props = {
  choosePermissions?: boolean;
  listing?: boolean;
  teamId?: string;
  teams?: { id: string; name: string }[];
  clientId: string;
  redirectUri: string;
  action?: string;
};

export function TeamReadConsent({ choosePermissions, listing, teams, teamId, clientId, redirectUri, action }: Props) {
  const [readNames, setReadNames] = useState(false);
  const [listTeams, setListTeams] = useState(false);
  const showTeams = choosePermissions ? readNames : !listing;
  const buttonType = action ? "submit" : "button";
  return <section className="auth-card">
    <h1>{choosePermissions ? "Vad vill du dela?" : listing ? "Dela din laglista?" : "Dela lagmedlemmarnas visningsnamn?"}</h1>
    <p>{choosePermissions ? "Välj vilka läsbehörigheter du vill ge mottagaren." : listing ? "Med teams.list får mottagaren se lagens namn, klubb och sektion för alla lag du har läsbehörighet till vid varje hämtning. Det omfattar även lag du senare får tillgång till." : "Du ger mottagaren läsbehörigheten teams.read för ett lag."}</p>
    <p>Mottagare <strong><bdi>{new URL(redirectUri).host}</bdi></strong></p>
    <p>Klient {clientId}</p>
    <p>Mottagarens returadress: {redirectUri}</p>
    {showTeams && teams?.length === 0 && <p>Du saknar ett aktivt lagmedlemskap med läsbehörighet.</p>}
    <form className="auth-form" method="post" action={action}>
      {choosePermissions && <fieldset>
        <legend>Behörigheter</legend>
        <label><input type="checkbox" name="permission" value="teams.list" checked={listTeams}
          onChange={event => setListTeams(event.target.checked)} /> Visa namn, klubb och sektion för alla lag du får läsa, även framtida lag (teams.list)</label>
        <label><input type="checkbox" name="permission" value="teams.read" checked={readNames}
          onChange={event => setReadNames(event.target.checked)} /> Visa medlemsnamn i ett valt lag (teams.read)</label>
      </fieldset>}
      {showTeams && (teams ? <label>Lag<select name="teamId" required defaultValue="">
        <option disabled value="">Välj lag</option>
        {teams.map(team => <option key={team.id} value={team.id}>{team.name}</option>)}
      </select></label> : <p>Lag {teamId}</p>)}
      <button disabled={(showTeams && teams?.length === 0) || (choosePermissions && !readNames && !listTeams)} className="primary" type={buttonType} name="decision" value="approve">Godkänn läsåtkomst</button>
      <button formNoValidate className="secondary" type={buttonType} name="decision" value="deny">Avbryt</button>
    </form>
  </section>;
}
