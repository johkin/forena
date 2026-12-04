import { notFound } from "next/navigation";
import { TeamReadConsent } from "@/components/team-read-consent";
import { createClient } from "@/lib/supabase/server";
import { getRuntime } from "@/lib/chatgpt/runtime.mjs";

export const dynamic = "force-dynamic";

export default async function ChatGptConsent({ params }: { params: Promise<{ uid: string }> }) {
  if (process.env.FORENA_CHATGPT_ENABLED !== "true") notFound();
  const { data } = await (await createClient()).auth.getUser();
  if (!data.user) notFound();
  const consent = await getRuntime().consentDetails((await params).uid, data.user.id);
  if (!consent) notFound();
  return <main className="auth-page"><TeamReadConsent {...consent} /></main>;
}
