"use client";
import { ExtensionFieldsExamples } from "./extension-fields-examples";
import { PlayerEvaluationExamples } from "./player-evaluation-examples";
import {DisciplineAdministrationExamples} from "./discipline-administration-examples";
import { InformationExamples } from "./information-examples";
import type { NavigationLink } from "./navigation-link";
import { useCallback, useRef, useState } from "react";
import { ActivityReview } from "./activity-review";
import { TeamReadConsent } from "./team-read-consent";
import { TeamListExample } from "./team-list-example";
import { PasswordLoginForm } from "./password-login-form";
import { ActivityInvitationResponse, type ParticipationFetch } from "./activity-invitation-response";
import { PersonalOverview } from "./personal-overview";
import { OverviewBackLink } from "./overview-back-link";
import { calendarMonth, type CalendarMonth, type CalendarScope } from "../lib/personal-calendar";
import { PersonalHome } from "./personal-home";
import type { OverviewItem } from "./personal-overview-types";
import type { Activity } from "../domain/club";
import { MyActivityList, type MyActivity } from "./my-activity-list";
import { MagicLinkForm, MagicLinkConfirmation } from "./magic-link-form";
import { PasskeyRegistration } from "./passkey-registration";
import { AccountForm, EmailVerification, OAuthConsent } from "./account-form";
import { PasskeyList } from "./passkey-list";
import { AdministrationExample } from "./administration-example";
import { ActivityManagementExample } from "./activity-management-example";
import { MyTeamsPanel, type LoadMyTeams } from "./my-teams-panel";
import { AppHeaderFrame } from "./app-header-frame";
import { ApplicationMenu } from "./application-menu";
import { SessionMenu } from "./session-menu";
import { TeamRosterExample } from "./team-roster-example";
import { AppUpdateNoticeExample } from "./app-update-notice-example";

/** Actual pilot components with local fixtures; no login or database mutations. */
export function BrowserFrontendExamples({ linkComponent }: { linkComponent?: NavigationLink }) {
  const [error, setError] = useState<string>();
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
  const invitations = useRef([{ id: "11111111-1111-4111-8111-111111111111", person_id: "22222222-2222-4222-8222-222222222222", name: "Alex Exempel", response: "pending", response_comment: null as string | null, consumes_capacity: true }]);
  const request = useCallback<ParticipationFetch>(async (path, init) => {
    if (init?.method === "PUT") {
      const change = JSON.parse(String(init.body)) as { response: string; comment?: string };
      invitations.current = invitations.current.map(item => item.id === path.split("/")[3]
        ? { ...item, response: change.response, ...(change.comment !== undefined ? { response_comment: change.comment } : {}) } : item);
      return Response.json({ ok: true });
    }
    return Response.json({ invitations: invitations.current });
  }, []);
  const activities: MyActivity[] = [{ id: "33333333-3333-4333-8333-333333333333", title: "Träning med laget", starts_at: "2030-10-22T16:00:00Z", ends_at: "2030-10-22T17:30:00Z", organization_name: "Exempelföreningen med ett långt namn", team_name: "Ungdomslaget", invitations: [
    { id: "11111111-1111-4111-8111-111111111111", person_id: "22222222-2222-4222-8222-222222222222", name: "Alex Exempel med ett långt familjenamn", response: "pending", response_comment: null, consumes_capacity: true },
    { id: "44444444-4444-4444-8444-444444444444", person_id: "55555555-5555-4555-8555-555555555555", name: "Robin Exempel", response: "declined", response_comment: "Bevaras vid snabbsvar", consumes_capacity: true },
  ] }];
  return <>
    <PlayerEvaluationExamples />
    <section><h2>Mobilnavigation</h2><p>På mobil: Min översikt, Mina lag och Meny i nederkant. Mina lag öppnar en panel ovanför menyn. Exempellänkarna byter inte arbetsyta.</p>
      <label>Lagpanelens tillstånd<select value={teamsExample} onChange={event => setTeamsExample(event.target.value)}>
        <option value="ready">Lag med roller</option><option value="empty">Inga lag</option><option value="loading">Laddar</option><option value="error">Hämtfel</option>
      </select></label>
      <AppHeaderFrame mobileNavigation sidebarNavigation linkComponent={linkComponent} teamsNavigation={<MyTeamsPanel key={teamsExample} loadTeams={loadExampleTeams} linkComponent={linkComponent} />}>
        <ApplicationMenu accountEmail="familj@example.invalid" linkComponent={linkComponent}
          accountLinks={<a href="/account/security">Inloggningsinställningar</a>}
          logout={<button type="button" disabled>Logga ut</button>} />
      </AppHeaderFrame>
    </section>
    <AppUpdateNoticeExample />
    <AdministrationExample />
    <ExtensionFieldsExamples />
    <InformationExamples /><DisciplineAdministrationExamples />
    <ActivityManagementExample />
    <TeamRosterExample />
    <OverviewBackLink linkComponent={linkComponent} />
    <PersonalHomeExample linkComponent={linkComponent} />
    <section><h2>Mina aktiviteter</h2><MyActivityList linkComponent={linkComponent} request={request} activities={activities} loadMore={() => {}} /></section>
    <section><h2>Aktivitet utan utskickad kallelse</h2><MyActivityList linkComponent={linkComponent} activities={[{ ...activities[0], invitations: [] }]} /></section>
    <section><h2>Aktiviteter laddas</h2><MyActivityList linkComponent={linkComponent} activities={[]} loading /></section>
    <section><h2>Tom aktivitetsöversikt</h2><MyActivityList linkComponent={linkComponent} activities={[]} /></section>
    <section><h2>Aktivitetsfel</h2><MyActivityList linkComponent={linkComponent} activities={[]} error="Aktiviteterna kunde inte hämtas." retry={() => {}} /></section>
    <section><h2>Inloggning med lösenord eller passkey</h2><p>Lokalt exempel. Inga inloggningsuppgifter skickas.</p><PasswordLoginForm error={error} onLogin={() => setError("Exempel på ett inloggningsfel. Försök igen.")} onPasskey={() => setError("Exempel på avbruten passkey-inloggning. Försök igen.")} /></section>
    <section><h2>Inloggning pågår</h2><PasswordLoginForm pending onLogin={() => {}} onPasskey={() => {}} /></section>
    <section><h2>Inloggningslänk</h2><MagicLinkExample /></section>
    <section><h2>Länk begärs</h2><MagicLinkForm pending onRequest={() => {}} /></section>
    <section><h2>Länk begärd</h2><MagicLinkForm sent onRequest={() => {}} /></section>
    <section><h2>Länk kunde inte begäras</h2><MagicLinkForm error="Vänta en stund och försök igen." onRequest={() => {}} /></section>
    <section><h2>Bekräfta inloggningslänk</h2><MagicLinkConfirmation onConfirm={() => {}} /></section>
    <section><h2>Länkinloggning pågår</h2><MagicLinkConfirmation pending onConfirm={() => {}} /></section>
    <section><h2>Ogiltig inloggningslänk</h2><MagicLinkConfirmation error="Länken har gått ut. Begär en ny länk." onConfirm={() => {}} /></section>
    <section><h2>Skapa passkey</h2><PasskeyExample /></section>
    <section><h2>Passkey skapas</h2><PasskeyRegistration pending onRegister={() => {}} /></section>
    <section><h2>Passkey skapad</h2><PasskeyRegistration registered onRegister={() => {}} /></section>
    <section><h2>Passkey saknar stöd</h2><PasskeyRegistration supported={false} onRegister={() => {}} /></section>
    <section><h2>Passkey-fel</h2><PasskeyRegistration error="Passkey kunde inte skapas. Försök igen senare." onRegister={() => {}} /></section>
    <section><h2>Skapa lokalt konto</h2><AccountForm action="register" onSubmit={() => {}} /></section>
    <section><h2>Återställ lösenord</h2><AccountForm action="forgot" onSubmit={() => {}} /></section>
    <section><h2>Nytt lösenord</h2><AccountForm action="reset" onSubmit={() => {}} /></section>
    <section><h2>Kontobegäran pågår</h2><AccountForm action="register" pending onSubmit={() => {}} /></section>
    <section><h2>Kontobegäran klar</h2><AccountForm action="register" message="Kontrollera din inkorg." onSubmit={() => {}} /></section>
    <section><h2>Kontobegäran misslyckades</h2><AccountForm action="register" error="Försök igen senare." onSubmit={() => {}} /></section>
    <section><h2>Verifiera e-post</h2><EmailVerification onVerify={() => {}} /></section>
    <section><h2>E-post verifieras</h2><EmailVerification pending onVerify={() => {}} /></section>
    <section><h2>E-post verifierad</h2><EmailVerification verified onVerify={() => {}} /></section>
    <section><h2>Ogiltig verifieringslänk</h2><EmailVerification error="Länken är ogiltig eller har gått ut." onVerify={() => {}} /></section>
    <section><h2>OAuth-godkännande</h2><OAuthConsent example data={{clientId:"example",clientName:"Exempelklient",state:"example",scope:"mcp:read",resource:"https://example.invalid/api/mcp",csrfParameter:"_csrf",csrfToken:"example"}} /></section>
    <section><h2>Val av behörigheter</h2><TeamReadConsent requestedScopes={["teams.read", "teams.list", "teams.overview", "signals.read"]} clientId="exempelklient" redirectUri="https://example.invalid/callback" /></section>
    <section><h2>Samtycke för lagöversikter</h2><TeamReadConsent requestedScopes={["teams.overview"]} clientId="exempelklient" redirectUri="https://example.invalid/callback" /></section>
    <section><h2>Samtycke för truppsignaler</h2><TeamReadConsent requestedScopes={["signals.read"]} clientId="exempelklient" redirectUri="https://example.invalid/callback" /></section>
    <section><h2>Aktiviteter och närvaro</h2><TeamReadConsent requestedScopes={["activities.read", "activities.manage", "attendance.read", "attendance.write"]} clientId="exempelklient" redirectUri="https://example.invalid/callback" /></section>
    <ActivityReview linkComponent={linkComponent} title="Skapa aktivitet" lines={["Exempelklubben · Lag A · Europe/Stockholm", "Träning · 2027-04-01 18:00 – 19:00", "Ett tillfälle utan kallelser."]} />
    <section><h2>Samtycke för klubbstart</h2><TeamReadConsent requestedScopes={["clubs.setup.status", "clubs.setup.preview"]} clientId="exempelklient" redirectUri="https://example.invalid/callback" /></section>
    <section><h2>Samtycke för kallelsestatus</h2><TeamReadConsent requestedScopes={["rsvp.summary", "rsvp.invitees"]} clientId="exempelklient" redirectUri="https://example.invalid/callback" /></section>
    <section><h2>Samtycke för laglistan</h2><TeamReadConsent requestedScopes={["teams.list"]} clientId="exempelklient" redirectUri="https://example.invalid/callback" /></section>
    <section><h2>Lagöversikt i MCP</h2><TeamListExample /><TeamListExample empty /></section>
    <section><h2>Samtycke för lagläsning</h2><TeamReadConsent clientId="exempelklient" redirectUri="https://example.invalid/callback" /></section>
    <section><h2>Samtycke utan tillgängliga lag</h2><TeamReadConsent eligible={[]} clientId="exempelklient" redirectUri="https://example.invalid/callback" /></section>
    <section><h2>OAuth laddas</h2><OAuthConsent pending /></section>
    <section><h2>OAuth-fel</h2><OAuthConsent error="Åtkomstförfrågan har gått ut." /></section>
    <section><h2>Passkeys</h2><PasskeyList items={[{id:"example",label:"Exempel på säkerhetsnyckel"}]} onRemove={() => {}} /></section>
    <section><h2>Inga passkeys</h2><PasskeyList onRemove={() => {}} /></section>
    <section><h2>Passkeys laddas</h2><PasskeyList pending onRemove={() => {}} /></section>
    <section><h2>Passkey-listfel</h2><PasskeyList error="Passkeys kunde inte hämtas." onRemove={() => {}} /></section>
    <section><h2>Kallelsesvar</h2><ActivityInvitationResponse activityId="33333333-3333-4333-8333-333333333333" cancelled={false} request={request} /></section>
    <section><h2>Passerad svarstid utan aktivitetsbehörighet</h2><ActivityInvitationResponse activityId="33333333-3333-4333-8333-333333333333" cancelled={false} responseClosed request={request} /></section>
    <section><h2>Inställd aktivitet</h2><ActivityInvitationResponse activityId="33333333-3333-4333-8333-333333333333" cancelled request={request} /></section>
    <section><h2>Kontomeny</h2><SessionMenu homeLabel="Min översikt" securityHref="/account/security" linkComponent={linkComponent} accountEmail="familj@example.invalid" logout={<button type="button" disabled>Logga ut</button>} /></section>
  </>;
}


/** Same renderer and write path, isolated fixtures only. */
function PersonalHomeExample({linkComponent}:{linkComponent?:NavigationLink}) {
  const first:Activity={id:"a1",organizationId:"o1",teamId:"t1",title:"Träning F2016",startsAt:"2030-10-26T15:45:00Z",endsAt:"2030-10-26T17:00:00Z",responseDueAt:"2030-10-19T10:00:00Z",location:"Örvallen"};
  const second:Activity={...first,id:"a2",teamId:"t2",title:"Spela mera",startsAt:"2030-10-23T14:00:00Z",endsAt:"2030-10-23T15:00:00Z",location:"Uip"};
  const [items,setItems]=useState<OverviewItem[]>(()=>[second,first].flatMap(activity=>["Johan Exempel","Johan Andersson","Tilda Exempel","Alex Exempel","Alex Ekblad"].map((name,index)=>({activity,organization:{name:"Exempelföreningen",timeZone:"Europe/Stockholm"},team:{name:activity.teamId === "t1" ? "F2016" : "Testlaget"},member:{id:`p${index}`,displayName:name},invitation:activity.id==="a1"?{id:`i${index}`,response:"pending" as const}:undefined}))));
  const [calendarMode, setCalendarMode] = useState("success");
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
  const [canManageActivity,setCanManageActivity]=useState(true);
  const [selected,setSelected]=useState<string>();
  const request:ParticipationFetch=async()=>Response.json({ok:true});
  return <section className="personal-dashboard" aria-label="Min översikt – interaktivt exempel">
    <p>Träningens svarstid har passerat och endast den som får redigera aktiviteter kan svara efter tidsgränsen. Prova svarsfilter och lagfilter tillsammans, växla till kalender och svara tills urvalet blir tomt. Komprimerade kallelserader: unika förnamn, efternamnsinitialer och hela namn vid namnkrock. Svarsknapparna behåller minst 44 px tryckyta.</p>
    <label>Behörighet i exemplet<select aria-label="Behörighet i exemplet" value={canManageActivity ? "manager" : "participant"} onChange={event=>setCanManageActivity(event.target.value === "manager")}>
      <option value="manager">Får redigera aktiviteter</option><option value="participant">Deltagare utan aktivitetsbehörighet</option>
    </select></label>
    <label>Kalenderns tillstånd<select aria-label="Kalenderns tillstånd" value={calendarMode} onChange={event => setCalendarMode(event.target.value)}><option value="success">Aktiviteter och historik</option><option value="loading">Laddar</option><option value="error">Hämtningsfel</option><option value="empty">Tom månad</option></select></label>
    <PersonalHome accountId="component-gallery-example" calendarScope={scope} loadCalendarMonth={loadCalendarMonth} items={items.map(item=>({...item,canManageActivity}))} activities={[second,first]} organizations={[{id:"o1",name:"Exempelföreningen",role:"owner",href:"/organizations/11111111-1111-4111-8111-111111111111"}]} teams={[{id:"t1",organizationId:"o1",name:"F2016",roles:["Målsman","Ledare","Lagåtkomst"],href:"/teams/22222222-2222-4222-8222-222222222222"}]} referenceTime="2030-10-20T00:00:00Z" request={request} linkComponent={linkComponent}
      onOpenActivity={item=>setSelected(item.activity.title)} onAnswered={(id,response)=>setItems(previous=>previous.map(item=>item.invitation?.id===id?{...item,invitation:{...item.invitation,response}}:item))} />
    {selected ? <p role="status">Öppnad exempelaktivitet: {selected}</p> : null}
    <h3>Ledarkort utan personlig deltagare</h3>
    <PersonalOverview activities={[{ activity: first, team: { name: "F2016" },
      organization: { name: "Exempelföreningen", timeZone: "Europe/Stockholm" },
      member: { id: first.id, displayName: "" }, activityOnly: true,
    }]} timeZone="Europe/Stockholm" title="Lagets aktiviteter" id="managed-overview-example"
      referenceTime="2030-10-20T00:00:00Z" onOpenActivity={item => setSelected(item.activity.title)} />
  </section>;
}

function MagicLinkExample() {
  const [sent, setSent] = useState(false);
  return <MagicLinkForm sent={sent} onRequest={() => setSent(true)} />;
}
function PasskeyExample() {
  const [registered, setRegistered] = useState(false);
  return <PasskeyRegistration registered={registered} onRegister={() => setRegistered(true)} />;
}
