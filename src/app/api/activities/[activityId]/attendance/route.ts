import { z } from "zod";
import { attendanceSnapshotSchema, type AttendanceSnapshot } from "@/lib/activity-attendance";
import { loadTeamSelectionGroups } from "@/lib/team-selection-groups";
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

type Props = { params: Promise<{ activityId: string }> };

const pageSchema = attendanceSnapshotSchema.pick({
  partial: true, needsReview: true, rosterVersion: true, reportedAt: true,
}).extend({
  nextOffset: z.number().nullable(),
  roster: z.array(z.object({
    personId: z.string(), displayName: z.string(), role: z.string(),
    rsvp: z.string().nullable(), attendance: z.enum(["present", "absent", "unknown"]),
  })),
});

const saveSchema = attendanceSnapshotSchema.pick({ reportedAt: true, rosterVersion: true })
  .partial().extend({ personIds: z.array(z.guid()) });

async function managedActivity(activityId: string) {
  const supabase = await createClient();
  const { data: authData } = await supabase.auth.getUser();
  if (!authData.user) return { error: NextResponse.json({ error: "Du måste logga in" }, { status: 401 }) };
  const { data: activity } = await supabase.from("activities").select("id, organization_id, team_id, starts_at").eq("id", activityId).maybeSingle();
  if (!activity?.team_id || !activity.organization_id) return { error: NextResponse.json({ error: "Aktiviteten kunde inte hittas" }, { status: 404 }) };
  const { data: allowed } = await supabase.rpc("has_team_permission", { target_team_id: activity.team_id, target_permission: "attendance.manage" });
  if (!allowed) return { error: NextResponse.json({ error: "Du saknar behörighet för laget" }, { status: 403 }) };
  return { supabase, authData, activity: { ...activity, team_id: activity.team_id, organization_id: activity.organization_id } };
}

/** Return authorized attendance rows and roster-scoped subgroup shortcuts. */
export async function GET(_request: Request, { params }: Props) {
  const { activityId } = await params;
  const context = await managedActivity(activityId);
  if (context.error) return context.error;
  const { supabase, activity } = context;

  const roster: AttendanceSnapshot["roster"] = [];
  let offset: number | null = 0;
  let reportedAt: string | null = null;
  let partial = false;
  let needsReview = false;
  let rosterVersion: string | undefined;
  do {
    const result = await supabase.rpc("read_activity_attendance", {
      target_team_id: activity.team_id, target_activity_id: activity.id, page_offset: offset,
    });
    const page = pageSchema.safeParse(result.data);
    if (result.error?.code === "42501") return NextResponse.json({ error: "Du saknar åtkomst till närvarolistan." }, { status: 403 });
    if (result.error || !page.success) return NextResponse.json({ error: "Närvarolistan kunde inte läsas." }, { status: 500 });
    if (offset > 0 && (reportedAt !== page.data.reportedAt || rosterVersion !== page.data.rosterVersion)) {
      return NextResponse.json({ error: "Närvarolistan har ändrats. Läs in listan igen." }, { status: 409 });
    }
    rosterVersion = page.data.rosterVersion;
    reportedAt = page.data.reportedAt;
    partial = page.data.partial;
    needsReview = page.data.needsReview;
    roster.push(...page.data.roster.map(row => ({ personId: row.personId, displayName: row.displayName,
      role: row.role, response: row.rsvp, present: row.attendance === "unknown" ? null : row.attendance === "present" })));
    offset = page.data.nextOffset;
  } while (offset !== null);
  const groupResult = await loadTeamSelectionGroups(supabase, activity.team_id)
    .then(groups => ({ groups, error: false })).catch(() => ({ groups: [], error: true }));
  const personIds = new Set(roster.map(row => row.personId));
  return NextResponse.json({
    groupsError: groupResult.error ? "Undergrupperna kunde inte hämtas. Du kan fortfarande välja personer och roller." : null,
    groups: groupResult.groups.map(group => ({ id: group.id, label: group.name, personIds: group.personIds.filter(id => personIds.has(id)) })),
    started: new Date(activity.starts_at).getTime() <= Date.now(), reportedAt, partial, needsReview, rosterVersion,
    roster: roster.sort((a, b) => a.displayName.localeCompare(b.displayName, "sv")),
  } satisfies AttendanceSnapshot);
}

export async function PUT(request: Request, { params }: Props) {
  const { activityId } = await params;
  const context = await managedActivity(activityId);
  if (context.error) return context.error;
  const body = saveSchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "Ogiltigt personurval" }, { status: 400 });
  const { data, error } = await context.supabase.rpc("replace_activity_attendance", {
    target_team_id: context.activity.team_id, target_activity_id: activityId, person_ids: [...new Set(body.data.personIds)],
    expected_roster_version: body.data.rosterVersion,
    expected_reported_at: body.data.reportedAt ?? undefined, check_version: body.data.reportedAt !== undefined,
  });
  if (error) {
    switch (error.code) {
      case "40001": return NextResponse.json({ error: "Rapporten eller deltagarlistan har ändrats. Läs in listan igen." }, { status: 409 });
      case "42501": return NextResponse.json({ error: "Du saknar behörighet att spara hela närvarolistan." }, { status: 403 });
      case "23514": return NextResponse.json({ error: "Ogiltigt personurval." }, { status: 400 });
      case "55000": return NextResponse.json({ error: "Närvaron är låst för den här aktiviteten." }, { status: 422 });
      default: return NextResponse.json({ error: "Närvaron kunde inte sparas. Försök igen senare." }, { status: 500 });
    }
  }
  return NextResponse.json(data);
}
