import { notFound, redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { RotationWorkspace } from "@/components/rotation-workspace";
import { TeamMenu } from "@/components/team-menu";
import { placeData } from "@/lib/activity-places";
import { createClient } from "@/lib/supabase/server";

type Props = { params: Promise<{ organizationSlug: string; teamSlug: string }>; searchParams: Promise<{ activityId?: string }> };

export default async function RotationPage({ params, searchParams }: Props) {
  const { organizationSlug, teamSlug } = await params;
  const { activityId } = await searchParams;
  const home = `/o/${organizationSlug}/t/${teamSlug}`;
  const client = await createClient();
  const { data: { user } } = await client.auth.getUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(home + "/rotation")}`);

  const { data: club } = await client.from("organizations")
    .select("id, slug, name, assistant_name, time_zone").eq("slug", organizationSlug).maybeSingle();
  if (!club) notFound();
  const { data: team } = await client.from("teams")
    .select("id, section_id, slug, name, season")
    .eq("organization_id", club.id).eq("slug", teamSlug).maybeSingle();
  if (!team) notFound();

  const [{ data, error }, roster] = await Promise.all([
    client.rpc("read_activity_places", { target_team_id: team.id }),
    client.rpc("has_team_permission", { target_team_id: team.id, target_permission: "roster.manage" }),
  ]);
  if (error?.code === "42501") notFound();
  const result = placeData.safeParse(data);
  if (error || !result.success) throw new Error("Aktivitetsplatserna kunde inte hämtas.");
  const { data: canEvaluate } = await client.rpc("can_evaluate_players", { target_team_id: team.id });
  const canEditRoster = roster.data === true;
  return <AppShell
    homeHref={home}
    logoutDestination={home}
    accountEmail={user.email}
    organization={{ id: club.id, name: club.name, slug: club.slug, assistantName: club.assistant_name, timeZone: club.time_zone }}
    team={{ id: team.id, organizationId: club.id, sectionId: team.section_id, slug: team.slug, name: team.name, season: team.season }}
    navigation={<TeamMenu canEvaluate={canEvaluate === true} organizationSlug={organizationSlug} teamSlug={teamSlug} teamName={team.name}
      canManageRoster={canEditRoster} leaderView activeItem="rotation" navigationOnly />}
  >
    <main className="content">
      <p className="eyebrow">{team.name}</p>
      <h1>Platser mellan lag</h1>
      <RotationWorkspace key={user.id + team.id} teamId={team.id} initial={result.data} activityId={activityId}
        rosterHref={canEditRoster ? `${home}/members?view=groups` : undefined} />
    </main>
  </AppShell>;
}
