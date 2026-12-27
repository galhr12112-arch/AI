// The shareable preview must run from a subfolder inside a sandboxed frame, with and without storage. Build it with scripts/preview.mjs.
import { createRequire } from 'node:module';
import { serve } from '../serve.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');
const app = await serve(new URL('../../dist-preview', import.meta.url).pathname), b = await chromium.launch(), bad = [];
for (const [name, sandbox] of [['storage', 'allow-scripts allow-same-origin'], ['opaque', 'allow-scripts']]) {
  const p = await b.newPage({ viewport: { width: 393, height: 780 }, hasTouch: true });
  p.on('pageerror', (e) => bad.push(`${name}: ${e.message}`)); p.on('response', (r) => r.status() >= 400 && !/favicon/.test(r.url()) && bad.push(`${name}: ${r.url()}`));
  await p.route('**/v/1/**', async (r) => { const res = await r.fetch({ url: r.request().url().replace('/v/1/', '/') }); await r.fulfill({ response: res, headers: { ...res.headers(), 'access-control-allow-origin': '*' } }); });
  await p.setContent(`<body style="margin:0"><iframe name="f" sandbox="${sandbox}" src="${app.url}/v/1/index.html" style="border:0;width:393px;height:780px"></iframe>`);
  const f = p.frameLocator('iframe'), tap = async (n, role = 'button') => { await f.getByRole(role, { name: n, exact: true }).locator('visible=true').first().click({ timeout: 8000 }); await p.waitForTimeout(260); };
  try {
    await tap('Build my plan'); await tap('Build muscle', 'radio'); await tap('Continue'); await tap('Some experience', 'radio'); await tap('Continue'); await tap('Full gym', 'radio'); await tap('Continue');
    for (const d of ['Monday', 'Wednesday', 'Friday', '60 min']) await tap(d); await tap('Continue'); await tap('Pounds'); await tap('Show my plan'); await p.waitForTimeout(500);
    await p.screenshot({ path: `/tmp/pv-${name}-plan.png` });
    await tap('Start training'); await p.waitForTimeout(400); await p.screenshot({ path: `/tmp/pv-${name}-today.png` });
    await tap('Profile and settings'); await tap('Preview Pro', 'switch'); await tap('Back');
    if (name === 'storage') { // A reload must keep the plan and open on Today.
      await p.evaluate((u) => { document.querySelector('iframe').src = u; }, `${app.url}/v/1/index.html?r`); await f.getByText('This week').waitFor({ timeout: 8000 });
    }
  } catch (e) { bad.push(`${name}: ${e.message.slice(0, 300)}`); await p.screenshot({ path: `/tmp/pv-${name}-plan.png` }); }
  await p.close();
}
await b.close(); app.close(); if (bad.length) { console.log(bad.join('\n')); process.exitCode = 1; }
