import { z } from "zod";

export type CalendarAction = "status" | "create" | "replace" | "revoke";
export type CalendarSubscription =
  | { status: "loading" | "inactive" | "active" | "revoked" | "conflict" | "unauthorized" | "error" }
  | { status: "created"; url: string };

const methods = { status: "GET", create: "POST", replace: "POST", revoke: "DELETE" };
const subscriptionStatus = z.object({ active: z.boolean() });
const subscriptionLink = z.object({ url: z.url({ protocol: /^https?$/ }) });

export async function requestCalendarSubscription(
  accountId: string,
  action: CalendarAction,
  signal?: AbortSignal,
): Promise<CalendarSubscription> {
  const headers = new Headers({ "X-Forena-Account": accountId });
  if (action === "create") headers.set("If-None-Match", "*");
  try {
    const response = await fetch("/api/me/calendar/subscription", {
      method: methods[action],
      headers,
      cache: "no-store",
      signal,
    });
    if (response.status === 401) return { status: "unauthorized" };
    if (response.status === 409 && action === "create") return { status: "conflict" };
    if (!response.ok) return { status: "error" };
    if (action === "revoke") return { status: "revoked" };
    if (action === "status") {
      const { active } = subscriptionStatus.parse(await response.json());
      return { status: active ? "active" : "inactive" };
    }
    const { url } = subscriptionLink.parse(await response.json());
    return { status: "created", url };
  } catch {
    // A lost response can mean a change succeeded. Recheck status before offering another change.
    return { status: "error" };
  }
}
