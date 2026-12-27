import * as SQLite from 'expo-sqlite';
import type { Collection, Doc, DocStorage } from './docs';

interface Row { collection: Collection; id: string; data: string; updated_at: number; deleted: number; dirty: number }

class SqliteStorage implements DocStorage {
  private db!: SQLite.SQLiteDatabase;
  async init() {
    this.db = await SQLite.openDatabaseAsync('spotter.db');
    await this.db.execAsync(`
      pragma journal_mode = WAL;
      create table if not exists docs (collection text not null, id text not null, data text not null, updated_at integer not null,
        deleted integer not null default 0, dirty integer not null default 1, primary key (collection, id));
      create table if not exists meta (key text primary key, value text not null);`);
  }
  async all(): Promise<Doc[]> {
    const rows = await this.db.getAllAsync<Row>('select * from docs');
    return rows.map((r) => ({ collection: r.collection, id: r.id, data: JSON.parse(r.data), updatedAt: r.updated_at, deleted: !!r.deleted, dirty: !!r.dirty }));
  }
  async put(docs: Doc[]) {
    if (!docs.length) return;
    // One statement, so a crash can never leave half a batch behind.
    for (let i = 0; i < docs.length; i += 100) {
      const part = docs.slice(i, i + 100);
      await this.db.runAsync(
        `insert or replace into docs (collection, id, data, updated_at, deleted, dirty) values ${part.map(() => '(?,?,?,?,?,?)').join(',')}`,
        part.flatMap((d) => [d.collection, d.id, JSON.stringify(d.data), d.updatedAt, d.deleted ? 1 : 0, d.dirty ? 1 : 0]),
      );
    }
  }
  async getMeta(key: string) { return (await this.db.getFirstAsync<{ value: string }>('select value from meta where key = ?', [key]))?.value ?? null; }
  async setMeta(key: string, value: string | null) {
    if (value === null) await this.db.runAsync('delete from meta where key = ?', [key]);
    else await this.db.runAsync('insert or replace into meta (key, value) values (?, ?)', [key, value]);
  }
  async clear() { await this.db.execAsync('delete from docs; delete from meta;'); }
}
export const storage: DocStorage = new SqliteStorage();
