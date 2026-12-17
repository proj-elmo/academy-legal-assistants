/** A minimal D1-compatible adapter over Node's built-in SQLite, enough for the server modules. */
import { DatabaseSync } from "node:sqlite";

const norm = (v: unknown) => (v === undefined ? null : typeof v === "boolean" ? (v ? 1 : 0) : v);

class Stmt {
  constructor(private db: DatabaseSync, readonly sql: string, private params: unknown[] = []) {}
  bind(...p: unknown[]) { return new Stmt(this.db, this.sql, p.map(norm)); }
  private st() { return this.db.prepare(this.sql); }
  async first<T>(col?: string): Promise<T | null> {
    const r = this.st().get(...(this.params as any[])) as Record<string, unknown> | undefined;
    if (!r) return null;
    return (col ? (r[col] as T) : ({ ...r } as T));
  }
  async all<T>() { return { results: (this.st().all(...(this.params as any[])) as any[]).map((r) => ({ ...r })) as T[], success: true, meta: {} }; }
  async raw() { return (this.st().all(...(this.params as any[])) as any[]).map((r) => Object.values(r)); }
  runSync() { const r = this.st().run(...(this.params as any[])); return { success: true, results: [], meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } }; }
  async run() { return this.runSync(); }
}

export function d1(db: DatabaseSync) {
  return {
    prepare: (sql: string) => new Stmt(db, sql),
    async batch(stmts: Stmt[]) {
      db.exec("BEGIN");
      try { const out = stmts.map((s) => (/^\s*(select|with|pragma)/i.test(s.sql) ? { success: true, results: (s as any).st().all(...(s as any).params), meta: {} } : s.runSync())); db.exec("COMMIT"); return out; }
      catch (e) { db.exec("ROLLBACK"); throw e; }
    },
    async exec(sql: string) { db.exec(sql); return { count: 0, duration: 0 }; },
  };
}
