"use client";

import { ExtensionReadViews } from "@/extensions/extension-read-views";
import { DisciplineFields } from "./discipline-fields";
import { useActivityClock } from "@/lib/use-activity-clock";
import { ActivityInvitationResponse } from "./activity-invitation-response";
import { useCallback, useEffect, useState } from "react";
import { reservationLabel } from "@/lib/personal-calendar";
import type { Activity, FamilyActivity, Member, Organization, Team } from "@/domain/club";
import { ActivityStaffingList } from "@/components/activity-staffing-list";
import { ActivityParticipantPicker } from "@/components/activity-participant-picker";
import { activityDateKey } from "@/lib/activity-range";
import { ActivityDutySchedule } from "@/components/activity-duty-schedule";
import type { ActivityRole } from "@/lib/activity-participation";
import { AttendanceModal } from "@/components/attendance-modal";
import { useModalScrollLock } from "@/lib/use-modal-scroll-lock";

type DeliveryChannel = {
  channel: "email" | "push";
  status: "pending" | "sent" | "failed" | "skipped";
  provider: string | null;
  attempts: number;
  sentAt: string | null;
  lastError: string | null;
};

type DeliveryItem = {
  outboxId: string;
  type: string;
  status: "pending" | "processing" | "sent" | "failed" | "cancelled";
  scheduledAt: string;
  sentAt: string | null;
  attempts: number;
  lastError: string | null;
  channels: DeliveryChannel[];
};

type DeliveryStatus = {
  queued: number;
  sent: number;
  failed: number;
  deliveries: DeliveryItem[];
};

type ActivityInvitee = {
  personId: string;
  displayName: string;
  role: ActivityRole;
  dutyTypeId?: string | null;
  dutyCompletedAt?: string | null;
  registeredByLeader?: boolean;
  response: "pending" | "accepted" | "declined";
};

type Props = {
  activity: Activity;
  placeStatus?: FamilyActivity["placeStatus"];
  organization: Organization;
  team: Team;
  canManageActivity: boolean;
  canManageInvitations: boolean;
  canManagePlaces?: boolean;
  canManageAttendance: boolean;
  rosterMembers: Member[];
  onClose: () => void;
  onEdit: (activity: Activity) => void;
};

const statusLabels: Record<DeliveryChannel["status"], string> = {
  pending: "Väntar",
  sent: "Skickad",
  failed: "Misslyckad",
  skipped: "Ej använd",
};

export function ActivityDetailModal({ activity, placeStatus, organization, team, canManageActivity, canManageInvitations, canManagePlaces, canManageAttendance, rosterMembers, onClose, onEdit }: Props) {
  useModalScrollLock();
  const timeZone = organization.timeZone ?? "Europe/Stockholm";
  const [deliveryStatus, setDeliveryStatus] = useState<DeliveryStatus | null>(null);
  const [invitees, setInvitees] = useState<ActivityInvitee[]>([]);
  const [deliveryError, setDeliveryError] = useState(false);
  const [attendanceOpen, setAttendanceOpen] = useState(false);
  const now = useActivityClock(activity.startsAt, activity.endsAt, activity.invitationSendAt);
  const activityEnded = new Date(activity.endsAt).getTime() <= now;
  const readOnly = activityEnded || activity.status === "cancelled";
  const scheduledSend = !readOnly && activity.status === "published" && activity.invitationSendAt && Date.parse(activity.invitationSendAt) > now
    ? activity.invitationSendAt : undefined;
  const activityStarted = new Date(activity.startsAt).getTime() <= now;
  const date = new Intl.DateTimeFormat("sv-SE", { timeZone, weekday: "long", day: "numeric", month: "long" }).format(new Date(activity.startsAt));
  const time = new Intl.DateTimeFormat("sv-SE", { timeZone, hour: "2-digit", minute: "2-digit" });

  const loadDelivery = useCallback(async (activityId: string, shouldApply: () => boolean = () => true) => {
    try {
      const response = await fetch(`/api/activities/${activityId}/events`);
      if (!response.ok) throw new Error();
      const body = await response.json();
      if (shouldApply()) {
        setDeliveryStatus(body.deliveryStatus ?? null);
        setDeliveryError(false);
      }
    } catch {
      if (shouldApply()) setDeliveryError(true);
    }
  }, []);

  useEffect(() => {
    if (!canManageInvitations) return;
    let cancelled = false;
    // The shared loader only updates state after awaiting the fetch response.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadDelivery(activity.id, () => !cancelled);
    return () => { cancelled = true; };
  }, [activity.id, canManageInvitations, loadDelivery]);

  useEffect(() => {
    if (!canManageInvitations) return;
    let cancelled = false;
    fetch(`/api/activities/${activity.id}`)
      .then(async (response) => {
        if (!response.ok) throw new Error();
        return response.json();
      })
      .then((body) => { if (!cancelled) setInvitees(body.invitees ?? []); })
      .catch(() => { if (!cancelled) setInvitees([]); });
    return () => { cancelled = true; };
  }, [activity.id, canManageInvitations]);

  async function refreshParticipation() {
    const response = await fetch(`/api/activities/${activity.id}`);
    if (!response.ok) throw new Error("Deltagarlistan kunde inte uppdateras. Öppna aktiviteten igen.");
    const detail = await response.json();
    setInvitees(detail.invitees ?? []);
    await loadDelivery(activity.id);
  }

  return <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="modal activity-detail-modal" role="dialog" aria-modal="true" aria-labelledby="activity-detail-title">
      <div className="card-heading"><div><p className="eyebrow">{team.name}</p><h2 id="activity-detail-title">{activity.title}</h2></div><button className="icon-button" onClick={onClose} aria-label="Stäng" type="button">✕</button></div>
      <div className="activity-detail-body">
        <p><span>Datum</span><strong>{date}{activityDateKey(activity.startsAt, timeZone) !== activityDateKey(activity.endsAt, timeZone) ? ` – ${new Intl.DateTimeFormat("sv-SE", { timeZone, weekday: "long", day: "numeric", month: "long" }).format(new Date(activity.endsAt))}` : ""}</strong></p>
        {activity.gatheringAt ? <p><span>Samling</span><strong>{time.format(new Date(activity.gatheringAt))}</strong></p> : null}
        <p><span>Tid</span><strong>{time.format(new Date(activity.startsAt))}–{time.format(new Date(activity.endsAt))}</strong></p>
        <p><span>Plats</span><strong>{activity.location || "Ingen plats angiven"}</strong></p>
        {!placeStatus && activity.responseDueAt ? <p><span>Svara senast</span><strong>{new Intl.DateTimeFormat("sv-SE", { timeZone, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(activity.responseDueAt))}</strong></p> : null}
        {activity.seriesId ? <span className="activity-series-badge">Aktivitetsserie</span> : null}
      </div>

      {activityEnded ? <p role="status">Aktiviteten är avslutad. Uppgifterna visas i läsläge.</p> : null}
      {canManageActivity ? <DisciplineFields teamId={team.id} scope="activity" activityId={activity.id} readOnly={readOnly}/> : null}
      {placeStatus === "reserved" ? <p role="status">{reservationLabel(scheduledSend, timeZone)}</p>
      : scheduledSend ? <p role="status">
        Kallelser är planerade att skickas <time dateTime={scheduledSend}>
          {new Intl.DateTimeFormat("sv-SE", { timeZone, day: "numeric", month: "long", year: "numeric" }).format(new Date(scheduledSend))} kl. {time.format(new Date(scheduledSend))}
        </time>.
      </p> : <ActivityInvitationResponse key={`invitations-${activity.id}`} activityId={activity.id} cancelled={activity.status === "cancelled"} readOnly={readOnly} canManageActivity={canManageActivity} timeZone={timeZone} />}
      {placeStatus !== "reserved" ? <ExtensionReadViews key={activity.teamId + activity.id} teamId={activity.teamId} activityId={activity.id} /> : null}
      {canManageInvitations ? <section className="activity-staffing" aria-labelledby="activity-staffing-title">
        <div className="card-heading"><div><p className="eyebrow">Kallelser</p><h3 id="activity-staffing-title">Bemanning</h3></div></div>
        <ActivityStaffingList invitees={invitees} />
      </section> : null}

      {canManageInvitations && !readOnly ? <>
        <ActivityParticipantPicker activityId={activity.id} rosterMembers={rosterMembers} invitedIds={invitees.map(p => p.personId)} onAdded={refreshParticipation} />

      </> : null}

      {placeStatus !== "reserved" ? <ActivityDutySchedule key={`duties-${activity.id}`} activityId={activity.id} startsAt={activity.startsAt} endsAt={activity.endsAt} timeZone={timeZone} context={{title:activity.title,location:activity.location,teamName:team.name,organizationName:organization.name}} readOnly={readOnly} /> : null}

      {canManageInvitations && deliveryStatus ? <details className="delivery-status">
        <summary><span>Leveransstatus</span><small>{deliveryStatus.sent} skickade · {deliveryStatus.queued} väntar · {deliveryStatus.failed} misslyckade</small></summary>
        <div className="delivery-summary">
          <span><strong>{deliveryStatus.sent}</strong> skickade</span>
          <span><strong>{deliveryStatus.queued}</strong> väntar</span>
          <span><strong>{deliveryStatus.failed}</strong> misslyckade</span>
        </div>
        {deliveryStatus.deliveries.length ? <ol className="delivery-list">{deliveryStatus.deliveries.slice(0, 20).map((delivery) => <li key={delivery.outboxId}>
          <div><strong>{delivery.type === "invitation_reminder" ? "Påminnelse" : "Kallelse"}</strong><small>{new Intl.DateTimeFormat("sv-SE", { timeZone, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(delivery.scheduledAt))} · försök {delivery.attempts}</small></div>
          <div className="delivery-channels">{delivery.channels.map((channel) => <span className={`delivery-channel ${channel.status}`} key={channel.channel}>{channel.channel === "email" ? "E-post" : "Push"}: {statusLabels[channel.status]}</span>)}</div>
        </li>)}</ol> : <p className="overview-empty">Inga notifieringar har köats för aktiviteten ännu.</p>}
      </details> : null}

      {canManageInvitations && deliveryError ? <p className="overview-empty" role="status">Leveransstatus kunde inte hämtas.</p> : null}
      <div className="modal-actions">
        {canManagePlaces && !activityStarted && activity.status === "published" ? <a className="secondary"
          href={`/o/${organization.slug}/t/${team.slug}/rotation?activityId=${encodeURIComponent(activity.id)}`}>Erbjud platser</a> : null}
        <button className="secondary" onClick={onClose} type="button">Stäng</button>{canManageAttendance && activityStarted && activity.status !== "cancelled" ? <button className="primary" onClick={() => setAttendanceOpen(true)} type="button">{activityEnded ? "Justera närvaro" : "Rapportera närvaro"}</button> : null}{canManageActivity && !readOnly ? <button className="secondary" onClick={() => onEdit(activity)} type="button">Redigera aktivitet</button> : null}</div>
    </section>
    {attendanceOpen && canManageAttendance ? <AttendanceModal activityId={activity.id} onClose={() => setAttendanceOpen(false)} /> : null}
  </div>;
}

