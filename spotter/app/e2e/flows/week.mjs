import { flow, onboard } from '../helpers.mjs';
await flow('week', { now: '2026-12-21T09:00:00-05:00' }, async ({ page, tapOn, sees, check, go, t }) => {
  await onboard(t); await page.clock.setSystemTime(new Date('2026-12-23T18:00:00-05:00')); await go('/today');
  await sees('Full Body A didn’t happen'); await page.getByRole('button', { name: /didn’t happen/ }).or(page.getByText('didn’t happen')).first().click(); await sees('Rework your week'); await sees('Moved from Monday');
  await sees('As planned'); check('shows the whole week', (await page.getByText(/^Full Body [ABC]$/).locator('visible=true').count()) >= 3); await tapOn('Use this week'); await sees('Moved from Monday');
  await page.reload(); await page.waitForTimeout(500); await sees('Moved from Monday');
  await go('/today'); check('banner is gone', !(await page.getByText('didn’t happen').count()));
  await go('/plan'); await page.getByRole('button', { name: 'Full Body C' }).first().click().catch(() => page.getByText('Full Body C').first().click()); await sees('Move to'); await page.getByRole('button', { name: /^Sun 27/ }).click(); await page.waitForTimeout(200); await sees('Moved from');
  // Edit a plan day and see it carried into the session.
  await page.getByRole('button', { name: /^Full Body A, \d/ }).click(); await page.getByRole('button', { name: /^Barbell Back Squat/ }).click(); await tapOn('Less Sets'); await tapOn('Close'); await sees('3 × 6–10');
  await tapOn('Add exercise'); await page.getByLabel('Search exercises').fill('hammer'); await page.waitForTimeout(200); await page.getByRole('button', { name: /^Hammer Curl/ }).click(); await sees('8 exercises');
  await go('/plan-settings'); await tapOn('Get stronger'); await tapOn('Tue'); await tapOn('Build new plan'); await sees('4 days a week');
  await go('/gyms'); await tapOn('Add a gym'); await page.getByLabel('Name').fill('Hotel gym'); await tapOn('Dumbbells at home'); await tapOn('Save'); await sees('Hotel gym'); await page.getByRole('button', { name: /^Hotel gym/ }).click(); await tapOn('Train here'); await sees('3 equipment types');
  await go('/library'); await page.getByLabel('Search exercises').fill('barbell bench'); await sees('No matches'); await tapOn('Show all exercises'); await sees('Barbell Bench Press');
});
