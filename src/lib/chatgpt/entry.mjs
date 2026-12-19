import { userScopes as supportedScopes } from '../../../tools/mcp-issuer/scopes.mjs';
import { getRuntime, oauthUnavailable } from './runtime.mjs';
import { serveResource } from './resource.mjs';

function unavailable() {
  return Response.json({ error: 'temporarily_unavailable', error_description: oauthUnavailable },
    { status: 503, headers: { 'Cache-Control': 'no-store' } });
}

export function protectedResourceMetadata() {
  const runtime = getRuntime();
  if (!runtime) return unavailable();
  return Response.json({ resource: runtime.origin + '/api/mcp', authorization_servers: [runtime.origin],
    scopes_supported: supportedScopes, bearer_methods_supported: ['header'] }, { headers: { 'Cache-Control': 'no-store' } });
}

export async function mcpResource(request) {
  const runtime = getRuntime();
  if (!runtime) return unavailable();
  const origin = request.headers.get('origin');
  if (request.headers.get('host') !== new URL(runtime.origin).host || (origin && origin !== runtime.origin)) {
    return new Response(null, { status: 403 });
  }
  try { return await serveResource(request, runtime); }
  catch { return unavailable(); }
}
