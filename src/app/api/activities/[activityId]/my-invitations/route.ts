import { NextResponse } from "next/server";
import { invitationAvailable } from "@/lib/invitation-availability";
import { readMyActivityPlaces } from "@/data/my-activity-places";
import { createClient } from "@/lib/supabase/server";

const headers = { "Cache-Control": "no-store" };

export async function GET(_request: Request, { params }: { params: Promise<{ activityId: string }> }) {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "Logga in för att svara." }, { status: 401, headers });

  const { activityId } = await params;
  const { data: activity, error: activityError } = await supabase.from("activities")
    .select("invitation_send_at, response_due_at").eq("id", activityId).maybeSingle();
  if (activityError || !activity) return NextResponse.json({ error: "Aktiviteten kunde inte hittas." }, { status: 404, headers });
  if (!invitationAvailable(activity.invitation_send_at)) return NextResponse.json({ invitations: [] }, { headers });

  const [own, wards] = await Promise.all([
    supabase.from("people").select("id").eq("user_id", auth.user.id),
    supabase.from("person_guardians").select("person_id").eq("guardian_user_id", auth.user.id),
  ]);
  if (own.error || wards.error) return NextResponse.json({ error: "Kallelserna kunde inte hämtas." }, { status: 500, headers });

  const ids = [...new Set([...own.data.map(person => person.id), ...wards.data.map(link => link.person_id)])];
  if (!ids.length) return NextResponse.json({ invitations: [] }, { headers });

  const [invitations, people, places] = await Promise.all([
    supabase.from("invitations").select("id, person_id, response, response_comment").eq("activity_id", activityId).in("person_id", ids),
    supabase.from("people").select("id, display_name").in("id", ids),
    readMyActivityPlaces(supabase).catch(() => null),
  ]);
  if (invitations.error || people.error || !places) return NextResponse.json({ error: "Kallelserna kunde inte hämtas." }, { status: 500, headers });

  const names = new Map(people.data.map(person => [person.id, person.display_name]));
  const byPerson = new Map(places.filter(place => place.activityId === activityId).map(place => [place.personId, place]));
  return NextResponse.json({
    invitations: invitations.data.flatMap(invitation => {
      const place = byPerson.get(invitation.person_id);
      if (place && !place.invited) return [];
      return [{ ...invitation, name: names.get(invitation.person_id) ?? "Spelare",
        responseDueAt: place?.responseDueAt ?? activity.response_due_at, placeReleased: place?.released }];
    }),
  }, { headers });
}
