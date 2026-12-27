import { flow, onboard } from '../helpers.mjs';
await flow('core', { now: '2026-12-21T18:00:00-05:00' }, async ({ page, tapOn, sees, check, go, t }) => {
  check('continue is blocked until answered', await (async () => { await tapOn('Build my plan'); return page.getByRole('button', { name: 'Continue' }).isDisabled(); })());
  await go('/'); await onboard(t);
  await sees('Full Body A'); await tapOn('Start workout'); await sees('Barbell Back Squat');
  await tapOn('Log set'); await sees('Enter the weight you used');
  const weight = page.getByLabel('Weight, lb'); await weight.fill('185'); await sees('45 + 25 lb each side');
  await tapOn('Increase Weight'); check('steps by 5 lb', (await weight.inputValue()) === '190'); await tapOn('Decrease Weight');
  await tapOn('Log set'); await sees('How many more good reps'); await tapOn('2 reps left'); await sees('2 left');
  check('next set keeps the weight', (await weight.inputValue()) === '185');
  await page.clock.runFor(200_000); await sees('Ready');
  // Survives a reload mid-workout.
  await page.reload(); await page.waitForTimeout(600); await sees('185 lb ×'); await sees('Set 2 of 4');
  for (let i = 0; i < 3; i++) await tapOn('Log set');
  await sees('Barbell Bench Press'); await page.getByLabel('Weight, lb').fill('155'); await tapOn('Log set');
  // Edit a finished set, then undo it.
  await page.getByRole('button', { name: /^Set 1, done/ }).click(); await sees('Editing set 1'); await page.getByLabel('Reps, reps').fill('9'); await tapOn('Save set'); await sees('155 lb × 9');
  await tapOn('Next exercise'); await sees('Barbell Row'); await tapOn('Exercise options'); await tapOn('Remove from this session'); await sees('Leg Curl');
  await tapOn('Finish'); await sees('5 sets logged'); await tapOn('Finish and save'); await sees('What you did'); await sees('Next time');
  check('volume adds up', (await page.getByText('lb lifted').locator('xpath=preceding-sibling::*').innerText()) === String(185 * 6 * 4 + 155 * 9).replace(/\B(?=(\d{3})+$)/g, ','));
  await tapOn('Done'); await sees('Done for today'); await page.reload(); await page.waitForTimeout(500); await sees('1 of 3 sessions done');
  await go('/history'); await page.getByRole('button', { name: /^Full Body A/ }).click(); await tapOn('Delete workout'); await page.getByRole('button', { name: 'Delete workout' }).last().click(); await page.waitForTimeout(300);
  await go('/history'); await sees('No workouts yet');
  await go('/settings'); await page.getByRole('button', { name: /Erase all data/ }).first().click(); await page.waitForTimeout(300); await page.getByRole('button', { name: 'Erase all data', exact: true }).last().click(); await sees('Build my plan');
  check('nothing left behind', (await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('spotter:doc')).length)) === 0);
});
