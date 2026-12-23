// Drives the real server in a real browser. The AI API, SMTP and Cardcom are local stand-ins, so this proves our side of each integration, not theirs.
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import net from 'node:net';
import assert from 'node:assert/strict';
import pg from 'pg';
let chromium; try { ({ chromium } = await import('playwright')); } catch { ({ chromium } = createRequire(import.meta.url)(`${process.env.PLAYWRIGHT_DIR ?? '/opt/node22/lib/node_modules'}/playwright`)); }
const DB = `${process.env.TEST_DATABASE_URL ?? 'postgres://betokef:betokef@127.0.0.1:5432/betokef_test'}?options=-c%20search_path%3Dt_e2e`, PORT = 8099, URL_ = `http://localhost:${PORT}`, SHOTS = new URL('./shots/', import.meta.url).pathname;
mkdirSync(SHOTS, { recursive: true });
const pool = new pg.Pool({ connectionString: DB }); await pool.query('drop schema if exists t_e2e cascade; create schema t_e2e');
const today = new Date().toISOString().slice(0, 10), plus = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10), il = (d) => d.split('-').reverse().join('/');
const listen = (s) => new Promise((r) => s.listen(0, '127.0.0.1', () => r(s.address().port)));
const json = (h) => http.createServer((q, r) => { let b = ''; q.on('data', (d) => (b += d)); q.on('end', () => { const o = h(q, b ? JSON.parse(b) : {}); r.setHeader('content-type', 'application/json'); r.end(JSON.stringify(o)); }); });

let extraction = null; const seen = { pdf: 0 };
const aiPort = await listen(json((q, b) => {
  const base = { id: 'msg_1', type: 'message', role: 'assistant', model: b.model, stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 3000, output_tokens: 400 } };
  if (b.tools) return { ...base, content: [{ type: 'text', text: 'כן. הספק או סוכן הביטוח מעלים את האישור בקישור, בלי להירשם.' }] };
  if (/morning brief/.test(b.system)) return { ...base, content: [{ type: 'text', text: JSON.stringify({ summary: 'חשבון ניסיון אחד פעיל.', actions: [] }) }] };
  if (b.messages[0].content.some?.((x) => x.type === 'document')) seen.pdf++;
  return { ...base, content: [{ type: 'text', text: JSON.stringify(extraction) }] };
}));
const mails = [], smtp = net.createServer((s) => { let data = false, buf = ''; s.write('220 test\r\n'); s.on('data', (d) => { buf += d; for (;;) { if (data) { const i = buf.indexOf('\r\n.\r\n'); if (i < 0) return; mails.push(buf.slice(0, i)); buf = buf.slice(i + 5); data = false; s.write('250 ok\r\n'); continue; } const i = buf.indexOf('\r\n'); if (i < 0) return; const l = buf.slice(0, i); buf = buf.slice(i + 2); if (/^DATA/i.test(l)) { data = true; s.write('354 go\r\n'); } else if (/^QUIT/i.test(l)) { s.end('221 bye\r\n'); return; } else s.write('250 ok\r\n'); } }); s.on('error', () => {}); });
const smtpPort = await listen(smtp);
const pages = new Map(); let ccPort;
ccPort = await listen(http.createServer((q, r) => { let b = ''; q.on('data', (d) => (b += d)); q.on('end', () => {
  if (q.method === 'GET') { const p = pages.get(q.url.slice(5)); p.paid = true; r.statusCode = 302; r.setHeader('location', p.SuccessRedirectUrl); return r.end(); }
  const x = JSON.parse(b); r.setHeader('content-type', 'application/json');
  if (q.url.endsWith('Create')) { const id = `lp${pages.size}`; pages.set(id, x); return r.end(JSON.stringify({ ResponseCode: 0, LowProfileId: id, Url: `http://127.0.0.1:${ccPort}/pay/${id}` })); }
  const p = pages.get(x.LowProfileId); r.end(JSON.stringify(p.paid ? { ResponseCode: 0, TerminalNumber: 1000, ReturnValue: p.ReturnValue, TranzactionInfo: { ResponseCode: 0, TranzactionId: 991, Amount: p.Amount, CoinId: 1, Last4CardDigits: 4242 }, TokenInfo: { Token: 'tok', CardMonth: 1, CardYear: 2031 } } : { ResponseCode: 700 }));
}); }));
const text = (m) => m.split(/\r\n--/).filter((p) => /text\/plain/.test(p)).map((p) => { const [h, ...r] = p.split('\r\n\r\n'), b = r.join('\r\n\r\n'); return /base64/i.test(h) ? Buffer.from(b, 'base64').toString() : Buffer.from(b.replace(/=\r\n/g, '').replace(/=([0-9A-F]{2})/g, (_, x) => String.fromCharCode(parseInt(x, 16))), 'latin1').toString(); }).join('');
const until = async (f, what, ms = 15000) => { const t = Date.now(); for (;;) { const v = await f(); if (v) return v; if (Date.now() - t > ms) throw new Error(`timeout: ${what}`); await new Promise((r) => setTimeout(r, 200)); } };
const mail = (to, re) => until(() => mails.filter((m) => m.includes(to)).map(text).findLast((t) => re.test(t)), `mail ${re}`);

const srv = spawn('node', ['src/server.ts'], { cwd: new URL('..', import.meta.url).pathname, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, PORT, APP_URL: URL_, DATABASE_URL: DB, ADMIN_EMAIL: 'owner@example.test', ANTHROPIC_API_KEY: 'x', AI_MODEL: 'stub', ANTHROPIC_BASE_URL: `http://127.0.0.1:${aiPort}`, SMTP_URL: `smtp://127.0.0.1:${smtpPort}?ignoreTLS=true`, MAIL_FROM: 'בתוקף <no-reply@example.test>', CARDCOM_TERMINAL: '1000', CARDCOM_API_NAME: 'x', CARDCOM_BIT: '1', CARDCOM_BASE_URL: `http://127.0.0.1:${ccPort}`, NO_PROXY: '127.0.0.1,localhost' } });
let logs = ''; srv.stdout.on('data', (d) => (logs += d)); srv.stderr.on('data', (d) => (logs += d));
const browser = await chromium.launch(), step = (s) => console.log('ok', s);
try {
  await until(() => fetch(`${URL_}/healthz`).then((r) => r.ok, () => false), 'server');
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'he-IL' }), p = await ctx.newPage(), problems = [];
  p.on('console', (m) => m.type() === 'error' && problems.push(m.text())); p.on('pageerror', (e) => problems.push(e.message));
  const shot = (n, pg = p) => pg.screenshot({ path: `${SHOTS}${n}.png`, fullPage: true });

  for (const [n, u] of [['home', '/'], ['how', '/how'], ['pricing', '/pricing'], ['codes', '/codes'], ['code', '/codes/302'], ['check', '/tools/check'], ['reqs', '/tools/requirements'], ['guides', '/guides'], ['en', '/en'], ['contact', '/contact'], ['terms', '/terms'], ['security', '/security'], ['partners', '/partners'], ['signup', '/signup']]) { await p.goto(URL_ + u); await shot(n); }
  await p.setViewportSize({ width: 375, height: 800 });
  for (const [n, u] of [['home', '/'], ['pricing', '/pricing'], ['codes', '/codes'], ['check', '/tools/check'], ['reqs', '/tools/requirements'], ['en', '/en'], ['guides', '/guides']]) { await p.goto(URL_ + u); await shot(`m-${n}`); const over = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth); assert.ok(over <= 0, `${u} overflows by ${over}px on mobile`); }
  await p.setViewportSize({ width: 1280, height: 900 }); step('public pages, desktop and mobile, no horizontal overflow');

  await p.goto(`${URL_}/signup?plan=starter`); await p.fill('#company', 'אופק ניהול נכסים בע"מ'); await p.fill('#name', 'דנה כהן'); await p.fill('#email', 'owner@example.test'); await p.fill('#password', 'long enough password'); await p.check('[name=terms]'); await p.click('main form button'); await p.waitForURL('**/app');
  await shot('app-empty'); await p.goto((await mail('owner@example.test', /\/verify\//)).match(/http\S+\/verify\/\S+/)[0]); await p.waitForURL('**/app?m=verified'); step('signup and e-mail verification through SMTP');

  const profile = (await pool.query('select id,spec from profiles where is_default')).rows[0], tp = profile.spec.policies.find((x) => x.type === 'third_party'); profile.spec.requireTax = false; await pool.query('update profiles set spec=$2 where id=$1', [profile.id, profile.spec]);
  await p.goto(`${URL_}/app/suppliers/new`); await p.fill('#name', 'אלון חשמל בע"מ'); await p.fill('#email', 'agent@example.test'); await p.fill('#contact_name', 'אלון'); await p.click('main form button'); await p.waitForURL(/suppliers\/[0-9a-f-]{36}/);
  await p.click('text=שליחת בקשה לספק'); await p.waitForURL(/m=sent/); const link = (await mail('agent@example.test', /\/s\//)).match(/http\S+\/s\/[^\s#]+/)[0]; step('request reaches the supplier by e-mail');

  // A real Hebrew PDF with a text layer: first with a gap, then corrected.
  const make = async (limit, codes) => {
    const rows = profile.spec.policies.map((r) => ({ type: r.type, policyNumber: '4471902', insurer: 'חברת ביטוח לדוגמה', start: plus(-20), end: plus(340), limit: r.type === 'third_party' ? limit : Math.max(r.minLimit, 1000000), currency: 'ILS', codes: r.type === 'third_party' ? codes : r.codes, notes: null }));
    const names = { third_party: 'צד ג׳', employers: 'אחריות מעבידים', professional: 'אחריות מקצועית', product: 'חבות המוצר' }, d = await ctx.newPage();
    await d.setContent(`<html dir=rtl lang=he><body style="font-family:Arial"><h1>דוגמה לבדיקה - אישור קיום ביטוחים</h1><p>מבקש האישור: אופק ניהול נכסים בע"מ</p><p>המבוטח: אלון חשמל בע"מ</p><table border=1 cellpadding=6><tr><th>סוג<th>פוליסה<th>תחילה<th>סיום<th>גבול<th>קודים</tr>${rows.map((r) => `<tr><td>${names[r.type] ?? r.type}<td>${r.policyNumber}<td dir=ltr>${il(r.start)}<td dir=ltr>${il(r.end)}<td dir=ltr>${r.limit.toLocaleString('en')} ₪<td dir=ltr>${r.codes.join(', ')}</tr>`).join('')}</table><p>הודעה על ביטול: 60 ימים</p><p>חתימה: מסמך בדיקה</p></body></html>`);
    const pdf = await d.pdf({ format: 'A4' }); await d.close();
    extraction = { documentKind: 'insurance_certificate', issueDate: today, requesterName: 'אופק ניהול נכסים בע"מ', requesterTaxId: null, insuredName: 'אלון חשמל בע"מ', insuredTaxId: null, policies: rows, cancellationNoticeDays: 60, signed: true, validUntil: null, withholdingRate: null, booksKept: null }; return pdf;
  };
  const sctx = await browser.newContext({ viewport: { width: 375, height: 800 }, locale: 'he-IL' }), s = await sctx.newPage(); await s.goto(link); await shot('portal-open', s); assert.equal(await s.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  const send = async (name, buffer) => { await s.setInputFiles('#file', { name, mimeType: 'application/pdf', buffer }); await s.click('text=שליחת המסמך'); await s.waitForURL(/r=ok/); };
  await send('gap.pdf', await make(tp.minLimit / 2, tp.codes.slice(1))); await until(async () => (await pool.query(`select status from documents where status in('checked','needs_review')`)).rows[0], 'processing'); const first = (await pool.query('select status,review_reason,extraction_source from documents')).rows[0]; assert.equal(first.status, 'checked', first.review_reason); assert.equal(first.extraction_source, 'ai'); assert.ok(seen.pdf >= 1);
  await s.goto(link); await shot('portal-gap', s); const fix = await mail('agent@example.test', /גבול האחריות נמוך/); assert.match(fix, new RegExp(`הקודים: ${tp.codes[0]}`)); step('PDF read, verified against its text layer, exact correction letter sent');
  await p.reload(); await shot('supplier'); await p.goto(`${URL_}/app/documents/${(await pool.query('select id from documents')).rows[0].id}`); await p.waitForTimeout(800); await shot('document');
  extraction = null; const okPdf = await make(tp.minLimit, tp.codes); await send('fixed.pdf', okPdf); await mail('agent@example.test', /אין צורך בפעולה נוספת/); await s.goto(link); await shot('portal-ok', s); assert.match(await s.textContent('main'), /הכול תקין/); step('corrected certificate accepted without a person');

  // A misread value must not be accepted.
  const bad = await make(tp.minLimit + 1, tp.codes); extraction.policies[0].limit = 99000000; await send('misread.pdf', bad); await until(async () => (await pool.query(`select 1 from documents where status='needs_review'`)).rows[0], 'review'); await p.goto(`${URL_}/app/review`); await shot('review'); await p.click('table a'); await p.waitForTimeout(500); await shot('review-form'); step('a misread value is held for review');

  for (const [n, st, exp] of [['מעליות הצפון', 'expiring', 12], ['גינון ירוק', 'expired', -9]]) await pool.query(`insert into suppliers(org_id,name,profile_id,status,next_expiry,issues) select org_id,$1,id,$2,$3,$4 from profiles where is_default`, [n, st, plus(exp), JSON.stringify([{ doc: 'x', code: 'x', severity: st === 'expired' ? 'fail' : 'warn', title: st === 'expired' ? 'צד ג׳: הפוליסה פגה' : 'צד ג׳: מסתיימת בקרוב', detail: '' }])]);
  for (const [n, u] of [['board', '/app'], ['requirements', '/app/requirements'], ['requirement', `/app/requirements/${profile.id}`], ['activity', '/app/activity'], ['settings', '/app/settings'], ['import', '/app/import'], ['billing-plan', '/app/billing']]) { await p.goto(URL_ + u); await shot(n); }
  await p.click('text=המשך לתשלום'); await p.waitForURL('**/app/billing'); await shot('billing-open'); await p.click('text=תשלום בכרטיס אשראי'); await p.waitForURL(/m=paid/, { timeout: 15000 }); await shot('billing-paid'); assert.equal((await pool.query('select status from orgs')).rows[0].status, 'active'); step('card checkout: browser follows the payment page and the account activates after verification');
  await p.click('#chat-open'); await p.fill('#chat-form input', 'הספק צריך להירשם?'); await p.press('#chat-form input', 'Enter'); await p.waitForFunction(() => /בלי להירשם/.test(document.querySelector('.log').textContent)); await p.screenshot({ path: `${SHOTS}chat.png` }); step('support chat');
  for (const [n, u] of [['admin', '/admin'], ['admin-customers', '/admin/customers'], ['admin-money', '/admin/money'], ['admin-tickets', '/admin/tickets'], ['admin-system', '/admin/system'], ['admin-launch', '/admin/launch']]) { await p.goto(URL_ + u); await shot(n); }
  await p.setViewportSize({ width: 375, height: 800 }); for (const [n, u] of [['m-board', '/app'], ['m-billing', '/app/billing'], ['m-requirement', `/app/requirements/${profile.id}`], ['m-admin', '/admin'], ['m-money', '/admin/money']]) { await p.goto(URL_ + u); await shot(n); const o = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth); assert.ok(o <= 0, `${u} overflows ${o}px`); } step('app and admin on mobile');
  const errs = (await pool.query('select message,stack from errors')).rows; assert.deepEqual(errs, []); assert.deepEqual(problems, []); step('no server errors, no browser console errors');
  srv.kill('SIGTERM'); assert.equal(await new Promise((r) => srv.on('exit', r)), 0); step('clean shutdown');
} catch (e) { console.error(e, '\n--- server log\n', logs.slice(-3000)); process.exitCode = 1; } finally { srv.kill(); await browser.close(); await pool.end(); setTimeout(() => process.exit(), 200); }
