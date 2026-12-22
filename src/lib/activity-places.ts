import { z } from "zod";

const id = z.guid();
const named = z.object({ id, name: z.string() });
const uniqueIds = (values: string[]) => new Set(values).size === values.length;
const ids = z.array(id).nonempty().refine(uniqueIds);
const count = z.int().positive().max(2147483647);
const policyText = z.string().trim().max(2000);
export const placePolicy = z.strictObject({
  typeId: id, mode: z.enum(["fair", "attendance", "custom"]), months: z.int().min(1).max(12), text: policyText,
}).refine(value => value.mode !== "custom" || value.text.length > 0);
export type PlacePolicy = z.infer<typeof placePolicy>;
const assignment = z.strictObject({
  offerId: id, personIds: ids, responseDueAt: z.iso.datetime({ offset: true }).optional(),
});
export const placeCommand = z.discriminatedUnion("op", [
  z.strictObject({ op: z.literal("policy"), policy: placePolicy }),
  z.strictObject({ op: z.literal("offer"), activityIds: ids, capacity: count.nullable(),
    teams: z.array(z.strictObject({ teamId: id, capacity: count.nullable() })).nonempty() }),
  z.strictObject({ op: z.literal("withdraw"), offerId: id, personIds: z.array(id).refine(uniqueIds) }),
  z.strictObject({ op: z.literal("confirm"), groupId: id.optional(), assignments: z.array(assignment).nonempty() }),
]);
export type PlaceCommand = z.infer<typeof placeCommand>;
export const placeFeedback = z.strictObject({ op: z.literal("feedback"), text: policyText.min(1), typeId: id });
export const placeSuggestion = z.strictObject({ op: z.literal("suggest"), groupId: id, instructions: policyText,
  requests: z.array(z.strictObject({offerId: id, count})).nonempty() });
export type PlaceSuggestion = z.infer<typeof placeSuggestion>;
export const policyFeedback = z.object({ interpretation: z.string(), warning: z.string(), suggestion: z.string() });
export type PolicyFeedback = z.infer<typeof policyFeedback>;
export const selectionResult = z.object({
  clarification: z.string().optional(),
  proposals: z.array(z.object({offerId: id, from: z.string(), through: z.string(), interpretation: z.string(),
    players: z.array(z.object({personId: id, reason: z.string()})), warnings: z.array(z.string())})),
});
export type SelectionResult = z.infer<typeof selectionResult>;
const activity = z.object({
  id, typeId: id, title: z.string(), startsAt: z.string(), endsAt: z.string(), location: z.string(),
  responseDueAt: z.string().nullable(), invitationSendAt: z.string().nullable(),
});
const offer = z.object({
  unavailableIds: z.array(id).optional(), stopped: z.boolean().optional(),
  id, activity, host: named, capacity: count.nullable(), available: z.int().nonnegative(),
  teams: z.array(named.extend({ capacity: count.nullable(), booked: z.int().nonnegative() })),
  reservations: z.array(z.object({personId: id, name: z.string(), response: z.string(), responseDueAt: z.string().nullable()})),
  conflicts: z.array(z.object({personId: id, startsAt: z.string(), endsAt: z.string()})),
});
export const placeData = z.object({
  timeZone: z.string(), teams: z.array(named), types: z.array(named), groups: z.array(named),
  players: z.array(named.extend({groupIds: z.array(id), positions: z.array(z.string())})),
  activities: z.array(activity), offers: z.array(offer), policies: z.array(placePolicy),
});
export type PlaceData = z.infer<typeof placeData>;
export type PlaceOffer = z.infer<typeof offer>;
