import pg from 'pg';
import { config } from './config.ts';

pg.types.setTypeParser(1082, (v) => v);          // date -> 'YYYY-MM-DD'
pg.types.setTypeParser(20, (v) => Number(v));    // bigint -> number

export const pool = new pg.Pool({ connectionString: config.databaseUrl, max: 10, ssl: config.databaseSsl ? true : undefined });
pool.on('error', (e) => console.error('pg pool', e.message));

type Row = Record<string, any>;
export type Q = { query: (text: string, params?: any[]) => Promise<pg.QueryResult<any>> };
export const many = async <T = Row>(text: string, params: any[] = [], q: Q = pool): Promise<T[]> => (await q.query(text, params)).rows as T[];
export const one = async <T = Row>(text: string, params: any[] = [], q: Q = pool): Promise<T | undefined> => (await q.query(text, params)).rows[0] as T | undefined;
export const run = async (text: string, params: any[] = [], q: Q = pool) => (await q.query(text, params)).rowCount ?? 0;
export async function tx<T>(fn: (q: Q) => Promise<T>): Promise<T> {
  const c = await pool.connect();
  try { await c.query('begin'); const r = await fn(c); await c.query('commit'); return r; }
  catch (e) { await c.query('rollback'); throw e; }
  finally { c.release(); }
}

const migrations: string[] = [
  `
create table orgs(
  id uuid primary key default gen_random_uuid(), name text not null, tax_id text, phone text, billing_email text not null,
  holder_names text[] not null default '{}',
  plan text not null default 'business', cycle text not null default 'monthly' check(cycle in('monthly','annual')),
  status text not null default 'trialing' check(status in('trialing','active','past_due','suspended','canceled')),
  trial_ends date not null, period_end date, cancel_at_end boolean not null default false,
  pay_method text not null default 'none' check(pay_method in('none','bank','card')),
  card_token text, card_exp text, card_last4 text,
  auto_requests boolean not null default true, digest boolean not null default true,
  source text, created_at timestamptz not null default now());
create table users(
  id uuid primary key default gen_random_uuid(), org_id uuid not null references orgs on delete cascade,
  email text not null unique, name text not null, pw_hash text not null, role text not null default 'owner' check(role in('owner','member')),
  verified_at timestamptz, marketing_consent_at timestamptz, last_login timestamptz, created_at timestamptz not null default now());
create table sessions(id_hash text primary key, user_id uuid not null references users on delete cascade, expires_at timestamptz not null);
create table tokens(hash text primary key, user_id uuid references users on delete cascade, org_id uuid references orgs on delete cascade, email text, kind text not null, expires_at timestamptz not null, used_at timestamptz);
create table profiles(
  id uuid primary key default gen_random_uuid(), org_id uuid not null references orgs on delete cascade,
  name text not null, spec jsonb not null, is_default boolean not null default false, created_at timestamptz not null default now());
create table suppliers(
  id uuid primary key default gen_random_uuid(), org_id uuid not null references orgs on delete cascade,
  name text not null, tax_id text, contact_name text, email text, phone text, agent_email text,
  profile_id uuid references profiles on delete set null, engagement_end date, notes text,
  status text not null default 'missing', issues jsonb not null default '[]', next_expiry date,
  link_version int not null default 1, requested_at timestamptz, stopped_at timestamptz, archived_at timestamptz, created_at timestamptz not null default now());
create index on suppliers(org_id) where archived_at is null;
create table documents(
  id uuid primary key default gen_random_uuid(), org_id uuid not null references orgs on delete cascade, supplier_id uuid not null references suppliers on delete cascade,
  kind text not null check(kind in('insurance','tax','other')), label text, filename text not null, mime text not null, size int not null, sha256 text not null, content bytea not null,
  uploaded_by text not null, status text not null default 'queued' check(status in('queued','processing','needs_review','checked','rejected')),
  review_reason text, extraction jsonb, extraction_source text, verdict text, findings jsonb not null default '[]',
  valid_from date, valid_until date, reviewed_by uuid, checked_at timestamptz, created_at timestamptz not null default now());
create index on documents(supplier_id, kind);
create unique index on documents(supplier_id, sha256) where status<>'rejected';
create table jobs(
  id bigserial primary key, kind text not null, payload jsonb not null default '{}', dedupe text unique, run_at timestamptz not null default now(),
  attempts int not null default 0, max_attempts int not null default 6, locked_at timestamptz, done_at timestamptz, failed_at timestamptz, last_error text, created_at timestamptz not null default now());
create index on jobs(run_at) where done_at is null and failed_at is null;
create table emails(
  id bigserial primary key, org_id uuid references orgs on delete cascade, supplier_id uuid references suppliers on delete cascade,
  to_addr text not null, subject text not null, html text not null, text text not null, kind text not null, reply_to text, from_name text,
  status text not null default 'queued' check(status in('queued','sent','failed','not_sent')), error text, dedupe text unique,
  created_at timestamptz not null default now(), sent_at timestamptz);
create index on emails(org_id, created_at);
create sequence charge_no start 1001;
create table charges(
  id uuid primary key default gen_random_uuid(), no int not null unique default nextval('charge_no'), org_id uuid not null references orgs on delete restrict,
  plan text not null, cycle text not null, period_start date not null, period_end date not null,
  net int not null, vat int not null, total int not null, status text not null default 'open' check(status in('open','paid','void')),
  due date not null, reference text not null unique, attempts int not null default 0, attempt_key text, last_error text,
  paid_at timestamptz, paid_via text, document_url text, created_at timestamptz not null default now());
create unique index on charges(org_id, period_start) where status<>'void';
create table payments(
  id uuid primary key default gen_random_uuid(), org_id uuid references orgs, charge_id uuid references charges, source text not null, external_id text not null,
  amount int not null, evidence jsonb not null, matched_by text not null, created_at timestamptz not null default now(), unique(source, external_id));
create table checkouts(provider_id text primary key, charge_id uuid not null references charges on delete cascade, op text not null, settled boolean not null default false, created_at timestamptz not null default now());
create table bank_lines(
  id text primary key, date date not null, amount int not null, description text not null, charge_id uuid references charges, suggestion uuid references charges,
  status text not null check(status in('matched','suggested','unmatched','ignored')), created_at timestamptz not null default now());
create table conversations(
  id uuid primary key default gen_random_uuid(), org_id uuid references orgs on delete cascade, user_id uuid references users on delete set null,
  key_hash text not null, created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create table messages(id bigserial primary key, conversation_id uuid not null references conversations on delete cascade, role text not null check(role in('user','assistant')), content text not null, meta jsonb, created_at timestamptz not null default now());
create table tickets(
  id bigserial primary key, org_id uuid references orgs on delete cascade, conversation_id uuid references conversations on delete set null, email text not null, subject text not null, body text not null,
  category text not null default 'other', status text not null default 'open' check(status in('open','closed')), reply text, created_at timestamptz not null default now(), closed_at timestamptz);
create table errors(
  fingerprint text primary key, kind text not null, message text not null, stack text, route text, count int not null default 1, first_seen timestamptz not null default now(), last_seen timestamptz not null default now(),
  status text not null default 'open' check(status in('open','resolved','ignored')), diagnosis jsonb, issue_url text);
create table events(id bigserial primary key, name text not null, path text, org_id uuid, visitor text, ref text, props jsonb, at timestamptz not null default now());
create index on events(at); create index on events(name, at);
create table reports(day date primary key, data jsonb not null, narrative text, created_at timestamptz not null default now());
create table audit(id bigserial primary key, org_id uuid references orgs on delete cascade, user_id uuid, actor text not null, action text not null, target text, meta jsonb, at timestamptz not null default now());
create index on audit(org_id, at);
create table leads(id bigserial primary key, email text not null, name text, company text, source text not null, message text, consent_at timestamptz, created_at timestamptz not null default now());
create table ai_usage(id bigserial primary key, purpose text not null, org_id uuid, model text not null, input int not null, output int not null, cost_usd double precision not null, at timestamptz not null default now());
create index on ai_usage(at);
create table kb_gaps(id bigserial primary key, question text not null, answered boolean not null default false, at timestamptz not null default now());
`,
];

export async function migrate() {
  const c = await pool.connect();
  try {
    await c.query('select pg_advisory_lock(727001)');
    await c.query('create table if not exists schema_version(v int primary key, at timestamptz not null default now())');
    const v = Number((await c.query('select coalesce(max(v),0) v from schema_version')).rows[0].v);
    for (let i = v; i < migrations.length; i++) {
      await c.query('begin');
      try { await c.query(migrations[i]!); await c.query('insert into schema_version(v) values($1)', [i + 1]); await c.query('commit'); }
      catch (e) { await c.query('rollback'); throw e; }
    }
  } finally { await c.query('select pg_advisory_unlock(727001)').catch(() => {}); c.release(); }
}

export const audit = (orgId: string | null, actor: string, action: string, target?: string, meta?: unknown, userId?: string | null) =>
  run('insert into audit(org_id,user_id,actor,action,target,meta) values($1,$2,$3,$4,$5,$6)', [orgId, userId ?? null, actor, action, target ?? null, meta ? JSON.stringify(meta) : null]);
