import type { AssistantDependencies } from "../ai/team-assistant-types";

export async function readTeamMemberNames(supabase: AssistantDependencies["supabase"], teamId: string) {
  const { data, error } = await supabase.from("memberships").select("person_id").eq("team_id", teamId).in("role", ["participant", "leader"]).is("ends_on", null).limit(500);
  if (error) throw new Error("Query failed");
  const ids = [...new Set((data ?? []).map(m => m.person_id))];
  if (!ids.length) return { names: [] };
  const { data: people, error: peopleError } = await supabase.from("people").select("display_name").in("id", ids).order("display_name").limit(500);
  if (peopleError) throw new Error("Query failed");
  return { names: (people ?? []).map(p => p.display_name), truncated: data?.length === 500 };
}
