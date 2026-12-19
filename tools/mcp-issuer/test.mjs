import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { randomBytes, createHash } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import fetchCookie from 'fetch-cookie';
import { jwtVerify, createLocalJWKSet } from 'jose';
const scope = 'user.write';

test('public registration, explicit consent, restart, refresh and revocation', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'issuer-'));
  const redirect = 'https://client.example/callback';
  const subject = 'synthetic-user';
  const origin = 'http://127.0.0.1:43871';
  const resource = origin + '/api/mcp';
  let child;
  async function stop() {
    if (!child || child.exitCode !== null || child.signalCode) return;
    const exited = once(child, 'exit');
    child.kill();
    await exited;
  }
  t.after(async () => { await stop(); await rm(dir, { recursive: true, force: true }); });
  async function start() {
    child = spawn(process.execPath, ['local.mjs', dir, redirect], {
      cwd: import.meta.dirname, env: { ...process.env, NODE_ENV: 'test' }, stdio: ['ignore', 'pipe', 'inherit'],
    });
    const ready = await Promise.race([once(child.stdout, 'data'), once(child, 'exit')]);
    assert.equal(String(ready[0]).trim(), origin + '/.well-known/openid-configuration');
  }
  await start();
  const discovery = await (await fetch(origin + '/.well-known/openid-configuration')).json();
  assert.equal(discovery.authorization_response_iss_parameter_supported, true);
  const register = callback => fetch(discovery.registration_endpoint, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ redirect_uris: [callback], grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'], token_endpoint_auth_method: 'none' }),
  });
  assert.equal((await register(redirect + '/other')).status, 400);
  const registration = await register(redirect);
  const client = await registration.json();
  assert.equal(registration.status, 201, JSON.stringify(client));
  const verifier = randomBytes(48).toString('base64url');
  const auth = new URL(discovery.authorization_endpoint);
  auth.search = new URLSearchParams({ response_type: 'code', client_id: client.client_id,
    redirect_uri: redirect, resource, scope: 'user.read user.write', code_challenge_method: 'S256',
    code_challenge: createHash('sha256').update(verifier).digest('base64url') });
  const withoutPkce = new URL(auth);
  withoutPkce.searchParams.delete('code_challenge_method');
  withoutPkce.searchParams.delete('code_challenge');
  const invalid = await fetch(withoutPkce, { redirect: 'manual' });
  const failure = new URL(invalid.headers.get('location'));
  assert.equal(failure.origin + failure.pathname, redirect);
  assert.equal(failure.searchParams.get('error'), 'invalid_request');
  async function authorize(decision) {
    const browser = fetchCookie(fetch);
    let url = auth;
    for (let step = 0; step < 12; step++) {
      let response = await browser(url, { redirect: 'manual' });
      if (url.pathname.startsWith('/interaction/')) {
        const html = await response.text();
        assert.ok(html.includes(client.client_id) && html.includes(resource) && html.includes(scope));
        const login = html.includes('Logga in som synthetic-user');
        const submit = fields => browser(url, { method: 'POST', redirect: 'manual',
          headers: { origin }, body: new URLSearchParams(fields) });
        if (!login) {
          const empty = await submit({ decision: 'approve' });
          assert.equal(empty.status, 422);
          const retry = await empty.text();
          assert.match(retry, /Välj minst en behörighet eller avbryt/);
          for (const value of ['user.read', 'user.write']) {
            assert.ok(retry.includes(`type="checkbox" name="permission" value="${value}"`));
          }
          assert.doesNotMatch(retry, /\bchecked\b/);
          assertNoGrant();
        }
        response = await submit(login ? { decision: 'approve' }
          : decision === 'deny' ? { decision: 'deny' } : { decision, permission: scope });
      }
      assert.ok(response.headers.has('location'), await response.text());
      url = new URL(response.headers.get('location'), origin);
      if (url.origin === new URL(redirect).origin) {
        assert.equal(url.searchParams.get('iss'), origin);
        return url.searchParams;
      }
      assert.equal(url.origin, origin);
    }
    assert.fail('Authorization did not finish');
  }
  function assertNoGrant() {
    const db = new DatabaseSync(join(dir, 'state.sqlite'), { readOnly: true });
    try {
      assert.equal(db.prepare("SELECT count(*) AS total FROM records WHERE model = 'Grant'").get().total, 0);
    } finally { db.close(); }
  }
  const denied = await authorize('deny');
  assert.equal(denied.get('error'), 'access_denied');
  assert.equal(denied.has('code'), false);
  assertNoGrant();
  const code = (await authorize('approve')).get('code');
  assert.ok(code);
  const post = (endpoint, fields) => fetch(endpoint, { method: 'POST',
    body: new URLSearchParams({ client_id: client.client_id, ...fields }) });
  const exchange = async fields => (await post(discovery.token_endpoint, fields)).json();
  async function verify(tokens) {
    assert.ok(tokens.access_token, JSON.stringify(tokens.error));
    const keys = await (await fetch(discovery.jwks_uri)).json();
    const { payload } = await jwtVerify(tokens.access_token, createLocalJWKSet(keys),
      { issuer: origin, audience: resource, algorithms: ['RS256'] });
    assert.equal(payload.aud, resource);
    assert.equal(payload.scope, scope);
    assert.equal(payload.sub, subject);
    assert.equal(payload.client_id, client.client_id);
    assert.ok(tokens.refresh_token);
  }
  const wrongRedirect = await exchange({ grant_type: 'authorization_code', code,
    redirect_uri: redirect + '/other', code_verifier: verifier });
  assert.equal(wrongRedirect.error, 'invalid_grant');
  const first = await exchange({ grant_type: 'authorization_code', redirect_uri: redirect, code, code_verifier: verifier });
  await verify(first);
  await stop();
  await start();
  const wrongResource = await exchange({ grant_type: 'refresh_token', refresh_token: first.refresh_token,
    resource: origin + '/other' });
  assert.equal(wrongResource.error, 'invalid_target');
  const refreshed = await exchange({ grant_type: 'refresh_token', refresh_token: first.refresh_token });
  await verify(refreshed);
  const revoke = await post(discovery.revocation_endpoint, { token: refreshed.refresh_token });
  assert.equal(revoke.status, 200);
  assert.equal((await exchange({ grant_type: 'refresh_token', refresh_token: refreshed.refresh_token })).error, 'invalid_grant');
});
