// Renders the app's own imagery (intro before/after, style previews) with the 3D engine.
// Usage: node render-assets.mjs   (needs playwright; only run when the looks change)
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const sharp = createRequire(new URL("../server/package.json", import.meta.url))("sharp");
const out = new URL("../app/assets/renders/", import.meta.url).pathname;
mkdirSync(out, { recursive: true });
const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
const p = await b.newPage({ viewport: { width: 600, height: 750 } });
await p.addInitScript(() => { window.__still = true; });
await p.goto(new URL("../app/src/generated/engine.html", import.meta.url).href);
const shot = async (name, spec, cam, w, h) => {
  const d = await p.evaluate(async ([spec, cam, w, h]) => {
    await roomify.handle({ type: "background", color: "#dfe3df" });
    await roomify.handle({ type: "room", spec: { width: 4.8, depth: 4.4, height: 2.8, windowWall: "left", time: "day", ...spec } });
    roomify.viewer().setCamera(...cam);
    await new Promise((r) => setTimeout(r, 40));
    roomify.viewer().setCamera(...cam);
    return roomify.viewer().capture(w * 2, h * 2, 0.95);
  }, [spec, cam, w, h]);
  await sharp(Buffer.from(d.split(",")[1], "base64")).resize(w, h).jpeg({ quality: 82, mozjpeg: true }).toFile(`${out}${name}.jpg`);
  console.log(name);
};
const only = process.argv[2];
const hero = [[0.55, 1.5, 3.9], [-0.1, 1.12, -1.6], 50];
if (!only || only === "hero") {
  await shot("before", { room: "bedroom", style: "modern-luxury", plain: true }, hero, 1000, 1250);
  await shot("after", { room: "bedroom", style: "modern-luxury" }, hero, 1000, 1250);
}
const living = [[0.75, 1.45, 3.4], [-0.2, 1.0, -1.7], 50], bed = [[0.7, 1.5, 3.3], [-0.1, 1.0, -1.8], 50], desk = [[0.9, 1.5, 2.9], [0, 1.1, -1.9], 50];
const S = [["modern-luxury", "bedroom", bed], ["minimalist", "living", living], ["scandinavian", "living", living], ["cozy", "living", living, "evening"], ["contemporary", "living", living], ["gaming", "gaming", desk, "evening"], ["futuristic", "living", living], ["industrial", "living", living], ["japanese", "bedroom", bed], ["luxury-hotel", "bedroom", bed, "evening"]];
for (const [style, room, cam, time] of S) if (!only || only === style) await shot(style, { room, style, time: time ?? "day" }, cam, 480, 600);
await b.close();
