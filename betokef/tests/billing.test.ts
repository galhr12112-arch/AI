import assert from 'node:assert/strict';
import { test } from 'node:test';
import { app, billing, cc, db, finish, queue, sent, signup, util } from './helpers.ts';
const { one, many, run } = db;
const org = (id: string) => one('select * from orgs where id=$1', [id]) as Promise<any>;
const open = (id: string) => one(`select * from charges where org_id=$1 and status='open' order by no desc limit 1`, [id]) as Promise<any>;
const paidResult = (c: any, over: any = {}) => ({ ResponseCode: 0, TerminalNumber: 1000, ReturnValue: c.id, TranzactionInfo: { ResponseCode: 0, TranzactionId: Math.floor(Math.random() * 1e9), Amount: c.total / 100, CoinId: 1, Last4CardDigits: 42, ...over.tx }, TokenInfo: { Token: 'tok-1', CardMonth: 5, CardYear: 2031 }, ...over.top });
const lastPage = () => [...cc.results.keys()].at(-1)!;
async function choose(plan = 'starter', cycle = 'monthly') { const a = await signup(); assert.equal((await a.c.post('/app/billing/plan', { plan, cycle })).location, '/app/billing'); return { ...a, charge: await open(a.orgId) }; }

test('choosing a plan opens a payment request and activates nothing', async () => { const a = await choose(); assert.equal(a.charge.total, Math.round(39000 * 1.18)); assert.equal((await org(a.orgId)).status, 'trialing'); assert.match((await a.c.get('/app/billing')).text, new RegExp(a.charge.reference)); });
test('card: only a verified result activates', async () => {
  const a = await choose(), r = await a.c.post('/app/billing/pay', { method: 'card' }); assert.match(r.location, /^https:\/\/secure\.example/); const lp = lastPage();
  assert.match((await a.c.get(`/app/billing/return?c=${a.charge.id}`)).location, /pending/, 'the redirect proves nothing'); assert.equal((await org(a.orgId)).status, 'trialing');
  for (const bad of [paidResult(a.charge, { tx: { Amount: 1 } }), paidResult(a.charge, { top: { ReturnValue: 'other' } }), paidResult(a.charge, { top: { TerminalNumber: 7 } }), paidResult(a.charge, { tx: { ResponseCode: 5 } })]) { cc.results.set(lp, bad); assert.equal(await billing.verifyCardcom(a.charge.id), false); }
  cc.results.set(lp, paidResult(a.charge)); assert.equal((await app.request('http://localhost:8080/hooks/cardcom', { method: 'POST', body: JSON.stringify({ LowProfileId: lp, ResponseCode: 0 }) })).status, 200); await queue.drain();
  const o = await org(a.orgId); assert.equal(o.status, 'active'); assert.equal(o.card_last4, '0042'); assert.ok(!o.card_token.includes('tok-1'), 'token is encrypted'); assert.equal(o.period_end, util.addDays(util.addMonths(util.today(), 1), -1)); assert.match((await a.c.get(`/app/billing/return?c=${a.charge.id}`)).location, /paid/); assert.equal((await many('select 1 from payments where org_id=$1', [a.orgId])).length, 1); assert.match(sent.at(-1).subject, /התשלום התקבל/); assert.ok(!(await a.c.get('/app/billing')).text.includes('tok-1'));
});
test('a forged webhook does nothing', async () => { const before = cc.calls.length; await app.request('http://localhost:8080/hooks/cardcom?LowProfileId=fake', { method: 'POST', body: 'x' }); await queue.drain(); assert.equal(cc.calls.length, before); });
test('Bit pays once and saves no card', async () => { const a = await choose(), r = await a.c.post('/app/billing/pay', { method: 'bit' }); assert.match(r.location, /^https:\/\/bit\.example/); cc.results.set(lastPage(), { ...paidResult(a.charge), TokenInfo: null }); await billing.verifyCardcom(a.charge.id); const o = await org(a.orgId); assert.equal(o.status, 'active'); assert.equal(o.card_token, null); });
test('paying an old page after switching plan still counts, and a second payment is flagged', async () => {
  const a = await choose(); await a.c.post('/app/billing/pay', { method: 'card' }); const old = lastPage(); await a.c.post('/app/billing/plan', { plan: 'business', cycle: 'monthly' }); const second = await open(a.orgId); await a.c.post('/app/billing/pay', { method: 'card' }); const newer = lastPage();
  cc.results.set(old, paidResult(a.charge)); await billing.verifyCardcom(a.charge.id); assert.equal((await org(a.orgId)).plan, 'starter'); assert.equal((await one('select status from charges where id=$1', [second.id]))!.status, 'void');
  cc.results.set(newer, paidResult(second)); await billing.verifyCardcom(second.id); await queue.drain(); assert.ok(await one(`select 1 from payments where org_id=$1 and matched_by like 'duplicate%'`, [a.orgId])); assert.ok(sent.some((m) => /תשלום כפול/.test(m.subject)));
});
async function active() { const a = await choose(); await billing.settle(a.charge.id, { source: 'bank', externalId: util.randomToken(), amount: a.charge.total, matchedBy: 'reference', evidence: {} }); return a; }
const endIn = (id: string, d: number) => run('update orgs set period_end=$2 where id=$1', [id, util.addDays(util.today(), d)]);
test('renewal by card: exactly one charge even after a crash', async () => {
  const a = await active(), { encryptStr } = util; await run(`update orgs set pay_method='card',card_token=$2,card_exp='0531',card_last4='0042' where id=$1`, [a.orgId, encryptStr('tok-9')]); await endIn(a.orgId, -1); await run('update charges set period_start=$2,period_end=$3 where id=$1', [a.charge.id, util.addDays(util.today(), -31), util.addDays(util.today(), -1)]);
  let hits = 0; cc.charge = (b) => { hits++; assert.equal(b.Token, 'tok-9'); return { ResponseCode: 0, TranzactionId: 5000 + hits, Amount: b.Amount }; };
  await billing.billingRun(); const o = await org(a.orgId); assert.equal(o.status, 'active'); assert.ok(o.period_end > util.today()); await billing.billingRun(); assert.equal(hits, 1);
  await endIn(a.orgId, -1); await run(`update charges set period_start=period_start-60,period_end=period_end-60 where org_id=$1`, [a.orgId]); await run(`update orgs set pay_method='none' where id=$1`, [a.orgId]); await billing.billingRun(); await run(`update orgs set pay_method='card' where id=$1`, [a.orgId]); const c = await open(a.orgId); await run(`update charges set attempt_key='crash-key' where id=$1`, [c.id]); cc.seen.set('crash-key', { ResponseCode: 0, TranzactionId: 7777, Amount: c.total / 100 }); await billing.billingRun(); assert.equal(hits, 1, 'the interrupted attempt is resumed, not repeated'); assert.equal((await org(a.orgId)).status, 'active');
});
test('declined card: retries, reminders, suspension, then payment restores', async () => {
  const a = await active(); await run(`update orgs set pay_method='card',card_token=$2,card_exp='0531',card_last4='0042' where id=$1`, [a.orgId, util.encryptStr('t')]); await run('update charges set period_start=period_start-31,period_end=period_end-31 where id=$1', [a.charge.id]); await endIn(a.orgId, -1); let hits = 0; cc.charge = () => { hits++; return { ResponseCode: 33, Description: 'declined' }; };
  await billing.billingRun(); await billing.billingRun(); assert.equal(hits, 1, 'not hammered on the same day'); await queue.drain(); assert.ok(sent.some((m) => m.to === a.email && /לא הצליח/.test(m.subject)));
  const c = await open(a.orgId); await run('update charges set due=$2,attempts=4 where id=$1', [c.id, util.addDays(util.today(), -5)]); await billing.billingRun(); assert.equal((await org(a.orgId)).status, 'past_due');
  await run('update charges set due=$2 where id=$1', [c.id, util.addDays(util.today(), -20)]); await billing.billingRun(); assert.equal((await org(a.orgId)).status, 'suspended');
  assert.deepEqual(await billing.ingestBank([{ date: util.today(), amount: c.total, description: `העברה ${c.reference}` }]), { matched: 1, suggested: 0, unmatched: 0, known: 0 }); assert.equal((await org(a.orgId)).status, 'active');
});
test('bank transfers: exact match settles, anything else waits for approval', async () => {
  const a = await choose('business'), t = util.today(), adm = await signup(true, 'admin@example.test'), L = { date: t, amount: a.charge.total, description: 'העברה מחברה כלשהי' };
  assert.equal((await billing.ingestBank([{ ...L, amount: a.charge.total - 100, description: a.charge.reference }])).suggested, 1); assert.equal((await org(a.orgId)).status, 'trialing', 'a partial amount never activates');
  assert.equal((await billing.ingestBank([L])).suggested, 1); assert.equal((await billing.ingestBank([L])).known, 1, 'the same statement can be imported twice');
  const partial = (await one('select id from bank_lines where amount=$1', [a.charge.total - 100]))!.id, full = (await one(`select id from bank_lines where description=$1`, [L.description]))!.id;
  assert.match((await adm.c.post('/admin/money/confirm', { id: partial })).location, /badline/); assert.match((await adm.c.post('/admin/money/confirm', { id: full })).location, /saved/); assert.equal((await org(a.orgId)).status, 'active');
  const b = await choose(), f = new FormData(); f.set('file', new File([`תאריך,פרטים,חובה,זכות\n${t.split('-').reverse().join('/')},זיכוי ${b.charge.reference},,${b.charge.total / 100}\n`], 'x.csv')); assert.match((await adm.c.post('/admin/money/import', f)).location, /r=1-0-0-0/); assert.equal((await org(b.orgId)).status, 'active'); assert.equal((await adm.c.get('/admin/money')).status, 200);
});
test('bank API needs its token', async () => { const post = (h: any, b: any) => app.request('http://localhost:8080/hooks/bank', { method: 'POST', headers: h, body: JSON.stringify(b) }); assert.equal((await post({}, {})).status, 401); const a = await choose(), r = await post({ authorization: 'Bearer ingest-token-ingest-token' }, { lines: [{ date: util.today(), amount: a.charge.total, description: a.charge.reference, externalId: 'z1' }] }); assert.equal(((await r.json()) as any).matched, 1); });
test('trial end, cancellation and MRR', async () => {
  const t = await signup(); await run('update orgs set trial_ends=$2 where id=$1', [t.orgId, util.addDays(util.today(), -1)]); await billing.billingRun(); assert.equal((await org(t.orgId)).status, 'suspended'); assert.equal(await open(t.orgId), undefined, 'no charge without a choice');
  const a = await active(); await a.c.post('/app/billing/cancel'); assert.equal((await org(a.orgId)).status, 'active'); await endIn(a.orgId, -1); await billing.billingRun(); assert.equal((await org(a.orgId)).status, 'canceled'); assert.equal(await open(a.orgId), undefined);
  assert.equal((await a.c.post('/app/settings/delete', { password: 'correct horse battery' })).location, '/?deleted=1'); assert.ok(await one('select 1 from payments where org_id=$1', [a.orgId]), 'accounting records stay'); assert.equal((await org(a.orgId)).billing_email, 'deleted');
});
test('a payment can never exceed its evidence', async () => { const a = await choose(), b = await choose(); await assert.rejects(billing.settle(a.charge.id, { source: 'bank', externalId: 'e1', amount: 1, matchedBy: 'x', evidence: {} })); await billing.settle(a.charge.id, { source: 'bank', externalId: 'e1', amount: a.charge.total, matchedBy: 'x', evidence: {} }); await assert.rejects(billing.settle(b.charge.id, { source: 'bank', externalId: 'e1', amount: b.charge.total, matchedBy: 'x', evidence: {} }), /already used/); assert.equal(await billing.settle(a.charge.id, { source: 'bank', externalId: 'e1', amount: a.charge.total, matchedBy: 'x', evidence: {} }), false); });
test.after(finish);
