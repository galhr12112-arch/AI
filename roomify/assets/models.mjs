// Turns the original product models into files a phone can load.
// Source: Amazon Berkeley Objects (CC BY 4.0). Usage: node models.mjs <folder with original glb files> [id...]
import { spawn } from "node:child_process";
import { mkdirSync, readFileSync, statSync, writeFileSync, existsSync } from "node:fs";
import { Logger, NodeIO, Primitive } from "@gltf-transform/core";
import { ALL_EXTENSIONS, EXTMeshoptCompression, EXTTextureWebP, KHRMeshQuantization } from "@gltf-transform/extensions";
import { dedup, dequantize, flatten, join, prune, quantize, reorder, simplify, unpartition, weld } from "@gltf-transform/functions";
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from "meshoptimizer";
import draco3d from "draco3dgltf";
import sharp from "sharp";

const here = new URL(".", import.meta.url).pathname, src = process.argv[2], list = JSON.parse(readFileSync(here + "source.json", "utf8"));
const only = process.argv.slice(3).filter((a) => !a.startsWith("--")), part = process.argv.find((a) => a.startsWith("--part="))?.slice(7);
const WALL = new Set(["mirror", "clock", "art"]), SMALL = new Set(["vase", "planter", "table-lamp", "clock", "art", "mirror", "pendant"]), out = here + "../server/assets/models/", tmp = here + ".meta/";
mkdirSync(out, { recursive: true }); mkdirSync(tmp, { recursive: true });

if (!part && !only.length) {
  const N = 4;
  await Promise.all(Array.from({ length: N }, (_, i) => new Promise((ok, no) => spawn(process.execPath, [here + "models.mjs", src, `--part=${i}/${N}`], { stdio: "inherit" }).on("exit", (c) => (c ? no(new Error("part failed")) : ok())))));
} else {
  await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
  const io = new NodeIO().setLogger(new Logger(Logger.Verbosity.WARN)).registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder, "meshopt.encoder": MeshoptEncoder, "draco3d.decoder": await draco3d.createDecoderModule() });
  const [k, n] = (part ?? "0/1").split("/").map(Number);
  for (const item of list.filter((x, i) => (only.length ? only.includes(x.id) : i % n === k))) await one(io, item).catch((e) => { console.error(item.id, e); process.exitCode = 1; });
}
if (!part) {
  const all = list.filter((x) => existsSync(`${tmp}${x.id}.json`)).map((x) => JSON.parse(readFileSync(`${tmp}${x.id}.json`, "utf8")));
  writeFileSync(here + "../shared/furniture.json", "[\n" + all.map((x) => JSON.stringify(x)).join(",\n") + "\n]\n");
  console.log(`${all.length} models, ${(all.reduce((s, x) => s + statSync(`${out}${x.id}.glb`).size, 0) / 1e6).toFixed(1)} MB`);
}

async function one(io, item) {
  const doc = (await io.read(`${src}/${item.id}.glb`)).setLogger(new Logger(Logger.Verbosity.ERROR)), root = doc.getRoot();
  const small = SMALL.has(item.kind), flat = item.kind === "rug" || item.kind === "art";
  for (const a of root.listAnimations()) a.dispose();
  await doc.transform(dequantize(), flatten(), dedup(), join({ keepNamed: false }), weld());
  const tris = () => root.listMeshes().flatMap((m) => m.listPrimitives()).reduce((s, p) => s + (p.getIndices()?.getCount() ?? 0) / 3, 0);
  const want = flat ? 1500 : small ? 7000 : 15000, before = tris();
  if (before > want) await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: want / before, error: 0.0016, lockBorder: false }));
  // Put every item on a common footing: centred, standing on zero, or with its back on zero for wall pieces.
  const pos = [];
  for (const node of root.listNodes()) { const m = node.getMesh(); if (m) { const w = node.getWorldMatrix(); for (const p of m.listPrimitives()) { bake(p, w); pos.push(p); } } }
  const scene = root.listScenes()[0], mesh = doc.createMesh(item.id), old = root.listNodes();
  for (const p of pos) mesh.addPrimitive(p);
  for (const o of old) o.dispose();
  scene.addChild(doc.createNode(item.id).setMesh(mesh));
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9], v = [];
  const each = (f) => { for (const p of pos) { const a = p.getAttribute("POSITION"); for (let i = 0; i < a.getCount(); i++) { a.getElement(i, v); f(v, a, i); } } };
  each((q) => { for (let c = 0; c < 3; c++) { lo[c] = Math.min(lo[c], q[c]); hi[c] = Math.max(hi[c], q[c]); } });
  const wall = WALL.has(item.kind), dx = -(lo[0] + hi[0]) / 2, dy = wall ? -(lo[1] + hi[1]) / 2 : item.kind === "pendant" ? -hi[1] : -lo[1], dz = wall ? -lo[2] : -(lo[2] + hi[2]) / 2;
  each((q, a, i) => a.setElement(i, [q[0] + dx, q[1] + dy, q[2] + dz]));
  // Light is stored per vertex, so wide flat boards need some vertices in the middle.
  const cell = flat ? 0.2 : small ? 0.09 : 0.13;
  for (const p of pos) tessellate(doc, p, cell);
  const colour = await average(pos);
  for (const m of root.listMaterials()) { m.setName(""); }
  for (const t of root.listTextures()) {
    const slots = root.listMaterials().flatMap((m) => [m.getBaseColorTexture() === t && "base", m.getNormalTexture() === t && "normal", (m.getMetallicRoughnessTexture() === t || m.getOcclusionTexture() === t) && "orm", m.getEmissiveTexture() === t && "base"]).filter(Boolean);
    const size = slots.includes("base") ? (small ? 768 : 1024) : slots.includes("normal") ? (small ? 512 : 1024) : 512;
    const img = sharp(Buffer.from(t.getImage())).resize(size, size, { fit: "inside", withoutEnlargement: true });
    t.setImage(new Uint8Array(await img.webp({ quality: slots.includes("normal") ? 78 : slots.includes("base") ? 80 : 68, effort: 5 }).toBuffer())).setMimeType("image/webp");
  }
  doc.createExtension(EXTTextureWebP).setRequired(true);
  await doc.transform(prune(), dedup(), unpartition(), reorder({ encoder: MeshoptEncoder }), quantize({ quantizePosition: 14, quantizeNormal: 10, quantizeTexcoord: 13 }));
  doc.createExtension(KHRMeshQuantization); doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.FILTER });
  await io.write(`${out}${item.id}.glb`, doc);
  let verts = 0; for (const p of pos) verts += p.getAttribute("POSITION").getCount();
  const meta = { id: item.id, kind: item.kind, name: item.name, size: hi.map((h, i) => Math.round((h - lo[i]) * 1000) / 1000), color: colour, verts };
  writeFileSync(`${tmp}${item.id}.json`, JSON.stringify(meta));
  console.log(item.id, `${before | 0} > ${tris() | 0} tris`, verts, "verts", (statSync(`${out}${item.id}.glb`).size / 1024) | 0, "KB");
}

function bake(p, m) {
  const P = p.getAttribute("POSITION"), N = p.getAttribute("NORMAL"), a = [];
  for (let i = 0; i < P.getCount(); i++) { P.getElement(i, a); P.setElement(i, [m[0] * a[0] + m[4] * a[1] + m[8] * a[2] + m[12], m[1] * a[0] + m[5] * a[1] + m[9] * a[2] + m[13], m[2] * a[0] + m[6] * a[1] + m[10] * a[2] + m[14]]); }
  if (N) for (let i = 0; i < N.getCount(); i++) { N.getElement(i, a); const x = m[0] * a[0] + m[4] * a[1] + m[8] * a[2], y = m[1] * a[0] + m[5] * a[1] + m[9] * a[2], z = m[2] * a[0] + m[6] * a[1] + m[10] * a[2], l = Math.hypot(x, y, z) || 1; N.setElement(i, [x / l, y / l, z / l]); }
}

/** Splits the longest edges until none is longer than the cell size. Shared edges split the same way, so no cracks open. */
function tessellate(doc, p, cell) {
  if (p.getMode() !== Primitive.Mode.TRIANGLES) return;
  const names = p.listSemantics(), acc = names.map((n) => p.getAttribute(n)), size = acc.map((a) => a.getElementSize()), data = acc.map((a) => { const o = [], e = []; for (let i = 0; i < a.getCount(); i++) { a.getElement(i, e); o.push(...e.slice(0, a.getElementSize())); } return o; });
  const pi = names.indexOf("POSITION"), ni = names.indexOf("NORMAL"), ix = p.getIndices(); let count = acc[0].getCount();
  let tri = []; for (let i = 0; i < ix.getCount(); i++) tri.push(ix.getScalar(i));
  const P = data[pi], len = (a, b) => Math.hypot(P[a * 3] - P[b * 3], P[a * 3 + 1] - P[b * 3 + 1], P[a * 3 + 2] - P[b * 3 + 2]);
  const start = count;
  for (let pass = 0; pass < 7; pass++) {
    const mids = new Map(), next = []; let split = 0;
    const mid = (a, b) => { const k = a < b ? a * 1e7 + b : b * 1e7 + a; let m = mids.get(k); if (m === undefined) { m = count++; mids.set(k, m); data.forEach((d, j) => { const s = size[j], v = []; for (let c = 0; c < s; c++) v.push((d[a * s + c] + d[b * s + c]) / 2); if (j === ni) { const l = Math.hypot(...v) || 1; v.forEach((_, c) => (v[c] /= l)); } d.push(...v); }); } return m; };
    for (let i = 0; i < tri.length; i += 3) {
      const t = [tri[i], tri[i + 1], tri[i + 2]], long = t.map((a, j) => len(a, t[(j + 1) % 3]) > cell), n = long.filter(Boolean).length;
      if (!n || count > start + 9000) { next.push(...t); continue; }
      split++;
      if (n === 3) { const [a, b, c] = t, d = mid(a, b), e = mid(b, c), f = mid(c, a); next.push(a, d, f, d, b, e, f, e, c, d, e, f); }
      else { const j = n === 1 ? long.indexOf(true) : long.indexOf(false) === 0 ? 1 : long.indexOf(false) === 1 ? 2 : 0, [a, b, c] = [t[j], t[(j + 1) % 3], t[(j + 2) % 3]], d = mid(a, b); if (n === 1) next.push(a, d, c, d, b, c); else { const e = mid(b, c); next.push(a, d, c, d, b, e, d, e, c); } }
    }
    tri = next; if (!split) break;
  }
  if (count === start) return;
  acc.forEach((a, j) => p.setAttribute(names[j], a.clone().setArray(new Float32Array(data[j])).setNormalized(false)));
  p.setIndices(ix.clone().setArray(count > 65535 ? new Uint32Array(tri) : new Uint16Array(tri)));
}

/** Average visible colour, weighted by surface area: used to match furniture to a photo. */
async function average(prims) {
  const s = [0, 0, 0]; let w = 0;
  for (const p of prims) {
    const m = p.getMaterial(), t = m?.getBaseColorTexture(), f = m?.getBaseColorFactor() ?? [1, 1, 1, 1], P = p.getAttribute("POSITION"), U = p.getAttribute("TEXCOORD_0"), I = p.getIndices();
    const img = t && (await sharp(Buffer.from(t.getImage())).resize(256, 256, { fit: "fill" }).removeAlpha().toColourspace("srgb").raw().toBuffer({ resolveWithObject: true }));
    const e = [[], [], []], u = [];
    for (let i = 0; i < I.getCount(); i += 3) {
      for (let k = 0; k < 3; k++) P.getElement(I.getScalar(i + k), e[k]);
      const a = e[1].map((v, k) => v - e[0][k]), b = e[2].map((v, k) => v - e[0][k]), area = Math.hypot(a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]);
      let c = f.slice(0, 3);
      if (img && U) { let x = 0, y = 0; for (let k = 0; k < 3; k++) { U.getElement(I.getScalar(i + k), u); x += u[0] / 3; y += u[1] / 3; } const q = (((Math.floor((y - Math.floor(y)) * 256) & 255) * 256) + (Math.floor((x - Math.floor(x)) * 256) & 255)) * img.info.channels; c = [0, 1, 2].map((k) => (img.data[q + k] / 255) ** 2.2 * f[k]); }
      for (let k = 0; k < 3; k++) s[k] += c[k] * area; w += area;
    }
  }
  return "#" + s.map((v) => Math.round(Math.min(1, v / w) ** (1 / 2.2) * 255).toString(16).padStart(2, "0")).join("");
}
