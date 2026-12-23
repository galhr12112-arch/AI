// Renders the app's own pictures (home before/after, style previews) with the 3D engine.
// Usage: node viewer/render-assets.mjs [draft] [names]   (needs Playwright and tsx; only run when the looks change)
import { execFileSync } from "node:child_process"; import { createServer } from "node:http"; import { createReadStream, existsSync, mkdirSync, readFileSync } from "node:fs"; import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright"), root = new URL("..", import.meta.url).pathname, sharp = createRequire(`${root}server/package.json`)("sharp");
const args = process.argv.slice(2), draft = args[0] === "draft" && !!args.shift(), out = draft ? process.env.OUT ?? "/tmp/" : `${root}app/assets/renders/`; mkdirSync(out, { recursive: true });
const jobs = JSON.parse(execFileSync("node", ["--import", "tsx", "--input-type=module", "-e", `
import { furnish, newItemId } from "${root}shared/design.ts";
const win = [{ wall: "left", x: 0.1, y: 0.35, w: 2.2, h: 2.0 }], bed = { x: 0.95, y: 1.4, z: 2.15, yaw: 0.27, pitch: -0.1, fov: 64 }, live = { x: 1.15, y: 1.4, z: 2.15, yaw: 0.34, pitch: -0.12, fov: 66 };
const make = (name, room, style, time, view, w, h) => ({ name, w, h, design: { ...furnish(room, style, [4.8, 4.8, 2.75], win), time, view } });
const after = make("after", "bedroom", "modern-luxury", "day", bed, 1000, 1250), before = structuredClone(after); before.name = "before";
Object.assign(before.design, { wall: { finish: "paint", color: "#d9d5cb" }, accent: null, floor: { finish: "carpet" }, curtains: null, items: before.design.items.filter((i) => ["bed", "nightstand"].some((k) => i.model.includes(k))).slice(0, 2).map((i) => ({ ...i, model: i.model.includes("nightstand") ? "chevron-nightstand" : "iron-bed" })) });
console.log(JSON.stringify([before, after, ...[["modern-luxury", "bedroom", "evening", bed], ["minimalist", "living", "day", live], ["scandinavian", "living", "day", live], ["cozy", "living", "evening", live], ["contemporary", "living", "day", live], ["gaming", "gaming", "evening", bed], ["futuristic", "living", "day", live], ["industrial", "living", "evening", live], ["japanese", "bedroom", "day", bed], ["luxury-hotel", "bedroom", "evening", bed]].map(([s, r, t, v]) => make(s, r, s, t, v, 480, 600))]));`], { cwd: `${root}server`, maxBuffer: 1e8 }).toString()).filter((j) => !args.length || args.includes(j.name));
const html = readFileSync(`${root}app/src/generated/engine.html`), srv = createServer((q, r) => { if (q.url === "/") return r.writeHead(200, { "Content-Type": "text/html" }).end(html); const f = `${root}server/assets/${q.url.slice(1)}`; if (!existsSync(f)) return r.writeHead(404, { "Access-Control-Allow-Origin": "*" }).end(); r.writeHead(200, { "Access-Control-Allow-Origin": "*" }); createReadStream(f).pipe(r); }).listen(0), base = `http://localhost:${srv.address().port}`;
const opts = { args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] }; // a browser per worker: pages of one browser share one graphics thread
await Promise.all([0, 1, 2, 3].map(async () => {
  const b = await chromium.launch(opts);
  for (let j; (j = jobs.shift()); ) {
    const p = await b.newPage({ viewport: { width: 320, height: 400 } }); p.setDefaultTimeout(0); p.on("pageerror", (e) => console.error(j.name, String(e))); await p.addInitScript(() => { window.__still = true; }); await p.goto(base);
    const u = await p.evaluate(async ([d, base, w, h, draft]) => { const e = window.roomify.engine(); await e.setDesign(d, base); return e.capture(w, h, { rounds: draft ? 100 : 160, samples: draft ? 1 : 10, q: 0.95, view: d.view }); }, [j.design, base, draft ? 400 : j.w, draft ? 500 : j.h, draft]);
    await sharp(Buffer.from(u.split(",")[1], "base64")).jpeg({ quality: 82, mozjpeg: true }).toFile(`${out}${j.name}.jpg`); console.log(j.name); await p.close();
  }
  await b.close();
}));
srv.close();
