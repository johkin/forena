import { NextResponse } from "next/server";
import { z } from "zod";
import { rotationCalendarSchema } from "@/lib/rotation-calendar";
import { withAuthenticatedRoute } from "@/lib/http/authenticated-route";

const querySchema = z.object({ teamId: z.guid(), monday: z.iso.date() });
const headers = { "Cache-Control": "private, no-store" };

export const GET = withAuthenticatedRoute(async (request, { supabase, userId }) => {
  const query = querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!query.success || new Date(query.data.monday).getUTCDay() !== 1) {
    return NextResponse.json({ error: "Ogiltigt lag eller vecka." }, { status: 400, headers });
  }
  const { data, error } = await supabase.rpc("read_rotation_calendar", {
    target_team_id: query.data.teamId,
    first_day: query.data.monday,
  });
  if (error?.code === "42501") {
    return NextResponse.json({ error: "Du saknar behörighet att läsa lagets kallelser." }, { status: 403, headers });
  }
  const result = rotationCalendarSchema.safeParse(data);
  if (error || !result.success) {
    return NextResponse.json({ error: "Veckans aktiviteter kunde inte hämtas." }, { status: 503, headers });
  }
  return NextResponse.json({ accountId: userId, activities: result.data }, { headers });
});
