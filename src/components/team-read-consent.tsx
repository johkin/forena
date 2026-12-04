type Props = {
  teamId: string;
  clientId: string;
  redirectUri: string;
  action?: string;
};

export function TeamReadConsent({ teamId, clientId, redirectUri, action }: Props) {
  const buttonType = action ? "submit" : "button";
  return <section className="auth-card">
    <h1>Dela de syntetiska lagmedlemmarnas visningsnamn med ChatGPT?</h1>
    <p>Åtkomsten gäller lag {teamId} med behörigheten teams.read.</p>
    <p>Klient {clientId}</p>
    <p>Återgång till {redirectUri}</p>
    <form className="auth-form" method="post" action={action}>
      <button className="primary" type={buttonType} name="decision" value="approve">Godkänn läsåtkomst</button>
      <button className="secondary" type={buttonType} name="decision" value="deny">Avbryt</button>
    </form>
  </section>;
}
