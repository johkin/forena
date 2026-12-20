import { z } from "zod";
import type { PersonalDashboardData } from "@/data/personal-dashboard";
import { calendarResponseSchema, calendarScopeSchema } from "./calendar-response";

const localDestination = z.string().startsWith("/").refine(value => !value.startsWith("//") && !value.startsWith("/\\"));
export const personalContextSchema = z.object({
  accountId: z.string().min(1),
  referenceTime: z.iso.datetime(),
  organizations: z.array(z.object({
    id: z.string(), name: z.string(), href: localDestination, timeZone: z.string().optional(),
    role: z.enum(["owner", "admin", "leader", "member"]).optional(),
  })),
  teams: z.array(z.object({
    id: z.string(), organizationId: z.string(), name: z.string(), roles: z.array(z.string()), href: localDestination,
  })),
  // Only the overview needs family names and filter options. A menu-only read omits them.
  calendarScope: calendarScopeSchema.optional(),
});
export type PersonalContext = z.infer<typeof personalContextSchema>;

export function personalContext(data: Omit<PersonalDashboardData, "activities">): PersonalContext {
  return {
    accountId: data.accountId,
    referenceTime: data.referenceTime,
    calendarScope: data.calendarScope,
    organizations: data.organizations.map(({ id, name, slug, role, timeZone }) => ({
      id, name, role, timeZone, href: `/o/${slug}`,
    })),
    teams: data.teams.map(({ team, organization, roles }) => ({
      id: team.id, organizationId: organization.id, name: team.name, roles,
      href: `/o/${organization.slug}/t/${team.slug}`,
    })),
  };
}

export const agendaSchema = z.object({
  context: personalContextSchema,
  items: calendarResponseSchema.shape.items,
});

export function personalAgenda(data: PersonalDashboardData) {
  return { context: personalContext(data), items: data.activities };
}
