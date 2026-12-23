import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { Client, app, db, mail, queue } from './helpers.ts';
// Loaded after the helpers have set the environment.
const { config } = await import('../src/config.ts');
const { ensureAdmin } = await import('../src/web/auth.ts');

// First: queued work from another test would keep the worker in its active window.
test('an idle worker leaves the database alone, wakes for new work and for delayed work', async () => {
  config.workerIdleMs = 600_000; const ran: number[] = []; queue.register('probe', async () => { ran.push(Date.now()); });
  queue.startWorker(async () => {}); await new Promise((r) => setTimeout(r, 500));
  let n = 0; const q = db.pool.query; db.pool.query = ((...a: any[]) => { n++; return (q as any).apply(db.pool, a); }) as any;
  await new Promise((r) => setTimeout(r, 4000)); assert.equal(n, 0, 'queries while idle'); db.pool.query = q;
  // The row becomes visible only after the transaction ends, later than the first look.
  let t = Date.now(); await db.tx(async (x) => { await queue.enqueue('probe', {}, {}, x); await new Promise((r) => setTimeout(r, 1500)); });
  while (!ran.length && Date.now() - t < 8000) await new Promise((r) => setTimeout(r, 50)); assert.equal(ran.length, 1);
  t = Date.now(); await queue.enqueue('probe', {}, { delaySec: 17 });
  while (ran.length < 2 && Date.now() - t < 24_000) await new Promise((r) => setTimeout(r, 100)); assert.equal(ran.length, 2);
  await queue.stopWorker();
});

test('Brevo delivery: request shape, and a rejection is recorded as failed', async () => {
  const got: any[] = []; let status = 201;
  const s = http.createServer((q, r) => { let b = ''; q.on('data', (d) => (b += d)); q.on('end', () => { got.push({ url: q.url, key: q.headers['api-key'], body: JSON.parse(b) }); r.statusCode = status; r.end('{"messageId":"x"}'); }); });
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
  Object.assign(config.mail, { brevoKey: 'k', brevoUrl: `http://127.0.0.1:${(s.address() as AddressInfo).port}`, from: 'בתוקף <from@example.test>' }); mail.setTransport(null);
  const m = { kind: 't', to: 'to@example.test', subject: 'נושא', heading: 'h', lines: ['l'], replyTo: 'r@example.test' };
  await mail.queueMail(m); const a = (await db.one('select id from emails order by id desc'))!.id; await mail.deliver(a);
  assert.equal(got[0].url, '/v3/smtp/email'); assert.equal(got[0].key, 'k');
  assert.deepEqual(got[0].body.sender, { name: 'בתוקף', email: 'from@example.test' }); assert.deepEqual(got[0].body.to, [{ email: 'to@example.test' }]); assert.deepEqual(got[0].body.replyTo, { email: 'r@example.test' });
  assert.equal((await db.one('select status from emails where id=$1', [a]))!.status, 'sent');
  status = 401; await mail.queueMail(m); const b = (await db.one('select id from emails order by id desc'))!.id;
  await assert.rejects(mail.deliver(b), /Brevo HTTP 401/); assert.equal((await db.one('select status from emails where id=$1', [b]))!.status, 'failed');
  s.close(); await db.run('delete from jobs');
});

test('the operator account is created once, works for /admin, and is never overwritten', async () => {
  config.adminPassword = 'operator-pass-1'; await ensureAdmin();
  const c = new Client(), r = await c.post('/login', { email: config.adminEmail, password: 'operator-pass-1' });
  assert.equal(r.status, 302); assert.equal((await c.get('/admin')).status, 200);
  config.adminPassword = 'another-pass-22'; await ensureAdmin();
  assert.notEqual((await new Client().post('/login', { email: config.adminEmail, password: 'another-pass-22' })).status, 302);
  assert.equal(Number((await db.one('select count(*) n from users where email=$1', [config.adminEmail]))!.n), 1);
});

test('livez does not touch the database', async () => {
  const q = db.pool.query; let n = 0; db.pool.query = ((...a: any[]) => { n++; return (q as any).apply(db.pool, a); }) as any;
  const r = await app.request('http://localhost:8080/livez'); db.pool.query = q; assert.equal(r.status, 200); assert.equal(n, 0);
});
