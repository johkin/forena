import { z } from "zod";
const metricSchema = z.object({
  id: z.guid(),
  name: z.string(),
  kind: z.enum(["ability", "development"]),
});
export const evaluationSchema = z.object({
  enabled: z.boolean(),
  canConfigure: z.boolean(),
  revision: z.guid().nullable(),
  defaultGroups: z.number().int().min(2),
  threshold: z.number().min(0).max(10),
  metrics: z.array(metricSchema),
  scores: z.array(
    z.object({
      personId: z.guid(),
      metricId: z.guid(),
      value: z.number().int().min(0).max(10),
    }),
  ),
  players: z.array(z.object({ id: z.guid(), name: z.string() })),
});
export type Snapshot = z.infer<typeof evaluationSchema>;
