import { permitsTeam } from './grant-scopes.mjs';
import { z } from 'zod';
import { summaryScope, inviteesScope } from '../../../tools/mcp-issuer/scopes.mjs';
import { canManageInvitations } from './membership.mjs';

const pageSize = 50;
const response = z.enum(['accepted', 'declined', 'pending']);
const count = z.tuple([z.object({ count: z.number().int().nonnegative() })]);
const counts = z.object({ accepted: count, declined: count, pending: count });
const invitee = z.object({ response, people: z.object({ display_name: z.string() }) });
const unavailable = () => ({ isError: true, content: [{ type: 'text', text: 'Aktiviteten är inte tillgänglig eller läsbehörighet saknas.' }] });

export function registerActivityRsvp(server, client, binding, missingPermission) {
  server.registerTool('get_activity_rsvp_summary', {
    description: 'Visa antal ja, nej och ej svarat. Ta activityId från get_team_overview. Begär namn och svar med include_invitees och följ nextOffset för fler kallade.',
    inputSchema: z.strictObject({ teamId: z.guid(), activityId: z.guid(), include_invitees: z.boolean().default(false),
      offset: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER - pageSize).default(0) }),
    annotations: { readOnlyHint: true, openWorldHint: false },
    _meta: { securitySchemes: [summaryScope, inviteesScope].map(scope => ({ type: 'oauth2', scopes: [scope] })) },
  }, async ({ teamId, activityId, include_invitees, offset = 0 }) => {
    const challenge = include_invitees ? missingPermission(inviteesScope)
      : missingPermission(inviteesScope) && missingPermission(summaryScope);
    if (challenge) return challenge;
    try {
      const identity = await client.auth.getUser(binding.accessToken);
      if (!permitsTeam(binding, teamId) || identity.error || identity.data.user?.id !== binding.userId ||
          !await canManageInvitations(client, teamId)) return unavailable();

      // Embedded counts and optional detail rows share the same activity and database snapshot.
      const fields = response.options.map(status => status + ':invitations(count)');
      if (include_invitees) fields.push('invitees:invitations(response,people(display_name))');
      let query = client.from('activities').select(fields.join(',')).eq('team_id', teamId).eq('id', activityId);
      for (const status of response.options) query = query.eq(status + '.response', status);
      if (include_invitees) query = query.order('id', { referencedTable: 'invitees' })
        .range(offset, offset + pageSize - 1, { referencedTable: 'invitees' });
      const { data } = await query.maybeSingle().throwOnError();
      if (!data) return unavailable();
      const rows = counts.parse(data);
      const summary = { accepted: rows.accepted[0].count, declined: rows.declined[0].count, pending: rows.pending[0].count };
      const total = summary.accepted + summary.declined + summary.pending;
      const output = { total, ...summary };
      if (include_invitees) {
        const page = z.array(invitee).parse(data.invitees);
        if (!page.length && offset < total) throw new Error('Incomplete page');
        output.invitees = page.map(row => ({ displayName: row.people.display_name, response: row.response }));
        output.nextOffset = offset + page.length < total ? offset + page.length : null;
      }
      return { structuredContent: output, content: [{ type: 'text', text: (total ? '' : 'Inga kallade. ') + JSON.stringify(output) }] };
    } catch {
      return { isError: true, content: [{ type: 'text', text: 'Kallelsestatus kunde inte hämtas.' }] };
    }
  });
}
