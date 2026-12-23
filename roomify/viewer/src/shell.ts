import * as THREE from "three";
import type { RoomDesign, Wall, WallFinish } from "../../shared/design";
import { facing, reach, wallLength } from "../../shared/design";
import type { WindowLight } from "./bake";
import { flat, merge, slab, type Kit, type Surface } from "./kit";

export interface Bit { geo: THREE.BufferGeometry; mat: THREE.MeshStandardMaterial; wall?: Wall; cast?: boolean; pick?: string }
export interface Shell {
  /** Lit from the texture atlas. */ faces: { geo: THREE.BufferGeometry; mat: THREE.MeshStandardMaterial; wall?: Wall; name: string }[];
  /** Lit per vertex: trim, frames, curtains, door. */ bits: Bit[];
  /** Plain rectangles that fill the atlas. */ sheets: THREE.BufferGeometry[];
  /** Solid walls with holes that block light. */ solids: THREE.BufferGeometry[];
  windows: WindowLight[]; albedo: Record<string, THREE.Color>; caps: { geo: THREE.BufferGeometry; wall: Wall }[]; gloss: number;
}
export const WALLS: Wall[] = ["back", "front", "left", "right"];
const T = 0.2, PAD = 3 / 1024;
/** Atlas cells: x, y, width, height. */
const CELL: Record<string, [number, number, number, number]> = { floor: [0, 0, 0.5, 0.5], ceiling: [0.5, 0, 0.5, 0.5], back: [0, 0.5, 0.5, 0.25], front: [0.5, 0.5, 0.5, 0.25], left: [0, 0.75, 0.5, 0.25], right: [0.5, 0.75, 0.5, 0.25] };
const cell = (c: string, u: number, v: number): [number, number] => { const [x, y, w, h] = CELL[c]!; return [x + PAD + u * (w - 2 * PAD), y + PAD + v * (h - 2 * PAD)]; };

/** Places wall-local geometry (x right when facing the wall, y up, z into the room) in the room. */
export function wallMatrix(d: Pick<RoomDesign, "width" | "depth">, w: Wall) {
  const m = new THREE.Matrix4().makeRotationY(facing[w]);
  m.setPosition(w === "left" ? -d.width / 2 : w === "right" ? d.width / 2 : 0, 0, w === "back" ? -d.depth / 2 : w === "front" ? d.depth / 2 : 0); return m;
}
/** Openings store world direction along the wall, front and left run the other way locally. */
export const along = (w: Wall, x: number) => (w === "front" || w === "left" ? -x : x);

const finish = async (kit: Kit, f: WallFinish, color: string) => {
  const s: Surface = f === "slats" ? "wood" : f;
  const m = f === "paint" ? await kit.surface("paint", { tint: color, plain: true, bump: 0.35 }) : f === "plaster" ? await kit.surface("plaster", { tint: color, bump: 0.8 }) : await kit.surface(s, f === "brick" || f === "white-brick" ? {} : { tint: color, bump: f === "concrete" ? 0.6 : 1 });
  return m;
};

export async function buildShell(d: RoomDesign, kit: Kit, dark: boolean): Promise<Shell> {
  const { width: W, depth: D, height: H } = d, out: Shell = { faces: [], bits: [], sheets: [], solids: [], windows: [], albedo: {}, caps: [], gloss: 0 };
  const floorMat = await kit.surface(d.floor.finish as Surface, { tint: d.floor.color, bump: d.floor.finish === "gloss" ? 0.05 : d.floor.finish === "marble" ? 0.12 : 0.8 });
  const soft = d.floor.finish === "carpet" || d.floor.finish === "tatami";
  if (d.floor.finish === "gloss") floorMat.roughness = 0.35; else if (d.floor.finish === "marble") floorMat.roughness = 0.55;
  out.gloss = soft ? 0 : 1;
  const plaster = await kit.surface("paint", { tint: d.style === "gaming" ? "#8d8f94" : "#f1efea", plain: true, bump: 0.25 });
  const wallMat = await finish(kit, d.wall.finish, d.wall.color), accMat = d.accent ? await finish(kit, d.accent.finish, d.accent.color) : wallMat;
  const lin = (c: string, k = 0.92) => new THREE.Color(c).multiplyScalar(k), texAvg = (f: string) => ({ brick: "#6e5951", "white-brick": "#d9d3ca" })[f];
  const FLOOR_AVG: Record<string, string> = { oak: "#b48a5e", "pale-oak": "#cdb79b", walnut: "#6d4a33", herringbone: "#a87c52", concrete: "#a9a7a2", marble: "#dcd8d0", tatami: "#908361", carpet: "#cfc6b8", gloss: "#dedfdd" };
  out.albedo.floor = lin(d.floor.color ?? FLOOR_AVG[d.floor.finish] ?? "#999999"); out.albedo.ceiling = lin(d.style === "gaming" ? "#8d8f94" : "#f1efea");

  // floor and ceiling
  for (const c of ["floor", "ceiling"] as const) {
    const y = c === "floor" ? 0 : H, up = c === "floor", mk = (pad: number) => {
      const xs = pad ? [-pad, 0, 1, 1 + pad] : [0, 1], g = new THREE.BufferGeometry(), p: number[] = [], n: number[] = [], u: number[] = [], u1: number[] = [], ix: number[] = [], cl = (v: number) => Math.min(1, Math.max(0, v));
      for (const b of xs) for (const a of xs) { const X = (cl(a) - 0.5) * W, Z = (cl(b) - 0.5) * D; p.push(X, y, Z); n.push(0, up ? 1 : -1, 0); u.push(X, -Z); u1.push(...cell(c, a, b)); }
      const k = xs.length; for (let j = 0; j < k - 1; j++) for (let i = 0; i < k - 1; i++) { const q = j * k + i; if (up) ix.push(q, q + k, q + 1, q + 1, q + k, q + k + 1); else ix.push(q, q + 1, q + k, q + 1, q + k + 1, q + k); }
      return geo(g, p, n, u, u1, ix);
    };
    out.faces.push({ geo: mk(0), mat: up ? floorMat : plaster, name: c }); out.sheets.push(mk(0.012));
  }
  out.solids.push(new THREE.BoxGeometry(W + 2 * T, T, D + 2 * T).translate(0, H + T / 2, 0));

  const frameC = dark ? "#1d1e20" : "#efeeea", frame = flat(frameC, 0.42), trim = flat(d.style === "gaming" ? "#5b5e66" : "#efede8", 0.5), rod = flat(dark ? "#1d1e20" : "#8a7350", 0.32, dark ? 0.2 : 0.9), glass = flat("#000000", 0.02);
  Object.assign(glass, { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }); glass.name = "glass";
  const linen = d.curtains ? await kit.surface("linen", { tint: d.curtains, bump: 0.7 }) : null; if (linen) linen.side = THREE.DoubleSide;

  for (const w of WALLS) {
    const L = wallLength(d, w), m = wallMatrix(d, w), acc = d.accent?.wall === w, f = acc ? d.accent!.finish : d.wall.finish;
    const holes = d.windows.filter((o) => o.wall === w).map((o) => ({ ...o, x: along(w, o.x) })), at = (g: THREE.BufferGeometry) => g.applyMatrix4(m);
    out.albedo[w] = lin(texAvg(f) ?? (acc ? d.accent!.color : d.wall.color));
    // visible face with holes
    const shape = new THREE.Shape([[-L / 2, 0], [L / 2, 0], [L / 2, H], [-L / 2, H]].map(([a, b]) => new THREE.Vector2(a, b)));
    for (const o of holes) shape.holes.push(new THREE.Path([[-1, 0], [-1, 1], [1, 1], [1, 0]].map(([a, b]) => new THREE.Vector2(o.x + (a! * o.w) / 2, Math.max(0.001, o.y) + b! * o.h))));
    const face = new THREE.ShapeGeometry(shape), P = face.getAttribute("position"), u1 = new Float32Array(P.count * 2); for (let i = 0; i < P.count; i++) u1.set(cell(w, P.getX(i) / L + 0.5, P.getY(i) / H), i * 2);
    face.setAttribute("uv1", new THREE.BufferAttribute(u1, 2)); out.faces.push({ geo: at(face), mat: acc ? accMat : wallMat, wall: w, name: w });
    // atlas sheet
    { const xs = [-0.012, 0, 1, 1.012], ys = [-0.02, 0, 1, 1.02], cl = (v: number) => Math.min(1, Math.max(0, v)), p: number[] = [], n: number[] = [], u: number[] = [], q: number[] = [], ix: number[] = []; for (const b of ys) for (const a of xs) { p.push((cl(a) - 0.5) * L, cl(b) * H, 0); n.push(0, 0, 1); u.push(0, 0); q.push(...cell(w, a, b)); } for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) { const k = j * 4 + i; ix.push(k, k + 1, k + 4, k + 1, k + 5, k + 4); } out.sheets.push(at(geo(new THREE.BufferGeometry(), p, n, u, q, ix))); }
    // solid wall, longer than the room so corners stay closed
    const box = new THREE.Shape([[-L / 2 - T, -T], [L / 2 + T, -T], [L / 2 + T, H + T], [-L / 2 - T, H + T]].map(([a, b]) => new THREE.Vector2(a, b))); box.holes.push(...shape.holes);
    out.solids.push(at(new THREE.ExtrudeGeometry(box, { depth: T, bevelEnabled: false }).translate(0, 0, -T - 0.002)));
    out.caps.push({ geo: at(slab(L + 0.24, 0.1, 0.12, 0, H - 0.05, -0.061, 0)), wall: w });

    if (f === "slats") {
      const g: THREE.BufferGeometry[] = [], step = 0.048; for (let x = -L / 2 + step / 2; x < L / 2; x += step) { const o = holes.find((h) => Math.abs(x - h.x) < h.w / 2 + 0.07); const spans: [number, number][] = o ? [[0, o.y - 0.06], [o.y + o.h + 0.06, H]] : [[0, H]]; for (const [a, b] of spans) if (b - a > 0.05) { const s = new THREE.BoxGeometry(0.03, b - a, 0.022, 1, Math.ceil((b - a) / 0.3), 1); s.translate(x, (a + b) / 2, 0.011); const uv = s.getAttribute("uv"), sp = s.getAttribute("position"); for (let i = 0; i < uv.count; i++) uv.setXY(i, sp.getX(i) * 1.0 + sp.getZ(i) + ((x * 7919) % 1), sp.getY(i)); g.push(s); } }
      out.bits.push({ geo: at(merge(g)), mat: accMat.clone(), wall: w, cast: true }); accMat.color.multiplyScalar(0.35);
    }
    // skirting, broken at tall openings
    let edges = [[-L / 2, L / 2]] as [number, number][]; for (const o of holes) if (o.y < 0.1) edges = edges.flatMap(([a, b]) => [[a, Math.max(a, o.x - o.w / 2)], [Math.min(b, o.x + o.w / 2), b]] as [number, number][]);
    const sk = edges.filter(([a, b]) => b - a > 0.05).map(([a, b]) => slab(b - a, 0.09, 0.014, (a + b) / 2, 0.045, 0.007 + (f === "slats" ? 0.022 : 0), 0.003, 0.22)); if (sk.length) out.bits.push({ geo: at(merge(sk)), mat: trim, wall: w, cast: false });

    for (const o of holes) {
      const g: THREE.BufferGeometry[] = [], e = 0.045, z = -T + 0.05, y0 = Math.max(0.002, o.y), h = o.h - (y0 - o.y), cy = y0 + h / 2;
      // reveal
      const rv = [slab(o.w, 0.004, T, o.x, y0 + h - 0.002, -T / 2, 0), slab(0.004, h, T, o.x - o.w / 2 + 0.002, cy, -T / 2, 0), slab(0.004, h, T, o.x + o.w / 2 - 0.002, cy, -T / 2, 0)]; out.bits.push({ geo: at(merge(rv)), mat: trim, wall: w, cast: false });
      out.bits.push({ geo: at(o.y > 0.15 ? slab(o.w + 0.08, 0.03, T + 0.04, o.x, y0 + 0.004, -T / 2 + 0.02, 0.006) : slab(o.w, 0.006, T, o.x, 0.003, -T / 2, 0)), mat: trim, wall: w, cast: false });
      g.push(slab(o.w, e, 0.05, o.x, y0 + e / 2, z, 0.004), slab(o.w, e, 0.05, o.x, y0 + h - e / 2, z, 0.004)); const n = Math.max(1, Math.round(o.w / 0.85)); for (let i = 0; i <= n; i++) g.push(slab(i % n ? e * 1.3 : e, h, 0.05, o.x - o.w / 2 + e / 2 + ((o.w - e) * i) / n, cy, z, 0.004));
      if (dark && h > 1.4) g.push(slab(o.w, 0.024, 0.03, o.x, y0 + h * 0.72, z, 0.003));
      out.bits.push({ geo: at(merge(g)), mat: frame, wall: w, cast: true });
      const gl = new THREE.PlaneGeometry(o.w - e, h - e, 4, 4); gl.translate(o.x, cy, z); out.bits.push({ geo: at(gl), mat: glass, wall: w, cast: false });
      const nrm = new THREE.Vector3(Math.sin(facing[w]), 0, Math.cos(facing[w])); out.windows.push({ center: new THREE.Vector3(o.x, cy, -T * 0.5).applyMatrix4(m), normal: nrm, w: o.w - 0.02, h: h - 0.02 });
      if (linen) {
        const top = Math.min(H - 0.05, o.y + o.h + 0.16), low = o.y < 0.9 ? 0.015 : Math.max(0.015, o.y - 0.2), cw = Math.min(0.6, Math.max(0.26, o.w * 0.2));
        for (const sd of [-1, 1]) { const edge = o.x + sd * (o.w / 2 + 0.1), room = L / 2 - Math.abs(edge) * Math.sign(edge * sd || 1); const x0 = room < 0.02 ? sd * (L / 2 - 0.02) : edge; out.bits.push({ geo: at(curtain(x0, -sd * cw, low, top, sd > 0 ? 3 : 8)), mat: linen, wall: w, cast: true }); }
        const rl = Math.min(o.w + 0.5, L - 0.04), rx = Math.max(-L / 2 + rl / 2 + 0.02, Math.min(L / 2 - rl / 2 - 0.02, o.x)), r = new THREE.CylinderGeometry(0.011, 0.011, rl, 10, Math.ceil(rl / 0.25)); r.rotateZ(Math.PI / 2); r.translate(rx, top + 0.012, 0.09); out.bits.push({ geo: at(r), mat: rod, wall: w, cast: true });
      }
    }
  }
  const door = doorSpot(d); if (door) {
    const g: THREE.BufferGeometry[] = [], w = 0.86, h = Math.min(2.06, H - 0.15), m = wallMatrix(d, door.wall), x = along(door.wall, door.x), cs = 0.075;
    g.push(slab(cs, h + cs, 0.022, x - w / 2 - cs / 2, (h + cs) / 2, 0.011, 0.004), slab(cs, h + cs, 0.022, x + w / 2 + cs / 2, (h + cs) / 2, 0.011, 0.004), slab(w + cs * 2, cs, 0.022, x, h + cs / 2, 0.011, 0.004), slab(w - 0.006, h - 0.006, 0.01, x, h / 2, 0.005, 0.002));
    for (const [y, b] of [[h * 0.27, h * 0.36], [h * 0.73, h * 0.42]] as const) g.push(slab(w - 0.26, 0.012, 0.006, x, y + b / 2, 0.012, 0.002), slab(w - 0.26, 0.012, 0.006, x, y - b / 2, 0.012, 0.002), slab(0.012, b, 0.006, x - (w - 0.26) / 2, y, 0.012, 0.002), slab(0.012, b, 0.006, x + (w - 0.26) / 2, y, 0.012, 0.002));
    out.bits.push({ geo: merge(g).applyMatrix4(m), mat: trim, wall: door.wall, cast: false });
    out.bits.push({ geo: merge([slab(0.05, 0.05, 0.012, x + w / 2 - 0.07, 1.0, 0.016, 0.004), slab(0.13, 0.018, 0.018, x + w / 2 - 0.11, 1.0, 0.055, 0.007), slab(0.018, 0.018, 0.05, x + w / 2 - 0.06, 1.0, 0.035, 0.005)]).applyMatrix4(m), mat: rod, wall: door.wall, cast: false });
  }
  return out;
}

function geo(g: THREE.BufferGeometry, p: number[], n: number[], u: number[], u1: number[], ix: number[]) { g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3)); g.setAttribute("normal", new THREE.Float32BufferAttribute(n, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(u, 2)); g.setAttribute("uv1", new THREE.Float32BufferAttribute(u1, 2)); g.setIndex(ix); return g; }

/** Hanging cloth: gathered folds that open out and wander a little on the way down. */
function curtain(x0: number, w: number, y0: number, y1: number, seed: number) {
  const nx = 96, ny = 16, p: number[] = [], u: number[] = [], ix: number[] = [], folds = Math.round(Math.abs(w) / 0.075) + 1;
  for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) { const s = i / nx, t = j / ny, a = s * folds * Math.PI * 2 + Math.sin(s * 9 + seed) * 0.9, dz = 0.034 * (0.65 + 0.35 * t) * Math.sin(a) + 0.012 * Math.sin(a * 0.5 + seed + t * 1.6), dx = 0.011 * Math.sin(a * 2 + t); p.push(x0 + w * s * (1 + 0.04 * t) + dx, y1 - (y1 - y0) * t, 0.09 + dz); u.push(s * Math.abs(w) * 2.1, (y1 - y0) * (1 - t)); }
  const flip = w < 0; for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const a = j * (nx + 1) + i, b = a + nx + 1; if (flip) ix.push(a, a + 1, b, a + 1, b + 1, b); else ix.push(a, b, a + 1, a + 1, b, b + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(u, 2)); g.setIndex(ix); g.computeVertexNormals(); return g;
}

/** A free stretch of wall for the door. */
export function doorSpot(d: RoomDesign): { wall: Wall; x: number } | null {
  for (const w of ["front", "right", "left"] as Wall[]) {
    const L = wallLength(d, w), busy = d.windows.filter((o) => o.wall === w).map((o) => [o.x - o.w / 2 - 0.35, o.x + o.w / 2 + 0.35]);
    for (const i of d.items) { const [rx, rz] = reach(i), side = w === "front" ? d.depth / 2 - i.z - rz : w === "right" ? d.width / 2 - i.x - rx : i.x - rx + d.width / 2; if (side < 0.25 && !/rug/.test(i.model)) busy.push(w === "front" ? [i.x - rx, i.x + rx] : [i.z - rz, i.z + rz]); }
    for (let k = 0; k <= 20; k++) { const x = (k % 2 ? -1 : 1) * (L / 2 - 0.62 - (Math.floor(k / 2) * L) / 24); if (Math.abs(x) + 0.55 < L / 2 && busy.every(([a, b]) => x + 0.55 < a! || x - 0.55 > b!)) return { wall: w, x }; }
  }
  return null;
}
