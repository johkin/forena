import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { Database, Json } from "./supabase/database.types";

const resultSchema = z.object({ seriesId: z.string().nullable(), activities: z.array(z.looseObject({ id: z.string() })).min(1) });

/** Used by both calendar editors. The approved MCP transaction calls the same database function. */
export async function createTeamActivities(client: SupabaseClient<Database>, teamId: string, activityType: string,
  fields: { title: string; description: string; location: string },
  occurrences: { startsAt: string; endsAt: string; gatheringAt: string | null; responseDueAt: string }[], recurrence?: Json) {
  const { data, error } = await client.rpc("create_team_activities", {
    target_team_id: teamId, activity_type: activityType, fields, occurrences, recurrence,
  });
  if (error) return null;
  return resultSchema.parse(data);
}
