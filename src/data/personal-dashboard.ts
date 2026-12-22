import { calendarMonthBounds, type CalendarScope } from "@/lib/personal-calendar";
import type { FamilyActivity, Organization, Team } from "@/domain/club";
import { createClient } from "@/lib/supabase/server";
import { invitationAvailable } from "@/lib/invitation-availability";
import { activityDateKey } from "@/lib/activity-range";
import { readMyActivityPlaces } from "./my-activity-places";

export type PersonalActivity = FamilyActivity & { organization: Organization; attendance?: "present" | "absent" | "unknown" };
export type PersonalTeam = { team: Team; organization: Organization; roles: string[] };
export type PersonalOrganization = Organization & { role?: "owner" | "admin" | "leader" | "member" };
export type PersonalDashboardData = {
  accountEmail?: string;
  accountId: string;
  calendarScope?: CalendarScope;
  activities: PersonalActivity[];
  teams: PersonalTeam[];
  organizations: PersonalOrganization[];
  referenceTime: string;
};

const jwtFailureCategories = new Map([
  ["JWT not in audience", "audience"],
  ["JWT issued at future", "iat"],
  ["JWT not yet valid", "nbf"],
  ["JWT expired", "exp"],
  ["Parsing claims failed", "parse"],
  ["The JWT 'exp' claim must be a number", "parse"],
  ["The JWT 'nbf' claim must be a number", "parse"],
  ["The JWT 'iat' claim must be a number", "parse"],
  ["The JWT 'aud' claim must be a string or an array of strings", "parse"],
]);

export function createPersonalPageReader() {
  let reported = false;
  /** Exact counts avoid treating a server-side row limit as the end of the list. */
  return async function readPersonalPages<T>(page: (from: number, to: number) => PromiseLike<{ data: T[] | null; count: number | null; error: unknown }>): Promise<T[]> {
    const rows: T[] = [];
    for (;;) {
      const result = await page(rows.length, rows.length + 499);
      const error = result.error;
      if (!reported && error && typeof error === "object" && "code" in error && error.code === "PGRST303") {
        reported = true;
        const message = "message" in error ? error.message : undefined;
        const category = typeof message === "string" ? jwtFailureCategories.get(message) : undefined;
        console.warn("PGRST303", category ?? "unknown");
      }
      if (result.error || result.count === null || !result.data) throw new Error("Din översikt kunde inte hämtas.");
      rows.push(...result.data);
      if (rows.length > 20000) throw new Error("Din översikt kunde inte hämtas fullständigt.");
      if (rows.length >= result.count) return rows;
      if (!result.data.length) throw new Error("Din översikt kunde inte hämtas fullständigt.");
    }
  };
}

async function readIds<T>(ids: string[], read: (ids: string[]) => Promise<T[]>): Promise<T[]> {
  const rows: T[] = [];
  const unique = [...new Set(ids)];
  for (let i = 0; i < unique.length; i += 100) rows.push(...await read(unique.slice(i, i + 100)));
  return rows;
}

async function getPersonalScope() {
  const supabase = await createClient(); // Caller session, never service role.
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError || !auth.user) return null;
  const userId = auth.user.id;
  const referenceTime = new Date().toISOString();
  const readPersonalPages = createPersonalPageReader();
  const [ownPeople, guardians, organizationMemberships] = await Promise.all([
    readPersonalPages((from, to) => supabase.from("people").select("id, organization_id", { count: "exact" }).eq("user_id", userId).order("id").range(from, to)),
    readPersonalPages((from, to) => supabase.from("person_guardians").select("person_id, organization_id", { count: "exact" }).eq("guardian_user_id", userId).order("person_id").range(from, to)),
    readPersonalPages((from, to) => supabase.from("organization_members").select("organization_id, role", { count: "exact" }).eq("user_id", userId).order("organization_id").range(from, to)),
  ]);
  const ownIds = new Set(ownPeople.map(person => person.id));
  const personIds = [...new Set([...ownIds, ...guardians.map(link => link.person_id)])];
  const organizationIds = [...new Set([...organizationMemberships.map(m => m.organization_id), ...ownPeople.map(p => p.organization_id), ...guardians.map(g => g.organization_id)])];
  return { supabase, readPersonalPages, user: auth.user, referenceTime, ownIds, personIds, organizationIds, organizationMemberships };
}

type PersonalScope = NonNullable<Awaited<ReturnType<typeof getPersonalScope>>>;

async function readMemberships(scope: PersonalScope) {
  const { supabase, readPersonalPages, ownIds, personIds, organizationIds, organizationMemberships } = scope;
  const [organizations, memberships, access] = await Promise.all([
    readIds(organizationIds, ids => readPersonalPages((from, to) => supabase.from("organizations").select("id, slug, name, assistant_name, time_zone", { count: "exact" }).in("id", ids).order("id").range(from, to))),
    readIds(personIds, ids => readPersonalPages((from, to) => supabase.from("memberships").select("id, person_id, team_id, role, starts_on, ends_on", { count: "exact" }).in("person_id", ids).order("id").range(from, to))),
    readIds([...ownIds], ids => readPersonalPages((from, to) => supabase.from("team_access_assignments").select("id, team_id, person_id, starts_on, ends_on", { count: "exact" }).in("person_id", ids).order("id").range(from, to))),
  ]);
  const organizationById = new Map<string, Organization>(organizations.map(o => [o.id, { id: o.id, slug: o.slug, name: o.name, assistantName: o.assistant_name, timeZone: o.time_zone }]));
  const organizationRoleById = new Map(organizationMemberships.map(membership => [membership.organization_id, membership.role]));
  const personalOrganizations: PersonalOrganization[] = [...organizationById.values()].map(organization => ({ ...organization, role: organizationRoleById.get(organization.id) }));
  personalOrganizations.sort((a, b) => a.name.localeCompare(b.name, "sv"));
  const relatedTeamIds = [...memberships.flatMap(m => m.team_id ? [m.team_id] : []), ...access.map(a => a.team_id)];
  return { organizationById, organizations: personalOrganizations, memberships, access, relatedTeamIds };
}

async function readTeams(scope: PersonalScope, relations: Awaited<ReturnType<typeof readMemberships>>, activityTeamIds: string[] = []) {
  const { supabase, readPersonalPages, referenceTime, ownIds } = scope;
  const { organizationById, memberships, access, relatedTeamIds } = relations;
  const teamIds = [...relatedTeamIds, ...activityTeamIds];
  const teamRows = await readIds(teamIds, ids => readPersonalPages((from, to) => supabase.from("teams").select("id, organization_id, section_id, slug, name, season", { count: "exact" }).in("id", ids).order("id").range(from, to)));
  const teamById = new Map<string, Team>(teamRows.map(t => [t.id, { id: t.id, organizationId: t.organization_id, sectionId: t.section_id, slug: t.slug, name: t.name, season: t.season }]));
  const teams: PersonalTeam[] = [...teamById.values()].flatMap(team => {
    const organization = organizationById.get(team.organizationId);
    if (!organization) return [];
    const today = activityDateKey(referenceTime, organization.timeZone ?? "Europe/Stockholm");
    const active = (row: { starts_on: string; ends_on: string | null }) => row.starts_on <= today && (!row.ends_on || row.ends_on >= today);
    const roles = new Set<string>();
    for (const membership of memberships.filter(m => m.team_id === team.id && active(m))) {
      if (!ownIds.has(membership.person_id)) roles.add("Målsman");
      else roles.add(membership.role === "leader" ? "Ledare" : membership.role === "participant" ? "Spelare" : "Medlem");
    }
    if (access.some(a => a.team_id === team.id && active(a))) roles.add("Lagåtkomst");
    return roles.size ? [{ team, organization, roles: [...roles] }] : [];
  }).sort((a, b) => a.organization.name.localeCompare(b.organization.name, "sv") || a.team.name.localeCompare(b.team.name, "sv"));
  return { teamById, teams };
}

export async function getPersonalTeams() {
  const scope = await getPersonalScope();
  if (!scope) return null;
  const relations = await readMemberships(scope);
  const { teams } = await readTeams(scope, relations);
  return { accountId: scope.user.id, referenceTime: scope.referenceTime, organizations: relations.organizations, teams };
}

export async function getPersonalDashboard(month?: string): Promise<PersonalDashboardData | null> {
  const bounds = month ? calendarMonthBounds(month) : undefined;
  const scope = await getPersonalScope();
  if (!scope) return null;
  const { supabase, readPersonalPages, user, referenceTime, ownIds, personIds, organizationIds } = scope;
  const [relations, people, invitations, dutyLinks, places] = await Promise.all([
    readMemberships(scope),
    readIds(personIds, ids => readPersonalPages((from, to) => supabase.from("people").select("id, organization_id, display_name", { count: "exact" }).in("id", ids).order("id").range(from, to))),
    readIds(personIds, ids => readPersonalPages((from, to) => supabase.from("invitations").select("id, organization_id, activity_id, person_id, response", { count: "exact" }).in("person_id", ids).order("id").range(from, to))),
    Promise.all(organizationIds.map(id => readPersonalPages((from, to) => supabase.rpc("my_activity_duty_links", { target_organization_id: id }, { count: "exact" }).order("activity_id").order("person_id").range(from, to)))).then(groups => groups.flat()),
    readMyActivityPlaces(supabase),
  ]);
  const { organizationById, organizations, memberships, access, relatedTeamIds } = relations;
  const activityIds = [...invitations.map(i => i.activity_id), ...dutyLinks.map(d => d.activity_id)];
  const activityColumns = "id, organization_id, team_id, activity_type_id, title, description_markdown, gathering_at, starts_at, ends_at, location, status, series_id, invitation_send_at, response_due_at, invitation_audience_kind, invitation_audience_roles, invitation_audience_group_ids, invitation_audience_responsibility_type_ids" as const;
  // Caller RLS remains in force. Team membership broadens the calendar, never the reply roster.
  const readActivities = (field: "id" | "team_id", ids: string[]) => readPersonalPages((from, to) => {
    const query = supabase.from("activities").select(activityColumns, { count: "exact" }).in(field, ids);
    const dated = bounds ? query.in("status", ["published", "cancelled"]).lt("starts_at", bounds.until).gt("ends_at", bounds.from)
      : query.eq("status", "published").gte("ends_at", referenceTime);
    return dated.order("id").range(from, to);
  });
  const [linkedActivities, teamActivities] = await Promise.all([
    readIds(activityIds, ids => readActivities("id", ids)),
    readIds(relatedTeamIds, ids => readActivities("team_id", ids)),
  ]);
  const activityRows = [...new Map([...linkedActivities, ...teamActivities].map(a => [a.id, a])).values()];
  const activityTeamIds = activityRows.flatMap(a => a.team_id ? [a.team_id] : []);
  const [{ teamById, teams }, audiences] = await Promise.all([
    readTeams(scope, relations, activityTeamIds),
    month ? readIds(activityRows.map(a => a.id), ids => readPersonalPages((from, to) =>
      supabase.rpc("calendar_activity_audiences", { target_activity_ids: ids }, { count: "exact" }).order("activity_id").range(from, to),
    )) : [],
  ]);
  const leaderActivityIds = new Set(audiences.filter(row => row.leaders_only).map(row => row.activity_id));
  const peopleById = new Map(people.map(p => [p.id, p]));
  const invitationByKey = new Map(invitations.map(i => [`${i.activity_id}:${i.person_id}`, i]));
  const dutyKeys = new Set(dutyLinks.map(d => `${d.activity_id}:${d.person_id}`));
  const now = Date.parse(referenceTime);
  const existingActivities: PersonalActivity[] = activityRows.flatMap(a => {
    const organization = organizationById.get(a.organization_id);
    const team = a.team_id ? teamById.get(a.team_id) : undefined;
    if (!organization || !team || team.organizationId !== organization.id) return [];
    const date = activityDateKey(a.starts_at, organization.timeZone ?? "Europe/Stockholm");
    const coversDate = (row: { starts_on: string; ends_on: string | null }) => row.starts_on <= date && (!row.ends_on || row.ends_on >= date);
    const leadersOnly = leaderActivityIds.has(a.id) || a.invitation_audience_kind === "leaders" || (a.invitation_audience_kind === "selection"
      && a.invitation_audience_roles?.length === 1 && a.invitation_audience_roles[0] === "leader"
      && !a.invitation_audience_group_ids?.length && !a.invitation_audience_responsibility_type_ids?.length);
    const invitationsVisible = invitationAvailable(a.invitation_send_at, now);
    const activity: FamilyActivity["activity"] = {
      id: a.id, organizationId: a.organization_id, teamId: team.id, activityTypeId: a.activity_type_id,
      title: a.title, description: a.description_markdown, gatheringAt: a.gathering_at ?? undefined,
      startsAt: a.starts_at, endsAt: a.ends_at, location: a.location, status: a.status,
      seriesId: a.series_id ?? undefined, invitationSendAt: a.invitation_send_at ?? undefined, responseDueAt: a.response_due_at ?? undefined,
    };
    return personIds.flatMap(personId => {
      const person = peopleById.get(personId);
      if (!person || person.organization_id !== organization.id) return [];
      if (month && leadersOnly && !ownIds.has(personId)) return [];
      const key = `${a.id}:${personId}`;
      const invitation = invitationByKey.get(key);
      const hasDutyAssignment = dutyKeys.has(key);
      if (!invitation && !hasDutyAssignment) {
        const belongsToTeam = memberships.some(m => m.person_id === personId && m.team_id === team.id && coversDate(m)) ||
          access.some(link => link.person_id === personId && link.team_id === team.id && coversDate(link));
        if (!belongsToTeam) return [];
      }
      return [{ organization, team, activity, hasDutyAssignment,
        member: { id: person.id, organizationId: person.organization_id, displayName: person.display_name },
        invitation: invitation && invitationsVisible ? { id: invitation.id, organizationId: invitation.organization_id, activityId: a.id, memberId: personId, response: invitation.response } : undefined,
      }];
    });
  });
  // A reserved place precedes its invitation and does not grant access to the host team.
  // Overlay by person as a replacement can have a different deadline from a sibling.
  const byPerson = new Map(existingActivities.map(item => [`${item.activity.id}:${item.member.id}`, item]));
  for (const place of places) {
    if (bounds ? Date.parse(place.startsAt) >= Date.parse(bounds.until) || Date.parse(place.endsAt) <= Date.parse(bounds.from)
      : Date.parse(place.endsAt) <= now) continue;
    const organization = organizationById.get(place.organizationId);
    const person = peopleById.get(place.personId);
    if (!organization || !person || person.organization_id !== organization.id) continue;
    const key = `${place.activityId}:${person.id}`;
    const existing = byPerson.get(key);
    const team = teamById.get(place.teamId) ?? {
      id: place.teamId, name: place.teamName, slug: place.teamSlug, season: place.season,
      sectionId: place.sectionId, organizationId: organization.id,
    };
    if (team.organizationId !== organization.id) continue;
    teamById.set(team.id, team);
    const activity: FamilyActivity["activity"] = existing?.activity ?? {
      id: place.activityId, organizationId: organization.id, teamId: team.id, status: "published",
      title: place.title, startsAt: place.startsAt, endsAt: place.endsAt,
      location: place.location, invitationSendAt: place.invitationSendAt ?? undefined,
    };
    const invitation = place.invited ? invitationByKey.get(key) : undefined;
    byPerson.set(key, {
      organization, team, placeStatus: place.released ? "released" : place.invited ? "invited" : "reserved", hasDutyAssignment: dutyKeys.has(key),
      member: { id: person.id, organizationId: organization.id, displayName: person.display_name },
      activity: { ...activity, responseDueAt: place.responseDueAt ?? activity.responseDueAt },
      invitation: invitation ? { id: invitation.id, organizationId: organization.id, activityId: activity.id,
        memberId: person.id, response: invitation.response } : undefined,
    });
  }
  const calendarItems = [...byPerson.values()].sort((a, b) => Date.parse(a.activity.startsAt) - Date.parse(b.activity.startsAt) || a.activity.id.localeCompare(b.activity.id));
  const calendarScope: CalendarScope = {
    people: people.filter(person => !ownIds.has(person.id) || memberships.some(m => {
      const today = activityDateKey(referenceTime, organizationById.get(person.organization_id)?.timeZone ?? "Europe/Stockholm");
      return m.person_id === person.id && ["leader", "participant"].includes(m.role) && m.starts_on <= today && (!m.ends_on || m.ends_on >= today);
    })).map(person => ({
      id: person.id, displayName: person.display_name, isSelf: ownIds.has(person.id),
      teamIds: [...new Set([...memberships.filter(m => m.person_id === person.id).flatMap(m => m.team_id ? [m.team_id] : []), ...access.filter(a => a.person_id === person.id).map(a => a.team_id), ...calendarItems.filter(item => item.member.id === person.id).map(item => item.team.id)])],
    })),
    teams: [...teamById.values()].map(team => ({ id: team.id, name: `${organizationById.get(team.organizationId)?.name ?? ""} · ${team.name}` })),
  };
  if (month && calendarItems.length) {
    const ids = [...new Set(calendarItems.map(item => item.activity.id))];
    const reports = await readIds(ids, ids => readPersonalPages((from, to) => supabase.from("activity_attendance_reports").select("id, activity_id, partial", { count: "exact" }).in("activity_id", ids).order("id").range(from, to)));
    const reportIds = reports.map(report => report.id);
    const [records, exceptions] = await Promise.all([
      readIds(reportIds, ids => readPersonalPages((from, to) =>
        supabase.from("activity_attendance_records").select("report_id, person_id", { count: "exact" })
          .in("report_id", ids).in("person_id", personIds).order("report_id").order("person_id").range(from, to),
      )),
      readIds(reportIds, ids => readPersonalPages((from, to) =>
        supabase.from("activity_attendance_exceptions").select("report_id, person_id, attendance", { count: "exact" })
          .in("report_id", ids).in("person_id", personIds).order("report_id").order("person_id").range(from, to),
      )),
    ]);
    const marked = new Map(exceptions.map(record => [`${record.report_id}:${record.person_id}`, record.attendance]));
    const reportByActivity = new Map(reports.map(report => [report.activity_id, report]));
    const present = new Set(records.map(record => `${record.report_id}:${record.person_id}`));
    for (const item of calendarItems) {
      const report = reportByActivity.get(item.activity.id);
      const key = `${report?.id}:${item.member.id}`;
      item.attendance = !report ? "unknown" : present.has(key) ? "present" : marked.get(key) ?? (report.partial ? "unknown" : "absent");
    }
  }
  return { accountId: user.id, calendarScope, accountEmail: user.email, activities: calendarItems, teams, organizations, referenceTime };
}
