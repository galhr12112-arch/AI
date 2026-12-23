import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { MeshBVH } from "three-mesh-bvh";
import { isBuilt, modelById } from "../../shared/design";
import TEX from "../../shared/textures.json";

export type Surface = keyof typeof TEX;
export interface Part { geo: THREE.BufferGeometry; mat: THREE.MeshStandardMaterial; bvh: MeshBVH; verts: number }

/** Loads models and textures once and shares them. */
export class Kit {
  private gltf: GLTFLoader;
  private img = new THREE.TextureLoader();
  private models = new Map<string, Promise<Part[]>>();
  private tex = new Map<string, Promise<THREE.Texture>>();
  constructor(private base: string, private aniso: number) { this.gltf = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder); this.img.setCrossOrigin("anonymous"); }
  url(p: string) { return `${this.base}/${p}`; }

  texture(name: string, srgb: boolean) {
    let t = this.tex.get(name);
    if (!t) {
      t = this.img.loadAsync(/^(https?:|data:|blob:)/.test(name) ? name : this.url(`textures/${name}.webp`)).then((x) => { x.wrapS = x.wrapT = THREE.RepeatWrapping; x.anisotropy = this.aniso; x.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; return x; });
      this.tex.set(name, t); t.catch(() => this.tex.delete(name));
    }
    return t;
  }
  /** A real scanned surface. Its picture repeats every `metres`, so geometry using it needs uv in metres. */
  async surface(id: Surface, o: { tint?: string; plain?: boolean; bump?: number } = {}) {
    const [map, normalMap, roughnessMap] = await Promise.all([this.texture(id, true), this.texture(`${id}-n`, false), this.texture(`${id}-r`, false)]), k = 1 / TEX[id].metres;
    const own = (t: THREE.Texture) => { const c = t.clone(); c.repeat.set(k, k); return c; };
    const m = new THREE.MeshStandardMaterial({ map: o.plain ? null : own(map), normalMap: own(normalMap), roughnessMap: own(roughnessMap), roughness: 1, metalness: 0, normalScale: new THREE.Vector2(o.bump ?? 1, o.bump ?? 1) });
    if (o.tint) { const c = new THREE.Color(o.tint); if (!o.plain) { const a = new THREE.Color(TEX[id].color); c.setRGB(Math.min(2.2, c.r / Math.max(a.r, 0.02)), Math.min(2.2, c.g / Math.max(a.g, 0.02)), Math.min(2.2, c.b / Math.max(a.b, 0.02))); } m.color.copy(c); }
    return m;
  }

  model(id: string): Promise<Part[]> {
    let p = this.models.get(id);
    if (!p) { p = isBuilt(id) ? build(this, id) : this.load(id); this.models.set(id, p); p.catch(() => this.models.delete(id)); }
    return p;
  }
  private async load(id: string): Promise<Part[]> {
    const g = await this.gltf.loadAsync(this.url(`models/${id}.glb`)), out: Part[] = [];
    g.scene.updateMatrixWorld(true);
    g.scene.traverse((o) => {
      const m = o as THREE.Mesh; if (!m.isMesh) return;
      const geo = plain(m.geometry, m.matrixWorld), mat = (m.material as THREE.MeshStandardMaterial).clone(); mat.vertexColors = false;
      for (const t of [mat.map, mat.normalMap, mat.roughnessMap]) if (t) t.anisotropy = this.aniso;
      if (modelById(id)?.kind === "plant") { mat.side = THREE.DoubleSide; if (mat.transparent) { mat.transparent = false; mat.alphaTest = 0.5; } }
      out.push(part(geo, mat));
    });
    const kind = modelById(id)?.kind; if (kind === "bed") out.push(...(await bedding(this, id, out))); if (kind === "bookshelf") out.push(...shelve(id, out));
    return out;
  }
}
export const part = (geo: THREE.BufferGeometry, mat: THREE.MeshStandardMaterial): Part => ({ geo, mat, bvh: new MeshBVH(geo, { indirect: true }), verts: geo.getAttribute("position").count });

/** Unpacks compressed attributes into plain floats and applies the node transform. */
function plain(g: THREE.BufferGeometry, m: THREE.Matrix4) {
  const out = new THREE.BufferGeometry();
  for (const [n, size] of [["position", 3], ["normal", 3], ["uv", 2]] as const) {
    const a = g.getAttribute(n); if (!a) continue;
    const f = new Float32Array(a.count * size); for (let i = 0; i < a.count; i++) for (let c = 0; c < size; c++) f[i * size + c] = a.getComponent(i, c);
    out.setAttribute(n, new THREE.BufferAttribute(f, size));
  }
  if (g.index) out.setIndex(g.index.clone()); out.applyMatrix4(m); if (!out.getAttribute("normal")) out.computeVertexNormals();
  return out;
}

// ---- pieces without a scanned product ----
/** A softly rounded box with uv in metres and enough vertices to hold light. */
export function slab(w: number, h: number, d: number, x = 0, y = 0, z = 0, r = 0.004, cell = 0.14) {
  const s = [w, h, d].map((v) => Math.max(1, Math.min(24, Math.ceil(v / cell)))) as [number, number, number], e = Math.min(r, w / 2.01, h / 2.01, d / 2.01);
  const core = r > 0.012 ? new RoundedBoxGeometry(w, h, d, 3, e) : bevel(w, h, d, e, s), p = core.getAttribute("position"), n = core.getAttribute("normal"), uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) { const nx = Math.abs(n.getX(i)), ny = Math.abs(n.getY(i)), nz = Math.abs(n.getZ(i)); const [u, v] = nx > ny && nx > nz ? [p.getZ(i), p.getY(i)] : ny > nz ? [p.getX(i), p.getZ(i)] : [p.getX(i), p.getY(i)]; uv[i * 2] = u + x * 0.37 + z; uv[i * 2 + 1] = v + y; }
  const g = core.index ? core : core; g.setAttribute("uv", new THREE.BufferAttribute(uv, 2)); g.translate(x, y, z);
  for (const k of Object.keys(g.attributes)) if (!["position", "normal", "uv"].includes(k)) g.deleteAttribute(k);
  g.clearGroups();
  return g;
}
/** Flat faces plus a fine chamfer that catches the light along every edge. */
function bevel(w: number, h: number, d: number, e: number, s: [number, number, number]) {
  const pos: number[] = [], nor: number[] = [], idx: number[] = [], H = [w / 2, h / 2, d / 2];
  for (let ax = 0; ax < 3; ax++) for (const sg of [-1, 1]) {
    const u = (ax + 1) % 3, v = (ax + 2) % 3, a = H[u]! - e, b = H[v]! - e, nu = s[u]!, nv = s[v]!, base = pos.length / 3, us = [-H[u]!], vs = [-H[v]!];
    for (let i = 0; i <= nu; i++) us.push(-a + (2 * a * i) / nu); us.push(H[u]!); for (let i = 0; i <= nv; i++) vs.push(-b + (2 * b * i) / nv); vs.push(H[v]!);
    for (let j = 0; j < vs.length; j++) for (let i = 0; i < us.length; i++) {
      const eu = i === 0 ? -1 : i === us.length - 1 ? 1 : 0, ev = j === 0 ? -1 : j === vs.length - 1 ? 1 : 0, p = [0, 0, 0], n = [0, 0, 0], k = eu || ev ? 0.4 : 0;
      p[ax] = sg * (H[ax]! - (eu || ev ? e * 0.45 : 0)); p[u] = us[i]! - eu * e * 0.45 * (ev ? 1 : 1); p[v] = vs[j]! - ev * e * 0.45; n[ax] = sg; n[u] = eu * (k ? 0.9 : 0); n[v] = ev * (k ? 0.9 : 0); const l = Math.hypot(...n); pos.push(...p); nor.push(...n.map((q) => q / l));
    }
    const W = us.length; for (let j = 0; j < vs.length - 1; j++) for (let i = 0; i < W - 1; i++) { const q = base + j * W + i; if (sg > 0) idx.push(q, q + 1, q + W + 1, q, q + W + 1, q + W); else idx.push(q, q + W + 1, q + 1, q, q + W, q + W + 1); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx); return g;
}
export function lathe(points: [number, number][], seg = 32, x = 0, y = 0, z = 0) { const g = new THREE.LatheGeometry(points.map(([a, b]) => new THREE.Vector2(a, b)), seg); g.translate(x, y, z); return g; }
export const merge = (g: THREE.BufferGeometry[]) => mergeGeometries(g.map((x) => (x.index ? x : x)), false)!;
export const flat = (color: string, roughness: number, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });

async function build(kit: Kit, id: string): Promise<Part[]> {
  const m = modelById(id)!, [w, h, d] = m.size;
  if (m.kind === "tv" || m.kind === "monitor") {
    const sh = m.kind === "tv" ? h - 0.05 : h * 0.72, cy = h - sh / 2;
    const glass = flat("#050608", 0.09), body = flat("#121316", 0.42), foot = flat("#2a2b2e", 0.35, 0.8);
    const legs = m.kind === "tv" ? [-1, 1].flatMap((k) => [slab(0.02, 0.06, d, k * w * 0.36, 0.03, 0, 0.004)]) : [slab(0.24, 0.012, 0.18, 0, 0.006, 0, 0.004), slab(0.04, h * 0.5, 0.03, 0, h * 0.26, -0.04, 0.006)];
    return [part(slab(w, sh, 0.028, 0, cy, 0, 0.006), body), part(slab(w - 0.012, sh - 0.014, 0.004, 0, cy + 0.002, 0.0145, 0.001), glass), part(merge(legs), foot)];
  }
  if (m.kind === "books") return id === "books-row" ? [bookRow(w, 0.26, 3)] : [paperMat(stack())];
  if (id === "photo-frame") {
    const f = 0.022, wood = await kit.surface("wood", { tint: "#3a2c22" }), fr = merge([slab(w, f, 0.028, 0, h / 2 - f / 2, 0.014), slab(w, f, 0.028, 0, -h / 2 + f / 2, 0.014), slab(f, h - f * 2, 0.028, -w / 2 + f / 2, 0, 0.014), slab(f, h - f * 2, 0.028, w / 2 - f / 2, 0, 0.014)]);
    const pic = new THREE.PlaneGeometry(w - f * 2, h - f * 2, 5, 6); pic.translate(0, 0, 0.012); const pm = flat("#ffffff", 0.35); pm.name = "picture";
    return [part(fr, wood), part(pic, pm)];
  }
  if (m.kind === "led") { const bar = flat("#ffffff", 0.4); bar.name = "led"; return [part(slab(w, h, d, 0, 0, d / 2, 0.01, 0.1), bar)]; }
  // kitchens
  const front = id.endsWith("walnut") ? await kit.surface("wood", { tint: "#7d583d" }) : await kit.surface("paint", { tint: m.color, plain: true, bump: 0.25 }), top = await kit.surface("marble", { tint: id.endsWith("ink") ? "#d9d6d0" : "#e4e1da", bump: 0.2 }), steel = flat("#b9bbbd", 0.28, 1), dark = flat("#0b0c0e", 0.12), plinth = flat("#26272a", 0.6);
  front.roughness = id.endsWith("walnut") ? 1 : 0.75; const F: THREE.BufferGeometry[] = [], T: THREE.BufferGeometry[] = [], M: THREE.BufferGeometry[] = [], B: THREE.BufferGeometry[] = [], P: THREE.BufferGeometry[] = [];
  const door = (x: number, y: number, a: number, b: number, z: number, handle: "h" | "v" | "" = "h") => { F.push(slab(a - 0.004, b - 0.004, 0.02, x, y, z, 0.0022)); if (handle === "h") M.push(slab(Math.min(0.2, a * 0.5), 0.01, 0.022, x, y + b / 2 - 0.05, z + 0.022, 0.004)); if (handle === "v") M.push(slab(0.01, 0.2, 0.022, x + a / 2 - 0.05, y - b / 2 + 0.16, z + 0.022, 0.004)); };
  if (m.kind === "island") {
    F.push(slab(w - 0.06, h - 0.13, d - 0.32, 0, 0.09 + (h - 0.13) / 2, -0.12, 0.002)); P.push(slab(w - 0.12, 0.09, d - 0.4, 0, 0.045, -0.12)); T.push(slab(w, 0.04, d, 0, h - 0.02, 0, 0.004));
    for (let i = 0; i < 3; i++) door(-w / 3 + (i * w) / 3 + (1 - i) * 0.02, 0.09 + (h - 0.13) / 2, w / 3 - 0.02, h - 0.14, -d / 2 + 0.03, "");
  } else {
    const z0 = -d / 2, n = 5, cw = w / n, ch = 0.74;
    F.push(slab(w, ch, 0.56, 0, 0.1 + ch / 2, z0 + 0.28, 0.002)); P.push(slab(w, 0.1, 0.5, 0, 0.05, z0 + 0.25));
    for (let i = 0; i < n; i++) { const x = -w / 2 + cw * (i + 0.5); if (i === 3) { B.push(slab(cw - 0.01, 0.58, 0.022, x, 0.43, z0 + 0.572, 0.003)); M.push(slab(cw - 0.1, 0.014, 0.03, x, 0.67, z0 + 0.6, 0.006)); F.push(slab(cw - 0.004, 0.11, 0.02, x, 0.785, z0 + 0.57, 0.002)); } else if (i === 1) for (const [y, b] of [[0.735, 0.2], [0.505, 0.25], [0.24, 0.27]] as const) door(x, y, cw, b, z0 + 0.57); else door(x, 0.1 + ch / 2, cw, ch, z0 + 0.57); }
    T.push(slab(w, 0.035, 0.61, 0, 0.858, z0 + 0.305, 0.004), slab(w, 0.55, 0.012, 0, 1.15, z0 + 0.006, 0.002)); B.push(slab(0.58, 0.006, 0.5, -w / 2 + cw * 3.5, 0.879, z0 + 0.3, 0.002)); M.push(slab(0.5, 0.004, 0.38, -w / 2 + cw * 1.5, 0.877, z0 + 0.3, 0.0015));
    const tx = -w / 2 + cw * 1.5; const arc = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[0, 0.87, 0.08], [0, 1.12, 0.08], [0, 1.2, 0.13], [0, 1.2, 0.2], [0, 1.13, 0.24]].map((p) => new THREE.Vector3(p[0], p[1], p[2]))), 24, 0.011, 10); arc.translate(tx, 0, z0); M.push(arc);
    F.push(slab(w, 0.72, 0.33, 0, 1.89, z0 + 0.165, 0.002)); for (let i = 0; i < n; i++) door(-w / 2 + cw * (i + 0.5), 1.89, cw, 0.72, z0 + 0.34, "");
  }
  return [[F, front], [T, top], [M, steel], [B, dark], [P, plinth]].filter(([g]) => (g as THREE.BufferGeometry[]).length).map(([g, mat]) => part(merge(g as THREE.BufferGeometry[]), mat as THREE.MeshStandardMaterial));
}

const TONES = ["#8c4b3a", "#d9cfbd", "#38485a", "#c2a36b", "#5d6b58", "#e5e0d6", "#31302f", "#a7785b", "#7c8a94", "#b9b2a6", "#ece8df", "#59483c"], PAPER = "#e9e2d2";
const tinted = (g: THREE.BufferGeometry, c: string) => { const k = new THREE.Color(c), n = g.getAttribute("position").count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) a.set([k.r, k.g, k.b], i * 3); g.setAttribute("color", new THREE.BufferAttribute(a, 3)); return g; };
const paperMat = (g: THREE.BufferGeometry[]) => { const m = flat("#ffffff", 0.68); m.vertexColors = true; return part(merge(g), m); };
function stack() {
  const out: THREE.BufferGeometry[] = []; let y = 0;
  [[0.24, 0.032, 0.17, 0.04, "#8c4b3a"], [0.215, 0.026, 0.155, -0.1, "#d9cfbd"], [0.19, 0.036, 0.14, 0.14, "#31302f"]].forEach(([a, b, c, r, t]) => { const [A, B, C] = [a, b, c] as number[]; for (const [g, k] of [[slab(A!, 0.0026, C!, 0, 0.0013, 0, 0.0008, 0.1), t], [slab(A!, 0.0026, C!, 0, B! - 0.0013, 0, 0.0008, 0.1), t], [slab(0.003, B!, C!, -A! / 2 + 0.0015, B! / 2, 0, 0.0008, 0.1), t], [slab(A! - 0.008, B! - 0.006, C! - 0.01, 0.001, B! / 2, 0, 0.001, 0.1), PAPER]] as [THREE.BufferGeometry, string][]) { g.rotateY(r as number); g.translate(0, y, 0); out.push(tinted(g, k)); } y += B!; });
  return out;
}
function books(w: number, max: number, seed: number) {
  const out: THREE.BufferGeometry[] = []; let x = -w / 2;
  for (let k = seed; ; k++) { const t = 0.017 + ((k * 7) % 5) * 0.0055, bh = Math.min(max, 0.18 + ((k * 13) % 7) * 0.012), bd = 0.128 + ((k * 5) % 4) * 0.01, c = TONES[(k * 5 + seed) % TONES.length]!; if (x + t > w / 2) break; out.push(tinted(slab(0.0024, bh, bd, x + 0.0012, bh / 2, 0, 0.0007, 0.13), c), tinted(slab(0.0024, bh, bd, x + t - 0.0012, bh / 2, 0, 0.0007, 0.13), c), tinted(slab(t, bh, 0.003, x + t / 2, bh / 2, bd / 2, 0.0008, 0.13), c), tinted(slab(t - 0.006, bh - 0.008, bd - 0.006, x + t / 2, bh / 2, -0.002, 0.0007, 0.13), PAPER)); x += t + 0.0012; }
  return out;
}
const bookRow = (w: number, max: number, seed: number) => paperMat(books(w, max, seed));

const drop = (parts: Part[], x: number, y: number, z: number) => { let best = -1; const r = new THREE.Ray(new THREE.Vector3(x, y, z), new THREE.Vector3(0, -1, 0)); for (const p of parts) { const h = p.bvh.raycastFirst(r, THREE.DoubleSide); if (h && h.point.y > best) best = h.point.y; } return best; };
/** Fills some shelves: books, a stack, a bowl. Finds the shelves by dropping rays through the scan. */
function shelve(id: string, parts: Part[]) {
  const [w, h, d] = modelById(id)!.size, cols = w > 1.05 ? [-w / 4, w / 4] : [0], cw = (w / cols.length) * 0.78, out: THREE.BufferGeometry[] = [];
  cols.forEach((x, c) => { let y = h + 0.05, last = h + 0.4, k = c; for (let i = 0; i < 12; i++) { const t = drop(parts, x + 0.013, y, 0.01); if (t < 0.03) break; const free = last - t; if (free > 0.17 && t < h - 0.02) { const s = k++ % 4, max = Math.min(0.26, free - 0.035); if (s === 0 || s === 2) for (const g of books(cw * (s ? 0.5 : 0.62), max, i * 3 + c)) { g.translate(x + (s ? 1 : -1) * cw * 0.16, t, Math.min(0, d / 2 - 0.1)); out.push(g); } else if (s === 1) for (const g of stack()) { g.translate(x - cw * 0.2, t, 0); out.push(g); } if (s === 1 || s === 2) { const v = lathe([[0.001, 0], [0.045, 0], [0.062, 0.03], [0.066, 0.075], [0.05, 0.12], [0.03, Math.min(0.15, max * 0.8)], [0.034, Math.min(0.165, max * 0.9)], [0.028, Math.min(0.163, max * 0.88)]], 28, x + (s === 1 ? 1 : -1) * cw * 0.28, t, 0); out.push(tinted(v, s === 1 ? "#d8cfc0" : "#4b5650")); } } last = t; y = t - 0.06; } });
  for (const g of out) if (!g.index) g.setIndex([...Array(g.getAttribute("position").count).keys()]); return out.length ? [paperMat(out)] : [];
}

/** Bedding for beds photographed without it: a duvet that falls over the sides, and pillows where there are none. */
async function bedding(kit: Kit, id: string, parts: Part[]): Promise<Part[]> {
  const [w, , d] = modelById(id)!.size, top = drop(parts, 0, 3, 0.25), out: Part[] = []; if (top < 0.25) return out;
  const edge = (dx: number, dz: number, lim: number) => { let k = 0.3; while (k < lim && Math.abs(drop(parts, dx * k, 3, 0.25 + dz * k) - top) < 0.05) k += 0.01; return k; };
  const hw = Math.min(edge(1, 0, w / 2), edge(-1, 0, w / 2)) - 0.005, foot = 0.25 + edge(0, 1, d / 2 - 0.25), head = 0.25 - edge(0, -1, d / 2 + 0.25), z0 = head + (foot - head) * 0.36, L = foot - z0;
  const nx = 72, nz = 60, side = 0.2, fall = 0.17, p: number[] = [], u: number[] = [], ix: number[] = [], th = 0.045;
  const wave = (a: number, b: number) => 0.009 * Math.sin(a * 7.1 + b * 3.3) * Math.sin(b * 5.7 - a * 1.9) + 0.006 * Math.sin(a * 15.3 - b * 9.1) + 0.0035 * Math.sin(a * 31 + b * 23);
  const lap = (s: number, half: number, over: number): [number, number] => { const l = half + over, a = Math.abs(s) * l, r = 0.055, st = half - r + 0.03; if (a < st) return [s < 0 ? -a : a, 0]; const t = a - st, arc = (r * Math.PI) / 2; if (t < arc) return [Math.sign(s) * (st + r * Math.sin(t / r)), -(r - r * Math.cos(t / r))]; return [Math.sign(s) * (st + r + (t - arc) * 0.06), -r - (t - arc)]; };
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
    const s = (i / nx) * 2 - 1, t = j / nz, [x, dy] = lap(s, hw, side), a = t * (L + fall), st = L - 0.025; let z = z0 + a, y2 = 0; if (a > st) { const k = a - st, r = 0.055, arc = (r * Math.PI) / 2; if (k < arc) { z = z0 + st + r * Math.sin(k / r); y2 = -(r - r * Math.cos(k / r)); } else { z = z0 + st + r + (k - arc) * 0.06; y2 = -r - (k - arc); } }
    const turn = Math.min(1, a / 0.05), wv = wave(x, z), hang = Math.max(-dy, -y2), fold = hang > 0.03 ? 0.007 * Math.sin((dy < y2 ? z : x) * 13 + 2 * Math.sin((dy < y2 ? z : x) * 4)) * Math.min(1, hang * 5) : 0; p.push(x + (dy < -0.05 ? Math.sign(s) * fold : 0), top + th * Math.sqrt(Math.max(0, 1 - (1 - turn) ** 2)) + Math.min(dy, y2) + wv * (hang > 0.05 ? 0.3 : 1), z + (y2 < -0.05 ? fold : 0)); u.push(x + (dy ? Math.sign(s) * -dy : 0), z - y2);
  }
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const a = j * (nx + 1) + i, b = a + nx + 1; ix.push(a, b, a + 1, a + 1, b, b + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(u, 2)); g.setIndex(ix); g.computeVertexNormals();
  const cloth = await kit.surface("linen", { tint: COVER[id] ?? "#e9e4da", bump: 0.9 }); cloth.side = THREE.DoubleSide; cloth.name = "cloth"; out.push(part(g, cloth));
  if (["low-platform-bed", "iron-bed", "oak-platform-bed", "wingback-bed"].includes(id)) { const white = await kit.surface("linen", { tint: "#f3f0ea", bump: 0.7 }), warm = await kit.surface("linen", { tint: COVER[id] ?? "#d5c8b4", bump: 0.9 }); for (const [mat, pw, ph, lean, z, y] of [[white, 0.66, 0.46, 0.5, head + 0.24, 0.12], [warm, 0.48, 0.4, 0.75, head + 0.42, 0.13]] as [THREE.MeshStandardMaterial, number, number, number, number, number][]) out.push(part(merge([-1, 1].map((k) => { const q = pillow(pw, ph, 0.17, k * 3); q.rotateX(-Math.PI / 2 + lean); q.rotateY(k * -0.05); q.translate(k * hw * 0.48, top + y, z); return q; })), mat)); }
  return out;
}
const COVER: Record<string, string> = { "velvet-channel-bed": "#dfe3e1", "tufted-linen-bed": "#cfc6b8", "low-platform-bed": "#d9d3c8", "oak-chevron-bed": "#e6ddcd", "walnut-and-steel-bed": "#8f9296", "mid-century-bed": "#c98f66", "wingback-bed": "#e4dccf", "iron-bed": "#a9a49b", "navy-bed": "#dcd9d2", "oak-platform-bed": "#b9bfae" };
function pillow(w: number, h: number, t: number, seed: number) {
  const n = 22, p: number[] = [], u: number[] = [], ix: number[] = [];
  for (const s of [1, -1]) for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) { const a = (i / n) * 2 - 1, b = (j / n) * 2 - 1, c = Math.sin((a * Math.PI) / 2), e = Math.sin((b * Math.PI) / 2), k = Math.pow(Math.max(0, (1 - c ** 4) * (1 - e ** 4)), 0.42), pin = 1 - 0.07 * (1 - Math.abs(c * e)) * Math.max(Math.abs(c), Math.abs(e)) ** 4; p.push((c * w * pin) / 2, (e * h * pin) / 2, s * (t / 2) * k * (1 + 0.05 * Math.sin(c * 5 + seed) * Math.sin(e * 4 + seed))); u.push((c * w) / 2, (e * h) / 2); }
  const m = (n + 1) ** 2; for (let f = 0; f < 2; f++) for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const a = f * m + j * (n + 1) + i, b = a + n + 1; if (f === 0) ix.push(a, a + 1, b, a + 1, b + 1, b); else ix.push(a, b, a + 1, a + 1, b, b + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(u, 2)); g.setIndex(ix); g.computeVertexNormals(); return g;
}
