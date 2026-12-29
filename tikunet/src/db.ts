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

// Backed-up tables in dependency order. Screenshots, sessions and the mail queue are left out on purpose.
export const TABLES = ["users", "projects", "scans", "quotes", "orders", "credit_ledger", "tickets", "ticket_messages", "leads", "approvals", "costs", "events", "errors", "ai_log", "reports", "feedback", "settings"] as const;

const MIGRATIONS: string[] = [`
CREATE TABLE users (id text PRIMARY KEY, email text UNIQUE NOT NULL, name text NOT NULL, pass_hash text NOT NULL, is_admin boolean NOT NULL DEFAULT false, marketing_ok boolean NOT NULL DEFAULT false, brand jsonb NOT NULL DEFAULT '{}', created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE sessions (token_hash text PRIMARY KEY, user_id text NOT NULL REFERENCES users ON DELETE CASCADE, expires_at timestamptz NOT NULL);
CREATE TABLE resets (token_hash text PRIMARY KEY, user_id text NOT NULL REFERENCES users ON DELETE CASCADE, expires_at timestamptz NOT NULL);
CREATE TABLE projects (id text PRIMARY KEY, user_id text NOT NULL REFERENCES users ON DELETE CASCADE, name text NOT NULL, url text NOT NULL, share_token text UNIQUE NOT NULL, statement jsonb, rescans_left int NOT NULL, expires_at timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE scans (id text PRIMARY KEY, token text UNIQUE NOT NULL, project_id text REFERENCES projects ON DELETE CASCADE, user_id text REFERENCES users ON DELETE SET NULL, url text NOT NULL, max_pages int NOT NULL DEFAULT 1, status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','running','done','failed')), progress text, attempts int NOT NULL DEFAULT 0, result jsonb, score int, error text, created_at timestamptz NOT NULL DEFAULT now(), started_at timestamptz, finished_at timestamptz);
CREATE INDEX scans_queue ON scans (status, created_at);
CREATE INDEX scans_project ON scans (project_id, created_at);
CREATE TABLE shots (scan_id text PRIMARY KEY REFERENCES scans ON DELETE CASCADE, jpeg_b64 text NOT NULL);
CREATE TABLE quotes (id text PRIMARY KEY, project_id text UNIQUE NOT NULL REFERENCES projects ON DELETE CASCADE, token text UNIQUE NOT NULL, intro text NOT NULL DEFAULT '', items jsonb NOT NULL, vat_percent numeric NOT NULL DEFAULT 0, valid_until date NOT NULL, status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','sent','approved')), approved_name text, approved_at timestamptz, approved_snapshot jsonb, updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE orders (id text PRIMARY KEY, ref text UNIQUE NOT NULL, user_id text NOT NULL REFERENCES users ON DELETE RESTRICT, sku text NOT NULL, credits int NOT NULL CHECK (credits > 0), agorot int NOT NULL CHECK (agorot > 0), status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','claimed','paid','cancelled','refunded')), claim jsonb, paid_via text, external_id text UNIQUE, confirmed_by text, evidence text, receipt_no text, refunded_agorot int NOT NULL DEFAULT 0, reminded boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now(), paid_at timestamptz);
CREATE TABLE credit_ledger (id text PRIMARY KEY, user_id text NOT NULL REFERENCES users ON DELETE CASCADE, delta int NOT NULL, reason text NOT NULL, order_id text REFERENCES orders, project_id text, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE (order_id, reason));
CREATE TABLE tickets (id text PRIMARY KEY, token text UNIQUE NOT NULL, user_id text REFERENCES users ON DELETE SET NULL, email text NOT NULL, subject text NOT NULL, status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','answered','closed')), auto_done boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE ticket_messages (id text PRIMARY KEY, ticket_id text NOT NULL REFERENCES tickets ON DELETE CASCADE, author text NOT NULL CHECK (author IN ('customer','auto','admin')), body text NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE leads (id text PRIMARY KEY, name text NOT NULL, website text NOT NULL DEFAULT '', channel text NOT NULL DEFAULT '', contact text NOT NULL DEFAULT '', source_url text NOT NULL DEFAULT '', notes text NOT NULL DEFAULT '', status text NOT NULL DEFAULT 'new' CHECK (status IN ('new','drafted','contacted','interested','customer','declined')), scan_id text REFERENCES scans ON DELETE SET NULL, user_id text REFERENCES users ON DELETE SET NULL, last_touch timestamptz, created_at timestamptz NOT NULL DEFAULT now());
CREATE UNIQUE INDEX leads_contact ON leads (contact) WHERE contact <> '';
CREATE TABLE approvals (id text PRIMARY KEY, type text NOT NULL, title text NOT NULL, body text NOT NULL, lead_id text REFERENCES leads ON DELETE CASCADE, status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','done')), created_at timestamptz NOT NULL DEFAULT now(), decided_at timestamptz);
CREATE TABLE costs (id text PRIMARY KEY, day date NOT NULL, label text NOT NULL, agorot int NOT NULL CHECK (agorot >= 0));
CREATE TABLE events (id text PRIMARY KEY, name text NOT NULL, data jsonb NOT NULL DEFAULT '{}', created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX events_name ON events (name, created_at);
CREATE TABLE errors (id text PRIMARY KEY, place text NOT NULL, message text NOT NULL, stack text, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE ai_log (id text PRIMARY KEY, task text NOT NULL, provider text NOT NULL, ok boolean NOT NULL, detail text, tokens_in int NOT NULL DEFAULT 0, tokens_out int NOT NULL DEFAULT 0, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE reports (day date PRIMARY KEY, body text NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE feedback (id text PRIMARY KEY, user_id text REFERENCES users ON DELETE SET NULL, project_id text, rating int NOT NULL CHECK (rating BETWEEN 1 AND 5), body text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now());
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

export async function event(name: string, data: Row = {}) {
  await q("INSERT INTO events (id, name, data) VALUES ($1, $2, $3)", [id(), name, JSON.stringify(data)]);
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

export interface Settings { businessName: string; ownerId: string; contactEmail: string; contactPhone: string; bank: string; bit: string; paymentLink: string; taxNote: string }
const EMPTY: Settings = { businessName: "", ownerId: "", contactEmail: "", contactPhone: "", bank: "", bit: "", paymentLink: "", taxNote: "" };
export async function getSettings(): Promise<Settings> {
  return { ...EMPTY, ...((await one("SELECT value FROM settings WHERE key = 'business'"))?.value ?? {}) };
}
export async function saveSettings(s: Settings) {
  await q("INSERT INTO settings (key, value) VALUES ('business', $1) ON CONFLICT (key) DO UPDATE SET value = excluded.value", [JSON.stringify(s)]);
}
/** Selling stays closed until the seller is identified and there is a way to pay. */
export const canSell = (s: Settings) => Boolean(s.businessName && s.ownerId && s.contactEmail && (s.bank || s.bit || s.paymentLink));
