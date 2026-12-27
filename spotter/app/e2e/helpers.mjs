import { createRequire } from 'node:module';
import { serve } from './serve.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');
export async function open({ dist = 'dist', size = { width: 393, height: 852 }, now, scale = 1 } = {}) {
  const server = await serve(new URL(`../${dist}`, import.meta.url).pathname);
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: size, deviceScaleFactor: scale, hasTouch: true, locale: 'en-US', timezoneId: 'America/New_York', acceptDownloads: true, reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  if (now) await page.clock.install({ time: new Date(now) });
  await page.goto(server.url);
  const byName = (n, exact = true) => page.getByRole('button', { name: n, exact }).locator('visible=true').first();
  const tapOn = async (n, exact = true) => { const l = byName(n, exact); await l.click(); await page.waitForTimeout(260); };
  const text = (t) => page.getByText(t, { exact: false }).locator('visible=true').first();
  const go = async (path) => { await page.goto(server.url + path); await page.waitForTimeout(500); };
  return { page, ctx, errors, tapOn, text, byName, go, url: server.url, close: async () => { await browser.close(); server.close(); } };
}
export async function onboard(t, { goal = 'Build muscle', level = 'Some experience', gym = 'Full gym', days = ['Monday', 'Wednesday', 'Friday'], units = 'Pounds', minutes = '60 min', shot } = {}) {
  const { page, tapOn } = t;
  const snap = async (n) => shot && page.screenshot({ path: `${shot}/${n}.png` });
  await page.getByText('Build my plan').waitFor(); await page.waitForTimeout(400); await snap('01-welcome');
  await tapOn('Build my plan');
  await page.getByRole('radio', { name: goal }).click(); await snap('02-goal'); await tapOn('Continue');
  await page.getByRole('radio', { name: level }).click(); await tapOn('Continue');
  await page.getByRole('radio', { name: gym }).click(); await snap('03-gym'); await tapOn('Continue');
  for (const d of days) await tapOn(d);
  await tapOn(minutes); await snap('04-days'); await tapOn('Continue');
  await tapOn(units); await snap('05-prefs'); await tapOn('Show my plan'); await page.waitForTimeout(500); await snap('06-plan');
  await tapOn('Start training'); await page.waitForTimeout(500);
}
/** A Strong-format export: 10 weeks of steady progress with one stalled lift. Test data only. */
export function strongCsv(today, weeks = 10) {
  const rows = ['Date,Workout Name,Duration,Exercise Name,Set Order,Weight,Reps,Distance,Seconds,Notes,Workout Notes,RPE'];
  const day = (n) => { const d = new Date(today); d.setDate(d.getDate() - n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} 18:05:00`; };
  for (let w = weeks; w >= 1; w--) {
    const p = weeks - w;
    [[0, 'Push', [['Bench Press (Barbell)', 155 + Math.floor(p / 2) * 5, 8], ['Overhead Press (Barbell)', 95, 7 + (p % 2)], ['Triceps Pushdown (Cable)', 50 + Math.floor(p / 3) * 5, 12]]],
     [2, 'Pull', [['Bent Over Row (Barbell)', 135 + Math.floor(p / 2) * 5, 9], ['Lat Pulldown (Cable)', 120 + Math.floor(p / 3) * 10, 10], ['Bicep Curl (Dumbbell)', 30, 10 + (p % 3)]]],
     [4, 'Legs', [['Squat (Barbell)', 205 + p * 5, 6], ['Romanian Deadlift (Barbell)', 165 + Math.floor(p / 2) * 10, 9], ['Leg Press', 300 + p * 10, 11]]]].forEach(([o, n, ex]) => {
      if (w === 6 && o === 2) return;
      for (const [name, kg, reps] of ex) for (let s = 1; s <= 3; s++) rows.push(`${day(w * 7 - o)},"${n}",55m,"${name}",${s},${kg},${reps - (s === 3 ? 1 : 0)},0,0,"","",`);
    });
  }
  return rows.join('\n');
}
export async function importCsv(t, csv, units = 'Pounds') {
  await t.go('/data');
  const [fc] = await Promise.all([t.page.waitForEvent('filechooser'), t.tapOn('Choose CSV file')]);
  await fc.setFiles({ name: 'strong.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  await t.page.getByText('ready to import').waitFor(); await t.tapOn(units); await t.page.waitForTimeout(200);
  await t.page.getByRole('button', { name: /^Import \d+/ }).click(); await t.page.getByText('imported.').waitFor(); await t.page.waitForTimeout(200);
}
export async function flow(name, opts, body) {
  const t = await open(opts); t.page.setDefaultTimeout(7000);
  let n = 0;
  const check = (label, ok, extra = '') => { if (!ok) throw new Error(`CHECK FAILED: ${label} ${extra}`); n++; };
  const sees = async (s) => { await t.text(s).waitFor(); n++; };
  try { await body({ ...t, check, sees, t }); const bad = t.errors.filter((e) => !/WebSocket|favicon/.test(e)); check('no console errors', !bad.length, bad.join('\n').slice(0, 800)); console.log(`     ${n} checks`); }
  catch (e) { console.log(`     ${e.message.slice(0, 900)}\n     at ${t.page.url()}`); await t.page.screenshot({ path: `/tmp/e2e-${name}.png` }).catch(() => {}); process.exitCode = 1; }
  finally { await t.close(); }
}
