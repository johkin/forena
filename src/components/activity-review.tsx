import Link from "next/link";
export function ActivityReview({ title, lines, approve }: {
  title: string; lines: string[]; approve?: (form: FormData) => Promise<void>;
}) {
  return <section className="auth-card">
    <h1>{title}</h1>
    <ul>{lines.map((line, index) => <li key={index}>{line}</li>)}</ul>
    <form action={approve}>
      <button className="primary" name="decision" value="approve" type={approve ? "submit" : "button"}>Godkänn och genomför</button>
    </form>
    <Link href="/" prefetch={false}>Avbryt</Link>
  </section>;
}
