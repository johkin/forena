// Run only against the disposable local Supabase seed through the TLS proxy.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { openStore } from '../../src/lib/chatgpt/store.mjs';

const url = 'https://127.0.0.1:44434';
assert.equal(process.env.NEXT_PUBLIC_SUPABASE_URL, url);
const namespace = randomBytes(32).toString('hex');
const Store = openStore(url, namespace);
const grants = new Store('Grant');
const tokens = new Store('RefreshToken');
const consents = new Store('ChatGPTConsent');
const grantId = 'synthetic-grant';
const token = { grantId, accountId: 'synthetic' };

const web = createClient(url, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});
async function verifyRpcDenied() {
  const { error } = await web.rpc('mcp_oauth_store', {
    namespace, operation: 'find', record_model: 'Grant', record_key: grantId,
  });
  assert.equal(error?.code, '42501');
}
await grants.upsert(grantId, { accountId: 'synthetic' }, 60);
try {
  await verifyRpcDenied();
  const login = await web.auth.signInWithPassword({ email: 'ledare@forena.test', password: 'Forena-test-2026!' });
  assert.ok(login.data.user && !login.error);
  await verifyRpcDenied();
  const network = randomBytes(32).toString('hex');
  const admissions = await Promise.all(Array.from({ length: 5 }, () => Store.admit('registration', network)));
  assert.equal(admissions.filter(Boolean).length, 4);
  await tokens.upsert('original', token, 60);
  const consumers = await Promise.allSettled([tokens.consume('original'), tokens.consume('original')]);
  assert.equal(consumers.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal(typeof (await tokens.find('original')).consumed, 'number');
  await consents.upsert(grantId, { grantId }, 60);
  await tokens.upsert('successor', token, 60);
  // Either issuance commits first and is revoked, or revocation prevents issuance.
  const [, revocation] = await Promise.allSettled([
    tokens.upsert('parallel-successor', token, 60), tokens.revokeByGrantId(grantId),
  ]);
  assert.equal(revocation.status, 'fulfilled');
  assert.equal(await tokens.find('parallel-successor'), undefined);
  for (const [adapter, id] of [[grants, grantId], [consents, grantId], [tokens, 'original'], [tokens, 'successor']]) {
    assert.equal(await adapter.find(id), undefined);
  }
  await assert.rejects(grants.upsert(grantId, { accountId: 'synthetic' }, 60));
  await assert.rejects(tokens.upsert('late-successor', token, 60));
  console.log('Verified PostgREST role isolation, concurrent admission and consumption, and grant-family revocation');
} finally {
  await tokens.revokeByGrantId(grantId);
}
