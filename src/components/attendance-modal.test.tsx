import { beforeEach, expect, it, vi } from "vitest";
import type { ReactElement } from "react";
import type { AttendanceSnapshot } from "@/lib/activity-attendance";
import { notifyPersonalChange } from "@/lib/personal-changes";
vi.mock("@/lib/personal-changes", () => ({ notifyPersonalChange: vi.fn() }));
const hooks = vi.hoisted(() => ({ index:0, values:[] as unknown[] }));
vi.mock("react", async original => ({ ...await original<typeof import("react")>(),
  useState: (initial:unknown) => { const index=hooks.index++; return [index in hooks.values ? hooks.values[index] : initial, (value:unknown) => { hooks.values[index]=typeof value === "function" ? value(hooks.values[index]) : value; }]; },
  useRef: () => ({current:null}), useEffect: () => {},
}));
vi.mock("@/lib/use-modal-scroll-lock", () => ({ useModalScrollLock: () => {} }));
import { PersonSelectionList } from "./person-selection-list";
import { AttendanceModal } from "./attendance-modal";
function elements(node:unknown):ReactElement<Record<string,unknown>>[] {
  if(Array.isArray(node))return node.flatMap(elements);
  if(!node || typeof node!=="object" || !("props" in node))return [];
  const element=node as ReactElement<Record<string,unknown>>;
  if(element.type===PersonSelectionList) return [element,...elements(PersonSelectionList(element.props as Parameters<typeof PersonSelectionList>[0]))];
  return [element,...elements(element.props.children)];
}
const rows = [
  {personId:"one", displayName:"Spelare Ett", role:"participant", response:"accepted", present:true},
  {personId:"two", displayName:"Spelare Två", role:"participant", response:"pending", present:false},
  {personId:"coach", displayName:"Ledare Ett", role:"leader", response:"accepted", present:true},
];
const snapshot: AttendanceSnapshot = {
  started: true, partial: false, needsReview: false, reportedAt: "2030-01-01T09:00:00Z",
  rosterVersion: "a".repeat(32), roster: rows, groups: [], groupsError: null,
};
function render(onClose=vi.fn()) {hooks.index=0;return elements(AttendanceModal({activityId:"activity",onClose}));}
beforeEach(() => {
  vi.restoreAllMocks();
  vi.mocked(notifyPersonalChange).mockClear();
  hooks.index = 0;
  vi.stubGlobal("requestAnimationFrame", (callback: () => void) => { callback(); return 1; });
  hooks.values = [snapshot, new Set(["one", "coach"]), "", false, "all", "", false, false, null, false, 0];
});
it("filters the shared roster without changing the saved attendance or totals", async () => {
  let tree=render();
  const search=tree.find(e=>e.type==="input" && e.props.type==="search")!;
  (search.props.onChange as (event:unknown)=>void)({target:{value:"två"}});
  tree=render();
  const mobile=elements(tree.find(e=>e.type===PersonSelectionList));
  const people=mobile.filter(e=>e.type==="input" && e.props.type==="checkbox");
  expect(people).toHaveLength(1);
  expect(people[0].props.checked).toBe(false);
  const fetch=vi.spyOn(globalThis,"fetch").mockResolvedValue({ok:true,json:async()=>({reportedAt:"2030-01-01"})} as Response);
  const save=tree.find(e=>e.type==="button" && e.props.className==="primary")!;
  await (save.props.onClick as ()=>Promise<void>)();
  expect(JSON.parse(String(fetch.mock.calls[0][1]?.body))).toEqual({
    personIds: ["one", "coach"], reportedAt: snapshot.reportedAt, rosterVersion: snapshot.rosterVersion,
  });
});
it("toggles from the filtered shared list and keeps other people selected", () => {
  hooks.values[4]="absent";
  const mobile=elements(render().find(e=>e.type===PersonSelectionList));
  const people=mobile.filter(e=>e.type==="input" && e.props.type==="checkbox");
  expect(people).toHaveLength(1);
  (people[0].props.onChange as ()=>void)();
  expect([...hooks.values[1] as Set<string>]).toEqual(["one","coach","two"]);
  expect(elements(render().find(e=>e.type===PersonSelectionList)).filter(e=>e.type==="input" && e.props.type==="checkbox")).toHaveLength(0);
});

it("applies group selection while keeping people hidden by the search", () => {
  hooks.values[5] = "två";
  hooks.values[0] = { ...snapshot, groups: [{id:"green",label:"Grön",personIds:["one","two","outside"]}] };
  const tree=render();
  const list=tree.find(e=>e.type===PersonSelectionList)!;
  const shortcut=elements(PersonSelectionList(list.props as Parameters<typeof PersonSelectionList>[0])).find(e=>e.type==="button" && elements(e.props.children).some(child=>child.props.children==="Grön"))!;
  (shortcut.props.onClick as ()=>void)();
  expect([...hooks.values[1] as Set<string>].sort()).toEqual(["coach","one","two"]);
});

it("requires explicit zero confirmation and cancelling it never sends a write", async () => {
  hooks.values[0] = { ...snapshot, reportedAt: null, roster: rows.map(row => ({ ...row, present: null })) };
  hooks.values[1] = new Set();
  const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, {status:204}));
  let tree = render();
  await (tree.find(e => e.type === "button" && e.props.children === "Spara närvaro")!.props.onClick as () => Promise<void>)();
  expect(fetch).not.toHaveBeenCalled();
  tree = render();
  expect(tree.some(e => e.props.children === "Du rapporterar 0 närvarande. Alla i listan registreras som frånvarande.")).toBe(true);
  (tree.find(e => e.type === "button" && e.props.children === "Avbryt bekräftelse")!.props.onClick as () => void)();
  expect(fetch).not.toHaveBeenCalled();
  tree = render();
  await (tree.find(e => e.type === "button" && e.props.children === "Spara närvaro")!.props.onClick as () => Promise<void>)();
  tree = render();
  await (tree.find(e => e.type === "button" && e.props.children === "Bekräfta 0 närvarande")!.props.onClick as () => Promise<void>)();
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(JSON.parse(String(fetch.mock.calls[0][1]?.body))).toEqual({
    personIds: [], reportedAt: null, rosterVersion: snapshot.rosterVersion,
  });
});

it("keeps gallery attendance changes local", async () => {
  const request = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
  const onClose = vi.fn();
  const tree = elements(AttendanceModal({ activityId: "example", onClose, request }));
  const save = tree.find(el => el.type === "button" && el.props.children === "Spara närvaro");
  if (typeof save?.props.onClick !== "function") throw new Error("Missing save button");
  await save.props.onClick();
  expect(onClose).toHaveBeenCalledOnce();
  expect(notifyPersonalChange).not.toHaveBeenCalled();
});

it("keeps the entire draft on save errors and supports retry", async () => {
  const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(Response.json({error:"Tillfälligt fel"}, {status:503})).mockResolvedValueOnce(new Response(null, {status:204}));
  const onClose = vi.fn();
  let tree = render(onClose);
  await (tree.find(e => e.type === "button" && e.props.children === "Spara närvaro")!.props.onClick as () => Promise<void>)();
  expect(onClose).not.toHaveBeenCalled();
  expect(notifyPersonalChange).not.toHaveBeenCalled();
  expect([...hooks.values[1] as Set<string>]).toEqual(["one", "coach"]);
  tree = render(onClose);
  expect(tree.some(e => e.props.role === "alert" && e.props.children === "Tillfälligt fel")).toBe(true);
  await (tree.find(e => e.type === "button" && e.props.children === "Spara närvaro")!.props.onClick as () => Promise<void>)();
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(notifyPersonalChange).toHaveBeenCalledExactlyOnceWith("activities");
  expect(fetch).toHaveBeenCalledTimes(2);
});

it("reconciles a timestamp conflict with the current roster and retains the leader's changed marks", async () => {
  const latest = { ...snapshot, reportedAt: "2030-01-01T10:00:00Z", rosterVersion: "b".repeat(32),
    roster: [{ ...rows[0], present: false }, { ...rows[1], present: false }] };
  // The leader added player two. Another leader removed player one's previous
  // mark, and the coach is no longer in this activity's eligible roster.
  hooks.values[1] = new Set(["one", "two", "coach"]);
  const transport = vi.spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(Response.json({ error: "Konflikt" }, { status: 409 }))
    .mockResolvedValueOnce(Response.json(latest))
    .mockResolvedValueOnce(new Response(null, { status: 204 }));
  async function click(label: string) {
    const button = render().find(e => e.type === "button" && e.props.children === label);
    expect(button).toBeDefined();
    await (button?.props.onClick as () => Promise<void>)();
  }
  await click("Spara närvaro");
  await click("Läs in senaste rapporten för avstämning");
  await click("Använd senaste versionen och behåll mina val");
  await click("Spara närvaro");
  expect(JSON.parse(String(transport.mock.calls[2][1]?.body))).toEqual({
    personIds: ["two"], reportedAt: latest.reportedAt, rosterVersion: latest.rosterVersion,
  });
});
