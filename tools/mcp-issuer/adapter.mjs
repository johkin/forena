import { DatabaseSync } from 'node:sqlite';

export function openStore(path) {
  if (!path || path === ':memory:') throw new Error('A durable database path is required');
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS records (
      model TEXT NOT NULL, id TEXT NOT NULL, payload TEXT NOT NULL,
      expires INTEGER, PRIMARY KEY (model, id)
    );
    CREATE INDEX IF NOT EXISTS grants ON records(json_extract(payload, '$.grantId'));
    CREATE INDEX IF NOT EXISTS sessions ON records(model, json_extract(payload, '$.uid'));
    CREATE INDEX IF NOT EXISTS expiry ON records(expires);
    DELETE FROM records WHERE expires <= unixepoch();
  `);
  const live = 'AND (expires IS NULL OR expires > unixepoch())';
  const lookup = (field) => db.prepare(
    `SELECT payload FROM records WHERE model = ? AND ${field} = ? ${live}`
  );
  const byId = lookup('id');
  const byUid = lookup("json_extract(payload, '$.uid')");
  const byCode = lookup("json_extract(payload, '$.userCode')");
  const read = (row) => row && JSON.parse(row.payload);
  class Adapter {
    constructor(model) { this.model = model; }
    find(id) { return read(byId.get(this.model, id)); }
    findByUid(uid) { return read(byUid.get(this.model, uid)); }
    findByUserCode(code) { return read(byCode.get(this.model, code)); }
    upsert(id, payload, ttl) {
      db.prepare('INSERT OR REPLACE INTO records VALUES (?, ?, ?, unixepoch() + ?)')
        .run(this.model, id, JSON.stringify(payload), ttl ?? null);
    }
    consume(id) {
      const result = db.prepare(`UPDATE records SET payload = json_set(payload, '$.consumed', unixepoch())
        WHERE model = ? AND id = ? AND json_extract(payload, '$.consumed') IS NULL ${live}`)
        .run(this.model, id);
      if (!result.changes) throw new Error('Cannot consume this record');
    }
    destroy(id) { db.prepare('DELETE FROM records WHERE model = ? AND id = ?').run(this.model, id); }
    revokeByGrantId(id) {
      db.prepare("DELETE FROM records WHERE json_extract(payload, '$.grantId') = ?").run(id);
    }
  }
  return { Adapter, close: () => db.close() };
}
