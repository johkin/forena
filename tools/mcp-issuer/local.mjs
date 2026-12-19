// Explicit loopback-only demonstration with one synthetic account.
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { exportJWK, generateKeyPair } from 'jose';
import { openStore } from './adapter.mjs';
import { approveConsent, createIssuer } from './issuer.mjs';

import { parseScopes, userScopes } from './scopes.mjs';

if (process.env.NODE_ENV !== 'test' || process.argv.length !== 4) {
  throw new Error('Usage: NODE_ENV=test node local.mjs <state-directory> <exact HTTPS callback>');
}
const [, , directory, redirect] = process.argv;
const callback = new URL(redirect);
if (callback.protocol !== 'https:' || callback.href !== redirect || callback.hash
    || callback.username || callback.password) throw new Error('Expected an exact HTTPS callback');
const origin = 'http://127.0.0.1:43871';
const resource = origin + '/api/mcp';
process.umask(0o077);
await mkdir(directory, { recursive: true, mode: 0o700 });
const keyFile = join(directory, 'keys.json');
let config;
try {
  config = JSON.parse(await readFile(keyFile, 'utf8'));
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
  const { privateKey } = await generateKeyPair('RS256', { extractable: true });
  const key = { ...await exportJWK(privateKey), alg: 'RS256', kid: randomBytes(16).toString('hex') };
  config = { jwks: { keys: [key] }, cookieKeys: [randomBytes(32).toString('hex')], redirect };
  await writeFile(keyFile, JSON.stringify(config), { flag: 'wx', mode: 0o600 });
}
if (redirect !== config.redirect) throw new Error('The state directory belongs to another callback');
const store = openStore(join(directory, 'state.sqlite'));
const accountId = 'synthetic-user';
const provider = createIssuer({ ...config, origin, resource, redirect, scopes: userScopes, Adapter: store.Adapter,
  findAccount: (_ctx, id) => id === accountId && { accountId, claims: () => ({ sub: accountId }) },
});
const handle = provider.callback();
const escape = text => String(text).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
async function interact(req, res) {
  const { prompt, params } = await provider.interactionDetails(req, res);
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Security-Policy', "default-src 'none'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'");
  const requested = parseScopes(params.scope, userScopes);
  function showForm(emptySelection = false) {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    const question = prompt.name === 'login' ? 'Logga in som synthetic-user' : 'Godkänn valda behörigheter';
    res.statusCode = emptySelection ? 422 : 200;
    res.end(`<!doctype html><html lang="sv"><title>Lokalt MCP-prov</title><h1>${question}</h1>
      <p>Publik klient: ${escape(params.client_id)}</p><p>Återgång: ${escape(params.redirect_uri)}</p>
      <p>Resurs: ${escape(resource)} · Behörighet: ${requested.join(' ')}</p>
      ${emptySelection ? '<p role="alert">Välj minst en behörighet eller avbryt.</p>' : ''}
      <form method="post">${prompt.name === 'consent' ? requested.map(item =>
        `<label><input type="checkbox" name="permission" value="${item}">${item}</label>`).join('') : ''}
      <button name="decision" value="deny">Avbryt</button>
      <button name="decision" value="approve">${question}</button></form></html>`);
  }
  if (req.method === 'GET') return showForm();
  if (req.method !== 'POST' || req.headers.origin !== origin) return res.writeHead(403).end();
  let decision = '';
  for await (const chunk of req) {
    decision += chunk;
    if (decision.length > 512) return res.writeHead(413).end();
  }
  const form = new URLSearchParams(decision);
  if (form.get('decision') !== 'approve') return provider.interactionFinished(req, res, { error: 'access_denied' });
  if (prompt.name === 'login') return provider.interactionFinished(req, res, { login: { accountId } });
  const selected = form.getAll('permission');
  if (prompt.name === 'consent' && !selected.length) return showForm(true);
  await approveConsent(provider, req, res, resource, undefined, selected.join(' '), userScopes);
}
createServer((req, res) => {
  if (req.headers.host !== new URL(origin).host) return res.writeHead(403).end();
  if (req.url.startsWith('/interaction/')) {
    interact(req, res).catch(() => res.writeHead(400).end('Ogiltig interaktion'));
  } else {
    handle(req, res);
  }
}).listen(43871, '127.0.0.1', () => console.log(origin + '/.well-known/openid-configuration'));
