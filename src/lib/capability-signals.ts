import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "./supabase/database.types";
import { rotationCalendarSchema, rotationSignals, type RotationSignal } from "./rotation-calendar";

export const teamSignalSchema = z.object({
  id: z.string(), activityId: z.string(), revision: z.number().int(),
  severity: z.enum(["info", "warning"]), title: z.string(), text: z.string(),
  capabilityId: z.string(), type: z.string(), evaluatedAt: z.string(), facts: z.record(z.string(), z.unknown()),
  actions: z.array(z.object({ id: z.enum(["remind-unanswered", "invite-more-players"]), label: z.string() })),
  lastAction: z.object({ id: z.string(), createdAt: z.string(), result: z.unknown() }).nullable(),
});
export type StoredSignal = z.infer<typeof teamSignalSchema>;
export type TeamSignal = StoredSignal | RotationSignal;

/** A conflict spans two activities which may both belong to other teams.
 * Evaluate against current memberships on read, without persisting children's
 * names on an activity or granting actions on the host team's signal. */
export async function readTeamSignals(
  client: SupabaseClient<Database>, teamId: string, timeZone: string,
  permissions: { canViewTeam: boolean; canManageInvitations: boolean },
) {
  if (!permissions.canManageInvitations) return { available: true, items: [] };
  const [stored, rotation] = await Promise.all([
    client.rpc("read_team_signals", { target_team_id: teamId }),
    permissions.canViewTeam
      ? client.rpc("read_rotation_calendar", { target_team_id: teamId })
      : Promise.resolve({ data: [], error: null }),
  ]);
  const persisted = z.array(teamSignalSchema).safeParse(stored.data);
  const calendar = rotationCalendarSchema.safeParse(rotation.data);
  const items: TeamSignal[] = [
    ...(calendar.success ? rotationSignals(calendar.data, timeZone, new Date()) : []),
    ...(persisted.success ? persisted.data : []),
  ];
  return { available: !stored.error && persisted.success && !rotation.error && calendar.success, items };
}
