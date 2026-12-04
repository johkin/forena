type Props = {
  teamId?: string;
  teams?: { id: string; name: string }[];
  clientId: string;
  redirectUri: string;
  action?: string;
};

export function TeamReadConsent({ teams, teamId, clientId, redirectUri, action }: Props) {
  const buttonType = action ? "submit" : "button";
  return <section className="auth-card">
    <h1>Dela lagmedlemmarnas visningsnamn?</h1>
    <p>Du ger mottagaren läsbehörigheten teams.read för ett lag.</p>
    <p>Mottagare <strong><bdi>{new URL(redirectUri).host}</bdi></strong></p>
    <p>Klient {clientId}</p>
    <p>Mottagarens returadress: {redirectUri}</p>
    {teams?.length === 0 && <p>Du saknar ett aktivt lagmedlemskap med läsbehörighet.</p>}
    <form className="auth-form" method="post" action={action}>
      {teams ? <label>Lag<select name="teamId" required defaultValue="">
        <option disabled value="">Välj lag</option>
        {teams.map(team => <option key={team.id} value={team.id}>{team.name}</option>)}
      </select></label> : <p>Lag {teamId}</p>}
      <button disabled={teams?.length === 0} className="primary" type={buttonType} name="decision" value="approve">Godkänn läsåtkomst</button>
      <button formNoValidate className="secondary" type={buttonType} name="decision" value="deny">Avbryt</button>
    </form>
  </section>;
}
