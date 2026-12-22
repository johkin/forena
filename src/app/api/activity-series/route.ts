import { createTeamActivities } from "@/lib/create-team-activities";
import { requireActivityType } from "@/lib/activity-configuration";
import { activityDeadlineRule, buildInvitationSchedule, prepareInvitationSchedule } from "@/lib/activity-schedule";
import { normalizeActivityTimingRules } from "@/lib/activity-time-rules";
import { NextResponse } from "next/server";
import { responseDeadline, previewRuleWeeklySeries, previewWeeklySeries, type ResponseDueRule, type SeriesPreviewInput } from "@/lib/activity-series";
import { createClient } from "@/lib/supabase/server";
import { validateAudienceSelection, type AudienceSelection } from "@/lib/invitation-audience";

type CreateSeriesBody = SeriesPreviewInput & {
  teamId?: string;
  activityTypeId?: string;
  timingRules?: unknown;
  reminderMinutesBeforeDueList?: number[];
  title?: string;
  description?: string;
  location?: string;
  invitationAudience?: "players" | "leaders" | "group" | "selection";
  invitationGroupId?: string;
  invitationSelection?: AudienceSelection;
  invitationSendMinutesBefore?: number;
  responseDueRule?: ResponseDueRule;
  reminderMinutesBeforeDue?: number;
};

export async function POST(request: Request) {
  const body = await request.json().catch(() => null) as CreateSeriesBody | null;
  const title = body?.title?.trim();
  if (!body?.teamId || !title || !body.startsOn || !body.endsOn || !body.startTime) {
    return NextResponse.json({ error: "Ogiltiga uppgifter för aktivitetsserien" }, { status: 400 });
  }

  const supabase = await createClient();
  const { data: authData } = await supabase.auth.getUser();
  if (!authData.user) return NextResponse.json({ error: "Du måste logga in" }, { status: 401 });

  const { data: team } = await supabase.from("teams").select("id, organization_id").eq("id", body.teamId).maybeSingle();
  if (!team) return NextResponse.json({ error: "Laget kunde inte hittas" }, { status: 404 });

  const { data: organization } = await supabase.from("organizations").select("time_zone").eq("id", team.organization_id).single();
  const timeZone = organization?.time_zone;
  if (!timeZone) return NextResponse.json({ error: "Föreningen kunde inte hittas" }, { status: 404 });

  const { data: allowed } = await supabase.rpc("has_team_permission", { target_team_id: team.id, target_permission: "activity.manage" });
  if (!allowed) return NextResponse.json({ error: "Du saknar behörighet för laget" }, { status: 403 });

  if (body.invitationAudience) {
    const { data: canManageInvitations } = await supabase.rpc("has_team_permission", {
      target_team_id: team.id,
      target_permission: "invitation.manage",
    });
    if (!canManageInvitations) return NextResponse.json({ error: "Du saknar behörighet att hantera kallelser" }, { status: 403 });
  }

  let activityType;
  let occurrences;
  let responseDueRule: ResponseDueRule;
  try {
    activityType = await requireActivityType(supabase, team.id, body.activityTypeId);
    responseDueRule = activityDeadlineRule(body, activityType.defaults.rules.responseDueRule);
    const dates = body.timingRules !== undefined
      ? previewRuleWeeklySeries({ ...body, timeZone, scheduled: Boolean(body.invitationAudience), rules: normalizeActivityTimingRules(body.timingRules) })
      : previewWeeklySeries({ ...body, timeZone });
    occurrences = dates.map(item => ({ ...item, responseDueAt: responseDeadline(item.startsAt, timeZone, responseDueRule) }));
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Serien kunde inte beräknas" }, { status: 400 });
  }

  const invitationAudience = body.invitationAudience;
  const invitationGroupId = body.invitationGroupId;
  let selection: AudienceSelection | undefined;
  if (invitationAudience === "selection") {
    try { selection = await validateAudienceSelection(supabase, team.id, body.invitationSelection); }
    catch (error) { return NextResponse.json({ error: (error as Error).message }, { status: 400 }); }
  }

  if (invitationAudience === "group") {
    if (!invitationGroupId) return NextResponse.json({ error: "Välj en undergrupp" }, { status: 400 });
    const { data: group } = await supabase
      .from("team_groups")
      .select("id")
      .eq("id", invitationGroupId)
      .eq("team_id", team.id)
      .maybeSingle();
    if (!group) return NextResponse.json({ error: "Undergruppen kunde inte hittas" }, { status: 400 });
  } else if (invitationGroupId) {
    return NextResponse.json({ error: "Undergrupp kan bara användas som målgrupp" }, { status: 400 });
  }

  let schedules: ReturnType<typeof buildInvitationSchedule>[] = [];
  if (invitationAudience) {
    try {
      const now = Date.now();
      schedules = occurrences.map(item => {
        const schedule = buildInvitationSchedule(item.startsAt, timeZone, { ...body, responseDueRule });
        return prepareInvitationSchedule(schedule, now);
      });
    } catch (error) {
      return NextResponse.json({ error: error instanceof Error ? error.message : "Kallelseschemat är ogiltigt" }, { status: 400 });
    }
  }

  const recurrenceRule = {
    frequency: "weekly",
    weekdays: body.weekdays,
    startTime: body.startTime,
    gatheringMinutesBefore: body.gatheringMinutesBefore,
    timeZone,
    invitationSendMinutesBefore: body.invitationSendMinutesBefore ?? 10080,
    responseDueRule,
    reminderMinutesBeforeDue: body.reminderMinutesBeforeDue ?? 1440,
    invitationAudience: invitationAudience ?? null,
    invitationGroupId: invitationAudience === "group" ? invitationGroupId ?? null : null,
    invitationSelection: selection ?? null,
  };

  if (!invitationAudience) {
    const created = await createTeamActivities(supabase, team.id, activityType.id,
      { title, description: body.description?.trim() ?? "", location: body.location?.trim() ?? "" }, occurrences,
      { startsOn: body.startsOn, endsOn: body.endsOn, rule: recurrenceRule });
    return created ? NextResponse.json(created, { status: 201 })
      : NextResponse.json({ error: "Aktivitetsserien kunde inte sparas" }, { status: 500 });
  }
  const { data: series, error: seriesError } = await supabase.from("activity_series").insert({
    organization_id: team.organization_id,
    team_id: team.id,
    activity_type_id: activityType.id,
    title,
    location: body.location?.trim() ?? "",
    recurrence_rule: recurrenceRule,
    starts_on: body.startsOn,
    ends_on: body.endsOn,
    status: "published",
    created_by: authData.user.id,
  }).select("id").single();

  if (seriesError || !series) {
    return NextResponse.json({ error: "Aktivitetsserien kunde inte sparas" }, { status: 500 });
  }

  const { data: activities, error: activitiesError } = await supabase.from("activities").insert(
    occurrences.map((item, index) => ({
      organization_id: team.organization_id,
      team_id: team.id,
      activity_type_id: activityType.id,
      series_id: series.id,
      title,
      description_markdown: body.description?.trim() ?? "",
      gathering_at: item.gatheringAt,
      starts_at: item.startsAt,
      ends_at: item.endsAt,
      location: body.location?.trim() ?? "",
      status: "published" as const,
      invitation_send_at: schedules[index]?.invitationSendAt ?? null,
      response_due_at: item.responseDueAt,
      reminder_send_at: null,
      reminder_send_ats: schedules[index]?.reminderSendAts ?? null,
      invitation_audience_kind: invitationAudience ?? null,
      invitation_group_id: invitationAudience === "group" ? invitationGroupId ?? null : null,
      ...(selection ? { invitation_audience_roles: selection.roles, invitation_audience_group_ids: selection.groupIds, invitation_audience_responsibility_type_ids: selection.responsibilityTypeIds } : {}),
      created_by: authData.user.id,
    })),
  ).select("id, organization_id, team_id, title, gathering_at, starts_at, ends_at, location, series_id, status, invitation_send_at, response_due_at, reminder_send_at");

  if (activitiesError || !activities) {
    await supabase.from("activity_series").delete().eq("id", series.id);
    return NextResponse.json({ error: "Seriens aktiviteter kunde inte sparas" }, { status: 500 });
  }

  if (invitationAudience) {
    const events = activities.flatMap((activity, index) => {
      const schedule = schedules[index];
      if (!schedule) return [];
      return [
        {
          organization_id: team.organization_id,
          activity_id: activity.id,
          event_type: "invitation_scheduled" as const,
          recipient_count: null,
          metadata: { scheduledAt: schedule.invitationSendAt, audience: invitationAudience, groupId: invitationGroupId ?? null },
          created_by: authData.user.id,
        },
        ...(schedule.reminderSendAt ? [{
          organization_id: team.organization_id,
          activity_id: activity.id,
          event_type: "reminder_scheduled" as const,
          recipient_count: null,
          metadata: { scheduledAt: schedule.reminderSendAt },
          created_by: authData.user.id,
        }] : []),
      ];
    });

    if (events.length) await supabase.from("activity_events").insert(events);
  }

  return NextResponse.json({ seriesId: series.id, activities }, { status: 201 });
}
