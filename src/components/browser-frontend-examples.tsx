"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { personalKeys } from "@/lib/personal-queries";
import { ActivityReview } from "./activity-review";
import { TeamReadConsent } from "./team-read-consent";
import { TeamListExample } from "./team-list-example";
import type { InvitationRequest } from "@/lib/invitation-response";
import { ActivityInvitationResponse } from "./activity-invitation-response";
import { PersonalOverview } from "./personal-overview";
import { calendarMonth, type CalendarMonth, type CalendarScope } from "../lib/personal-calendar";
import { PersonalHome } from "./personal-home";
import type { OverviewItem } from "./personal-overview-types";
import type { Activity } from "../domain/club";
import { MyTeamsPanel, type LoadMyTeams } from "./my-teams-panel";
import { AppHeaderFrame } from "./app-header-frame";
import { ApplicationMenu } from "./application-menu";
import { TeamRosterExample } from "./team-roster-example";
import { AppUpdateNoticeExample } from "./app-update-notice-example";

/** Interactive examples use local fixtures and never write business data. */
export function BrowserFrontendExamples() {
  const [teamsExample, setTeamsExample] = useState("ready");
  const loadExampleTeams = useCallback<LoadMyTeams>(async signal => {
    if (teamsExample === "error") throw new Error("Exempelfel");
    if (teamsExample === "loading") return new Promise((_resolve, reject) => {
      signal.addEventListener("abort", () => reject(new DOMException("Avbruten", "AbortError")), { once: true });
    });
    return {
      organizations: [{ id: "club", name: "Exempelföreningen", href: "#example-club" }],
      teams: teamsExample === "empty" ? [] : [
        { id: "f2016", organizationId: "club", name: "F2016", roles: ["Målsman"], href: "#example-f2016" },
        { id: "p2014", organizationId: "club", name: "P2014", roles: ["Ledare", "Målsman"], href: "#example-p2014" },
      ],
    };
  }, [teamsExample]);
  const invitations = useRef([{ id: "11111111-1111-4111-8111-111111111111", person_id: "22222222-2222-4222-8222-222222222222", name: "Alex Exempel", response: "pending", response_comment: null as string | null }]);
  const request = useCallback<InvitationRequest>(async (path, init) => {
    if (init?.method === "PUT") {
      const change = JSON.parse(String(init.body)) as { response: string; comment?: string };
      invitations.current = invitations.current.map(item => item.id === path.split("/")[3]
        ? { ...item, response: change.response, ...(change.comment !== undefined ? { response_comment: change.comment } : {}) } : item);
      return Response.json({ ok: true });
    }
    return Response.json({ invitations: invitations.current });
  }, []);
  return <>
    <section><h2>Mobilnavigation</h2><p>På mobil: Min översikt, Mina lag och Meny i nederkant. Mina lag öppnar en panel ovanför menyn. Exempellänkarna byter inte arbetsyta.</p>
      <label>Lagpanelens tillstånd<select value={teamsExample} onChange={event => setTeamsExample(event.target.value)}>
        <option value="ready">Lag med roller</option><option value="empty">Inga lag</option><option value="loading">Laddar</option><option value="error">Hämtfel</option>
      </select></label>
      <AppHeaderFrame mobileNavigation sidebarNavigation teamsNavigation={<MyTeamsPanel key={teamsExample} loadTeams={loadExampleTeams} />}>
        <ApplicationMenu accountEmail="familj@example.invalid"
          accountLinks={<a href="/profile">Min profil</a>}
          logout={<button type="button" disabled>Logga ut</button>} />
      </AppHeaderFrame>
    </section>
    <AppUpdateNoticeExample />
    <TeamRosterExample />
    <PersonalHomeExample />
    <section><h2>Val av behörigheter</h2><TeamReadConsent requestedScopes={["user.read", "user.write"]} clientId="exempelklient" redirectUri="https://example.invalid/callback" /></section>
    <section><h2>Samtycke till läsning</h2><TeamReadConsent requestedScopes={["user.read"]} clientId="exempelklient" redirectUri="https://example.invalid/callback" /></section>
    <section><h2>Samtycke till ändring</h2><TeamReadConsent requestedScopes={["user.write"]} clientId="exempelklient" redirectUri="https://example.invalid/callback" /></section>
    <section><h2>Aktiviteter och närvaro</h2><TeamReadConsent requestedScopes={["user.read", "user.write", "attendance.read", "attendance.write"]} clientId="exempelklient" redirectUri="https://example.invalid/callback" /></section>
    <ActivityReview title="Skapa aktivitet" lines={["Exempelklubben · Lag A · Europe/Stockholm", "Träning · 2027-04-01 18:00 – 19:00", "Ett tillfälle utan kallelser."]} />
    <section><h2>Samtycke för klubbstart</h2><TeamReadConsent requestedScopes={["clubs.setup.status", "clubs.setup.preview"]} clientId="exempelklient" redirectUri="https://example.invalid/callback" /></section>
    <section><h2>Samtycke för kallelsestatus</h2><TeamReadConsent requestedScopes={["rsvp.summary", "rsvp.invitees"]} clientId="exempelklient" redirectUri="https://example.invalid/callback" /></section>
    <section><h2>Lagöversikt i MCP</h2><TeamListExample /><TeamListExample empty /></section>
    <section><h2>Samtycke för lagläsning</h2><TeamReadConsent clientId="exempelklient" redirectUri="https://example.invalid/callback" /></section>
    <section><h2>Samtycke utan tillgängliga lag</h2><TeamReadConsent eligible={[]} clientId="exempelklient" redirectUri="https://example.invalid/callback" /></section>
    <section><h2>Kallelsesvar</h2><ActivityInvitationResponse activityId="33333333-3333-4333-8333-333333333333" cancelled={false} request={request} /></section>
    <section><h2>Passerad svarstid utan aktivitetsbehörighet</h2><ActivityInvitationResponse activityId="33333333-3333-4333-8333-333333333333" cancelled={false} responseClosed request={request} /></section>
    <section><h2>Inställd aktivitet</h2><ActivityInvitationResponse activityId="33333333-3333-4333-8333-333333333333" cancelled request={request} /></section>
  </>;
}


/** Same renderer and write path, isolated fixtures only. */
function PersonalHomeExample() {
  const first:Activity={id:"a1",organizationId:"o1",teamId:"t1",title:"Träning F2016",startsAt:"2030-10-26T15:45:00Z",endsAt:"2030-10-26T17:00:00Z",responseDueAt:"2030-10-19T10:00:00Z",location:"Örvallen"};
  const second:Activity={...first,id:"a2",teamId:"t2",title:"Spela mera",startsAt:"2030-10-23T14:00:00Z",endsAt:"2030-10-23T15:00:00Z",location:"Uip"};
  const [examples, setExamples] = useState<OverviewItem[]>(()=>[second,first].flatMap(activity=>["Johan Exempel","Johan Andersson","Tilda Exempel","Alex Exempel","Alex Ekblad"].map((name,index)=>({activity,organization:{name:"Exempelföreningen",timeZone:"Europe/Stockholm"},team:{name:activity.teamId === "t1" ? "F2016" : "Testlaget"},member:{id:`p${index}`,displayName:name},invitation:activity.id==="a1"?{id:`i${index}`,response:"pending" as const}:undefined}))));
  const [canManageActivity, setCanManageActivity] = useState(true);
  const items = useMemo(() => examples.map(item => ({ ...item, canManageActivity })), [examples, canManageActivity]);
  const [calendarMode, setCalendarMode] = useState("success");
  const client = useQueryClient();
  useEffect(() => {
    void client.resetQueries({ queryKey: personalKeys.activities("component-gallery-example") });
  }, [calendarMode, client, items]);
  const scope: CalendarScope = {
    people: items.filter(item => item.activity.id === "a1").map((item, index) => ({ id: item.member.id, displayName: item.member.displayName, isSelf: index === 0, teamIds: ["t1", "t2"] })),
    teams: [{ id: "t1", name: "Exempelföreningen · F2016" }, { id: "t2", name: "Exempelföreningen · Testlaget" }],
  };
  const loadCalendarMonth = useCallback(async (month: string, signal: AbortSignal): Promise<CalendarMonth<OverviewItem>> => {
    if (calendarMode === "error") throw new Error("Exempelfel");
    if (calendarMode === "loading") return new Promise((_resolve, reject) => signal.addEventListener("abort", () => reject(new Error("Avbruten")), { once: true }));
    const people = items.filter(item => item.activity.id === "a1");
    const past = { ...people[0].activity, organizationId: "o1", teamId: "t1", id: "past", title: "Avslutad träning", startsAt: `${month}-12T15:00:00Z`, endsAt: `${month}-12T16:00:00Z` };
    const cancelled = { ...past, id: "cancelled", title: "Inställd träning", startsAt: `${month}-13T15:00:00Z`, endsAt: `${month}-13T16:00:00Z`, status: "cancelled" as const };
    const unknown = { ...past, id: "unknown", title: "Träning utan närvarorapport", startsAt: `${month}-14T15:00:00Z`, endsAt: `${month}-14T16:00:00Z` };
    const monthItems: OverviewItem[] = calendarMode === "empty" ? [] : [...items.filter(item => calendarMonth(item.activity.startsAt) === month),
      ...[past, cancelled, unknown].flatMap(activity => people.map((person, index) => ({ ...person, activity, attendance: activity.id === "unknown" ? "unknown" as const : index % 2 ? "absent" as const : "present" as const })))];
    return { people: people.map((person, index) => ({ id: person.member.id, displayName: person.member.displayName, isSelf: index === 0, teamIds: ["t1", "t2"] })),
      teams: [{ id: "t1", name: "Exempelföreningen · F2016" }, { id: "t2", name: "Exempelföreningen · Testlaget" }], items: monthItems,
      activities: [...new Map(monthItems.map(item => [item.activity.id, { ...item.activity, organizationId: "o1", teamId: item.activity.id === "a2" ? "t2" : "t1" }])).values()] };
  }, [items, calendarMode]);
  const [selected,setSelected]=useState<string>();
  const request:InvitationRequest=async()=>Response.json({ok:true});
  return <section className="personal-dashboard" aria-label="Min översikt – interaktivt exempel">
    <p>Träningens svarstid har passerat och endast den som får redigera aktiviteter kan svara efter tidsgränsen. Prova svarsfilter och lagfilter tillsammans, växla till kalender och svara tills urvalet blir tomt. Komprimerade kallelserader: unika förnamn, efternamnsinitialer och hela namn vid namnkrock. Svarsknapparna behåller minst 44 px tryckyta.</p>
    <label>Behörighet i exemplet<select aria-label="Behörighet i exemplet" value={canManageActivity ? "manager" : "participant"} onChange={event=>setCanManageActivity(event.target.value === "manager")}>
      <option value="manager">Får redigera aktiviteter</option><option value="participant">Deltagare utan aktivitetsbehörighet</option>
    </select></label>
    <label>Kalenderns tillstånd<select aria-label="Kalenderns tillstånd" value={calendarMode} onChange={event => setCalendarMode(event.target.value)}><option value="success">Aktiviteter och historik</option><option value="loading">Laddar</option><option value="error">Hämtningsfel</option><option value="empty">Tom månad</option></select></label>
    <PersonalHome accountId="component-gallery-example" calendarScope={scope} loadCalendarMonth={loadCalendarMonth} items={items} activities={[second,first]} organizations={[{id:"o1",name:"Exempelföreningen",role:"owner",href:"#example-club"}]} teams={[{id:"t1",organizationId:"o1",name:"F2016",roles:["Målsman","Ledare","Lagåtkomst"],href:"#example-f2016"}]} referenceTime="2030-10-20T00:00:00Z" request={request}
      onOpenActivity={item=>setSelected(item.activity.title)} onAnswered={(id,response)=>setExamples(previous=>previous.map(item=>item.invitation?.id===id?{...item,invitation:{...item.invitation,response}}:item))} />
    {selected ? <p role="status">Öppnad exempelaktivitet: {selected}</p> : null}
    <h3>Ledarkort utan personlig deltagare</h3>
    <PersonalOverview activities={[{ activity: first, team: { name: "F2016" },
      organization: { name: "Exempelföreningen", timeZone: "Europe/Stockholm" },
      member: { id: first.id, displayName: "" }, activityOnly: true,
    }]} timeZone="Europe/Stockholm" title="Lagets aktiviteter" id="managed-overview-example"
      referenceTime="2030-10-20T00:00:00Z" onOpenActivity={item => setSelected(item.activity.title)} />
  </section>;
}
