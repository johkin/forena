import { notFound, redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { PlayerEvaluation } from "@/capabilities/player-evaluation/player-evaluation";
import { TeamMenu } from "@/components/team-menu";

import { createClient } from "@/lib/supabase/server";

type Props = {
  params: Promise<{ organizationSlug: string; teamSlug: string }>;
};

export default async function EvaluationPage({ params }: Props) {
  const { organizationSlug, teamSlug } = await params;
  const home = `/o/${organizationSlug}/t/${teamSlug}`;
  const client = await createClient();
  const {
    data: { user },
  } = await client.auth.getUser();
  if (!user)
    redirect(`/login?next=${encodeURIComponent(home + "/evaluation")}`);

  const { data: club } = await client
    .from("organizations")
    .select("id, slug, name, assistant_name, time_zone")
    .eq("slug", organizationSlug)
    .maybeSingle();
  if (!club) notFound();
  const { data: team } = await client
    .from("teams")
    .select("id, section_id, slug, name, season")
    .eq("organization_id", club.id)
    .eq("slug", teamSlug)
    .maybeSingle();
  if (!team) notFound();

  const [{ data, error }, roster] = await Promise.all([
    client.rpc("can_evaluate_players", { target_team_id: team.id }),
    client.rpc("has_team_permission", {
      target_team_id: team.id,
      target_permission: "roster.manage",
    }),
  ]);
  if (error) throw new Error("Behörigheten kunde inte kontrolleras.");
  if (!data) notFound();
  const canEditRoster = roster.data === true;
  return (
    <AppShell
      homeHref={home}
      logoutDestination={home}
      accountEmail={user.email}
      organization={{
        id: club.id,
        name: club.name,
        slug: club.slug,
        assistantName: club.assistant_name,
        timeZone: club.time_zone,
      }}
      team={{
        id: team.id,
        organizationId: club.id,
        sectionId: team.section_id,
        slug: team.slug,
        name: team.name,
        season: team.season,
      }}
      navigation={
        <TeamMenu
          organizationSlug={organizationSlug}
          teamSlug={teamSlug}
          teamName={team.name}
          canManageRoster={canEditRoster}
          leaderView
          canEvaluate
          activeItem="evaluation"
          navigationOnly
        />
      }
    >
      <main className="content">
        <p className="eyebrow">{team.name}</p>
        <PlayerEvaluation key={user.id + team.id} teamId={team.id} />
      </main>
    </AppShell>
  );
}
