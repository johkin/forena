import { z } from "zod";
import type { CapabilitySignal } from "../../supabase/functions/_shared/capability-types";
import { getFormatter } from "./date-time";

export const rotationCalendarSchema = z.array(z.object({
  id: z.string(),
  teamName: z.string(),
  title: z.string(),
  location: z.string(),
  startsAt: z.iso.datetime({ offset: true }),
  endsAt: z.iso.datetime({ offset: true }),
  status: z.enum(["published", "cancelled"]),
  players: z.array(z.object({
    personId: z.string(),
    name: z.string(),
    response: z.enum(["pending", "accepted", "declined"]),
  })),
}));

export type RotationActivity = z.infer<typeof rotationCalendarSchema>[number];
type Conflict = {
  personId: string;
  player: string;
  first: RotationActivity;
  second: RotationActivity;
};

/** Sweep by start time. Only overlapping accepted intervals for this person
 * survive until their next activity. Gathering times and travel never enter. */
export function rotationConflicts(activities: RotationActivity[]): Conflict[] {
  const active = new Map<string, RotationActivity[]>();
  const conflicts: Conflict[] = [];
  for (const second of [...activities].sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt))) {
    if (second.status !== "published") continue;
    const start = Date.parse(second.startsAt);
    for (const { personId, name, response } of second.players) {
      if (response !== "accepted") continue;
      const previous = (active.get(personId) ?? []).filter(item => Date.parse(item.endsAt) > start);
      for (const first of previous) conflicts.push({ personId, player: name, first, second });
      active.set(personId, [...previous, second]);
    }
  }
  return conflicts;
}

export function rotationActivityTime(activity: Pick<RotationActivity, "startsAt" | "endsAt">, timeZone: string) {
  return getFormatter(timeZone, {
    weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit",
  }).formatRange(new Date(activity.startsAt), new Date(activity.endsAt));
}

/** The assistant receives only conflicts. Never serialize the weekly player
 * lists, identifiers, locations or other players' answers into model context. */
export function rotationSignals(activities: RotationActivity[], timeZone: string, evaluatedAt: Date) {
  const current = activities.filter(item => Date.parse(item.endsAt) > evaluatedAt.getTime());
  return rotationConflicts(current).map(({ player, first, second }) => {
    const pair = [first, second].map(item => ({
      title: item.title, team: item.teamName, time: rotationActivityTime(item, timeZone),
    }));
    const signal = {
      capabilityId: "rotationTraining",
      type: "accepted_time_conflict",
      severity: "warning",
      title: `Tidskrock för ${player}`,
      text: `${player} har tackat ja till både ${first.title} (${first.teamName}, ${pair[0].time}) och ${second.title} (${second.teamName}, ${pair[1].time}).`,
      facts: { player, activities: pair, timeZone },
      actions: [],
    } satisfies CapabilitySignal;
    return { ...signal, evaluatedAt: evaluatedAt.toISOString() };
  });
}

export type RotationSignal = ReturnType<typeof rotationSignals>[number];
