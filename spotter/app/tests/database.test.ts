import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';

const A = '00000000-0000-4000-8000-00000000000a', B = '00000000-0000-4000-8000-00000000000b';
let db: PGlite;
/** Runs SQL the way PostgREST does: as the request's role, with the JWT subject set. */
const as = async <T = any>(role: string, sub: string | null, sql: string, params: unknown[] = []) =>
  db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.sub', $1, true)`, [sub ?? '']);
    await tx.exec(`set local role ${role}`);
    return (await tx.query<T>(sql, params)).rows;
  });
const push = (sub: string | null, docs: unknown[]) => as('authenticated', sub, 'select * from sync_push($1::jsonb)', [JSON.stringify(docs)]);
const doc = (id: string, updated_at: number, data: object = {}, o: object = {}) => ({ collection: 'workout', id, updated_at, data, ...o });

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.sub', true), '')::uuid $$;
    grant usage on schema auth, public to anon, authenticated, service_role;
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
    alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
    insert into auth.users values ('${A}'), ('${B}');`);
  await db.exec(readFileSync(new URL('../../supabase/migrations/20261227000000_init.sql', import.meta.url), 'utf8'));
});

describe('row level security', () => {
  it('isolates users from each other', async () => {
    await push(A, [doc('w1', 1000, { secret: true })]);
    expect((await as('authenticated', A, 'select * from user_documents')).length).toBe(1);
    expect((await as('authenticated', B, 'select * from user_documents')).length).toBe(0);
    await expect(as('anon', null, 'select * from user_documents')).rejects.toThrow(/permission denied/);
  });
  it('gives clients no direct write path', async () => {
    for (const sql of [`insert into user_documents values ('${B}','workout','x','{}',false,1,1)`, `update user_documents set data='{}'`, 'delete from user_documents',
      `insert into entitlements(user_id,is_pro) values ('${B}',true)`, 'update entitlements set is_pro=true', `insert into coach_usage values ('${B}', now(), 0)`, 'update coach_usage set messages=0',
      `select consume_coach_message('${B}', 5)`, 'select * from waitlist', 'select * from analytics_events'])
      await expect(as('authenticated', B, sql), sql).rejects.toThrow(/permission denied/);
  });
  it('requires a signed-in user to push', async () => {
    await expect(push(null, [doc('x', 1)])).rejects.toThrow(/not authenticated/);
    await expect(as('anon', null, `select * from sync_push('[]')`)).rejects.toThrow(/permission denied/);
  });
  it('ignores a forged user id in the payload', async () => {
    await push(B, [doc('forged', 5, {}, { user_id: A })]);
    expect((await as('authenticated', A, `select 1 from user_documents where id='forged'`)).length).toBe(0);
  });
});
describe('sync', () => {
  it('keeps the newest edit and reports rejections', async () => {
    await push(A, [doc('c', 2000, { v: 2 })]);
    expect((await push(A, [doc('c', 1500, { v: 1 })]))[0]).toMatchObject({ accepted: false });
    expect((await as('authenticated', A, `select data from user_documents where id='c'`))[0].data).toEqual({ v: 2 });
  });
  it('moves edited rows forward so other devices pull them', async () => {
    const seq = async () => Number((await as('authenticated', A, `select seq from user_documents where id='c'`))[0].seq);
    const before = await seq(); await push(A, [doc('c', 3000, { v: 3 })]); expect(await seq()).toBeGreaterThan(before);
  });
  it('clamps clocks set in the future', async () => { const r = await push(A, [doc('future', 9e15)]); expect(Number(r[0].updated_at)).toBeLessThan(Date.now() + 600000); });
  it('wipes content on delete', async () => { await push(A, [doc('d', 1, { x: 1 })]); await push(A, [doc('d', 2, { x: 1 }, { deleted: true })]); expect((await as('authenticated', A, `select data, deleted from user_documents where id='d'`))[0]).toEqual({ data: {}, deleted: true }); });
  it('rejects unknown collections and oversized batches', async () => {
    await expect(push(A, [{ ...doc('x', 1), collection: 'admin' }])).rejects.toThrow(/check constraint/);
    await expect(push(A, Array.from({ length: 201 }, (_, i) => doc(`b${i}`, 1)))).rejects.toThrow(/200/);
  });
});
describe('limits and public forms', () => {
  it('stops at the daily coach limit', async () => {
    const r: boolean[] = []; for (let i = 0; i < 4; i++) r.push((await as('service_role', null, `select consume_coach_message('${A}', 3) ok`))[0].ok);
    expect(r).toEqual([true, true, true, false]);
  });
  it('accepts allow-listed analytics only', async () => {
    await as('anon', null, `insert into analytics_events(install_id,name,app_version) values ('${A}','workout_started','1.0.0')`);
    await expect(as('anon', null, `insert into analytics_events(install_id,name,app_version) values ('${A}','my email is x','1')`)).rejects.toThrow(/check constraint/);
  });
  it('validates waitlist emails', async () => { await as('anon', null, `insert into waitlist(email) values ('a@b.co')`); await expect(as('anon', null, `insert into waitlist(email) values ('nope')`)).rejects.toThrow(/check constraint/); });
  it('deleting the account deletes everything', async () => { await db.query('delete from auth.users where id=$1', [A]); for (const t of ['user_documents', 'coach_usage', 'entitlements']) expect((await db.query(`select 1 from ${t} where user_id=$1`, [A])).rows.length).toBe(0); });
});
