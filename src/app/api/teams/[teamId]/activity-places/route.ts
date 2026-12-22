import { z } from "zod";
import { placeCommand, placeFeedback, placeSuggestion } from "@/lib/activity-places";
import { PlaceError, runPlaceRequest } from "@/lib/activity-places-service";
import { createClient } from "@/lib/supabase/server";

type Props = { params: Promise<{ teamId: string }> };
const input = z.union([placeCommand, placeSuggestion, placeFeedback]);

function failure(status: number, error: string) {
  return Response.json({ error }, { status });
}

async function run({ params }: Props, operation: z.infer<typeof input> | { op: "read" }) {
  const { teamId } = await params;
  if (!z.guid().safeParse(teamId).success) return failure(400, "Ogiltigt lag.");
  const client = await createClient();
  if (!(await client.auth.getUser()).data.user) return failure(401, "Logga in igen.");
  try {
    const data = await runPlaceRequest(client, teamId, operation);
    return Response.json({ data }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    if (error instanceof PlaceError) return failure(error.status, error.message);
    return failure(503, "Aktivitetsplatserna kunde inte uppdateras. Försök igen.");
  }
}

export function GET(_request: Request, props: Props) {
  return run(props, { op: "read" });
}

export async function POST(request: Request, props: Props) {
  if (request.headers.get("origin") !== new URL(request.url).origin) return failure(403, "Otillåten begäran.");
  const parsed = input.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return failure(400, "Kontrollera ditt urval och försök igen.");
  return run(props, parsed.data);
}
