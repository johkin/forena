import { createHash, createHmac, createPublicKey } from 'node:crypto';
import { isIP } from 'node:net';
import ipaddr from 'ipaddr.js';
import { errors } from 'oidc-provider';
import { createLocalJWKSet } from 'jose';
import { createClient } from '@supabase/supabase-js';
import { createServerClient, parseCookieHeader, serializeCookieHeader } from '@supabase/ssr';
import { createIssuer, approveConsent } from '../../../tools/mcp-issuer/issuer.mjs';
import { summaryScope, inviteesScope, signalScope, scope, supportedScopes, parseScopes } from '../../../tools/mcp-issuer/scopes.mjs';
import { grantedScopes } from './grant-scopes.mjs';
import { openStore } from './store.mjs';
import { canManageInvitations, memberCanRead } from './membership.mjs';

export function createRuntime() {
  const origin = process.env.SITE_URL;
  const local = origin === 'https://127.0.0.1:44433' && !process.env.VERCEL;
  if (!local && origin !== 'https://forena-johkin.vercel.app') throw new Error('Unexpected origin');
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
  if (!/^sb_publishable_[A-Za-z0-9_-]+$/.test(publishableKey)) throw new Error('Invalid OAuth settings');
  const jwks = JSON.parse(process.env.FORENA_CHATGPT_JWKS);
  const cookieKeys = JSON.parse(process.env.FORENA_CHATGPT_COOKIE_KEYS);
  const environment = createHash('sha256').update(JSON.stringify(['dcr-v2', origin, supabaseUrl])).digest('hex');
  const Adapter = openStore(supabaseUrl, environment);
  const bindings = new Adapter('ChatGPTConsent');
  const keys = createLocalJWKSet({ keys: jwks.keys.map(key => ({
    ...createPublicKey({ key, format: 'jwk' }).export({ format: 'jwk' }), kid: key.kid, alg: key.alg,
  })) });
  const resource = origin + '/api/mcp';
  const matchesConsent = ({ scope: requested, resource: target }) =>
    parseScopes(requested).length > 0 && (target === undefined || target === resource);
  const provider = createIssuer({ origin, resource, scopes: supportedScopes, jwks, cookieKeys, Adapter,
    routes: { authorization: '/api/chatgpt/auth', registration: '/api/chatgpt/reg', token: '/api/chatgpt/token',
      revocation: '/api/chatgpt/revoke', jwks: '/api/chatgpt/jwks' },
    interactions: { url: (_ctx, i) => '/api/chatgpt/interaction/' + i.uid },
    findAccount: (_ctx, id) => uuid.test(id) && { accountId: id, claims: () => ({ sub: id }) },
    // A new authorization must collect consent and bind the current web session.
    loadExistingGrant: ctx => {
      const grantId = ctx.oidc.result?.consent?.grantId;
      return grantId ? ctx.oidc.provider.Grant.find(grantId) : undefined;
    },
    extraTokenClaims: async (_ctx, token) => {
      const binding = await bindings.find(token.grantId);
      if (!grantedScopes(binding, resource, token.scope).length || token.resourceServer?.audience !== resource ||
          binding.grantId !== token.grantId || binding.userId !== token.accountId || binding.clientId !== token.clientId) {
        throw new errors.InvalidGrant('Web consent expired');
      }
      return { grant_id: token.grantId };
    },
  });
  // Publish the resource scopes without the provider implicit openid scope.
  provider.use(async (ctx, next) => {
    await next();
    if (['/.well-known/oauth-authorization-server', '/.well-known/openid-configuration'].includes(ctx.path) && ctx.status === 200) {
      ctx.body.scopes_supported = supportedScopes;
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
    if (req.url !== '/api/chatgpt/interaction/' + uid || !['login', 'consent'].includes(prompt.name)) return res.writeHead(400).end();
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
    const userId = identity.data.user.id;
    if (prompt.name === 'login') return provider.interactionFinished(req, res, { login: { accountId: userId } });
    if (session?.accountId !== userId || !matchesConsent(params)) return res.writeHead(403).end();
    if (req.method === 'GET') {
      return res.writeHead(303, { Location: '/oauth/chatgpt/' + uid }).end();
    }
    if (req.headers.origin !== origin) return res.writeHead(403).end();
    let body = '';
    for await (const chunk of req) {
      body += chunk;
      if (body.length > 256) return res.writeHead(413).end();
    }
    const form = new URLSearchParams(body);
    if (form.get('decision') !== 'approve') return provider.interactionFinished(req, res, { error: 'access_denied' });
    const requested = parseScopes(params.scope);
    const chooseScopes = requested.length > 1 || requested.includes(summaryScope) || requested.includes(inviteesScope);
    const selected = chooseScopes ? form.getAll('permission') : requested;
    const approved = parseScopes(selected.join(' '));
    if (!approved.length || !approved.every(item => requested.includes(item))) return res.writeHead(403).end();
    const memberNames = approved.includes(scope);
    const needsInvitationPermission = [signalScope, summaryScope, inviteesScope].some(item => approved.includes(item));
    const teamId = memberNames || needsInvitationPermission ? form.get('teamId') : null;
    if (memberNames && (!uuid.test(teamId) || !await memberCanRead(client, userId, teamId))) return res.writeHead(403).end();
    if (needsInvitationPermission && (!uuid.test(teamId) || !await canManageInvitations(client, teamId))) return res.writeHead(403).end();
    await approveConsent(provider, req, res, resource, grantId => {
      const ttl = Math.min(86400, browser.session.expires_at - Math.ceil(Date.now() / 1000));
      if (!(ttl > 0)) throw new Error('Session expired');
      return bindings.upsert(grantId, { grantId, clientId: params.client_id, scope: approved.join(' '), resource, teamId, userId, accessToken }, ttl);
    }, approved.join(' '));
  }

  async function consentDetails(uid, account) {
    if (!uuid.test(account) || !/^[A-Za-z0-9_-]{1,200}$/.test(uid)) return null;
    const record = await new Adapter('Interaction').find(uid);
    if (record?.prompt?.name !== 'consent' || record.session?.accountId !== account ||
        !matchesConsent(record.params)) return null;
    return { requestedScopes: parseScopes(record.params.scope), clientId: record.params.client_id, redirectUri: record.params.redirect_uri, action: '/api/chatgpt/interaction/' + uid };
  }
  async function admit(bucket, request) {
    const address = local ? request.socket.remoteAddress : request.headers['x-vercel-forwarded-for'];
    if ((!local && process.env.VERCEL !== '1') || typeof address !== 'string' || !isIP(address)) {
      throw new Error('Trusted ingress address unavailable');
    }
    const ip = ipaddr.process(address);
    const bytes = ip.toByteArray();
    const network = ip.kind() === 'ipv6' ? bytes.slice(0, 8) : bytes;
    // Domain-separate from cookie signatures. The store receives no raw addresses.
    const caller = createHmac('sha256', cookieKeys[0]).update('forena-mcp-admission:')
      .update(Buffer.from(network)).digest('hex');
    return Adapter.admit(bucket, caller);
  }
  return { admit, consentDetails, origin, keys, bindings, userClient, interaction, oauth };
}

let runtime;
export const oauthUnavailable = 'Förenas OAuth-anslutning är inte tillgänglig. Kontakta driftansvarig.';

export function getRuntime() {
  try { return runtime ??= createRuntime(); }
  catch { return null; }
}
