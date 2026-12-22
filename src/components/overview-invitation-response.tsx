"use client";

import { useRef, useState } from "react";
import { saveInvitationResponse } from "@/lib/invitation-response";
import type { InvitationResponse } from "@/domain/club";
import type { OverviewPersonItem, OverviewAnswered, OverviewRespond } from "./personal-overview-types";

type Invitation = NonNullable<OverviewPersonItem["invitation"]>;
type Props = {
  item: OverviewPersonItem;
  readOnly: boolean;
  closedMessage?: string;
  displayName?: string;
  demo?: boolean;
  onAnswered?: OverviewAnswered;
  onRespond?: OverviewRespond;
  busy?: boolean;
};

const labels = { pending:"Ej svarat", accepted:"Kommer", declined:"Kan ej" } as const;

/** One person's answer, independent of other people and the activity-details trigger. */
export function OverviewInvitationResponse({ item, displayName, readOnly, closedMessage, demo = false, onAnswered, onRespond, busy=false }:Props) {
  const { invitation } = item;
  const name = item.member.displayName;
  const [saved, setSaved]=useState<{base:Invitation; response:InvitationResponse}>();
  const [pending, setPending]=useState(false);
  const [error, setError]=useState<Invitation>();
  const writing=useRef(false);
  // A fresh server snapshot supersedes a locally confirmed answer after refresh/push.
  const response=saved && saved.base===invitation ? saved.response : invitation?.response;
  const released = item.placeStatus === "released" || (item.placeStatus === "invited" && response === "declined");
  async function answer(next:"accepted"|"declined") {
    if(!invitation || readOnly || released || demo || busy || writing.current || response===next)return;
    writing.current=true;setPending(true);setError(undefined);
    try {
      if(onRespond) {
        if(!await onRespond(invitation.id,next)) return;
      } else {
        await saveInvitationResponse(invitation.id, { response: next });
      }
      setSaved({base:invitation,response:next});
      onAnswered?.(invitation.id, next);
    } catch {setError(invitation);}
    finally {writing.current=false;setPending(false);}
  }
  return <div className="personal-activity-person" data-read-only={readOnly || undefined} data-invitation-id={invitation?.id}>
    <span className="overview-person-avatar" aria-hidden="true">{name.slice(0,1)}</span>
    <div className="overview-person-copy"><strong title={displayName && displayName!==name ? name : undefined}>{displayName && displayName!==name ? <><span aria-hidden="true">{displayName}</span><span className="sr-only">{name}</span></> : name}</strong><span>{[item.hasDutyAssignment ? "Bokad arbetsuppgift" : undefined,response ? labels[response] : undefined,closedMessage].filter(Boolean).join(" · ") || "Ingen kallelse ännu"}</span></div>
    {invitation ? <div className="overview-response-actions" role="group" aria-label={`Kallelsesvar för ${name}`}>
      {(["accepted","declined"] as const).map(value=><button key={value} type="button" data-response={value} aria-label={`${labels[value]}: ${name}`} aria-pressed={response===value} disabled={readOnly || released || demo || pending || busy} onClick={()=>void answer(value)}><span aria-hidden="true">{value==="accepted" ? "✓" : "×"}</span> {labels[value]}</button>)}
    </div> : null}
    {pending ? <small className="overview-response-feedback" role="status">Sparar svaret för {name}…</small> : saved && saved.base===invitation ? <small className="sr-only" role="status">Svaret för {name} har sparats.</small> : null}
    {error && error===invitation ? <small className="overview-response-feedback" role="alert">Svaret kunde inte sparas. Försök igen.</small> : null}
  </div>;
}
