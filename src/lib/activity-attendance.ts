import { z } from "zod";

export const attendanceSnapshotSchema = z.object({
  started: z.boolean(),
  reportedAt: z.iso.datetime({ offset: true }).nullable(),
  rosterVersion: z.string().regex(/^[a-f0-9]{32}$/),
  partial: z.boolean(),
  needsReview: z.boolean(),
  roster: z.array(z.object({
    personId: z.string(),
    displayName: z.string(),
    role: z.string(),
    response: z.string().nullable(),
    present: z.boolean().nullable(),
  })),
  groups: z.array(z.object({ id: z.string(), label: z.string(), personIds: z.array(z.string()) })),
  groupsError: z.string().nullable(),
});

export type AttendanceSnapshot = z.infer<typeof attendanceSnapshotSchema>;
