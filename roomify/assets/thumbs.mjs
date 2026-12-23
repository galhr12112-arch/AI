// Renders the catalogue pictures with the app's own 3D engine: node thumbs.mjs [ids]. Needs Playwright.
import { createServer } from "node:http"; import { createReadStream, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"; import { createRequire } from "node:module";
const require = createRequire(import.meta.url), { chromium } = require("playwright"), root = new URL("..", import.meta.url).pathname, assets = `${root}server/assets/`, out = `${assets}thumbs/`; mkdirSync(out, { recursive: true });
const built = [...readFileSync(`${root}shared/design.ts`, "utf8").split("const BUILT")[1].split("];")[0].matchAll(/id: "([\w-]+)"/g)].map((m) => m[1]), ids = process.argv.slice(2).length ? process.argv.slice(2) : [...JSON.parse(readFileSync(`${root}shared/furniture.json`, "utf8")).map((m) => m.id), ...built];
const html = readFileSync(`${root}app/src/generated/engine.html`), srv = createServer((q, r) => { if (q.url === "/") return r.writeHead(200, { "Content-Type": "text/html" }).end(html); const f = assets + q.url.slice(1); if (!existsSync(f)) return r.writeHead(404, { "Access-Control-Allow-Origin": "*" }).end(); r.writeHead(200, { "Access-Control-Allow-Origin": "*" }); createReadStream(f).pipe(r); }).listen(0), base = `http://localhost:${srv.address().port}`;
const opts = { args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] };
await Promise.all([0, 1, 2, 3].map(async (k) => {
  const b = await chromium.launch(opts), p = await b.newPage({ viewport: { width: 320, height: 320 } }); p.on("pageerror", (e) => console.error(String(e))); await p.addInitScript(() => { window.__still = true; }); await p.goto(base);
  for (let i = k; i < ids.length; i += 4) { try { const u = await p.evaluate(([id, base]) => window.roomify.engine().studio(id, base, 320, 320), [ids[i], base]); writeFileSync(`${out}${ids[i]}.webp`, Buffer.from(u.split(",")[1], "base64")); } catch (e) { console.error(ids[i], String(e).slice(0, 200)); } }
  await b.close();
})); srv.close(); console.log(ids.length, "thumbnails");
