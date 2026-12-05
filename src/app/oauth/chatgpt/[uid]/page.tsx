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
  const needsInvitationPermission = ["signals.read", "rsvp.summary", "rsvp.invitees"].some(scope => consent.requestedScopes.includes(scope));
  if (!consent.requestedScopes.includes("teams.read") && !needsInvitationPermission) return <main className="auth-page"><TeamReadConsent {...consent} /></main>;
  const signalTeams: { id: string; name: string }[] = [];
  if (needsInvitationPermission) {
    for (let offset = 0; ; offset += 25) {
      const { data: candidates } = await web.from("teams").select("id,name")
        .order("name").order("id").range(offset, offset + 24).throwOnError();
      const permitted = await Promise.all(candidates.map(async team => {
        const permission = await web.rpc("has_team_permission", {
          target_team_id: team.id, target_permission: "invitation.manage",
        }).throwOnError();
        return permission.data ? team : null;
      }));
      signalTeams.push(...permitted.filter(team => team !== null));
      if (candidates.length < 25) break;
    }
    if (!consent.requestedScopes.includes("teams.read")) {
      return <main className="auth-page"><TeamReadConsent {...consent} signalTeams={signalTeams} /></main>;
    }
  }
  const today = new Date().toISOString().slice(0, 10);
  const people = await web.from("people").select("id").eq("user_id", data.user.id).throwOnError();
  const memberships = await web.from("memberships").select("team_id")
    .in("person_id", people.data.map(person => person.id)).in("role", ["leader", "participant"])
    .lte("starts_on", today).or(`ends_on.is.null,ends_on.gte.${today}`).throwOnError();
  const { data: memberTeams } = await web.from("teams").select("id,name")
    .in("id", memberships.data.map(member => member.team_id).filter(id => id !== null)).order("name").throwOnError();
  const candidates = await Promise.all(memberTeams.map(async team => {
    const permission = await web.rpc("has_team_permission", {
      target_team_id: team.id, target_permission: "team.view",
    }).throwOnError();
    return permission.data ? team : null;
  }));
  const teams = candidates.filter(team => team !== null);
  return <main className="auth-page"><TeamReadConsent {...consent} teams={teams} signalTeams={signalTeams} /></main>;
}
