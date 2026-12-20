import { z } from "zod";
import { rotationCommand, rotationData } from "@/lib/rotation";
import { createClient } from "@/lib/supabase/server";

type Props = { params: Promise<{ teamId: string }> };

function failure(status: number, error: string) {
  return Response.json({ error }, { status });
}

export async function POST(request: Request, { params }: Props) {
  if (request.headers.get("origin") !== new URL(request.url).origin) {
    return failure(403, "Otillåten begäran.");
  }
  const { teamId } = await params;
  const parsed = rotationCommand.safeParse(await request.json().catch(() => null));
  if (!z.guid().safeParse(teamId).success || !parsed.success) {
    return failure(400, "Kontrollera uppgifterna och försök igen.");
  }
  const client = await createClient();
  if (!(await client.auth.getUser()).data.user) return failure(401, "Logga in igen.");
  const { error } = await client.rpc("command_rotation", { target_team_id: teamId, command: parsed.data });
  if (error) {
    if (error.code === "42501") return failure(403, "Du saknar behörighet för ändringen.");
    if (error.code === "40001") return failure(409, "Schemat har ändrats. Ladda om sidan innan du fortsätter.");
    if (error.code === "55000") return failure(409, "Veckan har börjat eller träningarna har ändrats. Ladda om sidan.");
    if (error.code === "23505") return failure(409, "Veckan eller förslaget finns redan. Ladda om sidan.");
    if (error.code === "23514") {
      if (parsed.data.op === "accept") return failure(409, "Kallelserna kunde inte uppdateras. Inget byte genomfördes.");
      if (parsed.data.op === "member") return failure(409, "Kontrollera lagtillhörighet och ta bort framtida tilldelningar före borttagning.");
      if (parsed.data.op === "create") return failure(409, "Välj en undergrupp med spelare och lediga veckor hos samma lag.");
      return failure(409, "Kontrollera träningsveckan, spelarna och antalet lediga platser.");
    }
    return failure(500, "Ändringen kunde inte bekräftas. Ladda om sidan.");
  }

  const refreshed = await client.rpc("read_rotation", { target_team_id: teamId });
  const result = rotationData.safeParse(refreshed.data);
  if (refreshed.error || !result.success) {
    return failure(503, "Ändringen sparades. Ladda om sidan för att se aktuellt schema.");
  }
  return Response.json({ data: result.data }, { headers: { "Cache-Control": "private, no-store" } });
}
