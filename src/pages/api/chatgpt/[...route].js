import { getRuntime, oauthUnavailable } from '../../../lib/chatgpt/runtime.mjs';

export const config = { api: { bodyParser: false, externalResolver: true } };

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Referrer-Policy', 'same-origin');
  try {
    const runtime = getRuntime();
    if (!runtime) return res.status(503).json({ error: 'temporarily_unavailable', error_description: oauthUnavailable });
    const { origin, interaction, oauth, admit } = runtime;
    const host = new URL(origin).host;
    if (req.headers.host !== host || (req.headers.origin && req.headers.origin !== origin)) return res.writeHead(403).end();
    req.headers['x-forwarded-host'] = host;
    req.headers['x-forwarded-proto'] = 'https';
    const path = new URL(req.url, origin).pathname;
    if (path === '/.well-known/oauth-authorization-server' || path === '/api/chatgpt/metadata') {
      req.url = '/.well-known/oauth-authorization-server';
    } else if (path === '/.well-known/openid-configuration' || path === '/api/chatgpt/openid') {
      req.url = '/.well-known/openid-configuration';
    } else if (/^\/api\/chatgpt\/interaction\/[\w-]+$/.test(path)) {
      return await interaction(req, res);
    } else if (!/^\/api\/chatgpt\/(auth(?:\/[\w-]+)?|reg|token|revoke|jwks)$/.test(path)) {
      return res.writeHead(404).end();
    }
    const registration = path === '/api/chatgpt/reg';
    const authorization = path === '/api/chatgpt/auth' || path.startsWith('/api/chatgpt/auth/');
    if ((registration || authorization) && !await admit(registration ? 'registration' : 'authorization', req)) {
      return res.writeHead(429, { 'Retry-After': registration ? '3600' : '60' }).end();
    }
    await oauth(req, res);
  } catch {
    if (!res.headersSent) return res.status(503).json({ error: 'temporarily_unavailable', error_description: oauthUnavailable });
    res.end();
  }
}
