import { parseActivityInstant } from "@/lib/activity-time-rules";
import { requireActivityType } from "@/lib/activity-configuration";
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

type Props = { params: Promise<{ activityId: string }> };

export async function GET(_request: Request, { params }: Props) {
  const { activityId } = await params;
  const supabase = await createClient();
  const { data: authData } = await supabase.auth.getUser();
  if (!authData.user) return NextResponse.json({ error: "Du måste logga in" }, { status: 401 });

  const { data: activity } = await supabase.from("activities").select("id, team_id").eq("id", activityId).maybeSingle();
  if (!activity?.team_id) return NextResponse.json({ error: "Aktiviteten kunde inte hittas" }, { status: 404 });
  const { data: allowed } = await supabase.rpc("has_team_permission", { target_team_id: activity.team_id, target_permission: "invitation.manage" });
  if (!allowed) return NextResponse.json({ error: "Du saknar behörighet för laget" }, { status: 403 });

  const [{ data: invitationRows }, { data: membershipRows }] = await Promise.all([
    supabase.from("invitations").select("person_id, response, activity_role, duty_type_id, duty_completed_at, registered_by").eq("activity_id", activityId),
    supabase.from("memberships").select("person_id, role").eq("team_id", activity.team_id).in("role", ["participant", "leader"]).is("ends_on", null),
  ]);
  const personIds = [...new Set((invitationRows ?? []).map((item) => item.person_id))];
  const { data: peopleRows } = personIds.length
    ? await supabase.from("people").select("id, display_name").in("id", personIds)
    : { data: [] };
  const personById = new Map((peopleRows ?? []).map((item) => [item.id, item]));
  const roleByPersonId = new Map((membershipRows ?? []).map((item) => [item.person_id, item.role]));
  const invitees = (invitationRows ?? []).flatMap((item) => {
    const person = personById.get(item.person_id);
    if (!person) return [];
    return [{ personId: person.id, displayName: person.display_name, role: item.activity_role ?? roleByPersonId.get(person.id) ?? "participant", response: item.response, dutyTypeId: item.duty_type_id, dutyCompletedAt: item.duty_completed_at, registeredByLeader: Boolean(item.registered_by) }];
  });
  return NextResponse.json({ invitees });
}

export async function PUT(request: Request, { params }: Props) {
  const { activityId } = await params;
  const body = await request.json().catch(() => null) as { activityTypeId?: string; title?: string; description?: string; gatheringAt?: string | null; responseDueAt?: string; startsAt?: string; endsAt?: string; location?: string } | null;
  const title = body?.title?.trim();
  const startsAt = body?.startsAt ? new Date(body.startsAt) : null;
  const endsAt = body?.endsAt ? new Date(body.endsAt) : null;
  const gatheringAt = body?.gatheringAt ? new Date(body.gatheringAt) : null;
  if (!title || !startsAt || !endsAt || Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime()) || endsAt <= startsAt || (gatheringAt && (Number.isNaN(gatheringAt.getTime()) || gatheringAt > startsAt))) {
    return NextResponse.json({ error: "Ogiltiga aktivitetsuppgifter" }, { status: 400 });
  }
  const supabase = await createClient();
  const { data: authData } = await supabase.auth.getUser();
  if (!authData.user) return NextResponse.json({ error: "Du måste logga in" }, { status: 401 });
  const { data: current } = await supabase.from("activities").select("id, organization_id, team_id, activity_type_id, status, source_kind").eq("id", activityId).maybeSingle();
  if (!current?.team_id) return NextResponse.json({ error: "Aktiviteten kunde inte hittas" }, { status: 404 });
  const { data: allowed } = await supabase.rpc("has_team_permission", { target_team_id: current.team_id, target_permission: "activity.manage" });
  if (!allowed) return NextResponse.json({ error: "Du saknar behörighet för laget" }, { status: 403 });
  if (current.source_kind === "imported") return NextResponse.json({ error: "Importerade aktiviteter måste ändras i källsystemet" }, { status: 409 });
  if (current.status === "cancelled") return NextResponse.json({ error: "En inställd aktivitet kan inte redigeras" }, { status: 409 });
  try {
    if (body?.responseDueAt !== undefined && parseActivityInstant(body.responseDueAt) > startsAt.getTime()) {
      throw new Error("Sista svarstid får inte ligga efter aktivitetsstart.");
    }
    if (body?.activityTypeId && body.activityTypeId !== current.activity_type_id) await requireActivityType(supabase, current.team_id, body.activityTypeId);

  } catch (error) { return NextResponse.json({ error: (error as Error).message }, { status: 400 }); }
  const { data: activity, error } = await supabase.rpc("edit_team_activity", {
    target_team_id: current.team_id, target_activity_id: activityId,
    changes: { title, description: body?.description?.trim() ?? "", location: body?.location?.trim() ?? "",
      startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString(), gatheringAt: gatheringAt?.toISOString() ?? null,
      ...(body?.responseDueAt ? { responseDueAt: body.responseDueAt } : {}),
      ...(body?.activityTypeId ? { activityTypeId: body.activityTypeId } : {}) },
  });
  if (error?.code === "23514") return NextResponse.json({ error: "Kontrollera att kallelse och påminnelser ligger före sista svarstid och att svarstiden är senast vid start." }, { status: 400 });
  if (error || !activity) return NextResponse.json({ error: "Aktiviteten kunde inte uppdateras" }, { status: 500 });
  return NextResponse.json({ activity });
}

export async function DELETE(request: Request, { params }: Props) {
  const { activityId } = await params;
  const body = await request.json().catch(() => null) as { reason?: string; action?: string } | null;
  const supabase = await createClient();
  const { data: authData } = await supabase.auth.getUser();
  if (!authData.user) return NextResponse.json({ error: "Du måste logga in" }, { status: 401 });

  if (body?.action && !["delete", "cancel"].includes(body.action)) return NextResponse.json({ error: "Ogiltig åtgärd" }, { status: 400 });
  const { data: disposition, error } = body?.action
    ? await supabase.rpc("set_activity_disposition", { target_activity_id: activityId, target_action: body.action, target_cancellation_reason: body.reason?.trim() || null })
    : await supabase.rpc("delete_or_cancel_activity", { target_activity_id: activityId, target_cancellation_reason: body?.reason?.trim() || null });

  if (error) {
    if (error.code === "P0002") return NextResponse.json({ error: "Aktiviteten kunde inte hittas" }, { status: 404 });
    if (error.code === "42501") return NextResponse.json({ error: "Du saknar behörighet för laget" }, { status: 403 });
    if (error.code === "55000") return NextResponse.json({ error: "Aktiviteten kan inte tas bort. Skickade kallelser måste bevaras; importerade aktiviteter hanteras i källsystemet." }, { status: 409 });
    return NextResponse.json({ error: "Aktiviteten kunde inte tas bort eller ställas in" }, { status: 500 });
  }

  return NextResponse.json({ disposition });
}

