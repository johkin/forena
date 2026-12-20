import { afterEach, expect, it, vi } from "vitest";
import { saveInvitationResponse } from "./invitation-response";
import { notifyPersonalChange, subscribePersonalChanges } from "./personal-changes";

afterEach(() => vi.unstubAllGlobals());

it("publishes only confirmed replies locally and only an invalidation to other tabs", async ({ onTestFinished }) => {
  const postMessage = vi.fn();
  const close = vi.fn();
  class Channel {
    postMessage = postMessage;
    close = close;
  }
  vi.stubGlobal("window", { BroadcastChannel: Channel });
  vi.stubGlobal("BroadcastChannel", Channel);
  const fetch = vi.fn().mockResolvedValueOnce(new Response(null, { status: 403 })).mockResolvedValueOnce(Response.json({ ok: true }));
  vi.stubGlobal("fetch", fetch);
  const listener = vi.fn();
  const unsubscribe = subscribePersonalChanges(listener);
  onTestFinished(unsubscribe);

  await expect(saveInvitationResponse("invite-id", { response: "accepted" })).rejects.toThrow();
  expect(listener).not.toHaveBeenCalled();
  expect(postMessage).not.toHaveBeenCalled();
  await saveInvitationResponse("invite-id", { response: "accepted", comment: "Private" });
  expect(listener).toHaveBeenCalledExactlyOnceWith({ invitationId: "invite-id", response: "accepted" });
  expect(postMessage).toHaveBeenCalledExactlyOnceWith("activities");

  notifyPersonalChange("context");
  expect(listener).toHaveBeenLastCalledWith("context");
  expect(postMessage).toHaveBeenLastCalledWith("context");
  unsubscribe();
  expect(close).toHaveBeenCalledOnce();
  notifyPersonalChange("activities");
  expect(listener).toHaveBeenCalledTimes(2);
});

it("works without BroadcastChannel and keeps example writes out of the live cache", async ({ onTestFinished }) => {
  vi.stubGlobal("window", {});
  const listener = vi.fn();
  onTestFinished(subscribePersonalChanges(listener));
  await saveInvitationResponse("demo", { response: "declined" }, async () => Response.json({ ok: true }));
  expect(listener).not.toHaveBeenCalled();
  notifyPersonalChange("activities");
  expect(listener).toHaveBeenCalledExactlyOnceWith("activities");
});
