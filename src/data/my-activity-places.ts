import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";

const myPlaces = z.array(z.object({
  activityId: z.string(), personId: z.string(), organizationId: z.string(),
  teamId: z.string(), teamName: z.string(), teamSlug: z.string(), sectionId: z.string(), season: z.string(),
  title: z.string(), startsAt: z.string(), endsAt: z.string(), location: z.string(),
  invited: z.boolean(), released: z.boolean(), invitationSendAt: z.string().nullable(), responseDueAt: z.string().nullable(),
}));

/** Limited to the current player and their wards, including before invitations are created. */
export async function readMyActivityPlaces(supabase: SupabaseClient<Database>) {
  const { data, error } = await supabase.rpc("my_activity_places");
  if (error) throw new Error("Dina aktivitetsplatser kunde inte hämtas.");
  return myPlaces.parse(data);
}
