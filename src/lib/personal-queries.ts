import { queryOptions, type QueryClient } from "@tanstack/react-query";
import type { OverviewItem } from "@/components/personal-overview-types";
import type { PersonalActivity } from "@/data/personal-dashboard";
import type { InvitationResponse } from "@/domain/club";
import { activityDateKey } from "./activity-range";
import { calendarResponseSchema } from "./calendar-response";
import { agendaSchema, personalContextSchema, type PersonalContext } from "./personal-context";

export const contextLifetime = 15 * 60_000;
export const activityLifetime = 2 * 60_000;

export const personalKeys = {
  context: (accountId: string) => ["personal", accountId, "context"] as const,
  activities: (accountId: string) => ["personal", accountId, "activities"] as const,
  agenda: (accountId: string) => [...personalKeys.activities(accountId), "agenda"] as const,
  calendar: (accountId: string, month: string) => [...personalKeys.activities(accountId), "calendar", month] as const,
};

export class PersonalSessionError extends Error {}

async function readPersonal(path: string, signal: AbortSignal): Promise<unknown> {
  const response = await fetch(path, { signal, cache: "no-store" });
  if (response.status === 401 || response.status === 403) throw new PersonalSessionError();
  if (!response.ok) throw new Error("Dina uppgifter kunde inte hämtas.");
  return response.json();
}

function checkAccount(actual: string, expected: string) {
  if (actual !== expected) throw new PersonalSessionError();
}

// A membership can start or end at the club's local midnight, even within the TTL.
export function changedClubDay(context: PersonalContext, now: string) {
  return context.organizations.some(({ timeZone = "Europe/Stockholm" }) =>
    activityDateKey(context.referenceTime, timeZone) !== activityDateKey(now, timeZone));
}

export function contextQuery(accountId: string) {
  return queryOptions<PersonalContext>({
    queryKey: personalKeys.context(accountId),
    staleTime: ({ state }) => state.data && changedClubDay(state.data, new Date().toISOString()) ? 0 : contextLifetime,
    // On the server the whole query client can be collected once rendering finishes.
    gcTime: typeof window === "undefined" ? Infinity : contextLifetime,
    queryFn: async ({ signal }) => {
      const context = personalContextSchema.parse(await readPersonal("/api/me/teams", signal));
      checkAccount(context.accountId, accountId);
      return context;
    },
  });
}

// Wait for the real invitation, even if delivery happens after its planned time.
// Never enable an answer merely because the browser clock has passed sendAt.
export function reservationRefresh(items: readonly OverviewItem[] = [], now = Date.now()) {
  let next = Infinity;
  for (const { placeStatus, activity } of items) {
    if (placeStatus !== "reserved" || !activity.invitationSendAt) continue;
    const remaining = Date.parse(activity.invitationSendAt) - now;
    if (Number.isFinite(remaining)) next = Math.min(next, remaining > 0 ? remaining : 60_000);
  }
  return Number.isFinite(next) ? Math.min(next, 2147483647) : false;
}

export function agendaQuery(accountId: string) {
  return queryOptions<{ context: PersonalContext; items: PersonalActivity[] }>({
    queryKey: personalKeys.agenda(accountId),
    refetchInterval: query => reservationRefresh(query.state.data?.items),
    staleTime: activityLifetime,
    queryFn: async ({ signal }) => {
      const result = agendaSchema.parse(await readPersonal("/api/me/agenda", signal));
      checkAccount(result.context.accountId, accountId);
      return result;
    },
  });
}

export async function loadPersonalMonth(accountId: string, month: string, signal: AbortSignal) {
  const result = calendarResponseSchema.parse(await readPersonal(`/api/me/calendar?month=${encodeURIComponent(month)}`, signal));
  checkAccount(result.accountId, accountId);
  return result;
}

// A fresh dashboard already contains the menu. Don't replace a newer read from another view.
export function seedPersonalContext(client: QueryClient, context: PersonalContext) {
  const key = personalKeys.context(context.accountId);
  const updatedAt = Date.parse(context.referenceTime);
  const previous = client.getQueryData<PersonalContext>(key);
  if (!previous || Date.parse(previous.referenceTime) < updatedAt) {
    client.setQueryData(key, context, { updatedAt });
  }
}

type ActivityList = { items: PersonalActivity[] };

// Apply only confirmed writes. Preserve the age of all the other rows in the snapshot.
export function applyInvitationResponse(client: QueryClient, accountId: string, invitationId: string, response: InvitationResponse) {
  const queries = client.getQueriesData<ActivityList>({ queryKey: personalKeys.activities(accountId) });
  for (const [queryKey, data] of queries) {
    const state = client.getQueryState(queryKey);
    const inFlight = state?.fetchStatus === "fetching";
    const filter = { queryKey, exact: true };
    // A read started before the write could otherwise replace the confirmed answer.
    if (inFlight) void client.cancelQueries(filter);
    if (data?.items.some(item => item.invitation?.id === invitationId)) {
      const items = data.items.map(item => item.invitation?.id === invitationId
        ? { ...item, ...(response === "declined" && item.placeStatus === "invited" ? { placeStatus: "released" as const } : {}),
            invitation: { ...item.invitation, response } }
        : item);
      client.setQueryData(queryKey, { ...data, items }, { updatedAt: state?.dataUpdatedAt });
    }
    if (inFlight || state?.isInvalidated) void client.invalidateQueries(filter);
  }
}
