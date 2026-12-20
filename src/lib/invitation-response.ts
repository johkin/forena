import type { InvitationResponse } from "@/domain/club";
import { notifyPersonalChange } from "./personal-changes";

export type InvitationRequest = (path: string, init?: RequestInit) => Promise<Response>;

export async function saveInvitationResponse(
  invitationId: string,
  change: { response: InvitationResponse; comment?: string },
  request: InvitationRequest = fetch,
) {
  // Quick replies omit comment so the server preserves any existing text.
  const result = await request(`/api/invitations/${encodeURIComponent(invitationId)}/respond`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(change),
  });
  if (!result.ok) throw new Error("Svaret kunde inte sparas. Försök igen.");
  if (request === fetch) notifyPersonalChange({ invitationId, response: change.response });
}
