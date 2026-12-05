import { grantableScopes } from '@/lib/chatgpt/consent-permissions.mjs';
import { notFound } from "next/navigation";
import { TeamReadConsent } from "@/components/team-read-consent";
import { createClient } from "@/lib/supabase/server";
import { getRuntime, oauthUnavailable } from "@/lib/chatgpt/runtime.mjs";

export const dynamic = "force-dynamic";

export default async function ChatGptConsent({ params }: { params: Promise<{ uid: string }> }) {
  const runtime = getRuntime();
  if (!runtime) return <main className="auth-page"><p role="alert">{oauthUnavailable}</p></main>;
  const web = await createClient();
  const { data } = await web.auth.getUser();
  if (!data.user) notFound();
  const consent = await runtime.consentDetails((await params).uid, data.user.id);
  if (!consent) notFound();
  const eligible = await grantableScopes(web, data.user.id, consent.requestedScopes);
  return <main className="auth-page"><TeamReadConsent {...consent} eligible={eligible} /></main>;
}
