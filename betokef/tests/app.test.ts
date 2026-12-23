import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addSupplier, app, Client, db, file, finish, ops, pass, PNG, queue, sent, signup, stubAi, sup, uniquePng, util } from './helpers.ts';
const { one, many, run } = db;
const in1y = () => util.addDays(util.today(), 300);
const TP = () => ({ type: 'third_party', policyNumber: null, insurer: null, start: util.addDays(util.today(), -30), end: in1y(), limit: 20_000_000, currency: 'ILS', codes: Array.from({ length: 30 }, (_, i) => String(301 + i)), notes: null });
const cert = (over = {}) => ({ documentKind: 'insurance_certificate', issueDate: null, requesterName: null, requesterTaxId: null, insuredName: 'אלון חשמל', insuredTaxId: null, policies: [TP(), { ...TP(), type: 'employers' }], cancellationNoticeDays: 60, signed: true, validUntil: null, withholdingRate: null, booksKept: null, ...over });
const holder = async (orgId: string) => (await one('select name from orgs where id=$1', [orgId]))!.name;
const onlyInsurance = (orgId: string) => run(`update profiles set spec=jsonb_set(spec,'{requireTax}','false') where org_id=$1`, [orgId]);

test('public pages render', async () => {
  const c = new Client();
  for (const p of ['/', '/how', '/pricing', '/codes', '/codes/302', '/tools/check', '/tools/requirements', '/guides', '/security', '/partners', '/contact', '/terms', '/privacy', '/accessibility', '/en', '/signup', '/login', '/forgot', '/sitemap.xml', '/robots.txt', '/healthz', '/app.css']) { const r = await c.get(p); assert.equal(r.status, 200, p); assert.ok(!/undefined|\[object|NaN/.test(r.text), p); }
  const map = (await c.get('/sitemap.xml')).text; for (const m of map.matchAll(/<loc>http:\/\/localhost:8080([^<]*)<\/loc>/g)) assert.equal((await c.get(m[1] || '/')).status, 200, m[1]);
  const links = new Set<string>(); for (const p of ['/', '/how', '/pricing', '/guides', '/en']) for (const m of (await c.get(p)).text.matchAll(/href="(\/[^"#?]*)/g)) links.add(m[1]!);
  for (const l of links) if (!l.startsWith('/fonts')) assert.ok([200, 302].includes((await c.get(l)).status), `dead link ${l}`);
  assert.equal((await c.get('/nope')).status, 404);
});
test('signup, login, reset', async () => {
  const a = await signup(false); assert.equal((await a.c.get('/app')).status, 200);
  await queue.drain(); const m = sent.find((x) => x.to === a.email), link = m.text.match(/\/verify\/\S+/)[0];
  assert.equal((await a.c.get(link)).location, '/app?m=verified'); assert.match((await a.c.get(link)).text, /אינו בתוקף/, 'single use');
  const c = new Client(); assert.match((await c.post('/login', { email: a.email, password: 'wrong-password' })).text, /אינם נכונים/); assert.equal((await c.post('/login', { email: a.email, password: pass })).location, '/app');
  assert.equal((await c.post('/forgot', { email: a.email })).location, (await c.post('/forgot', { email: 'nobody@example.test' })).location, 'no account enumeration');
  await queue.drain(); const r = sent.findLast((x) => x.to === a.email).text.match(/\/reset\/\S+/)[0];
  assert.equal((await new Client().post(r, { password: 'a brand new secret' })).location, '/login?m=reset'); assert.equal((await c.get('/app')).location, '/login', 'reset ends other sessions');
  util.resetRateLimits(); for (let i = 0; i < 8; i++) await c.post('/login', { email: a.email, password: 'x' }); assert.match((await c.post('/login', { email: a.email, password: 'a brand new secret' })).text, /יותר מדי/); util.resetRateLimits();
});
test('cross-site posts and anonymous access are refused', async () => {
  const a = await signup(); assert.equal((await a.c.post('/app/suppliers/new', { name: 'x' }, { origin: 'https://evil.example' })).status, 403); assert.equal((await app.request('http://localhost:8080/logout', { method: 'POST' })).status, 403);
  for (const p of ['/app', '/app/billing', '/app/export.csv']) assert.equal((await new Client().get(p)).location, '/login');
  for (const p of ['/admin', '/admin/money', '/admin/system']) assert.equal((await a.c.get(p)).status, 404);
});
test('one customer can never reach another customer', async () => {
  const a = await signup(), b = await signup(), s = await addSupplier(a); await a.c.post(`/app/suppliers/${s}/upload`, file('insurance', uniquePng()));
  const d = (await one('select id from documents where supplier_id=$1', [s]))!.id, p = (await one('select id from profiles where org_id=$1 limit 1', [a.orgId]))!.id;
  for (const x of [`/app/suppliers/${s}`, `/app/suppliers/${s}/edit`, `/app/documents/${d}`, `/app/documents/${d}/file`, `/app/requirements/${p}`]) { assert.equal((await b.c.get(x)).status, 404, x); assert.equal((await a.c.get(x)).status, 200, x); }
  for (const x of [`/app/suppliers/${s}/archive`, `/app/suppliers/${s}/edit`, `/app/suppliers/${s}/request`, `/app/suppliers/${s}/relink`, `/app/documents/${d}/review`, `/app/documents/${d}/reject`, `/app/requirements/${p}`]) assert.equal((await b.c.post(x, { name: 'hijack' })).status, 404, x);
  assert.match((await b.c.post('/app/suppliers/new', { name: 'ספק', profile_id: p })).text, /לא נמצאה/); assert.ok(!(await b.c.get('/app/export.csv')).text.includes('אלון'));
});
test('a matching scan is checked automatically and the supplier is told', async () => {
  const a = await signup(), s = await addSupplier(a); await onlyInsurance(a.orgId); const h = await holder(a.orgId);
  stubAi({ parse: () => cert({ requesterName: h }) });
  assert.equal((await a.c.post(`/app/suppliers/${s}/upload`, file('insurance', uniquePng()))).location, `/app/suppliers/${s}?m=uploaded`); await queue.drain();
  assert.equal((await one('select status from suppliers where id=$1', [s]))!.status, 'ok'); assert.match(sent.at(-1).subject, /אושרו/); assert.equal((await a.c.get(`/app/suppliers/${s}`)).status, 200);
});
test('two readings that disagree wait for a person', async () => {
  const a = await signup(), s = await addSupplier(a); await onlyInsurance(a.orgId); let n = 0;
  stubAi({ parse: () => cert({ policies: [{ ...TP(), limit: ++n * 1_000_000 }] }) }); await a.c.post(`/app/suppliers/${s}/upload`, file('insurance', uniquePng())); await queue.drain();
  const d = (await one('select * from documents where supplier_id=$1', [s]))!; assert.equal(d.status, 'needs_review'); assert.equal((await one('select status from suppliers where id=$1', [s]))!.status, 'review'); assert.match((await a.c.get('/app/review')).text, /לא הסכימו/); assert.match((await a.c.get(`/app/documents/${d.id}`)).text, /p0_limit/);
  const r = await a.c.post(`/app/documents/${d.id}/review`, { documentKind: 'insurance_certificate', requesterName: await holder(a.orgId), insuredName: 'אלון חשמל', signed: '1', cancellationNoticeDays: '60', count: '2', p0_type: 'third_party', p0_start: util.addDays(util.today(), -5), p0_end: in1y(), p0_limit: '20,000,000', p0_currency: 'ILS', p0_codes: Array.from({ length: 30 }, (_, i) => 301 + i).join(', '), p1_type: '' });
  assert.match(r.location, /saved/); assert.equal((await one('select status from documents where id=$1', [d.id]))!.status, 'checked');
});
test('no AI, broken files and failures fall back to a person', async () => {
  const a = await signup(), s = await addSupplier(a);
  assert.match((await a.c.post(`/app/suppliers/${s}/upload`, file('insurance', Buffer.from('MZ not a pdf'), 'virus.pdf'))).text, /פורמט אחר/);
  await a.c.post(`/app/suppliers/${s}/upload`, file('insurance', Buffer.from('%PDF-1.4 broken'), 'a.pdf')); await queue.drain(); assert.match((await one('select review_reason r from documents where supplier_id=$1', [s]))!.r, /PDF/);
  stubAi({ parse: () => { throw new Error('overloaded 503'); } }); await a.c.post(`/app/suppliers/${s}/upload`, file('insurance', uniquePng()));
  for (let i = 0; i < 6; i++) { await run('update jobs set run_at=now() where done_at is null'); await queue.drain(); }
  const d = await many(`select status,review_reason from documents where supplier_id=$1 order by created_at desc`, [s]); assert.equal(d[0]!.status, 'needs_review'); assert.match(d[0]!.review_reason, /נכשלה/); assert.ok(await one(`select 1 from errors where kind='ai'`));
});
test('supplier link: upload, duplicate, revoke, opt out', async () => {
  const a = await signup(), s = await addSupplier(a), c = new Client(), link = async () => sup.portalUrl((await one('select id,link_version from suppliers where id=$1', [s])) as any).replace('http://localhost:8080', '');
  stubAi({ parse: () => cert({ requesterName: 'מישהו אחר' }) });
  const l = await link(), png = uniquePng(); assert.match((await c.get(l)).text, /אלון חשמל/); assert.equal((await c.get(`${l.slice(0, -1)}${l.endsWith('0') ? '1' : '0'}`)).status, 404);
  assert.match((await c.post(l, file('insurance', png))).location, /r=ok/); assert.match((await c.post(l, file('insurance', png))).location, /r=dup/); await queue.drain();
  assert.match((await c.get(l)).text, /לא הונפק עבורכם/); assert.match(sent.at(-1).text, /לא הונפק/); assert.equal(sent.at(-1).to, 'supplier@example.test');
  await c.post(`${l}/stop`); await queue.drain(); assert.equal(sent.at(-1).to, a.email); assert.equal(await sup.sendRequest(s, 'supplier_reminder'), false);
  await a.c.post(`/app/suppliers/${s}/relink`); assert.equal((await c.get(l)).status, 404); assert.equal((await c.get(await link())).status, 200);
});
test('requests need a verified address and go out once a day', async () => {
  const a = await signup(false), s = await addSupplier(a); assert.match((await a.c.post(`/app/suppliers/${s}/request`)).location, /verify/);
  await run('update users set verified_at=now() where id=$1', [a.userId]); assert.match((await a.c.post(`/app/suppliers/${s}/request`)).location, /sent/); assert.match((await a.c.post(`/app/suppliers/${s}/request`)).location, /notsent/);
  await queue.drain(); assert.equal((await many(`select 1 from emails where supplier_id=$1 and status='sent'`, [s])).length, 1);
});
test('reminders run once per stage and stop with the subscription', async () => {
  const a = await signup(), s = await addSupplier(a); await a.c.post(`/app/suppliers/${s}/request`); await run(`update suppliers set requested_at=now()-interval '4 days' where id=$1`, [s]);
  await sup.sweepOrg(a.orgId, true); await sup.sweepOrg(a.orgId, true); assert.equal((await many(`select 1 from emails where supplier_id=$1 and kind='supplier_reminder'`, [s])).length, 1);
  await run(`update suppliers set requested_at=now()-interval '9 days' where id=$1`, [s]); await run(`update orgs set status='suspended' where id=$1`, [a.orgId]); await sup.sweepOrg(a.orgId, true); assert.equal((await many(`select 1 from emails where supplier_id=$1 and kind='supplier_reminder'`, [s])).length, 1);
  assert.match((await a.c.post('/app/suppliers/new', { name: 'עוד' })).location, /inactive/); assert.equal((await a.c.get('/app/export.csv')).status, 200, 'data stays exportable');
});
test('import, limits and export', async () => {
  const a = await signup(), f = new FormData(), rows = Array.from({ length: 45 }, (_, i) => `ספק ${i},,a${i}@example.test`); f.set('file', new File([`שם,ח.פ,אימייל\n=cmd(),,x@example.test\nשגוי,123,\n${rows.join('\n')}`], 'a.csv'));
  const r = await a.c.post('/app/import', f); assert.match(r.text, /נוספו 40 ספקים/); assert.match(r.text, /מספר חברה לא תקין/); assert.match((await a.c.get('/app/export.csv')).text, /"'=cmd\(\)"/); assert.match((await a.c.post('/app/suppliers/new', { name: 'עוד' })).location, /limit/);
});
test('stored text is escaped', async () => { const a = await signup(), s = await addSupplier(a, { name: '<script>alert(1)</script>' }); for (const p of ['/app', `/app/suppliers/${s}`]) assert.ok(!(await a.c.get(p)).text.includes('<script>alert')); });
test('team members cannot manage billing', async () => {
  const a = await signup(); await a.c.post('/app/settings/invite', { email: 'member@example.test' }); await queue.drain(); const l = sent.at(-1).text.match(/\/invite\/\S+/)[0], m = new Client();
  assert.equal((await m.post(l, { name: 'רון', password: pass, terms: '1' })).location, '/app'); assert.equal((await m.post('/app/billing/plan', { plan: 'starter' })).status, 403); assert.equal((await m.post('/app/settings', { name: 'x', billing_email: 'x@example.test' })).status, 403); assert.equal((await m.post('/app/settings/delete', { password: pass })).status, 403); assert.equal((await m.get('/app')).status, 200);
});
test('requirements editor re-checks suppliers', async () => {
  const a = await signup(), s = await addSupplier(a), p = (await one('select id from profiles where org_id=$1 and is_default', [a.orgId]))!.id; assert.equal((await a.c.get(`/app/requirements/${p}`)).status, 200);
  await a.c.post(`/app/requirements/${p}`, { name: 'חדש', otherDocs: 'רישיון קבלן\nרישיון קבלן' }); const row = (await one('select spec from profiles where id=$1', [p]))!; assert.deepEqual(row.spec.otherDocs, [{ label: 'רישיון קבלן' }]); assert.match((await one('select issues from suppliers where id=$1', [s]))!.issues[0].title, /רישיון/);
});
test('support: tools stay inside the account, and it degrades to the help centre', async () => {
  const a = await signup(), b = await signup(), s = await addSupplier(a, { name: 'סודי בע"מ' }); let tools: any[] = [];
  stubAi({ run: async function* (body) { tools = body.tools; yield { model: 'stub-model', usage: { input_tokens: 1, output_tokens: 1 }, stop_reason: 'end_turn', content: [{ type: 'text', text: 'תשובה' }] }; } });
  const ask = async (c: Client, text: string) => { const r = await app.request('http://localhost:8080/support/chat', { method: 'POST', headers: { origin: 'http://localhost:8080', 'content-type': 'application/json', cookie: [...c.jar].map(([k, v]) => `${k}=${v}`).join('; ') }, body: JSON.stringify({ text }) }); for (const x of r.headers.getSetCookie()) { const [k, v] = x.split(';')[0]!.split('='); c.jar.set(k!, v!); } return r.json() as Promise<any>; };
  assert.equal((await ask(b.c, 'שלום')).reply, 'תשובה'); const t = (n: string) => tools.find((x) => x.name === n); assert.equal(await t('find_supplier').run({ name: 'סודי' }), 'No supplier found.'); assert.match(await t('send_supplier_request').run({ supplier_id: s }), /not found/); assert.match(await t('account_overview').run({}), /trialing/); assert.match(await t('open_ticket').run({ subject: 'עזרה', details: 'x', category: 'bug', email: null }), /opened/);
  const v = new Client(); await ask(v, 'hi'); assert.deepEqual(tools.map((x) => x.name), ['open_ticket']); assert.equal(JSON.parse((await v.get('/support/history')).text).messages.length, 2);
  b.c.jar.delete('bt'); assert.equal(JSON.parse((await b.c.get('/support/history')).text).messages.length, 0, 'logging out hides the account conversation');
  stubAi({ run: () => { throw new Error('down'); } }); assert.ok((await ask(v, 'כמה זה עולה?')).reply.length > 20);
});
test('errors are recorded without personal data, and stuck work is repaired', async () => {
  const { captureError } = await import('../src/services/errors.ts'); await captureError(new Error('fail for dana@example.test 514000001'), { kind: 'http', route: 'x' }); const e = (await one(`select message from errors where route='x'`))!; assert.ok(!/dana|5140/.test(e.message));
  const a = await signup(), s = await addSupplier(a); await a.c.post(`/app/suppliers/${s}/upload`, file('insurance', uniquePng())); await run(`delete from jobs where kind='process_document'`); await run(`update documents set status='processing',created_at=now()-interval '1 hour' where supplier_id=$1`, [s]);
  await ops.selfHeal(); stubAi({ parse: () => cert() }); await queue.drain(); assert.equal((await one('select status from documents where supplier_id=$1', [s]))!.status, 'checked');
});
test('admin console and daily report', async () => {
  const a = await signup(true, 'admin@example.test'); stubAi({ parse: () => ({ summary: 'סיכום', actions: [] }) }); await ops.dailyReport(); await ops.dailyReport(); await queue.drain(); assert.equal(sent.filter((m) => /דוח יומי/.test(m.subject)).length, 1);
  await a.c.post('/contact', { email: 'q@example.test', message: 'שאלה ארוכה מספיק', name: 'א' });
  for (const p of ['/admin', '/admin/customers', '/admin/money', '/admin/tickets', '/admin/system', '/admin/launch']) { const r = await a.c.get(p); assert.equal(r.status, 200, p); assert.ok(!/undefined|NaN|\[object/.test(r.text), p); }
  const t = (await one(`select id from tickets where status='open' order by id limit 1`))!; await a.c.post(`/admin/tickets/${t.id}`, { reply: 'תשובה אנושית' }); await queue.drain(); assert.match(sent.at(-1).text, /תשובה אנושית/);
  assert.equal((await a.c.get('/app/activity')).status, 200); assert.equal((await a.c.get('/app/settings')).status, 200);
});
test('account deletion needs the password and erases everything', async () => {
  const a = await signup(), s = await addSupplier(a); await a.c.post(`/app/suppliers/${s}/upload`, file('insurance', PNG)); assert.match((await a.c.post('/app/settings/delete', { password: 'nope' })).location, /badpw/); assert.match((await a.c.post('/app/settings/delete', { password: pass })).location, /deleted/);
  assert.equal(await one('select 1 from orgs where id=$1', [a.orgId]), undefined); assert.equal(await one('select 1 from documents where supplier_id=$1', [s]), undefined);
});
test('schedule is idempotent', async () => { await ops.schedule(true); const n = (await one('select count(*) n from jobs'))!.n; await ops.schedule(true); assert.equal((await one('select count(*) n from jobs'))!.n, n); await queue.drain(); assert.equal(await one('select 1 from jobs where failed_at is not null and kind<>all($1)', [['process_document', 'investigate_error']]), undefined); });
test.after(finish);
