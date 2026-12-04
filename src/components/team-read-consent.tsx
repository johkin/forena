type Props = {
  listing?: boolean;
  teamId?: string;
  teams?: { id: string; name: string }[];
  clientId: string;
  redirectUri: string;
  action?: string;
};

export function TeamReadConsent({ listing, teams, teamId, clientId, redirectUri, action }: Props) {
  const buttonType = action ? "submit" : "button";
  return <section className="auth-card">
    <h1>{listing ? "Dela din laglista?" : "Dela lagmedlemmarnas visningsnamn?"}</h1>
    <p>{listing ? "Med teams.list får mottagaren se lagens namn, klubb och sektion för alla lag du har läsbehörighet till vid varje hämtning. Det omfattar även lag du senare får tillgång till." : "Du ger mottagaren läsbehörigheten teams.read för ett lag."}</p>
    <p>Mottagare <strong><bdi>{new URL(redirectUri).host}</bdi></strong></p>
    <p>Klient {clientId}</p>
    <p>Mottagarens returadress: {redirectUri}</p>
    {teams?.length === 0 && <p>Du saknar ett aktivt lagmedlemskap med läsbehörighet.</p>}
    <form className="auth-form" method="post" action={action}>
      {teams ? <label>Lag<select name="teamId" required defaultValue="">
        <option disabled value="">Välj lag</option>
        {teams.map(team => <option key={team.id} value={team.id}>{team.name}</option>)}
      </select></label> : !listing && <p>Lag {teamId}</p>}
      <button disabled={teams?.length === 0} className="primary" type={buttonType} name="decision" value="approve">Godkänn läsåtkomst</button>
      <button formNoValidate className="secondary" type={buttonType} name="decision" value="deny">Avbryt</button>
    </form>
  </section>;
}
