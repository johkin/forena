import { randomBytes } from "node:crypto";
import { calendarTokenHash, privateCalendarHeaders } from "@/lib/calendar-subscription";
import { getSiteUrl } from "@/lib/site-url";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

function failure(status: number) {
  return new Response(null, { status, headers: privateCalendarHeaders });
}

async function changeSubscription(request: Request, create: boolean) {
  const origin = new URL(request.url).origin;
  if (request.headers.get("origin") !== origin) return failure(403);
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) return failure(401);
    // Check server configuration before rotating a working link.
    if (create) createAdminClient();
    const token = create ? randomBytes(32).toString("hex") : null;
    const result = await supabase.rpc("set_calendar_subscription", {
      token_hash: token ? calendarTokenHash(token) : null,
    });
    if (result.error) return failure(result.error.code === "42501" ? 403 : 503);
    if (!token) return new Response(null, { status: 204, headers: privateCalendarHeaders });
    const url = `${getSiteUrl(origin)}/api/me/calendar.ics?token=${token}`;
    return Response.json({ url }, { headers: privateCalendarHeaders });
  } catch {
    return failure(503);
  }
}

export function POST(request: Request) {
  return changeSubscription(request, true);
}

export function DELETE(request: Request) {
  return changeSubscription(request, false);
}
