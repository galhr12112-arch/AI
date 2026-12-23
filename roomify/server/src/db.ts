import { randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";

export type Row = Record<string, any> & { plan?: string; plan_until?: Date | string | null };
export interface Db {
  q<T extends Row = Row>(sql: string, params?: unknown[]): Promise<T[]>;
  tx<T>(fn: (db: Db) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

export const newId = (bytes = 12) => randomBytes(bytes).toString("base64url");

const SCHEMA = `
create table if not exists users (
  id text primary key, email text unique, password_hash text, plan text not null default 'free',
  plan_until timestamptz, consent_at timestamptz, created_at timestamptz not null default now());
create table if not exists sessions (
  token_hash text primary key, user_id text not null references users(id) on delete cascade,
  expires_at timestamptz not null);
create index if not exists sessions_user on sessions(user_id);
create table if not exists images (
  id text primary key, user_id text not null references users(id) on delete cascade,
  mime text not null, bytes bytea not null, width int not null, height int not null, created_at timestamptz not null default now());
create index if not exists images_user on images(user_id);
create table if not exists projects (
  id text primary key, user_id text not null references users(id) on delete cascade,
  name text not null, room text not null, status text not null default 'preparing',
  image_id text not null references images(id), thumb_id text references images(id), depth_id text references images(id),
  analysis jsonb, scene jsonb not null, created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create index if not exists projects_user on projects(user_id, updated_at desc);
create table if not exists versions (
  id text primary key, project_id text not null references projects(id) on delete cascade,
  user_id text not null references users(id) on delete cascade, parent_id text,
  request_id text, style text not null, instructions text not null default '', quality text not null default 'standard',
  status text not null default 'queued', error text, eta int, provider text,
  image_id text references images(id), thumb_id text references images(id), depth_id text references images(id),
  share_token text unique, created_at timestamptz not null default now(), finished_at timestamptz,
  unique (project_id, request_id));
create index if not exists versions_project on versions(project_id, created_at);
create index if not exists versions_user on versions(user_id, created_at);
create table if not exists messages (
  id text primary key, project_id text not null references projects(id) on delete cascade,
  role text not null, body text not null, proposal jsonb, created_at timestamptz not null default now());
create index if not exists messages_project on messages(project_id, created_at);
create table if not exists waitlist (user_id text not null references users(id) on delete cascade, plan text not null, created_at timestamptz not null default now(), primary key (user_id, plan));
create table if not exists billing_events (id text primary key, created_at timestamptz not null default now());
alter table projects add column if not exists focal real;
alter table projects add column if not exists built jsonb;
alter table projects add column if not exists design jsonb;
alter table projects add column if not exists options jsonb;
alter table projects add column if not exists cover_id text references images(id);
`;

/** Postgres in production (any DATABASE_URL, e.g. Neon's free tier); the same SQL on an embedded Postgres locally. */
export async function openDb(url: string | undefined, dataDir: string | null): Promise<Db> {
  if (url) {
    const pg = (await import("pg")).default;
    const pool = new pg.Pool({ connectionString: url, max: 5, idleTimeoutMillis: 20_000, connectionTimeoutMillis: 15_000 });
    pool.on("error", (e) => console.error("postgres idle client:", e.message));
    const wrap = (c: { query(s: string, p?: unknown[]): Promise<{ rows: any[] }> }): Db => ({
      q: async (s, p) => (await c.query(s, p)).rows,
      tx: async (fn) => fn(wrap(c)),
      close: async () => {},
    });
    const db: Db = {
      ...wrap(pool as never),
      tx: async (fn) => {
        const c = await pool.connect();
        try { await c.query("begin"); const r = await fn(wrap(c as never)); await c.query("commit"); return r; }
        catch (e) { await c.query("rollback").catch(() => {}); throw e; }
        finally { c.release(); }
      },
      close: () => pool.end(),
    };
    await pool.query(SCHEMA);
    return db;
  }
  const { PGlite } = await import("@electric-sql/pglite");
  if (dataDir) mkdirSync(dataDir, { recursive: true });
  const lite = dataDir ? await PGlite.create(`${dataDir}/pg`) : await PGlite.create();
  await lite.exec(SCHEMA);
  const wrap = (c: { query(s: string, p?: any[]): Promise<{ rows: any[] }> }): Db => ({ q: async (s, p) => (await c.query(s, p as any[])).rows, tx: async (fn) => fn(wrap(c)), close: async () => {} });
  return { ...wrap(lite), tx: (fn) => lite.transaction((t) => fn(wrap(t as never))) as never, close: () => lite.close() };
}
