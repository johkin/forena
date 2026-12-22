import { beforeEach, expect, it, vi } from "vitest";
import type { ReactElement } from "react";
import { organization,team,activity } from "@/data/demo";
import { notifyPersonalChange } from "@/lib/personal-changes";
vi.mock("@/lib/personal-changes", () => ({ notifyPersonalChange: vi.fn() }));
const hooks=vi.hoisted(()=>({index:0,values:[] as unknown[],setters:[] as ReturnType<typeof vi.fn>[]}));
vi.mock("react",async original=>({...await original<typeof import("react")>(),
 useState:(initial:unknown)=>{const i=hooks.index++;return [i in hooks.values?hooks.values[i]:initial,hooks.setters[i]??(hooks.setters[i]=vi.fn())];},
 useEffect:()=>{},useMemo:(fn:()=>unknown)=>fn(),useRef:(value:unknown)=>({current:value})
}));
vi.mock("@/lib/use-modal-scroll-lock",()=>({useModalScrollLock:()=>{}}));
import { ActivityEditorModal } from "./activity-editor-modal";
function elements(node:unknown):ReactElement<Record<string,unknown>>[] {
 if(Array.isArray(node))return node.flatMap(elements);
 if(!node || typeof node!=="object" || !("props" in node))return [];
 const el=node as ReactElement<Record<string,unknown>>;return [el,...elements(el.props.children)];
}
const render=(canManageInvitations=false)=>elements(ActivityEditorModal({mode:"edit",organization,team,activity:{...activity,seriesId:"series",startsAt:"2030-10-20T16:00:00Z",endsAt:"2030-10-20T17:00:00Z",gatheringAt:"2030-10-20T15:30:00Z"},members:[],source:"database",canManageInvitations,onClose:vi.fn(),onNotice:vi.fn()}));
beforeEach(() => {
  vi.mocked(notifyPersonalChange).mockClear();
  vi.unstubAllGlobals();hooks.index=0;hooks.values=[];hooks.setters=[];vi.stubGlobal("window",{confirm:vi.fn(()=>true),location:{reload:vi.fn()}});
});
it("requires a scope before deletion",()=>{
 const button=render().find(el=>el.type==="button"&&el.props.children==="Ställ in");expect(button?.props.disabled).toBe(true);
});
it("previews the series instead of deleting only the anchor",async()=>{
 hooks.values[1]="following";
 const fetch=vi.fn().mockResolvedValue({ok:true,json:async()=>({count:2,token:"preview",activities:[]})});vi.stubGlobal("fetch",fetch);
 const button=render().find(el=>el.type==="button"&&el.props.children==="Ta bort eller ställ in kommande");
 (button!.props.onClick as ()=>void)();
 await vi.waitFor(()=>expect(hooks.setters[3]).toHaveBeenCalledWith(expect.objectContaining({count:2})));
 expect(fetch.mock.calls[0][0]).toBe(`/api/activities/${activity.id}/series`);
 expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({preview:true});expect(window.location.reload).not.toHaveBeenCalled();
 expect(notifyPersonalChange).not.toHaveBeenCalled();
});
it("confirms exactly the previewed series token",async()=>{
 hooks.values[1]="following";hooks.values[3]={count:2,skipped:1,token:"preview",activities:[]};
 const fetch=vi.fn().mockResolvedValue({ok:true,json:async()=>({deleted:1,cancelled:1})});vi.stubGlobal("fetch",fetch);
 const tree=render();expect(tree.some(el=>el.type==="button"&&el.props.children==="Förhandsgranska")).toBe(false);
 const button=tree.find(el=>el.type==="button"&&el.props.children==="Bekräfta borttagning");(button!.props.onClick as ()=>void)();
 await vi.waitFor(()=>expect(window.location.reload).toHaveBeenCalled());
 expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({preview:false,token:"preview"});
 expect(notifyPersonalChange).toHaveBeenCalledExactlyOnceWith("activities");
});

it("saves a single edit before scheduling its invitations with the previewed timing rules", async () => {
  const occurrence = { startsAt: "2030-10-20T16:00:00Z", endsAt: "2030-10-20T17:00:00Z" };
  const timingRules = {
    duration: "PT60M", gatheringRule: "start", invitationRule: "start-6d", responseDueRule: "start-1d", reminderRules: [],
  };
  const invitationSelection = { roles: ["participant"], groupIds: [], responsibilityTypeIds: [] };
  hooks.values[1] = "single";
  hooks.values[6] = [{
    ...occurrence, invitationSendAt: "2030-10-14T16:00:00Z", responseDueAt: "2030-10-19T16:00:00Z", reminderSendAts: [],
  }];
  hooks.values[7] = { title: "Lagträning", timingRules, invitationSelection };
  hooks.values[15] = "schedule";
  const fetch = vi.fn<(url: string, init: { method: string; body: string }) => Promise<Response>>()
    .mockImplementation(async () => Response.json({}));
  vi.stubGlobal("fetch", fetch);
  const button = render(true).find(el => el.type === "button" && el.props.children === "Spara ändring");
  if (typeof button?.props.onClick !== "function") throw new Error("Missing save button");
  button.props.onClick();
  await vi.waitFor(() => expect(window.location.reload).toHaveBeenCalled());
  expect(notifyPersonalChange).toHaveBeenCalledExactlyOnceWith("activities");
  expect(fetch.mock.calls.map(([url, init]) => [url, init.method, JSON.parse(init.body)])).toEqual([
    [`/api/activities/${activity.id}`, "PUT", { title: "Lagträning", invitationSelection, ...occurrence }],
    [`/api/activities/${activity.id}/invitations`, "POST", { mode: "schedule", audience: "selection", selection: invitationSelection, timingRules }],
  ]);
});

it("refreshes a saved edit even when sending the invitations fails", async () => {
  hooks.values[1] = "single";
  hooks.values[6] = [{ startsAt: "2030-10-20T16:00:00Z", endsAt: "2030-10-20T17:00:00Z", responseDueAt: "2030-10-20T15:00:00Z" }];
  hooks.values[7] = { title: "Lagträning" };
  hooks.values[15] = "now";
  vi.stubGlobal("fetch", vi.fn()
    .mockResolvedValueOnce(Response.json({}))
    .mockResolvedValueOnce(Response.json({ error: "Kallelsefel" }, { status: 409 })));
  const button = render(true).find(el => el.type === "button" && el.props.children === "Spara ändring");
  if (typeof button?.props.onClick !== "function") throw new Error("Missing save button");
  button.props.onClick();
  await vi.waitFor(() => expect(notifyPersonalChange).toHaveBeenCalledExactlyOnceWith("activities"));
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(window.location.reload).not.toHaveBeenCalled();
});

it("uses shared group shortcuts for send-now and invalidates its preview", async () => {
 const {PersonSelectionList}=await import("./person-selection-list");
 // Hook indexes: 10 groups, 15 invitationMode, 16 selectedPeople,
 // 6 preview and 7 payload. Keep this mapping aligned with ActivityEditorModal.
 hooks.values[10]=[{id:"g",name:"Grön",personIds:["p"]}];
 hooks.values[15]="now";
 const tree=elements(ActivityEditorModal({mode:"create",organization,team,members:[{id:"p",organizationId:organization.id,displayName:"Spelare",teamRelation:"player"}],source:"demo",canManageInvitations:true,onClose:vi.fn(),onNotice:vi.fn()}));
 const list=tree.find(el=>el.type===PersonSelectionList)!;
 expect(list.props.quickGroups).toEqual([{id:"g",label:"Grön",personIds:["p"]}]);
 const selection=new Set(["p"]);
 (list.props.onSelectionChange as (selected:Set<string>)=>void)(selection);
 expect(hooks.setters[16]).toHaveBeenCalledWith(selection);
 expect(hooks.setters[6]).toHaveBeenCalledWith(undefined);
 expect(hooks.setters[7]).toHaveBeenCalledWith(undefined);
});
