// The one-file edition, opened from disk with no connection, as a buyer would. Build it with scripts/download.mjs.
import { createRequire } from 'node:module';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { importCsv, onboard, strongCsv } from '../helpers.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');
const url = new URL('../../dist-download/Set-by-Set-Tracker.html', import.meta.url).href, b = await chromium.launch(), bad = [], seen = new Set();
const make = async () => {
  const ctx = await b.newContext({ viewport: { width: 1280, height: 860 }, locale: 'en-US', timezoneId: 'America/New_York', acceptDownloads: true, offline: true, reducedMotion: 'reduce' }), page = await ctx.newPage(); page.setDefaultTimeout(8000);
  page.on('pageerror', (e) => bad.push(e.message)); page.on('console', (m) => m.type() === 'error' && bad.push(m.text())); page.on('request', (r) => !/^(file|data|blob):/.test(r.url()) && bad.push(`network: ${r.url()}`));
  await page.goto(url);
  const tapOn = async (n) => { await page.getByRole('button', { name: n, exact: true }).locator('visible=true').first().click(); await page.waitForTimeout(260); };
  const read = async (w) => { await page.waitForTimeout(250); const t = await page.locator('body').innerText(); seen.add(w); for (const x of [/\bSpotter\b/i, /\bPro\b/, /\bAI\b/, /subscri/i, /isn’t connected/, /free smart/i]) if (x.test(t)) bad.push(`${w}: mentions ${x}: ${t.match(new RegExp(`.{0,40}${x.source}.{0,40}`, x.flags))?.[0]}`); };
  return { ctx, page, tapOn, read };
};
const has = async (page, t) => page.getByText(t).locator('visible=true').first().waitFor().catch(() => bad.push(`missing: ${t}`));
try {
  const t = await make(), { page, tapOn, read } = t; await read('welcome'); await onboard(t); await read('today');
  const tab = (n) => page.getByRole('tab', { name: n }).click();
  await tapOn('Profile and settings'); await read('settings'); await page.getByRole('button', { name: /^Backup, import and export/ }).click();
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), tapOn('Choose CSV file')]); await fc.setFiles({ name: 's.csv', mimeType: 'text/csv', buffer: Buffer.from(strongCsv(new Date())) });
  await tapOn('Pounds'); await page.getByRole('button', { name: /^Import \d+/ }).click(); await has(page, 'imported.'); await read('data'); await tapOn('Back'); await tapOn('Back');
  for (const n of ['Plan', 'Progress', 'Coach', 'Library']) { await tab(n); await read(n); }
  await tab('Coach'); await page.getByLabel('Message to your coach').fill('What is the meaning of life?'); await tapOn('Send'); await read('coach answer');
  await tab('Today'); await page.getByRole('button', { name: /^(Start workout|Train it today)$/ }).first().click(); await page.waitForTimeout(400); await page.getByRole('button', { name: 'Start workout', exact: true }).click({ timeout: 1000 }).catch(() => {}); await page.waitForTimeout(300); await read('workout');
  // Swaps are unlimited in this edition.
  for (let i = 0; i < 4; i++) { await page.getByRole('button', { name: /^Swap / }).first().click(); await page.waitForTimeout(300); await read(`swap ${i}`); await page.getByRole('button', { name: /Closest match|Strong match/ }).first().click(); await page.waitForTimeout(350); }
  if (await page.getByLabel(/^(Weight|Each hand)/).count()) await page.getByLabel(/^(Weight|Each hand)/).first().fill('50');
  await tapOn('Log set'); await has(page, 'How many more good reps');
  await page.reload(); await page.waitForTimeout(600); await read('after reload'); await page.getByRole('button', { name: /Resume|Continue/ }).first().click(); await page.waitForTimeout(300);
  await tapOn('Finish'); await tapOn('Finish and save'); await has(page, 'What you did'); await read('summary'); await tapOn('Done');
  await tapOn('Profile and settings'); await page.getByRole('button', { name: /^Backup, import and export/ }).click();
  const [dl] = await Promise.all([page.waitForEvent('download'), tapOn('Export everything (JSON)')]); const file = `${mkdtempSync('/tmp/sbs-')}/b.json`; await dl.saveAs(file);
  const n = JSON.parse(readFileSync(file, 'utf8')).workouts.filter((w) => w.status === 'done').length; if (n !== 30) bad.push(`expected 30 workouts in the backup, got ${n}`);
  await t.ctx.close();
  // A new computer: a wrong file is refused, then the backup brings everything back.
  const u = await make(); await u.tapOn('Restore a backup');
  const choose = async (f) => { const [c] = await Promise.all([u.page.waitForEvent('filechooser'), u.tapOn('Choose backup file')]); await c.setFiles(f); await u.page.waitForTimeout(300); await u.tapOn('Restore backup'); };
  const wrong = file.replace('b.json', 'x.json'); writeFileSync(wrong, '{"profile":{}}'); await choose(wrong); await has(u.page, 'isn’t a backup'); await choose(file);
  await has(u.page, 'This week'); await u.page.getByRole('tab', { name: 'Progress' }).click(); await has(u.page, /30 workouts/); await u.page.reload(); await has(u.page, 'This week'); await u.page.screenshot({ path: '/tmp/dl-desktop.png' }); await u.ctx.close();
} catch (e) { bad.push(e.message.slice(0, 500)); for (const c of b.contexts()) for (const p of c.pages()) await p.screenshot({ path: '/tmp/dl-err.png' }); }
await b.close(); console.log(`     ${seen.size} screens read`); if (bad.length) { console.log([...new Set(bad)].join('\n').slice(0, 3000)); process.exitCode = 1; }
