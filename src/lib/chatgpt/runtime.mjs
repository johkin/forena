import { createHash, createHmac, createPublicKey } from 'node:crypto';
import { isIP } from 'node:net';
import ipaddr from 'ipaddr.js';
import { errors } from 'oidc-provider';
import { createLocalJWKSet } from 'jose';
import { createClient } from '@supabase/supabase-js';
import { createServerClient, parseCookieHeader, serializeCookieHeader } from '@supabase/ssr';
import { createIssuer, approveConsent, scope } from '../../../tools/mcp-issuer/issuer.mjs';
import { openStore } from './store.mjs';
import { memberCanRead } from './membership.mjs';

export function createRuntime() {
  const origin = process.env.SITE_URL;
  const local = origin === 'https://127.0.0.1:44433' && !process.env.VERCEL;
  if (!local && origin !== 'https://forena-johkin.vercel.app') throw new Error('Unexpected origin');
  const redirect = process.env.FORENA_CHATGPT_CALLBACK;
  const callback = new URL(redirect);
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const userId = process.env.FORENA_CHATGPT_USER_ID;
  const teamId = process.env.FORENA_CHATGPT_TEAM_ID;
  const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
  if (!uuid.test(userId) || !uuid.test(teamId) || !publishableKey?.startsWith('sb_publishable_') ||
      callback.protocol !== 'https:' || callback.username || callback.password || callback.hash ||
      callback.href !== redirect || new URL(supabaseUrl).protocol !== 'https:') throw new Error('Invalid OAuth settings');
  const jwks = JSON.parse(process.env.FORENA_CHATGPT_JWKS);
  const cookieKeys = JSON.parse(process.env.FORENA_CHATGPT_COOKIE_KEYS);
  const environment = createHash('sha256').update(JSON.stringify([origin, redirect, userId, teamId, supabaseUrl])).digest('hex');
  const database = new URL(process.env.FORENA_CHATGPT_DATABASE_URL);
  if (!['postgres:', 'postgresql:'].includes(database.protocol) || database.username.split('.')[0] !== 'forena_mcp_oauth' || database.search) throw new Error('Dedicated database login required');
  const Adapter = openStore(database.href, environment, local);
  const bindings = new Adapter('ChatGPTConsent');
  const keys = createLocalJWKSet({ keys: jwks.keys.map(key => ({
    ...createPublicKey({ key, format: 'jwk' }).export({ format: 'jwk' }), kid: key.kid, alg: key.alg,
  })) });
  const resource = origin + '/api/mcp';
  const provider = createIssuer({ origin, resource, redirect, jwks, cookieKeys, Adapter,
    routes: { authorization: '/api/chatgpt/auth', registration: '/api/chatgpt/reg', token: '/api/chatgpt/token',
      revocation: '/api/chatgpt/revoke', jwks: '/api/chatgpt/jwks' },
    interactions: { url: (_ctx, i) => '/api/chatgpt/interaction/' + i.uid },
    findAccount: (_ctx, id) => id === userId && { accountId: id, claims: () => ({ sub: id }) },
    // A new authorization must collect consent and bind the current web session.
    loadExistingGrant: ctx => {
      const grantId = ctx.oidc.result?.consent?.grantId;
      return grantId ? ctx.oidc.provider.Grant.find(grantId) : undefined;
    },
    extraTokenClaims: async (_ctx, token) => {
      const binding = await bindings.find(token.grantId);
      if (!binding || binding.userId !== userId || binding.clientId !== token.clientId) {
        throw new errors.InvalidGrant('Web consent expired');
      }
      return { grant_id: token.grantId };
    },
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
    if (identity.data.user.id !== userId || !await memberCanRead(client, userId, teamId)) return res.writeHead(403).end();
    if (prompt.name === 'login') return provider.interactionFinished(req, res, { login: { accountId: userId } });
    if (session?.accountId !== userId || params.redirect_uri !== redirect || params.scope !== scope) return res.writeHead(403).end();
    if (req.method === 'GET') {
      return res.writeHead(303, { Location: '/oauth/chatgpt/' + uid }).end();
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
      return bindings.upsert(grantId, { grantId, clientId: params.client_id, teamId, userId, accessToken }, ttl);
    });
  }

  async function consentDetails(uid, account) {
    if (account !== userId || !/^[A-Za-z0-9_-]{1,200}$/.test(uid)) return null;
    const record = await new Adapter('Interaction').find(uid);
    if (record?.prompt?.name !== 'consent' || record.session?.accountId !== userId ||
        record.params.redirect_uri !== redirect || record.params.scope !== scope) return null;
    return { teamId, clientId: record.params.client_id, redirectUri: redirect, action: '/api/chatgpt/interaction/' + uid };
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
  return { admit, consentDetails, origin, keys, bindings, userClient, teamId, userId, interaction, oauth };
}

let runtime;
export function getRuntime() { return runtime ??= createRuntime(); }
