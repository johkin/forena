import { getRuntime, oauthUnavailable } from './runtime.mjs';
import { serveResource } from './resource.mjs';

function unavailable() {
  return Response.json({ error: 'temporarily_unavailable', error_description: oauthUnavailable },
    { status: 503, headers: { 'Cache-Control': 'no-store' } });
}

function metadata(listing) {
  const runtime = getRuntime();
  if (!runtime) return unavailable();
  return Response.json({ resource: runtime.origin + (listing ? '/api/mcp/teams' : '/api/mcp'), authorization_servers: [runtime.origin],
    scopes_supported: [listing ? 'teams.list' : 'teams.read'], bearer_methods_supported: ['header'] }, { headers: { 'Cache-Control': 'no-store' } });
}

export const protectedResourceMetadata = () => metadata(false);
export const teamListMetadata = () => metadata(true);
export const teamReadResource = request => handle(request, false);
export const teamListResource = request => handle(request, true);

async function handle(request, listing) {
  const runtime = getRuntime();
  if (!runtime) return unavailable();
  const origin = request.headers.get('origin');
  if (request.headers.get('host') !== new URL(runtime.origin).host || (origin && origin !== runtime.origin)) {
    return new Response(null, { status: 403 });
  }
  try { return await serveResource(request, runtime, listing); }
  catch { return unavailable(); }
}
