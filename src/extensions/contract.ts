import { z } from "zod";
export const cell = z.discriminatedUnion("type", [
  z.object({ type: z.literal("text"), text: z.string() }),
  z.object({ type: z.literal("number"), number: z.number().finite() }),
  z.object({ type: z.literal("missing") }),
]);
export const row = z.object({
  id: z.string(),
  cells: z.record(z.string(), cell),
  markers: z.array(z.string()),
});
export const columns = z.array(z.object({ id: z.string(), title: z.string() }));
const common = { title: z.string(), message: z.string().nullable().optional() };
export const readViewSchema = z.discriminatedUnion("type", [
  z.object({ ...common, type: z.literal("information"), message: z.string() }),
  z.object({ ...common, type: z.literal("list"), columns, rows: z.array(row) }),
  z.object({
    ...common,
    type: z.literal("table"),
    columns,
    rows: z.array(row),
  }),
  z.object({
    ...common,
    type: z.literal("groupedList"),
    columns,
    groups: z.array(
      z.object({
        id: z.string(),
        title: z.string(),
        summary: z.string(),
        rows: z.array(row),
      }),
    ),
  }),
]);
const option = z.object({ id: z.string(), name: z.string() });
export const readContributionSchema = z.object({
  schemaVersion: z.literal(1),
  id: z.string(),
  capabilityKey: z.string(),
  title: z.string(),
  placement: z.enum(["activity", "teamReport"]),
  order: z.number().int(),
  description: z.string().optional(),
  filters: z.array(
    z.discriminatedUnion("type", [
      z.object({
        id: z.string(),
        title: z.string(),
        type: z.literal("integer"),
        value: z.string(),
        minimum: z.number(),
        maximum: z.number(),
      }),
      z.object({
        id: z.string(),
        title: z.string(),
        type: z.literal("choice"),
        value: z.string(),
        options: z.array(option),
      }),
      z.object({
        id: z.string(),
        title: z.string(),
        type: z.literal("people"),
        selected: z.array(z.string()),
        options: z.array(option),
      }),
    ]),
  ),
  views: z.array(readViewSchema),
});
export type ReadContribution = z.infer<typeof readContributionSchema>;
export type View = z.infer<typeof readViewSchema>;

export type RequestView = (
  path: string,
  init?: RequestInit,
) => Promise<Response>;
