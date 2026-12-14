import { createClient } from '@supabase/supabase-js';

// This server credential stays inside the adapter. Consent and team reads use
// the separate client carrying the signed-in user's Supabase access token.
export function openStore(url, environment) {
  const endpoint = new URL(url);
  if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password ||
      endpoint.search || endpoint.hash || endpoint.pathname !== '/') throw new Error('Invalid Supabase HTTPS origin');
  const secret = process.env.SUPABASE_SECRET_KEY;
  if (!/^sb_secret_[A-Za-z0-9_-]+$/.test(secret)) throw new Error('Missing Supabase server credential');
  const storage = createClient(endpoint.origin, secret, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: (input, init) => fetch(input, { ...init, redirect: 'error' }) },
  });
  async function rpc(operation, model, key, extra = {}) {
    const { data, error } = await storage.rpc('mcp_oauth_store', {
      namespace: environment, operation, record_model: model, record_key: key, ...extra,
    });
    if (error) throw new Error('OAuth storage unavailable');
    return data;
  }
  return class Adapter {
    static async authorizeActivity(args) {
      const { error } = await storage.rpc('authorize_activity_review', args);
      if (error) throw new Error('Godkännandet kunde inte sparas.');
    }
    static async admit(bucket, caller) { return await rpc('admit', bucket, caller) === true; }
    constructor(model) { this.model = model; }
    async find(id) { return await rpc('find', this.model, id) ?? undefined; }
    async findByUid(uid) { return await rpc('find_uid', this.model, uid) ?? undefined; }
    upsert(id, payload, ttl) {
      const lifetime = this.model === 'Client' ? 30 * 86400 : ttl;
      return rpc('upsert', this.model, id, { record_data: payload, lifetime });
    }
    async consume(id) {
      if (await rpc('consume', this.model, id) !== true) throw new Error('Grant is no longer available');
    }
    destroy(id) { return rpc('destroy', this.model, id); }
    revokeByGrantId(id) { return rpc('revoke', this.model, id); }
  };
}
