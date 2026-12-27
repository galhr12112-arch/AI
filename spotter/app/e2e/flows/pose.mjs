import { createRequire } from 'node:module';
import { onboard, open } from '../helpers.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');
// The camera page must start, and must not talk to anyone.
const t = await open({}); let bad = null; t.page.setDefaultTimeout(8000);
try {
  await onboard(t);
  const b = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
  const ctx = await b.newContext({ permissions: ['camera'], viewport: { width: 393, height: 852 }, storageState: await t.ctx.storageState() }), p = await ctx.newPage(), urls = [];
  ctx.on('request', (r) => urls.push(r.url()));
  await p.goto(`${t.url}/counter?e=push_up`); await p.getByRole('button', { name: 'Turn on the camera' }).click();
  await p.getByText('Loading the tracker').waitFor({ state: 'detached', timeout: 30000 }).catch(() => {}); await p.getByText('Waiting for the camera').waitFor({ state: 'detached', timeout: 15000 }).catch(() => {});
  await p.getByText('Can’t see you clearly').waitFor({ timeout: 20000 }); await p.waitForTimeout(6000);
  if (await p.getByText(/couldn’t start|No camera/).count()) bad = 'tracker did not start';
  const out = urls.filter((u) => !u.startsWith(t.url) && !/^(blob|data):/.test(u)); if (out.length) bad = `outside requests: ${out.slice(0, 3)}`;
  if (!urls.some((u) => u.endsWith('.task'))) bad = 'model never loaded';
  console.log(`     ${urls.length} requests, ${out.length} to other hosts`); await p.screenshot({ path: '/tmp/e2e-pose.png' }); await b.close();
} catch (e) { bad = e.message.slice(0, 500); }
await t.close(); if (bad) { console.log(`     ${bad}`); process.exitCode = 1; }
