import { z } from "zod";
import { readEvaluation } from "@/capabilities/player-evaluation/server";
import { readViews } from "@/extensions/server";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";

export async function GET(
  request: Request,
  context: { params: Promise<{ teamId: string }> },
) {
  if (!isSupabaseConfigured()) return Response.json([]);
  const { teamId } = await context.params;
  const query = new URL(request.url).searchParams;
  const activityId = query.get("activityId") ?? undefined;
  if (
    !z.guid().safeParse(teamId).success ||
    !z.guid().optional().safeParse(activityId).success
  )
    return new Response(null, { status: 400 });
  const client = await createClient();
  if (!(await client.auth.getUser()).data.user)
    return new Response(null, { status: 401 });
  try {
    const entries = await readViews({ client, teamId, activityId, query }, [
      readEvaluation,
    ]);
    return Response.json(entries, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    if (error instanceof RangeError) return new Response(null, { status: 400 });
    throw error;
  }
}
