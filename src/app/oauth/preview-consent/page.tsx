import { notFound } from "next/navigation";
import { TeamReadConsent } from "@/components/team-read-consent";

export const dynamic = "force-dynamic";

type Parameters = Record<string, string | string[] | undefined>;

// Rendered over loopback for the preview issuer. Only the issuer accepts decisions.
export default async function PreviewConsentPage({ searchParams }: { searchParams: Promise<Parameters> }) {
  if (process.env.FORENA_SYNTHETIC_PREVIEW !== "enabled" || process.env.VERCEL) notFound();
  const { team, client, callback, interaction } = await searchParams;
  if (typeof team !== "string" || typeof client !== "string" || typeof callback !== "string" ||
      !URL.canParse(callback) || typeof interaction !== "string" || !/^[A-Za-z0-9_-]+$/.test(interaction)) notFound();
  return <main className="auth-page">
    <TeamReadConsent teamId={team} clientId={client} redirectUri={callback} action={`/interaction/${interaction}`} />
  </main>;
}
