import { calendarTokenHash, privateCalendarHeaders } from "@/lib/calendar-subscription";
import { personalIcs } from "@/lib/personal-ics";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

function failure(status: number) {
  return new Response(null, { status, headers: privateCalendarHeaders });
}

export async function GET(request: Request) {
  const tokens = new URL(request.url).searchParams.getAll("token");
  try {
    let result;
    if (tokens.length) {
      // Never fall back to a cookie if a stale or malformed link was supplied.
      if (tokens.length !== 1 || !/^[a-f0-9]{64}$/.test(tokens[0])) return failure(404);
      result = await createAdminClient().rpc("read_calendar_subscription", { token_hash: calendarTokenHash(tokens[0]) });
    } else {
      const supabase = await createClient();
      const { data, error } = await supabase.auth.getUser();
      if (error || !data.user) return failure(401);
      result = await supabase.rpc("read_personal_calendar");
    }
    if (result.error) return failure(503);
    if (result.data === null) return failure(tokens.length ? 404 : 401);
    return new Response(personalIcs(result.data), {
      headers: {
        ...privateCalendarHeaders,
        "Content-Type": "text/calendar; charset=utf-8",
        "Content-Disposition": 'inline; filename="forena.ics"',
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    // Returning an empty feed on failure would delete events in subscribers' calendars.
    return failure(503);
  }
}
