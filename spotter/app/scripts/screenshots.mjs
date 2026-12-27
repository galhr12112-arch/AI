// App Store screenshots (1320×2868, 6.9") and website images, taken from the real app with sample training data.
// Needs `dist` (expo export --platform web). Sample data comes from e2e/helpers.mjs and exists only in this browser.
import { readFileSync } from 'node:fs';
import { importCsv, onboard, open, strongCsv } from '../e2e/helpers.mjs';
const store = new URL('../../store/screenshots/', import.meta.url).pathname, site = new URL('../../site/img/', import.meta.url).pathname;
const now = '2026-12-23T18:00:00-05:00', t = await open({ now, size: { width: 402, height: 874 }, scale: 3 }), { page, tapOn, go } = t;
page.setDefaultTimeout(8000);
const raw = {}, snap = async (n) => { await page.waitForTimeout(350); raw[n] = await page.screenshot(); };
await onboard(t); await importCsv(t, strongCsv(now)); await page.clock.setSystemTime(new Date('2026-12-25T18:00:00-05:00'));
await go('/week'); await snap('week'); await page.clock.setSystemTime(new Date(now));
await go('/today'); await snap('today');
await go('/progress'); await page.mouse.move(200, 500); await page.mouse.wheel(0, 445); await snap('progress');
await go('/today'); await tapOn('Start workout'); for (let i = 0; i < 4; i++) await tapOn('Log set'); await tapOn('2 reps left'); await page.clock.runFor(31000); await snap('workout');
await tapOn('Adjust this session'); await tapOn('I’m short on time'); await tapOn('25 min'); await snap('time'); await tapOn('Close');
await tapOn('Exercise 1 of 7. Show all'); await page.getByRole('button', { name: /^Lat Pulldown/ }).click(); await page.waitForTimeout(300); await tapOn('Swap Lat Pulldown'); await snap('swap');
const font = (f, w) => `@font-face{font-family:B;font-weight:${w};src:url(data:font/ttf;base64,${readFileSync(new URL(`../node_modules/@expo-google-fonts/barlow-condensed/${f}/BarlowCondensed_${f}.ttf`, import.meta.url)).toString('base64')})}`;
const p2 = await t.ctx.newPage(); await p2.setViewportSize({ width: 440, height: 956 });
const list = [['today', 'Know exactly what to lift today'], ['swap', 'Machine taken? Here’s your swap'], ['time', 'Only 25 minutes? It still fits'], ['workout', 'Every set, plates already worked out'], ['progress', 'See whether you’re getting stronger'], ['week', 'Miss a day without losing the week']];
for (const [i, [n, title]] of list.entries()) {
  const img = `data:image/png;base64,${raw[n].toString('base64')}`;
  await p2.setContent(`<style>${font('700Bold', 700)}*{box-sizing:border-box}body{margin:0;width:440px;height:956px;background:${i % 2 ? '#0A0A0B' : '#FF7A33'};overflow:hidden;font-family:B}h1{margin:0;padding:52px 30px 0;font-size:55px;line-height:.98;letter-spacing:-.4px;color:${i % 2 ? '#F5F4F2' : '#1C0C03'};height:196px}.p{margin:0 auto;width:368px;height:800px;border-radius:52px;border:9px solid ${i % 2 ? '#3C3C42' : '#1C0C03'};border-bottom:0;overflow:hidden;background:#0A0A0B}.p img{width:100%;display:block;margin-top:22px}</style><h1>${title}</h1><div class="p"><img src="${img}"></div>`);
  await p2.waitForTimeout(150); await p2.screenshot({ path: `${store}${i + 1}-${n}.png` });
}
// Smaller copies for the website.
const p3 = await t.ctx.newPage(); for (const n of ['today', 'swap', 'time', 'progress']) { await p3.setViewportSize({ width: 268, height: 583 }); await p3.setContent(`<body style="margin:0"><img style="width:268px;display:block" src="data:image/png;base64,${raw[n].toString('base64')}">`); await p3.screenshot({ path: `${site}${n}.jpg`, type: 'jpeg', quality: 84 }); }
await t.close();
