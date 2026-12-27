import { flow, onboard } from '../helpers.mjs';
await flow('sound', { now: '2026-12-21T18:00:00-05:00' }, async ({ page, tapOn, check, go, t }) => {
  await page.addInitScript(() => {
    window.__cues = [];
    Object.defineProperty(window, 'speechSynthesis', { value: { speak: (u) => window.__cues.push(`${u.lang}:${u.text}`), cancel() {}, getVoices: () => [], speaking: false, pending: false } });
    const s = OscillatorNode.prototype.start; OscillatorNode.prototype.start = function (w) { window.__cues.push(Math.round(this.frequency.value)); return s.call(this, w); };
  });
  const take = async () => { await page.waitForTimeout(150); return page.evaluate(() => window.__cues.splice(0)); };
  await go('/'); await onboard(t); await tapOn('Start workout'); await page.getByLabel('Weight, lb').fill('185'); await take();
  await tapOn('Log set'); let c = await take();
  check('rest start chimes and says the time', c.includes(523) && c.some((x) => /^en-US:Rest\. \d+ minutes?( \d+ seconds)?\.$/.test(x)), JSON.stringify(c));
  await tapOn('+30 s'); c = await take(); check('says the added time', c.includes('en-US:30 seconds more'), JSON.stringify(c));
  await page.clock.runFor(260_000); c = await take();
  check('10 seconds, three ticks, then the bell', c.indexOf('en-US:10 seconds') < c.indexOf(880) && c.filter((x) => x === 880).length === 3 && c.includes(1568) && c.at(-1).startsWith('en-US:Rest over. Next: '), JSON.stringify(c));
  await tapOn('Log set'); await tapOn('Skip'); await take(); await page.clock.runFor(260_000); c = await take(); check('skipping cancels the cues', !c.length, JSON.stringify(c));
  await go('/settings'); await page.getByRole('switch', { name: 'Spoken cues' }).click(); await page.getByRole('switch', { name: 'Sound effects' }).click(); await page.waitForTimeout(200);
  await go('/today'); await page.getByRole('button', { name: /Resume|Continue/ }).first().click(); await page.waitForTimeout(400); await take(); await tapOn('Log set'); c = await take(); check('both switches mute after a reload', !c.length, JSON.stringify(c));
  await go('/settings'); await page.getByRole('switch', { name: 'Spoken cues' }).click(); await page.getByRole('switch', { name: 'Sound effects' }).click(); await page.waitForTimeout(200);
  await go('/today'); await page.getByRole('button', { name: /Resume|Continue/ }).first().click(); await page.waitForTimeout(400); await tapOn('Finish'); await take(); await tapOn('Finish and save'); c = await take();
  check('finish fanfare', c.includes(1319) && c.some((x) => String(x).startsWith('en-US:Workout complete.')), JSON.stringify(c));
});
