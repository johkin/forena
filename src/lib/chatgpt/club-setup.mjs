import { registerCatalogTarget } from './operation-catalog.mjs';
import { hasCurrentSystemAdminRole } from './club-permissions.mjs';
import { z } from 'zod';
import { clubAddressSchema, clubSetupSchema, clubSlug } from '../club-administration';
import { clubScopes, previewScope, statusScope } from '../../../tools/mcp-issuer/scopes.mjs';

const publicEntry = z.object({ name: z.string(), slug: clubAddressSchema });
const statusSchema = z.object({
  club: publicEntry, firstSection: publicEntry.nullable(),
  hasAdmin: z.boolean(), invitationPending: z.boolean(),
});
const previewInput = clubSetupSchema.pick({
  organizationName: true, organizationSlug: true, sectionName: true, timeZone: true,
}).extend({ discipline: clubAddressSchema }).strict();

function failure(text) {
  return { isError: true, content: [{ type: 'text', text }] };
}
function result(value) {
  return { structuredContent: value, content: [{ type: 'text', text: JSON.stringify(value) }] };
}

export async function registerClubSetup(server, client, binding) {
  if (!binding.scopes.some(item => clubScopes.includes(item))) return;
  // Each resource request creates a fresh server, including calls from a cached list.
  try {
    const identity = await client.auth.getUser(binding.accessToken);
    if (identity.error || identity.data.user?.id !== binding.userId) return;
  } catch {
    return;
  }
  if (!await hasCurrentSystemAdminRole(client, binding.userId)) return;

  const annotations = { readOnlyHint: true, openWorldHint: false };
  if (binding.scopes.includes(statusScope)) {
    server.registerTool('get_club_setup_status', {
      description: 'Visa klubbens startstatus via dess publika slug.',
      inputSchema: z.strictObject({ slug: clubAddressSchema }), annotations,
      _meta: { securitySchemes: [{ type: 'oauth2', scopes: [statusScope] }] },
    }, async ({ slug }) => {
      const { data, error } = await client.rpc('club_setup_status', { requested_slug: slug });
      const status = statusSchema.safeParse(data);
      if (error || !status.success) return failure('Klubbstatus kunde inte hämtas.');
      return result(status.data);
    });
  }

  if (!binding.scopes.includes(previewScope)) return;
  return registerCatalogTarget(server, 'preview_create_club', previewScope, {
    description: 'Förhandsvisa klubbstart med disciplinens publika nyckel. Inget sparas eller skickas.',
    inputSchema: previewInput, annotations,
  }, async input => {
    const discipline = await client.from('disciplines').select('id,key,name').eq('key', input.discipline).maybeSingle();
    if (discipline.error || !discipline.data) return failure('Disciplinen kunde inte hämtas.');
    const parsed = clubSetupSchema.safeParse({ ...input, sectionSlug: clubSlug(input.sectionName), disciplineId: discipline.data.id });
    if (!parsed.success) return failure('Kontrollera uppgifterna för klubb och sektion.');
    const { organizationName, organizationSlug, sectionName, sectionSlug, timeZone } = parsed.data;
    const available = await client.rpc('club_slug_available', { requested_slug: organizationSlug });
    if (available.error || available.data !== true) return failure('Klubbadressen kunde inte bekräftas som ledig.');
    return result({ club: { name: organizationName, slug: organizationSlug }, firstSection: { name: sectionName, slug: sectionSlug },
      discipline: { key: discipline.data.key, name: discipline.data.name }, timeZone });
  });
}
