import type { NavigationLink } from "./navigation-link";
export function ActivityReview({ title, lines, approve, linkComponent: Link = "a" }: {
  title: string; lines: string[]; approve?: (form: FormData) => Promise<void>; linkComponent?: NavigationLink;
}) {
  return <section className="auth-card">
    <h1>{title}</h1>
    <ul>{lines.map((line, index) => <li key={index}>{line}</li>)}</ul>
    <form action={approve}>
      <button className="primary" name="decision" value="approve" type={approve ? "submit" : "button"}>Godkänn och genomför</button>
    </form>
    <Link href="/">Avbryt</Link>
  </section>;
}
