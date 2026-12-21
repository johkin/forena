import type { createClient } from "@/lib/supabase/server";
import { readContributionSchema, type ReadContribution } from "./contract";

export type ReadContext = {
  client: Awaited<ReturnType<typeof createClient>>;
  teamId: string;
  activityId?: string;
  query: URLSearchParams;
};
type Contributor = (context: ReadContext) => Promise<ReadContribution | null>;

export async function readViews(
  context: ReadContext,
  contributors: Contributor[],
) {
  const entries = await Promise.all(contributors.map((read) => read(context)));
  return entries
    .filter((entry) => entry !== null)
    .sort((a, b) => a.order - b.order)
    .map((entry) => {
      const parsed = readContributionSchema.safeParse(entry);
      return parsed.success ? parsed.data : { schemaVersion: null };
    });
}
