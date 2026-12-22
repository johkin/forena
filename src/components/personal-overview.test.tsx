import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { PersonalOverview } from "./personal-overview";
import type { FamilyActivity } from "@/domain/club";
it.each(["accepted","declined","pending"] as const)("keeps duty and %s status visible in the collapsible overview",response=>{
  const item={member:{id:"child",displayName:"Test"},team:{name:"Team"},activity:{id:"a",title:"Work",startsAt:"2030-01-01T10:00:00Z",location:"Cafe"},hasDutyAssignment:true,invitation:{response}} as FamilyActivity;
  const html=renderToStaticMarkup(createElement(PersonalOverview,{activities:[item],timeZone:"Europe/Stockholm",onOpenActivity:()=>{}}));
  expect(html).toContain("Bokad arbetsuppgift · "+({accepted:"Kommer",declined:"Kan ej",pending:"Ej svarat"}[response]));
  expect(html).toContain('class="overview-details"');
  expect(html).not.toContain("Spara kommentar");
});

it("groups leader and children under one activity with separate response statuses", () => {
  const base = { team: { name: "F2016" }, activity: { id: "a", title: "Träning", startsAt: "2030-01-01T10:00:00Z", location: "Pitch" } };
  const activities = [
    { ...base, member: { id: "leader", displayName: "Johan" }, invitation: { response: "accepted" } },
    { ...base, member: { id: "child", displayName: "Tilda" }, invitation: { response: "pending" } },
  ] as FamilyActivity[];
  const html = renderToStaticMarkup(createElement(PersonalOverview, { activities, timeZone: "Europe/Stockholm", onOpenActivity: () => {} }));
  expect(html.match(/class="personal-activity-row"/g)).toHaveLength(1);
  expect(html.match(/<button/g)).toHaveLength(5);
  expect(html).toContain('class="badge">1</span>');
  expect(html).toContain('aria-label="Kommer: Johan" aria-pressed="true"');
  expect(html).toContain("Tilda</strong><span>Ej svarat");
});
it("keeps different activities with the same title separate and avoids repeating a person", () => {
  const item = { member: { id: "child", displayName: "Tilda" }, team: { name: "F2016" }, activity: { id: "a", title: "Träning", startsAt: "2030-01-01T10:00:00Z", location: "Pitch" }, invitation: { response: "declined" } } as FamilyActivity;
  const html = renderToStaticMarkup(createElement(PersonalOverview, { activities: [item, item, { ...item, activity: { ...item.activity, id: "b" } }], timeZone: "Europe/Stockholm", onOpenActivity: () => {} }));
  expect(html.match(/class="personal-activity-row"/g)).toHaveLength(2);
  expect(html.match(/class="personal-activity-person"/g)).toHaveLength(2);
  expect(html).toContain('class="badge">2</span>');
});
it("opens the grouped activity on click", () => {
  const item = { member: { id: "child", displayName: "Tilda" }, team: { name: "F2016" }, activity: { id: "a", title: "Träning", startsAt: "2030-01-01T10:00:00Z", location: "Pitch" } } as FamilyActivity;
  let opened: FamilyActivity | undefined;
  const tree = PersonalOverview({ activities: [item], timeZone: "Europe/Stockholm", onOpenActivity: value => { opened = value; } });
  const rows = tree.props.children.props.children[1].props.children;
  rows[0].props.children[0].props.onClick();
  expect(opened?.activity.id).toBe("a");
});
it("shows a booked duty without inventing an invitation response", () => {
  const item = { member: { id: "child", displayName: "Tilda" }, team: { name: "F2016" }, activity: { id: "a", title: "Café", startsAt: "2030-01-01T10:00:00Z", location: "Ursvik IP" }, hasDutyAssignment: true } as FamilyActivity;
  const html = renderToStaticMarkup(createElement(PersonalOverview, { activities: [item], timeZone: "Europe/Stockholm", onOpenActivity: () => {} }));
  expect(html).toContain("Tilda</strong><span>Bokad arbetsuppgift");
  expect(html).toContain('class="badge">1</span>');
  expect(html).not.toMatch(/Kommer|Kan ej|Ej svarat|Ingen kallelse ännu/);
});
it("groups a duty-only person with an invited person and keeps their statuses separate", () => {
  const base = { team: { name: "F2016" }, activity: { id: "a", title: "Café", startsAt: "2030-01-01T10:00:00Z", location: "Ursvik IP" } };
  const activities = [
    { ...base, member: { id: "leader", displayName: "Johan" }, hasDutyAssignment: true },
    { ...base, member: { id: "child", displayName: "Tilda" }, invitation: { response: "pending" } },
  ] as FamilyActivity[];
  const html = renderToStaticMarkup(createElement(PersonalOverview, { activities, timeZone: "Europe/Stockholm", onOpenActivity: () => {} }));
  expect(html.match(/class="personal-activity-row"/g)).toHaveLength(1);
  expect(html.match(/class="personal-activity-person"/g)).toHaveLength(2);
  expect(html).toContain("Johan</strong><span>Bokad arbetsuppgift");
  expect(html).toContain("Tilda</strong><span>Ej svarat");
  expect(html).not.toContain("Bokad arbetsuppgift · Ej svarat");
});
it("shows a scheduled guest place without an answer action, then a single actionable invitation", () => {
  const base = { team: { name: "F2015" }, member: { id: "child", displayName: "Elsa" },
    activity: { id: "a", title: "Match", startsAt: "2030-01-05T13:00:00Z", endsAt: "2030-01-05T14:00:00Z",
      location: "Testplan", invitationSendAt: "2030-01-02T17:00:00Z", responseDueAt: "2030-01-04T17:00:00Z" } };
  const render = (item: FamilyActivity) => renderToStaticMarkup(<PersonalOverview activities={[item]}
    referenceTime="2030-01-02T17:01:00Z" timeZone="Europe/Stockholm" onOpenActivity={() => {}} />);
  const reserved = render({ ...base, placeStatus: "reserved" } as FamilyActivity);
  expect(reserved).toContain("Plats reserverad · Kallelse skickas onsdag");
  expect(reserved).toContain("kl. 18:00");
  expect(reserved).toContain("Testplan");
  expect(reserved).toContain("F2015");
  expect(reserved).not.toContain("Kallelsesvar");
  const invitation = { id: "i", response: "pending" };
  const invited = render({ ...base, invitation, placeStatus: "invited" } as FamilyActivity);
  expect(invited.match(/Kallelsesvar för Elsa/g)).toHaveLength(1);
  expect(invited).toContain("Svara senast");
  expect(invited).not.toContain("disabled");
  const released = render({ ...base, invitation, placeStatus: "released" } as FamilyActivity);
  expect(released).toContain("Platsen är frigjord");
  expect(released.match(/disabled/g)).toHaveLength(2);
});
