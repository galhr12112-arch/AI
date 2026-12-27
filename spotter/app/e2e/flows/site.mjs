import { createRequire } from 'node:module';
import { serve } from '../serve.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');
const s = await serve(new URL('../../../site', import.meta.url).pathname), b = await chromium.launch(); let bad = [];
for (const [w, h] of [[360, 740], [1280, 800]]) for (const f of ['index', 'privacy', 'support']) {
  const p = await b.newPage({ viewport: { width: w, height: h } }); p.on('pageerror', (e) => bad.push(e.message)); p.on('response', (r) => r.status() >= 400 && !/favicon/.test(r.url()) && bad.push(r.url()));
  await p.goto(`${s.url}/${f}.html`); await p.waitForTimeout(250);
  if (await p.evaluate(() => document.documentElement.scrollWidth > innerWidth)) bad.push(`${f} scrolls sideways at ${w}`);
  if (f === 'index') { if (!(await p.getByText('opens soon').isVisible())) bad.push('unconnected waitlist should say so'); await p.screenshot({ path: `/tmp/site-${w}.png`, fullPage: true }); }
  await p.close(); }
// Connected: the form posts once, and reports failure honestly.
const p = await b.newPage(); await p.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: "window.SPOTTER={supabaseUrl:'https://db.test',supabaseKey:'k',supportEmail:'help@example.com',legalName:'X'}" }));
let status = 500, sent = null; await p.route('https://db.test/**', (r) => { sent = r.request().postData(); return r.fulfill({ status, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: '' }); });
await p.goto(`${s.url}/index.html`); await p.getByLabel('Email address').fill('nope'); await p.getByRole('button').click(); if (!(await p.getByText('Check that email').isVisible())) bad.push('bad email accepted');
await p.getByLabel('Email address').fill('Test@Example.com'); await p.getByRole('button').click(); await p.getByText('didn’t go through').waitFor({ timeout: 4000 }).catch(() => bad.push('failure hidden'));
status = 201; await p.getByRole('button').click(); await p.getByText('You’re on the list').waitFor({ timeout: 4000 }).catch(() => bad.push('no success')); if (sent !== '{"email":"test@example.com"}') bad.push(`sent ${sent}`);
await b.close(); s.close(); if (bad.length) { console.log(bad.join('\n')); process.exitCode = 1; }
