import { X509Certificate } from 'node:crypto';
import postgres from 'postgres';

export function connectStore(url, local = false) {
  const database = new URL(url);
  if (!['postgres:', 'postgresql:'].includes(database.protocol) || !database.hostname || !database.password ||
      database.username.split('.')[0] !== 'forena_mcp_oauth' || database.search) {
    throw new Error('Dedicated database login required');
  }
  const ca = process.env.FORENA_CHATGPT_DATABASE_CA_PEM;
  const ssl = { rejectUnauthorized: true };
  if (ca !== undefined) ssl.ca = new X509Certificate(ca).toString();
  const loopback = local && !process.env.VERCEL && ['127.0.0.1', '[::1]', 'localhost'].includes(database.hostname);
  return postgres(database.href, { ssl: loopback && ca === undefined ? false : ssl, prepare: false, max: 2, idle_timeout: 10 });
}

export function openStore(url, environment, local) {
  const sql = connectStore(url, local);
  return class Adapter {
    // Share each caller’s endpoint budget across function instances.
    static async admit(bucket, caller) {
      const [row] = await sql`select mcp_private.admit(${environment + '/' + caller}, ${bucket}) as allowed`;
      return row.allowed;
    }
    constructor(model) { this.model = model; }
    async lookup(column, value) {
      const [row] = await sql`select payload from mcp_private.records
        where environment = ${environment} and model = ${this.model} and ${column} = ${value}
        and (expires_at is null or expires_at > now()) limit 1`;
      return row?.payload;
    }
    find(id) { return this.lookup(sql`id`, id); }
    findByUid(uid) { return this.lookup(sql`payload->>'uid'`, uid); }
    findByUserCode(code) { return this.lookup(sql`payload->>'userCode'`, code); }
    async upsert(id, payload, ttl) {
      // DCR registrations have no protocol TTL. Retain pilot clients for 30 days.
      const lifetime = this.model === 'Client' ? 30 * 86400 : ttl ?? null;
      await sql`insert into mcp_private.records values
        (${environment}, ${this.model}, ${id}, ${sql.json(payload)}, now() + ${lifetime}::double precision * interval '1 second')
        on conflict (environment, model, id) do update set payload = excluded.payload, expires_at = excluded.expires_at`;
    }
    async consume(id) {
      const rows = await sql`update mcp_private.records set payload = payload ||
        jsonb_build_object('consumed', floor(extract(epoch from now()))::bigint)
        where environment = ${environment} and model = ${this.model} and id = ${id}
        and not (payload ? 'consumed') and expires_at > now() returning id`;
      if (!rows.length) throw new Error('Grant is no longer available');
    }
    async destroy(id) {
      await sql`delete from mcp_private.records where environment = ${environment} and model = ${this.model} and id = ${id}`;
    }
    async revokeByGrantId(id) {
      await sql`delete from mcp_private.records where environment = ${environment} and payload->>'grantId' = ${id}`;
    }
  };
}
