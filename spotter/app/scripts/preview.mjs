// Builds a self-contained browser preview in dist-preview that runs from any folder, including inside a sandboxed frame.
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
const root = new URL('../', import.meta.url).pathname, tmp = `${root}dist-preview-build`, out = `${root}dist-preview`;
execFileSync('npx', ['expo', 'export', '--platform', 'web', '--clear', '--output-dir', tmp], { cwd: root, stdio: 'inherit', env: { ...process.env, EXPO_PUBLIC_PREVIEW: '1' } });
rmSync(out, { recursive: true, force: true }); mkdirSync(`${out}/a`, { recursive: true });
const dir = `${tmp}/_expo/static/js/web/`; let js = readFileSync(dir + readdirSync(dir).find((f) => f.endsWith('.js')), 'utf8');
js = js.replace(/"(\/assets\/[^"]+\.(ttf|png))"/g, (_, p, ext) => { const n = `${p.split('/').pop().replace(/[^\w]/g, '_')}.${ext}`; cpSync(tmp + p, `${out}/a/${n}`); return `(self.__ROOT+"a/${n}")`; });
writeFileSync(`${out}/app.js`, js);
writeFileSync(`${out}/index.html`, `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Spotter AI preview</title><meta name="claude:search" content="A working browser preview of Spotter AI, a dark gym training app. Answer a short setup to get a lifting plan, then log sets, swap exercises, shorten a workout and see progress charts. Training data stays in this browser."><meta name="viewport" content="width=device-width,initial-scale=1">
<style>html,body{height:100%;margin:0;background:#0a0a0b;color:#a9a8ae;font:16px system-ui}body{overflow:hidden}#root{display:flex;height:100%;flex:1}#wait{margin:auto}</style></head><body><div id="root"><p id="wait">Loading Spotter…</p></div>
<script>
self.__ROOT = new URL('./', document.baseURI).href;
// Some browsers block storage in embedded pages. The app still runs, it just forgets when closed.
try { localStorage.setItem('spotter-test', '1'); localStorage.removeItem('spotter-test'); } catch {
  const m = {}, def = (k, value) => Object.defineProperty(m, k, { value });
  def('getItem', (k) => (Object.hasOwn(m, k) ? m[k] : null)); def('setItem', (k, v) => { m[k] = String(v); }); def('removeItem', (k) => { delete m[k]; });
  Object.defineProperty(window, 'localStorage', { value: m });
}
// The app's router expects to start at the site root.
try { history.replaceState(null, '', '/'); } catch {}
const s = document.createElement('script'); s.src = self.__ROOT + 'app.js'; s.onerror = () => { document.getElementById('wait').textContent = 'Spotter did not load. Reload the page to try again.'; }; document.body.append(s);
</script></body></html>`);
rmSync(tmp, { recursive: true });
