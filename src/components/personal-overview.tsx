"use client";

import { reservationLabel } from "../lib/personal-calendar";
import { invitationResponseOpen } from "../lib/pending-invitations";
import { OverviewInvitationResponse } from "./overview-invitation-response";
import type { OverviewItem, OverviewAnswered, OverviewRespond } from "./personal-overview-types";
import { attendanceNames } from "../lib/attendance-names";
import { getFormatter } from "../lib/date-time";

type Props<T extends OverviewItem> = {
  activities: T[];
  timeZone: string;
  onOpenActivity: (item: T) => void;
  title?: string;
  id?: string;
  emptyMessage?: string;
  onAnswered?: OverviewAnswered;
  onRespond?: OverviewRespond;
  pendingInvitations?: ReadonlySet<string>;
  demo?: boolean;
  referenceTime?: string;
  personNames?: ReadonlyMap<string, string>;
};

/** Count people once, even when their invitations occur in several activities. */
export function overviewNames(items: readonly OverviewItem[]) {
  const people = new Map(items.filter(item => !item.activityOnly).map(item => [item.member.id, { personId: item.member.id, displayName: item.member.displayName }]));
  return attendanceNames([...people.values()]);
}

function when(value: string, timeZone: string) {
  // Use cached formatter to avoid expensive instantiation of Intl.DateTimeFormat on every render
  return getFormatter(timeZone, {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

export function PersonalOverview<T extends OverviewItem>({ activities, timeZone, onOpenActivity, title = "För mig", id = "personal-overview-title", emptyMessage = "Inga personliga aktiviteter kräver din uppmärksamhet just nu.", onAnswered, demo = false, referenceTime, onRespond, pendingInvitations, personNames }: Props<T>) {
  const names = personNames ?? overviewNames(activities);

  const grouped = new Map<string, T[]>();
  for (const item of activities) {
    const group = grouped.get(item.activity.id) ?? [];
    if (!group.some(person => person.member.id === item.member.id)) group.push(item);
    grouped.set(item.activity.id, group);
  }

  return <section className="card personal-overview" aria-labelledby={id}>
    <details className="overview-details" open>
    <summary className="card-heading">
      <div><p className="eyebrow">Personligt</p><h2 id={id}>{title}</h2></div>
      {grouped.size ? <span className="badge">{grouped.size}</span> : null}
    </summary>
    {grouped.size ? <div className="personal-activity-list">
      {[...grouped.values()].map((people) => {
        const item = people[0];
        const dueAt = item.activity.gatheringAt ?? item.activity.startsAt;
        return <div className="personal-activity-row" data-response={people.some(person => person.invitation?.response === "pending") ? "pending" : undefined} key={item.activity.id}>
          <button className="personal-activity-main" type="button" onClick={() => onOpenActivity(item)}>
            {/* Use cached formatter to avoid expensive instantiation of Intl.DateTimeFormat inside loop */}
            <span className="overview-date-badge" aria-hidden="true"><small>{getFormatter(item.organization?.timeZone ?? timeZone, { weekday: "short" }).format(new Date(dueAt))}</small><strong>{getFormatter(item.organization?.timeZone ?? timeZone, { day: "numeric" }).format(new Date(dueAt))}</strong></span>
            <span className="personal-activity-copy">
              <small>{[item.organization?.name, item.team.name].filter(Boolean).join(" · ")}</small>
              <strong>{item.activity.title}</strong>

              <span>{when(dueAt, item.organization?.timeZone ?? timeZone)} · {item.activity.location}</span>

            </span>
            <b aria-hidden="true">→</b>
          </button>
          <div className="personal-activity-people">{people.filter(person => !person.activityOnly).map(person => {
            const currentTime = referenceTime ?? new Date().toISOString();
            const deadlinePassed = person.invitation && person.activity.responseDueAt
              && Date.parse(person.activity.responseDueAt) <= Date.parse(currentTime) && !person.canManageActivity;
            const zone = person.organization?.timeZone ?? timeZone;
            const message = person.placeStatus === "reserved" ? reservationLabel(person.activity.invitationSendAt, zone)
              : person.placeStatus === "released" ? "Platsen är frigjord"
              : deadlinePassed && person.placeStatus === "invited" && person.invitation?.response === "accepted"
                ? "Du kan fortfarande lämna återbud"
              : deadlinePassed ? "Svarstiden har gått ut"
              : person.placeStatus === "invited" && person.activity.responseDueAt ? "Svara senast " + when(person.activity.responseDueAt, zone) : undefined;
            return <OverviewInvitationResponse key={person.member.id} item={person} displayName={names.get(person.member.id)}
              readOnly={!invitationResponseOpen(person, currentTime)}
              closedMessage={message}
              demo={demo} onAnswered={onAnswered} onRespond={onRespond}
              busy={person.invitation ? pendingInvitations?.has(person.invitation.id) : false} />;
          })}</div>
        </div>;
      })}
    </div> : <p className="overview-empty">{emptyMessage}</p>}
    </details>
  </section>;
}
