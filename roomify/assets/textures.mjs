// Floors, walls and cloth from Poly Haven (CC0). Usage: node textures.mjs
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import sharp from "sharp";
const BASE = "https://huggingface.co/datasets/hanshuo123i/polyhaven-textures-1k/resolve/main", out = new URL("../server/assets/textures/", import.meta.url).pathname;
mkdirSync(out, { recursive: true });
// id, source, width of the picture in metres, wanted average colour (keeps the grain, shifts the tone), contrast, roughness multiplier
const LIST = [
  ["oak", "laminate_floor_03", 1.9, "#b48a5e", 1, 0.8], ["pale-oak", "laminate_floor_02", 1.6, "#cdb79b", 0.9, 0.85], ["walnut", "wood_floor", 1.9, "#6d4a33", 1.1, 0.75], ["herringbone", "herringbone_parquet", 1.5, "#a87c52", 1, 0.8],
  ["concrete", "plastered_wall_04", 3, "#a9a7a2", 1.2, 0.8], ["marble", "marble_01", 3.2, "#dcd8d0", 0.7, 0.3], ["tatami", "tatami_mat", 1.8, null, 1, 1], ["carpet", "curly_teddy_natural", 0.5, "#cfc6b8", 0.9, 1], ["gloss", "terrazzo_tiles", 2, "#dfe1e1", 0.6, 0.2],
  ["plaster", "painted_plaster_wall", 2.5, "#ffffff", 0.8, 1], ["brick", "red_brick_03", 1.6, null, 1, 1], ["white-brick", "whitewashed_brick", 2.4, "#d9d3ca", 0.9, 1], ["paint", "beige_wall_001", 1.2, "#ffffff", 0.5, 1], ["wood", "european_walnut_veneer_04", 1.2, "#7d583d", 1.5, 0.7], ["linen", "rough_linen", 0.35, "#ffffff", 1, 1],
];
const names = JSON.parse(await (await fetch("https://huggingface.co/api/datasets/hanshuo123i/polyhaven-textures-1k")).text()).siblings.map((s) => s.rfilename);
const get = async (dir, tag) => { const f = names.find((n) => n.startsWith(dir + "/") && n.includes(tag)); const r = await fetch(`${BASE}/${f}`); if (!r.ok) throw new Error(`${f}: ${r.status}`); return Buffer.from(await r.arrayBuffer()); };
const lin = (v) => v ** 2.2, hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255), meta = {};
await Promise.all(LIST.map(async ([id, dir, metres, want, contrast, rough]) => {
  const [c, n, r] = await Promise.all([get(dir, "_dif"), get(dir, "_nor_gl"), get(dir, "_rough")]);
  const { data, info } = await sharp(c).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const mean = [0, 0, 0]; for (let i = 0; i < data.length; i += 3) for (let k = 0; k < 3; k++) mean[k] += lin(data[i + k] / 255); mean.forEach((v, k) => (mean[k] = v / (data.length / 3)));
  const target = want ? hex(want).map(lin) : mean, o = Buffer.alloc(data.length), sum = [0, 0, 0];
  for (let i = 0; i < data.length; i += 3) for (let k = 0; k < 3; k++) { const v = Math.min(1, Math.max(0, target[k] * (1 + (lin(data[i + k] / 255) / mean[k] - 1) * contrast))); sum[k] += v; o[i + k] = Math.round(v ** (1 / 2.2) * 255); }
  await sharp(o, { raw: { width: info.width, height: info.height, channels: 3 } }).webp({ quality: 80 }).toFile(`${out}${id}.webp`);
  await sharp(n).webp({ quality: 80 }).toFile(`${out}${id}-n.webp`);
  await sharp(r).greyscale().linear(rough, 0).resize(512).webp({ quality: 70 }).toFile(`${out}${id}-r.webp`);
  meta[id] = { metres, color: "#" + sum.map((v) => Math.round((v / (o.length / 3)) ** (1 / 2.2) * 255).toString(16).padStart(2, "0")).join("") };
}));
writeFileSync(new URL("../shared/textures.json", import.meta.url), JSON.stringify(Object.fromEntries(LIST.map(([id]) => [id, meta[id]])), null, 1) + "\n");
console.log(meta);
