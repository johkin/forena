import { z } from "zod";

const id = z.guid();
const revision = z.int().positive();
const period = { periodId: id, revision };
const capacity = z.int().positive().max(2147483647);

export const rotationCommand = z.discriminatedUnion("op", [
  z.strictObject({ op: z.literal("offer"), homeTeamId: id, firstId: id, secondId: id, capacity, enabled: z.boolean() }),
  z.strictObject({ op: z.literal("updateOffer"), weekId: id, revision, capacity, enabled: z.boolean() }),
  z.strictObject({ op: z.literal("create"), name: z.string().trim().min(1).max(100), groupId: id, weekIds: z.array(id).min(1) }),
  z.strictObject({ op: z.literal("member"), ...period, personId: id, active: z.boolean() }),
  z.strictObject({ op: z.literal("assign"), ...period, weekId: id, personIds: z.array(id) }),
  z.strictObject({ op: z.literal("publish"), ...period }),
  z.strictObject({ op: z.literal("withdraw"), assignmentId: id }),
  z.strictObject({ op: z.literal("flag"), assignmentId: id, offerAgain: z.boolean() }),
  z.strictObject({ op: z.literal("propose"), offeredId: id, requestedId: id }),
  z.strictObject({ op: z.literal("accept"), swapId: id }),
  z.strictObject({ op: z.literal("close"), swapId: id }),
]);
export type RotationCommand = z.infer<typeof rotationCommand>;

const named = z.object({ id, name: z.string() });
const training = z.object({
  id, title: z.string(), startsAt: z.string(), endsAt: z.string(), location: z.string(), cancelled: z.boolean(),
});
export type RotationTraining = z.infer<typeof training>;
const sessions = z.tuple([training, training]);
const week = z.object({ id, weekStart: z.string(), sessions, started: z.boolean() });
const offer = week.extend({
  capacity, enabled: z.boolean(), revision, home: named, host: named, periodId: id.nullable(),
});
export type RotationOffer = z.infer<typeof offer>;
const outcome = z.object({
  response: z.enum(["pending", "accepted", "declined", "maybe"]).nullable(),
  attendance: z.enum(["present", "absent", "unknown"]),
});
const assignment = z.object({
  id, person: named, outcomes: z.tuple([outcome, outcome]), offerAgain: z.boolean(), missed: z.boolean(),
});
export type RotationAssignment = z.infer<typeof assignment>;
const plan = named.extend({
  host: named, published: z.boolean(), revision, members: z.array(named),
  weeks: z.array(offer.extend({ assignments: z.array(assignment) })),
});
export type RotationPeriod = z.infer<typeof plan>;

// An alternative identifies a whole week, never the other family's child.
const option = z.object({
  assignmentId: id, weekStart: z.string(), sessions,
  conflicts: z.array(z.object({ sessionId: id, activity: training })),
});
export type RotationOption = z.infer<typeof option>;
const family = week.extend({
  assignmentId: id, person: named, period: named, host: named,
  options: z.array(option),
  swaps: z.array(z.object({ id, incoming: z.boolean(), other: option })),
});
export type RotationFamilyWeek = z.infer<typeof family>;

export const rotationData = z.object({
  timeZone: z.string(), canManage: z.boolean(),
  teams: z.array(named), players: z.array(named), groups: z.array(named),
  sessions: z.array(training), offers: z.array(offer), periods: z.array(plan),
  family: z.array(family),
});
export type RotationData = z.infer<typeof rotationData>;
