import Link from "next/link";
import { redirect } from "next/navigation";
import { ActivityReview } from "@/components/activity-review";
import { getRuntime } from "@/lib/chatgpt/runtime.mjs";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const metadata = { referrer: "no-referrer", robots: { index: false, follow: false } };

async function review(proposal: string, approve: boolean) {
  const runtime = getRuntime();
  if (!runtime) return null;
  const client = await createClient();
  const auth = await client.auth.getUser();
  if (!auth.data.user) redirect("/login?mode=password&next=" + encodeURIComponent("/activities/review?proposal=" + proposal));
  try { return await runtime.reviews.review(client, proposal, approve); }
  catch { return null; }
}

export default async function ActivityReviewPage({ searchParams }: { searchParams: Promise<{ proposal?: string; failed?: string }> }) {
  const { proposal, failed } = await searchParams;
  if (!proposal || proposal.length > 7000) return <main><p>Ogiltigt aktivitetsförslag.</p></main>;
  const result = await review(proposal, false);
  if (!result) return <main><p role="alert">Förslaget har gått ut, ändrats eller är inte tillgängligt för ditt konto. Begär en ny förhandsvisning.</p></main>;
  if ("blocked" in result) return <main><p role="alert">{result.blocked}</p><Link href="/">Till Förena</Link></main>;
  if (result.saved) return <main><h1>Ändringen är sparad</h1><p>{result.message}</p>
    <ul>{result.activities.map(item => <li key={item.id}><Link href={`/activities/${item.id}`}>{item.title} · {item.id}</Link></li>)}</ul>
    <Link href="/">Till Förena</Link></main>;
  async function approve(form: FormData) {
    "use server";
    if (!proposal || form.get("decision") !== "approve") return;
    const result = await review(proposal, true);
    redirect("/activities/review?proposal=" + encodeURIComponent(proposal) + (result ? "" : "&failed=1"));
  }
  return <main className="auth-page">
    {failed && <p role="alert">Ändringen kunde inte bekräftas. Granska förslaget igen.</p>}
    <ActivityReview title={result.title} lines={result.lines} approve={approve} />
  </main>;
}
