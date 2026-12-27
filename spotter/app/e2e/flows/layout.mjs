import { flow, importCsv, onboard, strongCsv } from '../helpers.mjs';
const now = '2026-12-23T18:00:00-05:00';
const ROUTES = ['today', 'plan', 'progress', 'coach', 'library', 'recovery', 'checkin', 'history', 'plan-settings', 'gyms', 'paywall', 'data', 'settings', 'exercise/bench_press', 'auth', 'pick', 'nope'];
await flow('layout', { now, dist: 'dist-dev' }, async ({ page, tapOn, check, go, t }) => {
  await onboard(t); await importCsv(t, strongCsv(now)); await go('/settings'); await page.getByRole('switch', { name: 'Preview Pro' }).click();
  await go('/today'); await tapOn('Start workout'); const w = new URL(page.url()).pathname;
  for (const r of [...ROUTES, w.slice(1)]) { await page.goto(t.url + '/' + r); await page.waitForTimeout(180);
    for (const [width, height] of [[320, 568], [375, 667], [440, 956]]) {
      await page.setViewportSize({ width, height }); await page.waitForTimeout(60);
      const bad = await page.evaluate(() => {
        const out = [], W = innerWidth;
        if (document.documentElement.scrollWidth > W) out.push(`page scrolls sideways ${document.documentElement.scrollWidth}`);
        const inX = (e) => { for (let p = e.parentElement; p; p = p.parentElement) if (/auto|scroll/.test(getComputedStyle(p).overflowX) && p.scrollWidth > p.clientWidth + 1) return true; return false; };
        for (const e of document.querySelectorAll('[role=button],[role=radio],[role=switch],input,textarea,[dir=auto]')) {
          const b = e.getBoundingClientRect(); if (!b.width || !e.checkVisibility?.({ opacityProperty: true }) || inX(e)) continue;
          if (b.right > W + 1 || b.left < -1) out.push(`off screen: ${(e.getAttribute('aria-label') || e.textContent).slice(0, 40)} ${Math.round(b.left)}–${Math.round(b.right)}`);
          if (/button|radio/.test(e.getAttribute('role') ?? '') && b.height < 32 && !e.closest('[data-hit]')) { const s = e.textContent; if (!/History|Check in|Details|All findings|Why this plan|Hide|Show|Edit gyms/.test(s)) out.push(`small target: ${(e.getAttribute('aria-label') || s).slice(0, 40)} ${Math.round(b.height)}px`); }
          if (e.getAttribute('role') === 'button' && !(e.getAttribute('aria-label') || e.textContent).trim()) out.push('button without a name');
        }
        return [...new Set(out)];
      });
      check(`${r} at ${width}`, !bad.length, bad.slice(0, 6).join(' | '));
    } }
});
