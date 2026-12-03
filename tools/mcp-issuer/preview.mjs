// Dedicated single-instance test host behind a local TLS reverse proxy.
import { createServer } from 'node:http';
import { readFile, stat, writeFile } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { createPublicKey } from 'node:crypto';
import { createLocalJWKSet } from 'jose';
import { createClient } from '@supabase/supabase-js';
import { createServerClient, parseCookieHeader, serializeCookieHeader } from '@supabase/ssr';
import { openStore } from './adapter.mjs';
import { createIssuer, approveConsent, scope } from './issuer.mjs';
import { memberCanRead, serveResource } from './preview-resource.mjs';

if (process.env.FORENA_SYNTHETIC_PREVIEW !== 'enabled' || process.env.VERCEL) throw new Error('Dedicated test host required');
const [, , configFile] = process.argv;
if (!configFile || !isAbsolute(configFile) || (await stat(configFile)).mode & 0o077) throw new Error('Private mounted config required');
const { origin, redirect, directory, jwks, cookieKeys, supabaseUrl, publishableKey, teamId, userId } = JSON.parse(await readFile(configFile, 'utf8'));
const httpsOrigin = value => typeof value === 'string' && new URL(value).origin === value && value.startsWith('https://');
const callback = new URL(redirect);
const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
if (!httpsOrigin(origin) || callback.protocol !== 'https:' || callback.href !== redirect || callback.hash || callback.username || callback.password
    || !httpsOrigin(supabaseUrl) || !publishableKey?.startsWith('sb_publishable_') || !uuid.test(teamId) || !uuid.test(userId)
    || !isAbsolute(directory) || (await stat(directory)).mode & 0o077) throw new Error('Invalid synthetic preview configuration');
process.umask(0o077);
// Refuse to reuse registrations and sessions with another test environment.
const bindingFile = join(directory, 'environment.json');
const environment = JSON.stringify({ origin, redirect, supabaseUrl, teamId, userId });
try {
  await writeFile(bindingFile, environment, { mode: 0o600, flag: 'wx' });
} catch (error) {
  if (error.code !== 'EEXIST' || await readFile(bindingFile, 'utf8') !== environment) {
    throw new Error('A separate persistent directory is required for this environment');
  }
}
const store = openStore(join(directory, 'preview.sqlite'));
const bindings = new store.Adapter('PreviewConsent');
const keys = createLocalJWKSet({ keys: jwks.keys.map(key => ({
  ...createPublicKey({ key, format: 'jwk' }).export({ format: 'jwk' }), kid: key.kid, alg: key.alg,
})) });
const resource = origin + '/api/mcp';
const provider = createIssuer({ origin, resource, redirect, jwks, cookieKeys, Adapter: store.Adapter,
  findAccount: (_ctx, id) => id === userId && { accountId: id, claims: () => ({ sub: id }) },
  // A new authorization must collect consent and bind the current web session.
  loadExistingGrant: ctx => {
    const grantId = ctx.oidc.result?.consent?.grantId;
    return grantId ? ctx.oidc.provider.Grant.find(grantId) : undefined;
  },
  extraTokenClaims: (_ctx, token) => ({ grant_id: token.grantId }),
});
// oidc-provider also advertises OIDC's implicit openid scope. This particular
// resource has no identity tools and only registers clients for teams.read.
provider.use(async (ctx, next) => {
  await next();
  if (['/.well-known/oauth-authorization-server', '/.well-known/openid-configuration'].includes(ctx.path) && ctx.status === 200) {
    ctx.body.scopes_supported = [scope];
  }
});
provider.proxy = true;
const oauth = provider.callback();
const userClient = accessToken => createClient(supabaseUrl, publishableKey, {
  global: { headers: { Authorization: 'Bearer ' + accessToken } },
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
});
async function interaction(req, res) {
  const { prompt, params, session, uid } = await provider.interactionDetails(req, res);
  if (req.url !== '/interaction/' + uid || !['login', 'consent'].includes(prompt.name)) return res.writeHead(400).end();
  if (req.method !== 'GET' && req.method !== 'POST') return res.writeHead(405).end();
  const web = createServerClient(supabaseUrl, publishableKey, { cookies: {
    getAll: () => parseCookieHeader(req.headers.cookie ?? ''),
    setAll: cookies => res.setHeader('Set-Cookie', cookies.map(c => serializeCookieHeader(c.name, c.value, c.options))),
  } });
  const { data: browser } = await web.auth.getSession();
  const accessToken = browser.session?.access_token;
  const client = accessToken && userClient(accessToken);
  const identity = client && await client.auth.getUser(accessToken);
  if (!identity?.data.user) return res.writeHead(303, { Location: '/login?mode=password&next=' + encodeURIComponent(req.url) }).end();
  if (identity.data.user.id !== userId || !await memberCanRead(client, userId, teamId)) return res.writeHead(403).end();
  if (prompt.name === 'login') return provider.interactionFinished(req, res, { login: { accountId: userId } });
  if (session?.accountId !== userId || params.redirect_uri !== redirect || params.scope !== scope) return res.writeHead(403).end();
  if (req.method === 'GET') {
    const escape = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
    res.setHeader('Content-Security-Policy', "default-src 'none'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'");
    return res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(`<!doctype html><html lang="sv"><title>Godkänn läsåtkomst</title><h1>Dela testlagets visningsnamn med ChatGPT?</h1><p>Lag ${teamId} · ${scope}</p><p>Klient ${escape(params.client_id)} · ${escape(redirect)}</p><form method="post"><button name="decision" value="deny">Avbryt</button><button name="decision" value="approve">Godkänn läsåtkomst</button></form></html>`);
  }
  if (req.headers.origin !== origin) return res.writeHead(403).end();
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 32) return res.writeHead(413).end();
  }
  if (body !== 'decision=approve') return provider.interactionFinished(req, res, { error: 'access_denied' });
  await approveConsent(provider, req, res, resource, grantId => {
    const ttl = Math.min(86400, browser.session.expires_at - Math.ceil(Date.now() / 1000));
    if (!(ttl > 0)) throw new Error('Session expired');
    bindings.upsert(grantId, { grantId, clientId: params.client_id, teamId, userId, accessToken }, ttl);
  });
}

async function handle(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Referrer-Policy', 'same-origin');
  if (req.headers.host !== new URL(origin).host || (req.headers.origin && req.headers.origin !== origin)) return res.writeHead(403).end();
  req.headers['x-forwarded-proto'] = 'https';
  req.headers['x-forwarded-host'] = new URL(origin).host;
  if (req.url === '/api/mcp') return serveResource(req, res, { origin, keys, bindings, userClient, teamId });
  if (req.url === '/.well-known/oauth-protected-resource/api/mcp') {
    return res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({
      resource, authorization_servers: [origin], scopes_supported: [scope], bearer_methods_supported: ['header'],
    }));
  }
  if (req.url.startsWith('/interaction/')) return interaction(req, res);
  return oauth(req, res);
}
createServer((req, res) => handle(req, res).catch(() => {
  if (!res.headersSent) res.writeHead(400);
  res.end();
})).listen(43872, '127.0.0.1');
