import { flow, onboard } from '../helpers.mjs';
await flow('smart', { now: '2026-12-21T18:00:00-05:00' }, async ({ page, tapOn, sees, check, go, t }) => {
  await onboard(t); await tapOn('Start workout'); await tapOn('Swap Barbell Back Squat');
  await sees('Closest match'); await sees('2 free smart changes left');
  await page.getByRole('button', { name: /Closest match/ }).click(); await page.waitForTimeout(300); await sees('Swapped in for Barbell Back Squat');
  await tapOn('Adjust this session'); await tapOn('I’m short on time'); await tapOn('25 min'); await sees('minutes after these changes');
  const mins = Number((await page.getByText(/About \d+ minutes after/).innerText()).match(/\d+/)[0]); check('fits the time', mins <= 26, mins);
  await tapOn('Apply changes'); await sees('Fitted to 25 minutes'); await tapOn('Undo'); check('undo clears', !(await page.getByText('Fitted to 25 minutes').count()));
  // Allowance used up: ranked swaps lock, but lighter days, manual picks and "later" never do.
  await page.getByRole('button', { name: /^Swap / }).first().click(); await sees('used this week’s 2 free smart changes'); await sees('Come back to it later');
  await page.getByRole('button', { name: /Choose from the library/ }).click(); await page.waitForTimeout(400); await page.getByRole('button', { name: /^Leg Press/ }).first().click(); await page.waitForTimeout(400); await sees('Leg Press');
  await tapOn('Adjust this session'); await tapOn('I’m more tired than usual'); await tapOn('Apply changes'); await sees('Lightened');
  await tapOn('Adjust this session'); await tapOn('The gym is packed'); await tapOn('Apply changes'); await sees('free smart changes for this week'); await sees('nothing can be bought here');
  check('no developer switch in production', !(await page.getByText('Developer').count()));
  await go('/settings'); check('no Pro preview in production', !(await page.getByText('Preview Pro').count()));
  check('still on the free plan', await page.getByText('Free plan').count() > 0);
  await go('/today'); await tapOn('Resume'); await tapOn('Finish'); await sees('Nothing logged yet'); await tapOn('Discard workout'); await tapOn('Discard'); await sees('Start workout'); await sees('Barbell Back Squat');
});
