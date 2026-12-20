import { NextResponse } from "next/server";
import { invitationAvailable } from "@/lib/invitation-availability";
import { createClient } from "@/lib/supabase/server";

const headers = { "Cache-Control": "no-store" };

export async function GET(_request: Request, { params }: { params: Promise<{ activityId: string }> }) {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "Logga in för att svara." }, { status: 401, headers });

  const { activityId } = await params;
  const { data: activity, error: activityError } = await supabase.from("activities")
    .select("invitation_send_at").eq("id", activityId).maybeSingle();
  if (activityError || !activity) return NextResponse.json({ error: "Aktiviteten kunde inte hittas." }, { status: 404, headers });
  if (!invitationAvailable(activity.invitation_send_at)) return NextResponse.json({ invitations: [] }, { headers });

  const [own, wards] = await Promise.all([
    supabase.from("people").select("id").eq("user_id", auth.user.id),
    supabase.from("person_guardians").select("person_id").eq("guardian_user_id", auth.user.id),
  ]);
  if (own.error || wards.error) return NextResponse.json({ error: "Kallelserna kunde inte hämtas." }, { status: 500, headers });

  const ids = [...new Set([...own.data.map(person => person.id), ...wards.data.map(link => link.person_id)])];
  if (!ids.length) return NextResponse.json({ invitations: [] }, { headers });

  const [invitations, people] = await Promise.all([
    supabase.from("invitations").select("id, person_id, response, response_comment").eq("activity_id", activityId).in("person_id", ids),
    supabase.from("people").select("id, display_name").in("id", ids),
  ]);
  if (invitations.error || people.error) return NextResponse.json({ error: "Kallelserna kunde inte hämtas." }, { status: 500, headers });

  const names = new Map(people.data.map(person => [person.id, person.display_name]));
  return NextResponse.json({
    invitations: invitations.data.map(invitation => ({ ...invitation, name: names.get(invitation.person_id) ?? "Spelare" })),
  }, { headers });
}
