// Static server with single-page fallback, for testing the exported web build.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
const T = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.ttf': 'font/ttf', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };
export const serve = (root, port = 0) => new Promise((ok) => {
  const s = createServer(async (q, r) => {
    const p = normalize(decodeURIComponent(new URL(q.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
    let f = join(root, p), body;
    try { body = await readFile(f); } catch { if (extname(p) && extname(p) !== '.html') { r.writeHead(404).end(); return; } f = join(root, 'index.html'); body = await readFile(f); }
    r.writeHead(200, { 'content-type': T[extname(f)] ?? 'application/octet-stream' }).end(body);
  }).listen(port, '127.0.0.1', () => ok({ url: `http://127.0.0.1:${s.address().port}`, close: () => s.close() }));
});
