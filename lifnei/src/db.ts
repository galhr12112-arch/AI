import { mkdirSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { config } from "./config.ts";

export type Row = Record<string, any>;
export type Q = <T extends Row = Row>(sql: string, params?: unknown[]) => Promise<T[]>;

interface Driver { q: Q; tx<T>(fn: (q: Q) => Promise<T>): Promise<T>; exec(sql: string): Promise<void>; close(): Promise<void> }
let driver: Driver;

async function pgDriver(url: string): Promise<Driver> {
  const { default: pg } = await import("pg");
  const pool = new pg.Pool({ connectionString: url, max: 5, idleTimeoutMillis: 30_000 });
  pool.on("error", (err) => console.error("database connection dropped:", err.message)); // idle Neon connections close; the pool reconnects
  return {
    q: async (sql, params = []) => (await pool.query(sql, params as any[])).rows,
    async tx(fn) {
      const c = await pool.connect();
      try {
        await c.query("BEGIN");
        const r = await fn(async (sql, params = []) => (await c.query(sql, params as any[])).rows as any);
        await c.query("COMMIT");
        return r;
      } catch (e) { await c.query("ROLLBACK").catch(() => {}); throw e; } finally { c.release(); }
    },
    exec: async (sql) => { await pool.query(sql); },
    close: () => pool.end(),
  };
}

async function liteDriver(dir: string): Promise<Driver> {
  const { PGlite } = await import("@electric-sql/pglite");
  if (dir && !dir.startsWith("memory:")) mkdirSync(dir, { recursive: true });
  const db = await PGlite.create(dir || "memory://");
  return {
    q: async (sql, params = []) => (await db.query(sql, params as any[])).rows as any,
    tx: (fn) => db.transaction((t) => fn(async (sql, params = []) => (await t.query(sql, params as any[])).rows as any)) as any,
    exec: async (sql) => { await db.exec(sql); },
    close: () => db.close(),
  };
}

// Backed-up tables in dependency order. Sessions, payment proofs and the mail queue are left out on purpose.
export const TABLES = ["users", "cases", "quotes", "changes", "orders", "tickets", "ticket_messages", "leads", "drafts", "content", "costs", "events", "errors", "ai_log", "reports", "feedback", "settings"] as const;

const MIGRATIONS: string[] = [`
CREATE TABLE users (id text PRIMARY KEY, email text UNIQUE NOT NULL, name text NOT NULL, pass_hash text NOT NULL, is_admin boolean NOT NULL DEFAULT false, marketing_ok boolean NOT NULL DEFAULT false, src text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE sessions (token_hash text PRIMARY KEY, user_id text NOT NULL REFERENCES users ON DELETE CASCADE, expires_at timestamptz NOT NULL);
CREATE TABLE resets (token_hash text PRIMARY KEY, user_id text NOT NULL REFERENCES users ON DELETE CASCADE, expires_at timestamptz NOT NULL);
CREATE TABLE cases (id text PRIMARY KEY, token text UNIQUE NOT NULL, user_id text REFERENCES users ON DELETE CASCADE, kind text NOT NULL, plan text NOT NULL DEFAULT 'free' CHECK (plan IN ('free','basic','pro','premium')), edits int NOT NULL DEFAULT 0, questions int NOT NULL DEFAULT 0, annex jsonb NOT NULL DEFAULT '{}', qa jsonb NOT NULL DEFAULT '[]', src text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX cases_user ON cases (user_id);
CREATE TABLE quotes (id text PRIMARY KEY, case_id text NOT NULL REFERENCES cases ON DELETE CASCADE, label text NOT NULL, status text NOT NULL DEFAULT 'ready' CHECK (status IN ('reading','review','ready','failed')), error text, data jsonb NOT NULL DEFAULT '{}', notes jsonb, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX quotes_case ON quotes (case_id, created_at);
CREATE TABLE changes (id text PRIMARY KEY, case_id text NOT NULL REFERENCES cases ON DELETE CASCADE, day date NOT NULL, body text NOT NULL, agorot int NOT NULL DEFAULT 0, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE orders (id text PRIMARY KEY, ref text UNIQUE NOT NULL, user_id text NOT NULL REFERENCES users ON DELETE RESTRICT, case_id text REFERENCES cases ON DELETE SET NULL, sku text NOT NULL, from_plan text NOT NULL, agorot int NOT NULL CHECK (agorot > 0), status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','claimed','rejected','paid','cancelled','refunded')), claim jsonb, claimed_at timestamptz, reject_reason text, paid_via text, bank_ref text, confirmed_by text, evidence text, receipt_no text, reminded boolean NOT NULL DEFAULT false, src text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now(), paid_at timestamptz);
CREATE UNIQUE INDEX orders_bank_ref ON orders (paid_via, bank_ref) WHERE bank_ref IS NOT NULL;
CREATE TABLE proofs (order_id text PRIMARY KEY REFERENCES orders ON DELETE CASCADE, mime text NOT NULL, b64 text NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE tickets (id text PRIMARY KEY, token text UNIQUE NOT NULL, user_id text REFERENCES users ON DELETE SET NULL, email text NOT NULL, subject text NOT NULL, status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','answered','closed')), auto_done boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE ticket_messages (id text PRIMARY KEY, ticket_id text NOT NULL REFERENCES tickets ON DELETE CASCADE, author text NOT NULL CHECK (author IN ('customer','auto','admin')), body text NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE leads (id text PRIMARY KEY, name text NOT NULL, role text NOT NULL DEFAULT '', website text NOT NULL DEFAULT '', channel text NOT NULL DEFAULT '', contact text NOT NULL DEFAULT '', source_url text NOT NULL DEFAULT '', notes text NOT NULL DEFAULT '', status text NOT NULL DEFAULT 'new' CHECK (status IN ('new','drafted','contacted','interested','partner','declined')), last_touch timestamptz, created_at timestamptz NOT NULL DEFAULT now());
CREATE UNIQUE INDEX leads_contact ON leads (contact) WHERE contact <> '';
CREATE TABLE drafts (id text PRIMARY KEY, type text NOT NULL CHECK (type IN ('outreach','answer')), title text NOT NULL, body text NOT NULL, lead_id text REFERENCES leads ON DELETE CASCADE, status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','done')), created_at timestamptz NOT NULL DEFAULT now(), decided_at timestamptz);
CREATE TABLE content (id text PRIMARY KEY, piece text NOT NULL DEFAULT '', channel text NOT NULL, title text NOT NULL, body text NOT NULL, video text NOT NULL DEFAULT '', code text UNIQUE NOT NULL, publish_at timestamptz NOT NULL, status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','approved','publishing','published','failed','skipped')), via text, external_id text, error text, views int, created_at timestamptz NOT NULL DEFAULT now(), published_at timestamptz);
CREATE INDEX content_due ON content (status, publish_at);
CREATE TABLE costs (id text PRIMARY KEY, day date NOT NULL, label text NOT NULL, agorot int NOT NULL CHECK (agorot >= 0));
CREATE TABLE events (id text PRIMARY KEY, name text NOT NULL, src text NOT NULL DEFAULT '', data jsonb NOT NULL DEFAULT '{}', created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX events_name ON events (name, created_at);
CREATE TABLE errors (id text PRIMARY KEY, place text NOT NULL, message text NOT NULL, stack text, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE ai_log (id text PRIMARY KEY, task text NOT NULL, provider text NOT NULL, ok boolean NOT NULL, detail text, tokens_in int NOT NULL DEFAULT 0, tokens_out int NOT NULL DEFAULT 0, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE reports (day date PRIMARY KEY, body text NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE feedback (id text PRIMARY KEY, user_id text REFERENCES users ON DELETE SET NULL, case_id text, rating int NOT NULL CHECK (rating BETWEEN 1 AND 5), body text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE outbox (id text PRIMARY KEY, recipient text NOT NULL, subject text NOT NULL, body text NOT NULL, status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','sending','sent','failed','skipped')), attempts int NOT NULL DEFAULT 0, error text, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE settings (key text PRIMARY KEY, value jsonb NOT NULL);
CREATE TABLE rate_limits (key text PRIMARY KEY, count int NOT NULL, resets_at timestamptz NOT NULL);
`];

export async function openDb(): Promise<void> {
  driver = config.databaseUrl ? await pgDriver(config.databaseUrl) : await liteDriver(config.dataDir);
  await driver.exec("CREATE TABLE IF NOT EXISTS migrations (n int PRIMARY KEY)");
  const done = (await driver.q<{ n: number }>("SELECT coalesce(max(n), 0)::int AS n FROM migrations"))[0].n;
  for (let i = done; i < MIGRATIONS.length; i++) {
    await driver.exec(`BEGIN; ${MIGRATIONS[i]} INSERT INTO migrations VALUES (${i + 1}); COMMIT;`);
  }
}
export const closeDb = () => driver.close();
export const q: Q = (sql, params) => driver.q(sql, params);
export const tx = <T>(fn: (q: Q) => Promise<T>) => driver.tx(fn);
export const one = async <T extends Row = Row>(sql: string, params?: unknown[]): Promise<T | undefined> => (await driver.q<T>(sql, params))[0];

export const id = () => randomBytes(9).toString("base64url");
export const token = () => randomBytes(24).toString("base64url");

export async function event(name: string, src = "", data: Row = {}) {
  await q("INSERT INTO events (id, name, src, data) VALUES ($1, $2, $3, $4)", [id(), name, src, JSON.stringify(data)]);
}
export async function logError(place: string, err: unknown) {
  const e = err instanceof Error ? err : new Error(String(err));
  console.error(`[${place}]`, e.message);
  await q("INSERT INTO errors (id, place, message, stack) VALUES ($1, $2, $3, $4)", [id(), place, e.message.slice(0, 1000), (e.stack ?? "").slice(0, 4000)]).catch(() => {});
}

/** Counts a hit; false once the limit for the window is used up. */
export async function allow(key: string, limit: number, windowSec: number): Promise<boolean> {
  const r = await one<{ count: number }>(
    `INSERT INTO rate_limits (key, count, resets_at) VALUES ($1, 1, now() + make_interval(secs => $2))
     ON CONFLICT (key) DO UPDATE SET count = CASE WHEN rate_limits.resets_at < now() THEN 1 ELSE rate_limits.count + 1 END,
       resets_at = CASE WHEN rate_limits.resets_at < now() THEN excluded.resets_at ELSE rate_limits.resets_at END RETURNING count`, [key, windowSec]);
  return r!.count <= limit;
}

export interface Settings { businessName: string; ownerId: string; contactEmail: string; contactPhone: string; bank: string; bit: string; taxNote: string }
const EMPTY: Settings = { businessName: "", ownerId: "", contactEmail: "", contactPhone: "", bank: "", bit: "", taxNote: "" };
export async function getSettings(): Promise<Settings> {
  return { ...EMPTY, ...((await one("SELECT value FROM settings WHERE key = 'business'"))?.value ?? {}) };
}
export async function saveSettings(s: Settings) {
  await q("INSERT INTO settings (key, value) VALUES ('business', $1) ON CONFLICT (key) DO UPDATE SET value = excluded.value", [JSON.stringify(s)]);
}
/** Selling stays closed until the seller is identified and there is a way to pay. */
export const canSell = (s: Settings) => Boolean(s.businessName && s.ownerId && s.contactEmail && (s.bank || s.bit));
/** Small remembered values, such as the last time a job ran. */
export const getState = async (key: string): Promise<any> => (await one("SELECT value FROM settings WHERE key = $1", [`state:${key}`]))?.value;
export const setState = (key: string, v: unknown) => q("INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = excluded.value", [`state:${key}`, JSON.stringify(v)]);
