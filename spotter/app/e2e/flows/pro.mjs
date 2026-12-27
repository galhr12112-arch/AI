import { flow, importCsv, onboard, strongCsv } from '../helpers.mjs';
const now = '2026-12-23T18:00:00-05:00';
await flow('pro', { now, dist: 'dist-dev' }, async ({ page, tapOn, sees, check, go, t }) => {
  await onboard(t); await importCsv(t, strongCsv(now));
  await go('/progress'); await sees('29 workouts logged'); await sees('waiting'); // locked, no invented preview
  await go('/settings'); await page.getByRole('switch', { name: 'Preview Pro' }).click(); await page.waitForTimeout(200); await sees('not a purchase');
  await go('/progress'); await sees('is moving'); await tapOn('Last week'); await sees('Hamstrings');
  await go('/checkin'); await tapOn('Drained'); await tapOn('5 h'); await tapOn('Quads'); await tapOn('Save check-in'); await sees('What went into this');
  await go('/checkin'); await page.getByRole('switch', { name: 'Something hurts' }).click(); await sees('Don’t train through pain');
  await go('/coach'); const ask = async (q) => { await page.getByLabel('Message to your coach').fill(q); await tapOn('Send'); await page.waitForTimeout(250); };
  await ask('How is my bench press going?'); await sees('rising');
  await ask('my knee hurts'); await sees('doctor or physio');
  await ask('I only have 25 minutes'); await tapOn('Fit it into 25 minutes'); await sees('minutes after these changes'); await tapOn('Apply changes'); await go('/today');
  check('session is shorter', Number((await page.getByText(/exercises?, about \d+ min/).innerText()).match(/about (\d+)/)[1]) <= 27);
  await go('/data'); const [dl] = await Promise.all([page.waitForEvent('download'), tapOn('Export workouts (CSV)')]);
  const csv = (await import('node:fs')).readFileSync(await dl.path(), 'utf8'); check('export has every set', csv.trim().split('\n').length === 1 + 29 * 9, csv.split('\n').length);
  await importCsv(t, strongCsv(now)); await go('/progress'); await sees('29 workouts logged'); // same file twice changes nothing
});
