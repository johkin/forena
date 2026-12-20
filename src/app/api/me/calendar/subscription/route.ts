import { randomBytes } from "node:crypto";
import { calendarTokenHash, privateCalendarHeaders } from "@/lib/calendar-subscription";
import { getSiteUrl } from "@/lib/site-url";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

function failure(status: number) {
  return new Response(null, { status, headers: privateCalendarHeaders });
}

async function authenticatedClient(request: Request) {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return null;
  const expectedAccount = request.headers.get("X-Forena-Account");
  if (expectedAccount !== null && expectedAccount !== data.user.id) return null;
  return supabase;
}

export async function GET(request: Request) {
  try {
    const supabase = await authenticatedClient(request);
    if (!supabase) return failure(401);
    const { data, error } = await supabase.rpc("has_calendar_subscription");
    if (error || typeof data !== "boolean") return failure(503);
    return Response.json({ active: data }, { headers: privateCalendarHeaders });
  } catch {
    return failure(503);
  }
}

function subscriptionOrigin(request: Request) {
  const url = new URL(request.url);
  // Next normalizes loopback IPs to localhost. Restore the exact host and port used by the browser.
  if (url.hostname === "localhost" && request.headers.get("host") === url.host.replace("localhost", "127.0.0.1")) {
    url.hostname = "127.0.0.1";
  }
  return url.origin;
}

async function changeSubscription(request: Request, create: boolean) {
  const origin = subscriptionOrigin(request);
  if (request.headers.get("origin") !== origin) return failure(403);
  try {
    const supabase = await authenticatedClient(request);
    if (!supabase) return failure(401);
    if (!create) {
      const { error } = await supabase.rpc("set_calendar_subscription", { token_hash: null });
      if (error) return failure(error.code === "42501" ? 403 : 503);
      return new Response(null, { status: 204, headers: privateCalendarHeaders });
    }

    const condition = request.headers.get("If-None-Match");
    if (condition !== null && condition !== "*") return failure(400);
    // Check server configuration before rotating a working link.
    createAdminClient();
    const token = randomBytes(32).toString("hex");
    const params = { token_hash: calendarTokenHash(token) };
    const result = condition === "*"
      ? await supabase.rpc("create_calendar_subscription", params)
      : await supabase.rpc("set_calendar_subscription", params);
    if (result.error) return failure(result.error.code === "42501" ? 403 : 503);
    if (condition === "*" && result.data !== true) return failure(result.data === false ? 409 : 503);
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
