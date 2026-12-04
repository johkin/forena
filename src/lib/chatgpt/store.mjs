import postgres from 'postgres';

export function openStore(url, environment, local) {
  const sql = postgres(url, { ssl: local ? false : 'verify-full', prepare: false, max: 2, idle_timeout: 10 });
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
