"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { skipToken, useQuery, useQueryClient } from "@tanstack/react-query";
import { activityLifetime, personalKeys, reservationRefresh } from "@/lib/personal-queries";
import type { Activity } from "../domain/club";
import { saveInvitationResponse, type InvitationRequest } from "@/lib/invitation-response";
import type { OverviewItem, OverviewAnswered } from "./personal-overview-types";
import { PersonalOverview, overviewNames } from "./personal-overview";
import { TeamCalendar } from "./team-calendar";
import { CalendarFiltersView, useCalendarFilters } from "./calendar-filters";
import { attendanceLabel, reservationLabel, calendarMonth, calendarSelection, overviewCalendarScope, type CalendarScope, type LoadCalendarMonth } from "../lib/personal-calendar";
import { needsInvitationResponse } from "../lib/pending-invitations";

export type HomeOrganization = { id:string; name:string; role?:string; href:string };
export type HomeTeam = { id:string; organizationId:string; name:string; roles:string[]; href:string };
const organizationRoleLabels: Record<string,string> = { owner:"Ägare", admin:"Föreningsadministratör", leader:"Ledare", member:"Medlem" };

export function PersonalHome<T extends OverviewItem>({ items, activities, organizations, teams, referenceTime, onOpenActivity, onAnswered, request, accountId, calendarScope, loadCalendarMonth }: {
  accountId?:string; calendarScope?:CalendarScope; loadCalendarMonth?:LoadCalendarMonth<T>;
  items:T[]; activities:Activity[]; organizations:HomeOrganization[]; teams:HomeTeam[]; referenceTime:string;
  onOpenActivity:(item:T)=>void; onAnswered?:OverviewAnswered; request?:InvitationRequest;
}) {
  const writing=useRef(new Set<string>());
  const [pendingInvitations,setPendingInvitations]=useState<ReadonlySet<string>>(new Set());
  async function respond(id:string,response:"accepted"|"declined") {
    if(writing.current.has(id))return false;
    writing.current.add(id);setPendingInvitations(new Set(writing.current));
    try {
      await saveInvitationResponse(id, { response }, request);
      return true;
    } finally {writing.current.delete(id);setPendingInvitations(new Set(writing.current));}
  }
  const [view,setView]=useState<"agenda"|"calendar">("agenda");
  const client = useQueryClient();
  function showAgenda() {
    setView("agenda");
    if (accountId) {
      void client.refetchQueries({ queryKey: personalKeys.agenda(accountId), stale: true, type: "active" }, { cancelRefetch: false });
    }
  }
  const [needsReply, setNeedsReply] = useState(false);
  const [month, setMonth] = useState(() => calendarMonth(referenceTime));
  const [filters, saveFilters] = useCalendarFilters(accountId);
  const calendar = useQuery({
    queryKey: personalKeys.calendar(accountId ?? "example", month),
    queryFn: loadCalendarMonth ? ({ signal }) => loadCalendarMonth(month, signal) : skipToken,
    enabled: view === "calendar" && Boolean(loadCalendarMonth),
    staleTime: activityLifetime,
    refetchInterval: query => reservationRefresh(query.state.data?.items),
  });
  const monthData = view === "calendar" && !calendar.isError ? calendar.data : undefined;
  const sourceItems = view === "calendar" && loadCalendarMonth ? monthData?.items ?? [] : items;
  const sourceActivities = view === "calendar" && loadCalendarMonth ? monthData?.activities ?? [] : activities;
  const scope = monthData ?? calendarScope ?? overviewCalendarScope(items, activities);
  const selection = calendarSelection(sourceItems, sourceActivities, scope, filters);
  const pendingIds = new Set(sourceItems.filter(item => needsInvitationResponse(item, referenceTime)).map(item => item.activity.id));
  const pendingCount = new Set(selection.items.filter(item => pendingIds.has(item.activity.id)).map(item => item.activity.id)).size;
  const filteredItems = selection.items.filter(item => !needsReply || pendingIds.has(item.activity.id))
    .sort((left, right) => Date.parse(left.activity.startsAt) - Date.parse(right.activity.startsAt));
  const visibleIds = new Set(filteredItems.map(item => item.activity.id));
  const filteredActivities = sourceActivities.filter(activity => visibleIds.has(activity.id));
  const personNames = overviewNames([...items, ...sourceItems]);
  const byId = new Map(filteredItems.map(item => [item.activity.id, item]));
  const peopleByActivity = new Map<string, T[]>();
  for (const item of filteredItems) {
    const group = peopleByActivity.get(item.activity.id) ?? [];
    if (!group.some(person => person.member.id === item.member.id)) group.push(item);
    peopleByActivity.set(item.activity.id, group);
  }
  const failed = calendar.isError;
  const loading = Boolean(loadCalendarMonth && !monthData && !failed);
  const emptyMessage = needsReply ? "Inga kallelser i urvalet behöver svar just nu." : "Inga kommande aktiviteter i dina eller barnens lag.";
  return <>
    <div className="welcome"><div><p className="eyebrow">Förena · Personligt</p><h1>Min översikt</h1><p>Din och barnens vardag – alla lag och föreningar på samma plats.</p></div></div>
    <div className="personal-calendar-section">
      <div className="personal-view-switch segmented-control" role="group" aria-label="Visning av familjens aktiviteter">
        <button type="button" aria-pressed={view==="agenda"} onClick={showAgenda}>Agenda</button>
        <button type="button" aria-pressed={view==="calendar"} onClick={()=>setView("calendar")}>Kalender</button>
      </div>
      <div className="personal-activity-filters">
        <div role="group" aria-label="Svarsfilter">
          <button className="personal-filter-chip" type="button" aria-pressed={needsReply} onClick={() => setNeedsReply(value => !value)}>Behöver svar ({pendingCount})</button>
        </div>
        <CalendarFiltersView scope={scope} teams={selection.teams} value={selection.filters} onChange={saveFilters} />
      </div>
      <p className="sr-only" role="status">{visibleIds.size} aktiviteter visas{needsReply ? " som behöver svar" : ""}.</p>
      {view==="agenda" ? <PersonalOverview activities={filteredItems} timeZone="Europe/Stockholm" title="Kommande aktiviteter" id="upcoming-activities-title" emptyMessage={emptyMessage} referenceTime={referenceTime} onOpenActivity={onOpenActivity} onAnswered={onAnswered} onRespond={respond} pendingInvitations={pendingInvitations} personNames={personNames} /> : <>
        <p className="personal-calendar-zone">Familjens kalender · tider i svensk tid.</p>
        <TeamCalendar activities={filteredActivities} timeZone="Europe/Stockholm" heading="Familjens kalender" showAllEvents focusToday referenceTime={referenceTime} month={month} onMonthChange={setMonth} busy={loading}
          onSelectActivity={activity=>{const item=byId.get(activity.id);if(item)onOpenActivity(item);}}
          eventLabel={activity => {
            const item = byId.get(activity.id);
            return [activity.title, item?.organization?.name, item?.team.name,
              item?.placeStatus === "reserved" && activity.location, activity.status === "cancelled" && "Inställd"]
              .filter(Boolean).join(" · ");
          }}
          eventContent={activity => activity.status === "cancelled" ? null : <span className="calendar-attendance">{(peopleByActivity.get(activity.id) ?? []).filter(item => !item.activityOnly).map(item => {
            const attendance = attendanceLabel(item, referenceTime);
            const status = item.placeStatus === "reserved" ? reservationLabel(item.activity.invitationSendAt, "Europe/Stockholm") : attendance?.text;
            return <span key={item.member.id} data-attendance={attendance?.status}>{personNames.get(item.member.id) ?? item.member.displayName}{status ? `: ${status}` : ""}</span>;
          })}</span>} />
        {loading ? <p role="status">Laddar aktiviteter för vald månad…</p> : failed ? <div role="alert"><p>Aktiviteterna kunde inte hämtas.</p><button className="secondary" type="button" onClick={() => void calendar.refetch()}>Försök igen</button></div> : !filteredActivities.length ? <p className="overview-empty">Inga aktiviteter för valt urval denna månad</p> : null}
      </>}
    </div>
    <section className="card" aria-labelledby="my-teams-title"><h2 id="my-teams-title">Mina lag och föreningar</h2>
      <div className="personal-workspaces">{organizations.map(organization=><div key={organization.id}>
        <h3><Link prefetch={false} href={organization.href}>{organization.name}</Link></h3>
        {organization.role ? <p className="personal-organization-role">{organizationRoleLabels[organization.role] ?? organization.role}</p> : null}
        {teams.filter(team=>team.organizationId===organization.id).map(team=><Link prefetch={false} className="personal-team-link" key={team.id} href={team.href}><strong>{team.name}</strong><span>{team.roles.join(" · ")}</span><span aria-hidden="true">→</span></Link>)}
      </div>)}</div>
      {!organizations.length ? <p>Du är inte ansluten till någon förening ännu. Be din förening om en ansöknings- eller inbjudningslänk.</p> : null}
    </section>
  </>;
}
