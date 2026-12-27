// Runs every flow at once against exported builds: `npm run e2e` (builds first) or `node e2e/run.mjs [name…]`.
import { spawn } from 'node:child_process';
import { readdirSync } from 'node:fs';
const dir = new URL('./flows/', import.meta.url).pathname, only = process.argv.slice(2);
const flows = readdirSync(dir).filter((f) => f.endsWith('.mjs') && (!only.length || only.some((o) => f.includes(o))));
const queue = [...flows]; let failed = 0;
const worker = async () => { for (let f; (f = queue.shift()); ) await new Promise((ok) => { let out = ''; const t = Date.now(), p = spawn(process.execPath, [dir + f]); p.stdout.on('data', (d) => (out += d)); p.stderr.on('data', (d) => (out += d)); p.on('close', (c) => { if (c) failed++; console.log(`${c ? 'FAIL' : 'ok  '} ${f} ${((Date.now() - t) / 1000).toFixed(1)}s\n${out.trimEnd()}`); ok(); }); }); };
await Promise.all([worker(), worker(), worker(), worker()]);
console.log(failed ? `${failed} flow(s) failed` : 'All flows passed'); process.exit(failed ? 1 : 0);
