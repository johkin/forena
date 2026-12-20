import type { InvitationResponse } from "@/domain/club";

type PersonalChange = "context" | "activities" | { invitationId: string; response: InvitationResponse };

// Server actions and activity dialogs can finish outside the mounted dashboard.
// Only this tab gets the confirmed answer. Other tabs recheck their own session.
const changes = new Set<(change: PersonalChange) => void>();
const channelName = "forena-personal-changes";
let channel: BroadcastChannel | undefined;

export function notifyPersonalChange(change: PersonalChange) {
  if (typeof window === "undefined") return;
  for (const listener of changes) listener(change);
  channel?.postMessage(change === "context" ? "context" : "activities");
}

export function subscribePersonalChanges(listener: (change: PersonalChange) => void) {
  changes.add(listener);
  if (!channel && typeof window.BroadcastChannel === "function") channel = new BroadcastChannel(channelName);
  if (channel) channel.onmessage = ({ data }) => {
    if (data === "context" || data === "activities") {
      for (const receive of changes) receive(data);
    }
  };
  return () => {
    changes.delete(listener);
    if (!changes.size) {
      channel?.close();
      channel = undefined;
    }
  };
}
