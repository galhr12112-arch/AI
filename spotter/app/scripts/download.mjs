// Builds the one-file edition into dist-download: `node scripts/download.mjs`. The file opens from disk, with no server and no connection.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
const root = new URL('../', import.meta.url).pathname, tmp = `${root}dist-download-build`, out = `${root}dist-download`;
execFileSync('npx', ['expo', 'export', '--platform', 'web', '--clear', '--output-dir', tmp], { cwd: root, stdio: 'inherit', env: { ...process.env, EXPO_PUBLIC_EDITION: 'download', EXPO_PUBLIC_SUPABASE_URL: '', EXPO_PUBLIC_SUPABASE_ANON_KEY: '', EXPO_PUBLIC_SENTRY_DSN: '' } });
rmSync(out, { recursive: true, force: true }); mkdirSync(out);
const dir = `${tmp}/_expo/static/js/web/`; let js = readFileSync(dir + readdirSync(dir).find((f) => f.endsWith('.js')), 'utf8');
js = js.replace(/"(\/assets\/[^"]+\.(ttf|png))"/g, (_, p, ext) => `"data:${ext === 'ttf' ? 'font/ttf' : 'image/png'};base64,${readFileSync(tmp + p).toString('base64')}"`);
// Browsers don't let a page opened from disk change its address, so the router gets its own history.
js = js.replace(/\bwindow\.history\b/g, 'window.__history').replace(/\bwindow\.location\b/g, 'window.__location').replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');
const icon = readFileSync(`${root}../brand/mark.svg`).toString('base64');
writeFileSync(`${out}/Set-by-Set-Tracker.html`, `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Set by Set Tracker</title><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:image/svg+xml;base64,${icon}">
<style>html,body{height:100%;margin:0;background:#0a0a0b;color:#a9a8ae;font:16px system-ui}body{overflow:hidden}#root{display:flex;height:100%;flex:1}#wait{margin:auto;padding:24px;max-width:36ch}</style></head><body><div id="root"><p id="wait">Opening Set by Set Tracker…</p></div>
<script>
(() => {
  let entries = [{ state: null, url: new URL('https://app.local/') }], at = 0;
  const loc = {}; for (const p of ['href', 'pathname', 'search', 'hash', 'origin', 'host', 'hostname', 'protocol']) Object.defineProperty(loc, p, { get: () => entries[at].url[p], set() {} });
  Object.assign(loc, { toString: () => entries[at].url.href, reload: () => location.reload(), assign() {}, replace() {} });
  const to = (u) => new URL(u ?? '', entries[at].url);
  window.__location = loc;
  window.__history = {
    get state() { return entries[at].state; }, get length() { return entries.length; },
    pushState(state, _, u) { entries = [...entries.slice(0, at + 1), { state, url: to(u) }]; at++; },
    replaceState(state, _, u) { entries[at] = { state, url: to(u) }; },
    go(n) { const i = at + n; if (!n || i < 0 || i >= entries.length) return; setTimeout(() => { at = i; window.dispatchEvent(new PopStateEvent('popstate', { state: entries[at].state })); }); },
    back() { this.go(-1); }, forward() { this.go(1); },
  };
  try { localStorage.setItem('sbs-test', '1'); localStorage.removeItem('sbs-test'); }
  catch { document.getElementById('wait').textContent = 'This browser is blocking saved data for this file, so your workouts could not be kept. Open the file in Chrome or Edge, outside a private window.'; window.__blocked = true; }
})();
</script><script>if (!window.__blocked) {${js}
}</script></body></html>`);
rmSync(tmp, { recursive: true });
