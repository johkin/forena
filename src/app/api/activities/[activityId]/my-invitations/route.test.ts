import { beforeEach, expect, it, vi } from "vitest";
const {createClient}=vi.hoisted(()=>({createClient:vi.fn()}));
vi.mock("@/lib/supabase/server",()=>({createClient}));
import {GET} from "./route";
beforeEach(()=>vi.clearAllMocks());
it("requires authentication",async()=>{
 createClient.mockResolvedValue({auth:{getUser:async()=>({data:{user:null}})}});
 expect((await GET(new Request("https://test"),{params:Promise.resolve({activityId:"activity"})})).status).toBe(401);
});
it("limits both reads to the user and their wards and matches names by person ID", async () => {
  const invitations = [
    { id: "i1", person_id: "child", response: "pending", response_comment: null },
    { id: "i2", person_id: "self", response: "accepted", response_comment: "På plats" },
  ];
  const byPerson = vi.fn().mockResolvedValue({ data: invitations });
  const byActivity = vi.fn(() => ({ in: byPerson }));
  const names = vi.fn().mockResolvedValue({ data: [
    { id: "self", display_name: "Alex" }, { id: "child", display_name: "Robin" },
  ] });
  const tables = {
    activities: { eq: () => ({ maybeSingle: async () => ({ data: { invitation_send_at: null } }) }) },
    people: { eq: async () => ({ data: [{ id: "self" }] }), in: names },
    person_guardians: { eq: async () => ({ data: [{ person_id: "child" }] }) },
    invitations: { eq: byActivity },
  };
  createClient.mockResolvedValue({
    auth: { getUser: async () => ({ data: { user: { id: "user" } } }) },
    rpc: vi.fn().mockResolvedValue({ data: [] }),
    from: (table: keyof typeof tables) => ({ select: () => tables[table] }),
  });

  const response = await GET(new Request("https://test"), { params: Promise.resolve({ activityId: "activity" }) });
  expect(byActivity).toHaveBeenCalledWith("activity_id", "activity");
  expect(byPerson).toHaveBeenCalledWith("person_id", ["self", "child"]);
  expect(names).toHaveBeenCalledWith("id", ["self", "child"]);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  expect(await response.json()).toEqual({ invitations: [
    { ...invitations[0], name: "Robin" }, { ...invitations[1], name: "Alex" },
  ] });
});

it.each(["2099-01-01T00:00:00Z","invalid"])("does not query or expose responses before a valid send time: %s",async sendAt=>{
 const from=vi.fn(()=>({select:()=>({eq:()=>({maybeSingle:async()=>({data:{invitation_send_at:sendAt},error:null})})})}));
 createClient.mockResolvedValue({auth:{getUser:async()=>({data:{user:{id:"user"}}})},from});
 const response=await GET(new Request("https://test"),{params:Promise.resolve({activityId:"activity"})});
 expect(await response.json()).toEqual({invitations:[]});expect(from).toHaveBeenCalledExactlyOnceWith("activities");expect(response.headers.get("Cache-Control")).toBe("no-store");
});
it("fails closed if the activity cannot be read",async()=>{
 const from=vi.fn(()=>({select:()=>({eq:()=>({maybeSingle:async()=>({data:null,error:{message:"denied"}})})})}));
 createClient.mockResolvedValue({auth:{getUser:async()=>({data:{user:{id:"user"}}})},from});
 expect((await GET(new Request("https://test"),{params:Promise.resolve({activityId:"activity"})})).status).toBe(404);
 expect(from).toHaveBeenCalledExactlyOnceWith("activities");
});

it("exposes the replacement deadline only to the selected player and hides unsent invitations", async () => {
  const common = { activityId: "a", organizationId: "org", teamId: "host", sectionId: "section", teamName: "Host",
    teamSlug: "host", season: "2030", title: "Match", startsAt: "2030-01-05T13:00:00Z", endsAt: "2030-01-05T14:00:00Z",
    location: "IP", invited: true, released: false, invitationSendAt: null, responseDueAt: "2030-01-05T11:00:00Z" };
  const ids = ["self", "ward", "reserved"];
  const tables = {
    activities: { eq: () => ({ maybeSingle: async () => ({ data: { invitation_send_at: null, response_due_at: "2030-01-05T08:00:00Z" } }) }) },
    people: { eq: async () => ({ data: [{ id: "self" }] }), in: () => ({ data: ids.map(id => ({ id, display_name: id })) }) },
    person_guardians: { eq: async () => ({ data: [{ person_id: "ward" }, { person_id: "reserved" }] }) },
    invitations: { eq: () => ({ in: () => ({ data: ids.map(id => ({ id, person_id: id })) }) }) },
  };
  createClient.mockResolvedValue({
    auth: { getUser: async () => ({ data: { user: { id: "user" } } }) },
    rpc: vi.fn().mockResolvedValue({ data: [{ ...common, personId: "ward" }, { ...common, personId: "reserved", invited: false }] }),
    from: (table: keyof typeof tables) => ({ select: () => tables[table] }),
  });
  const result = await GET(new Request("https://test"), { params: Promise.resolve({ activityId: "a" }) });
  expect(await result.json()).toMatchObject({ invitations: [
    { id: "self", responseDueAt: "2030-01-05T08:00:00Z" }, { id: "ward", responseDueAt: common.responseDueAt },
  ] });
});
