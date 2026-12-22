import { oauthScope } from '../../../tools/mcp-issuer/scopes.mjs';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { loadActivityConfiguration } from '../activity-configuration';
import { previewSingleActivity, previewWeeklySeries, responseDeadline } from '../activity-series';
import { activityDateKey } from '../activity-range';
import { ActivityTimingError, localActivityTime, MAX_ACTIVITY_DURATION_MINUTES } from '../activity-time-rules';
import { activityPermissions } from './consent-permissions.mjs';
import { permitsTeam } from './grant-scopes.mjs';

class ActivityInputError extends Error {}

const team = { teamId: z.guid() };
const activity = { ...team, activityId: z.guid() };
const fields = {
  title: z.string().trim().min(1).max(160),
  activityTypeId: z.guid(),
  location: z.string().trim().max(240),
  description: z.string().trim().max(700),
};
const schedule = {
  startsOn: z.iso.date(),
  startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  durationMinutes: z.int().min(1).max(MAX_ACTIVITY_DURATION_MINUTES),
  gatheringMinutesBefore: z.int().min(0).max(1440).default(0),
};
const deadlineRule = z.string().regex(/^start(?:-\d{1,6}[dhm]){0,4}(?:\/d)?$/)
  .describe('Sista svarstid relativt start för varje tillfälle, till exempel start-2h. Utelämna för lagets förval.').optional();
const extent = z
  .enum(['occurrence', 'following'])
  .describe('Ett tillfälle eller detta och följande redigerbara tillfällen i serien.');
// UUIDv7 stores Unix milliseconds in the first 48 bits. An expired receipt
// cannot become a new write, even after the database prunes its row.
function attendanceRequestId() {
  const timestamp = Date.now().toString(16).padStart(12, '0');
  return timestamp.slice(0, 8) + '-' + timestamp.slice(8) + '-7' + randomUUID().slice(15);
}
const attendance = z.enum(['unknown', 'present', 'absent']);
const schemas = {
  list_activities: z.strictObject({
    ...team,
    from: z.iso.date().optional(),
    through: z.iso.date().optional(),
    offset: z.int().min(0).max(1000000).default(0),
  }),
  get_activity: z.strictObject(activity),
  get_activity_series: z.strictObject({
    ...team,
    seriesId: z.guid(),
    offset: z.int().min(0).max(1000000).default(0),
  }),
  list_activity_types: z.strictObject(team),
  create_activity: z.strictObject({
    ...team,
    ...fields,
    description: fields.description.default(''),
    ...schedule,
    responseDueRule: deadlineRule,
    weekly: z
      .strictObject({ endsOn: z.iso.date(), weekdays: z.array(z.int().min(1).max(7)).min(1).max(7) })
      .optional(),
  }),
  update_activity: z.strictObject({
    ...activity,
    extent,
    changes: z
      .strictObject({
        title: fields.title.optional(),
        activityTypeId: fields.activityTypeId.optional(),
        description: fields.description.optional(),
        location: fields.location.optional(),
        schedule: z.strictObject(schedule).optional(),
        responseDueAt: z.iso.datetime({ offset: true }).describe('Ny sista svarstid för ett enskilt tillfälle.').optional(),
      })
      .refine((value) => Object.keys(value).length > 0),
  }),
  delete_activity: z.strictObject({ ...activity, extent }),
  get_activity_attendance: z.strictObject({ ...activity, offset: z.int().min(0).max(1000000).default(0) }),
  save_activity_attendance: z.strictObject({
    ...activity,
    requestId: z.uuidv7().describe('Använd requestId från den aktuella närvarolistan.'),
    changes: z
      .array(
        z.strictObject({
          personId: z.guid(),
          expected: z.enum(['unknown', 'present', 'absent']),
          attendance,
        }),
      )
      .min(1)
      .max(25),
  }),
};

const activityColumns =
  'id,team_id,title,description_markdown,activity_type_id,series_id,starts_at,ends_at,gathering_at,location,status,source_kind,updated_at,response_due_at,invitation_send_at';
async function activityRow(client, args) {
  return (
    await client
      .from('activities')
      .select(activityColumns)
      .eq('team_id', args.teamId)
      .eq('id', args.activityId)
      .single()
      .throwOnError()
  ).data;
}
function activityFields(row) {
  return {
    title: row.title,
    description: row.description_markdown ?? '',
    location: row.location,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    gatheringAt: row.gathering_at,
    responseDueAt: row.response_due_at,
    activityTypeId: row.activity_type_id,
  };
}
export async function teamInfo(client, teamId) {
  const { data } = await client
    .from('teams')
    .select('name,organizations!inner(name,time_zone)')
    .eq('id', teamId)
    .single()
    .throwOnError();
  return {
    teamId,
    teamName: data.name,
    clubName: data.organizations.name,
    timeZone: data.organizations.time_zone,
  };
}
function plusDays(date, days) {
  const d = new Date(date + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export async function prepareActivityPlan(client, name, input) {
  const args = schemas[name].parse(input);
  const info = await teamInfo(client, args.teamId);
  if (name === 'create_activity') {
    const config = await loadActivityConfiguration(client, args.teamId);
    const type = config.types.find((t) => t.id === args.activityTypeId);
    if (!type) throw new ActivityInputError('Välj en tillgänglig aktivitetstyp.');
    const timing = { ...args, timeZone: info.timeZone };
    const dates = args.weekly
      ? previewWeeklySeries({ ...timing, ...args.weekly })
      : [previewSingleActivity(timing)];
    const occurrences = dates.map(occurrence => ({
      ...occurrence,
      responseDueAt: responseDeadline(occurrence.startsAt, info.timeZone, args.responseDueRule ?? type.defaults.rules.responseDueRule),
    }));
    const recurrence = args.weekly
      ? {
          startsOn: args.startsOn,
          endsOn: args.weekly.endsOn,
          rule: {
            frequency: 'weekly',
            weekdays: [...new Set(args.weekly.weekdays)].sort(),
            startTime: args.startTime,
            gatheringMinutesBefore: args.gatheringMinutesBefore,
            timeZone: info.timeZone,
          },
        }
      : null;
    return {
      ...info,
      action: 'create',
      typeName: type.name,
      fields: {
        activityTypeId: type.id,
        title: args.title,
        description: args.description,
        location: args.location,
      },
      occurrences,
      count: occurrences.length,
      recurrence,
    };
  }
  const row = await activityRow(client, args);
  if (row.source_kind === 'imported' || row.status === 'cancelled')
    throw new ActivityInputError('Aktiviteten kan inte ändras.');
  const before = activityFields(row);
  const plan = {
    ...info,
    action: name === 'delete_activity' ? 'delete' : 'update',
    extent: args.extent,
    activityId: row.id,
    seriesId: row.series_id,
    version: row.updated_at,
    before,
  };
  let next = { ...before };
  if (args.changes) {
    const { schedule, ...patch } = args.changes;
    next = { ...before, ...patch };
    if (schedule) {
      const { startsAt, endsAt, gatheringAt } = previewSingleActivity({
        ...schedule,
        timeZone: info.timeZone,
      });
      Object.assign(next, { startsAt, endsAt, gatheringAt });
    }
    if (patch.responseDueAt && args.extent !== 'occurrence')
      throw new ActivityInputError('Ange en egen sista svarstid per tillfälle i serien.');
    if (next.responseDueAt && (Date.parse(next.responseDueAt) > Date.parse(next.startsAt) ||
        (row.invitation_send_at && Date.parse(next.responseDueAt) <= Date.parse(row.invitation_send_at))))
      throw new ActivityInputError('Välj en sista svarstid efter utskicket och senast vid aktivitetens start.');
    if (next.activityTypeId !== before.activityTypeId) {
      const config = await loadActivityConfiguration(client, args.teamId);
      if (!config.types.some((t) => t.id === next.activityTypeId)) throw new ActivityInputError('Ogiltig aktivitetstyp.');
    }
    plan.fields = next;
  }
  let occurrences = [
    { id: row.id, startsAt: next.startsAt, endsAt: next.endsAt, gatheringAt: next.gatheringAt, responseDueAt: next.responseDueAt },
  ];
  if (args.extent === 'following') {
    if (!row.series_id) throw new ActivityInputError('Aktiviteten saknar serie.');
    const edit = plan.action === 'update';
    const { data } = await client
      .rpc(edit ? 'edit_activity_series_from' : 'delete_activity_series_from', {
        target_activity_id: row.id,
        preview_only: true,
        ...(edit ? { changes: next } : {}),
      })
      .throwOnError();
    if (!data.count || data.count > 100) throw new ActivityInputError('För stort eller tomt urval.');
    occurrences = data.activities;
    plan.seriesToken = data.token;
    plan.skipped = data.skipped;
  }
  const { data: effects } = await client
    .rpc('activity_review_effects', {
      target_team_id: args.teamId,
      activity_ids: occurrences.map((item) => item.id),
    })
    .throwOnError();
  const affectsDuties =
    plan.action === 'delete' || next.startsAt !== before.startsAt || next.endsAt !== before.endsAt;
  if (
    effects.some(
      (e) =>
        (affectsDuties && e.hasDuties) ||
        (plan.action === 'delete' && e.canDelete && (e.hasAttendance || e.hasInvitations)),
    )
  ) {
    throw new ActivityInputError('Aktiviteten har kopplade uppgifter. Öppna den i Förena.');
  }
  return { ...plan, effects, occurrences, count: occurrences.length };
}

async function readCalendar(client, args) {
  const info = await teamInfo(client, args.teamId);
  const now = new Date().toISOString();
  const from = args.from ?? activityDateKey(now, info.timeZone);
  const until = args.through ? plusDays(args.through, 1) : plusDays(from, 30);
  if (from >= until) throw new ActivityInputError('Ogiltig period.');
  const start = localActivityTime(from, '00:00', info.timeZone).toISOString();
  const end = localActivityTime(until, '00:00', info.timeZone).toISOString();
  const { data } = await client
    .from('activities')
    .select('id,title,series_id,starts_at,ends_at,status,location,response_due_at')
    .eq('team_id', args.teamId)
    .gte('ends_at', args.from ? start : now)
    .lt('starts_at', end)
    .order('starts_at')
    .order('id')
    .range(args.offset, args.offset + 50)
    .throwOnError();
  return { ...info, activities: data.slice(0, 50), nextOffset: data.length > 50 ? args.offset + 50 : null };
}

const operations = [
  [
    'list_activities',
    'activities.read',
    'Lista lagets aktiviteter i ett lokalt datumintervall. Standard är 30 dagar.',
    readCalendar,
  ],
  [
    'get_activity',
    'activities.read',
    'Läs ett tillfälles tider, beskrivning, plats och serie.',
    async (client, args) => {
      const row = await activityRow(client, args);
      return {
        ...(await teamInfo(client, args.teamId)),
        activityId: row.id,
        seriesId: row.series_id,
        status: row.status,
        ...activityFields(row),
      };
    },
  ],
  [
    'get_activity_series',
    'activities.read',
    'Läs en vald serie och dess sparade tillfällen, inklusive undantag.',
    async (client, args) => {
      const series = await client
        .from('activity_series')
        .select('id,title,starts_on,ends_on,status,location,activity_type_id')
        .eq('id', args.seriesId)
        .eq('team_id', args.teamId)
        .single()
        .throwOnError();
      const rows = await client
        .from('activities')
        .select('id,title,starts_at,ends_at,status,series_exception,location,response_due_at')
        .eq('series_id', args.seriesId)
        .eq('team_id', args.teamId)
        .order('starts_at')
        .order('id')
        .range(args.offset, args.offset + 50)
        .throwOnError();
      return {
        ...(await teamInfo(client, args.teamId)),
        series: series.data,
        occurrences: rows.data.slice(0, 50),
        nextOffset: rows.data.length > 50 ? args.offset + 50 : null,
      };
    },
  ],
  [
    'list_activity_types',
    'activity.types',
    'Visa valbara aktivitetstyper för lagets disciplin.',
    async (client, args) => {
      const config = await loadActivityConfiguration(client, args.teamId);
      return {
        teamId: args.teamId,
        timeZone: config.timeZone,
        types: config.types.map(({ id, name }) => ({ id, name })),
      };
    },
  ],
  [
    'create_activity',
    'activities.manage',
    'Förhandsvisa en enskild aktivitet eller en avgränsad veckoserie utan kallelser.',
  ],
  [
    'update_activity',
    'activities.manage',
    'Förhandsvisa ändring av angivet tillfälle eller detta och följande i serien.',
  ],
  [
    'delete_activity',
    'activities.manage',
    'Förhandsvisa borttagning eller inställning av angivna tillfällen enligt Förenas regler.',
  ],
  [
    'get_activity_attendance',
    'attendance.read',
    'Läs aktivitetens datumgiltiga närvarolista. Kallelsesvar är en separat uppgift.',
    async (client, args) => {
      const { data } = await client
        .rpc('read_activity_attendance', {
          target_team_id: args.teamId,
          target_activity_id: args.activityId,
          page_offset: args.offset,
        })
        .throwOnError();
      // Named RSVP information has its own OAuth grant. The existing RSVP tool serves it.
      return {
        ...data,
        requestId: attendanceRequestId(),
        roster: data.roster.map(({ personId, displayName, role, attendance }) => ({
          personId,
          displayName,
          role,
          attendance,
        })),
      };
    },
  ],
  [
    'save_activity_attendance',
    'attendance.write',
    'Spara uttryckligen valda personers faktiska närvaro i en aktivitet. Återanvänd requestId vid återförsök.',
    async (client, args) =>
      (
        await client
          .rpc('save_activity_attendance_marks', {
            target_team_id: args.teamId,
            target_activity_id: args.activityId,
            request_id: args.requestId,
            changes: args.changes,
          })
          .throwOnError()
      ).data,
  ],
];

export function activityCatalog(client, binding, reviews) {
  return operations.map(([name, scope, description, execute]) => ({
    name,
    scope,
    description,
    inputSchema: schemas[name],
    callable_via: execute ? 'call_tool' : 'stage_tool',
    async handler(args) {
      try {
        const session = await client.auth.getUser(binding.accessToken);
        if (
          !binding.scopes.includes(oauthScope(scope)) ||
          !permitsTeam(binding, args.teamId) ||
          session.error ||
          session.data.user?.id !== binding.userId
        ) {
          throw new ActivityInputError('Åtkomst saknas.');
        }
        for (const required of new Set(['team.view', activityPermissions[scope]])) {
          const permission = await client
            .rpc('has_team_permission', { target_team_id: args.teamId, target_permission: required })
            .throwOnError();
          if (permission.data !== true) throw new ActivityInputError('Åtkomst saknas.');
        }
        const result = execute
          ? await execute(client, args)
          : await reviews.stage(binding, name, args, await prepareActivityPlan(client, name, args));
        return { structuredContent: result, content: [{ type: 'text', text: JSON.stringify(result) }] };
      } catch (error) {
        const message = error instanceof ActivityInputError || error instanceof ActivityTimingError
          ? error.message
          : error?.code === '40001'
            ? 'Underlaget har ändrats. Läs in uppgifterna igen innan du gör en ny ändring.'
            : 'Operationen kunde inte utföras. Kontrollera behörighet, valda uppgifter och aktuellt underlag i Förena.';
        return {
          isError: true,
          content: [
            {
              type: 'text',
              text: message,
            },
          ],
        };
      }
    },
  }));
}
