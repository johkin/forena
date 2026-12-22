import type { Activity, FamilyActivity, Invitation } from "../domain/club";

type ResponseContext = {
  activity: Pick<Activity, "status" | "endsAt" | "responseDueAt">;
  canManageActivity?: boolean;
  placeStatus?: FamilyActivity["placeStatus"];
  invitation?: Pick<Invitation, "response">;
};

/** Management permission bypasses the deadline, never cancellation or the activity's end. */
export function invitationResponseOpen(item: ResponseContext, referenceTime: string): boolean {
  const now = Date.parse(referenceTime);
  return item.placeStatus !== "reserved" && item.placeStatus !== "released"
    && item.activity.status !== "cancelled"
    && Date.parse(item.activity.endsAt) > now
    && (!item.activity.responseDueAt || Date.parse(item.activity.responseDueAt) > now || (item.canManageActivity === true && !item.placeStatus)
      || (item.placeStatus === "invited" && item.invitation?.response === "accepted"));
}

export function needsInvitationResponse(item: ResponseContext, referenceTime: string): boolean {
  return item.invitation?.response === "pending"
    && invitationResponseOpen(item, referenceTime);
}
