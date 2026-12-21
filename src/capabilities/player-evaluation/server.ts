import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { evaluationSchema } from "./contract";
import { evaluationView, factsSchema } from "./views";
import type { ReadContext } from "@/extensions/server";

const { metrics, scores, defaultGroups, threshold } = evaluationSchema.shape;
const configure = z.union([
  z.strictObject({ revision: z.null(), enabled: z.literal(true) }),
  z.strictObject({
    revision: z.guid(),
    enabled: z.literal(false),
    confirmDeletion: z.literal(true),
  }),
  z.strictObject({
    revision: z.guid(),
    enabled: z.literal(true),
    metrics,
    defaultGroups,
    threshold,
    confirmDeletion: z.boolean(),
  }),
]);
const rate = z.strictObject({ revision: z.guid(), scores });
type Context = { params: Promise<{ teamId: string }> };
export function evaluationHandler(operation: "read" | "configure" | "rate") {
  return async (request: Request, context: Context) => {
    const { teamId } = await context.params;
    // Next can normalize a loopback URL to localhost while the browser uses 127.0.0.1.
    const url = new URL(request.url);
    const origin =
      url.protocol + "//" + (request.headers.get("host") ?? url.host);
    if (operation !== "read" && request.headers.get("origin") !== origin)
      return new Response(null, { status: 403 });
    if (!z.guid().safeParse(teamId).success)
      return new Response(null, { status: 400 });
    const client = await createClient();
    if (!(await client.auth.getUser()).data.user)
      return new Response(null, { status: 401 });
    let command;
    if (operation !== "read") {
      const parsed = (operation === "rate" ? rate : configure).safeParse(
        await request.json().catch(() => null),
      );
      if (!parsed.success) return new Response(null, { status: 400 });
      command = parsed.data;
    }
    const { data, error } = await client.rpc("player_evaluation", {
      target_team_id: teamId,
      command,
    });
    if (error) {
      const status =
        error.code === "42501"
          ? 403
          : error.code === "PT409"
            ? 409
            : /^(22|23|21)/.test(error.code)
              ? 400
              : 500;
      return new Response(null, { status });
    }
    return Response.json(evaluationSchema.parse(data), {
      headers: { "Cache-Control": "private, no-store" },
    });
  };
}

export async function readEvaluation({
  client,
  teamId,
  activityId,
  query,
}: ReadContext) {
  const { data, error } = await client.rpc("player_evaluation", {
    target_team_id: teamId,
    training_id: activityId,
  });
  if (error?.code === "42501") return null;
  if (error) throw error;
  return data === null
    ? null
    : evaluationView(factsSchema.parse(data), !!activityId, query);
}
