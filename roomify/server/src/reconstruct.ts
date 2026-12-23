import type { FloorId, RoomTypeId, StyleId } from "../../shared/catalog.ts";
import { facing, fitOpening, MODELS, mount, newItemId, reach, settle, sizeOf, type Item, type Opening, type RoomDesign, type Vec3, type Wall } from "../../shared/design.ts";
import TEXTURES from "../../shared/textures.json" with { type: "json" };
import type { Box, Sight } from "./vision.ts";

/**
 * Rebuilds a photographed room as an editable 3D room.
 * Depth gives every pixel a place, the floor gives level and scale, straight walls give the room's shape,
 * and each recognised piece becomes the closest product by kind, size and colour.
 * What the camera did not see (the wall behind it, hidden corners) is estimated.
 */
export interface Picture { w: number; h: number; rgb: Uint8Array }
export interface Crop { item: string; x0: number; y0: number; x1: number; y1: number }
export interface Rebuilt { design: RoomDesign; crops: Crop[]; found: number }

const K: Record<number, string> = { 3: "chair", 7: "lamp", 10: "desk", 13: "cabinet", 17: "art", 25: "ottoman", 26: "plant", 31: "vase", 38: "tv", 48: "stool", 51: "sofa", 61: "rug", 76: "bed", 80: "mirror", 95: "clock", 99: "dining-table", 122: "nightstand", 168: "coffee-table", 169: "side-table", 74: "laptop" };
const C = { wall: 0, floor: 3, ceiling: 5, bed: 7, window: 8, cabinet: 10, door: 14, table: 15, curtain: 18, chair: 19, art: 22, sofa: 23, shelf: 24, mirror: 27, rug: 28, armchair: 30, desk: 33, wardrobe: 35, blind: 63 };
/** Which segmentation classes may belong to a kind. Others inside its box are background or neighbours. */
const PART: Record<string, number[]> = { bed: [7, 39, 57, 81, 131], sofa: [23, 39, 30, 57], chair: [19, 30, 31, 75, 69, 110], desk: [33, 15, 64], "dining-table": [15, 33, 64], "coffee-table": [15, 64], "side-table": [15, 64, 33], cabinet: [10, 24, 35, 44, 45, 62, 99, 55], nightstand: [10, 15, 44, 64, 33] };

type P3 = [number, number, number];
const dot = (a: P3, b: P3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], sub = (a: P3, b: P3): P3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], cross = (a: P3, b: P3): P3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], unit = (a: P3): P3 => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const pct = (v: number[], q: number) => { const s = [...v].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.max(0, Math.floor(q * s.length)))] ?? NaN; };
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const rng = (s: number) => () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);

// ---- colour ----
type Rgb = [number, number, number];
const hex = (c: Rgb) => "#" + c.map((v) => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, "0")).join(""), unhex = (h: string): Rgb => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as Rgb;
export function lab(c: Rgb): Rgb { const [r, g, b] = c.map((v) => { const x = v / 255; return x > 0.04045 ? ((x + 0.055) / 1.055) ** 2.4 : x / 12.92; }) as Rgb, f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116), x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.9505), y = f(0.2126 * r + 0.7152 * g + 0.0722 * b), z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.089); return [116 * y - 16, 500 * (x - y), 200 * (y - z)]; }
/** Lightness counts for less than hue: shade in the photo is not the colour of the thing. */
const apart = (a: Rgb, b: Rgb) => { const p = lab(a), q = lab(b); return Math.hypot((p[0] - q[0]) * 0.6, p[1] - q[1], p[2] - q[2]); };
const middle = (v: Rgb[]): Rgb => [0, 1, 2].map((k) => pct(v.map((c) => c[k]!), 0.5)) as Rgb;

export function rebuild(pic: Picture, s: Sight, room: RoomTypeId, style: StyleId, focal35?: number): Rebuilt | null {
  const { depth: D, classes: S } = s, long = Math.max(pic.w, pic.h), asp = pic.w / pic.h;
  // Focal length in units of the longer side. 26 mm is a phone's main camera.
  const f = clamp(focal35 && focal35 > 8 ? (focal35 * Math.hypot(asp, 1)) / (43.27 * Math.max(asp, 1)) : 0.72, 0.36, 3), fx = f * (long / pic.w), fy = f * (long / pic.h);
  const cls = (u: number, v: number) => S.c[Math.min(S.h - 1, Math.floor(v * S.h)) * S.w + Math.min(S.w - 1, Math.floor(u * S.w))]!, col = (u: number, v: number): Rgb => { const i = (Math.min(pic.h - 1, Math.floor(v * pic.h)) * pic.w + Math.min(pic.w - 1, Math.floor(u * pic.w))) * 3; return [pic.rgb[i]!, pic.rgb[i + 1]!, pic.rgb[i + 2]!]; };
  const step = 2, gw = Math.floor(D.w / step), gh = Math.floor(D.h / step), cam: P3[] = [], kind = new Uint8Array(gw * gh);
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) { const u = (x * step + 0.5) / D.w, v = (y * step + 0.5) / D.h, z = D.z[y * step * D.w + x * step]!; cam.push([((u - 0.5) / fx) * z, (-(v - 0.5) / fy) * z, -z]); kind[y * gw + x] = cls(u, v); }
  const share = (...c: number[]) => kind.reduce((n, k) => n + (c.includes(k) ? 1 : 0), 0) / kind.length;
  if (share(C.wall, C.floor, C.ceiling, C.window, C.curtain, C.rug, C.wardrobe, C.cabinet, C.bed, C.sofa) < 0.3 || share(C.wall, C.ceiling, C.floor, C.rug) < 0.12) return null; // not a room

  // ---- level: the floor plane ----
  const rnd = rng(7), fl = cam.filter((_, i) => kind[i] === C.floor || kind[i] === C.rug);
  let up: P3 = [0, 1, 0], camH = 1.45, floorSeen = false;
  if (fl.length > 60) {
    let best = 0; const probe = fl.filter((_, i) => i % Math.ceil(fl.length / 500) === 0);
    for (let k = 0; k < 220; k++) { const [a, b, c] = [0, 0, 0].map(() => fl[Math.floor(rnd() * fl.length)]!) as [P3, P3, P3]; let n = unit(cross(sub(b, a), sub(c, a))); if (n[1] < 0) n = [-n[0], -n[1], -n[2]]; if (n[1] < 0.72) continue; const h = -dot(n, a); if (h < 0.3) continue; const hit = probe.reduce((q, p) => q + (Math.abs(dot(n, p) + h) < 0.035 * Math.max(1, -p[2] * 0.6) ? 1 : 0), 0); if (hit > best) { best = hit; up = n; camH = h; floorSeen = true; } }
  }
  if (!floorSeen) { const c = cam.filter((_, i) => kind[i] === C.ceiling); if (c.length > 200) { let best = 0; for (let k = 0; k < 160; k++) { const [a, b, d] = [0, 0, 0].map(() => c[Math.floor(rnd() * c.length)]!) as [P3, P3, P3]; let n = unit(cross(sub(b, a), sub(d, a))); if (n[1] < 0) n = [-n[0], -n[1], -n[2]]; if (n[1] < 0.75) continue; const hit = c.reduce((q, p, i) => q + (i % 5 === 0 && Math.abs(dot(n, sub(p, a))) < 0.05 ? 1 : 0), 0); if (hit > best) { best = hit; up = n; } } } }
  // People hold a phone between chest and eye height. Depth that disagrees strongly is off in scale.
  let scale = 1; if (floorSeen) scale = camH < 0.95 ? 1.2 / camH : camH > 1.75 ? 1.6 / camH : 1; camH = clamp(camH * scale, 0.7, 1.9);
  // axes: right, up, back
  const right0 = unit(cross([0, 0, -1], up)), back0 = unit(cross(right0, up)), level = (p: P3): P3 => [dot(right0, p) * scale, dot(up, p) * scale + camH, dot(back0, p) * scale];
  const lv = cam.map(level);

  // ---- square the room up to its walls ----
  const wl = lv.filter((p, i) => [C.wall, C.art, C.door, C.curtain, C.wardrobe].includes(kind[i]!) && p[1] > 0.3); let yaw = 0, sharp = -1;
  if (wl.length > 100) for (let a = -45; a < 45; a += 1.5) { const t = (a * Math.PI) / 180, c = Math.cos(t), n = Math.sin(t), hx = new Map<number, number>(), hz = new Map<number, number>(); for (let i = 0; i < wl.length; i += 3) { const p = wl[i]!, x = Math.round((p[0] * c - p[2] * n) / 0.07), z = Math.round((p[0] * n + p[2] * c) / 0.07); hx.set(x, (hx.get(x) ?? 0) + 1); hz.set(z, (hz.get(z) ?? 0) + 1); } let e = 0; for (const h of [hx, hz]) for (const v of h.values()) e += v * v; e *= 1 - Math.abs(a) * 0.0012; if (e > sharp) { sharp = e; yaw = t; } }
  const cy = Math.cos(yaw), sy = Math.sin(yaw), pts = lv.map((p): P3 => [p[0] * cy - p[2] * sy, p[1], p[0] * sy + p[2] * cy]);

  // ---- extents ----
  const wall = pts.filter((p, i) => [C.wall, C.curtain, C.art, C.door].includes(kind[i]!) && p[1] > 0.2), solid = pts.filter((p, i) => ![C.window, C.ceiling, C.mirror].includes(kind[i]!)), floorP = pts.filter((_, i) => kind[i] === C.floor || kind[i] === C.rug);
  /** Finds the plane a wall forms along one axis: the densest slab, preferring the outermost. */
  const plane = (axis: 0 | 2, sign: 1 | -1) => {
    const v = wall.map((p) => p[axis] * sign).filter((q) => q > 0.35), h = new Map<number, number>(); if (v.length < 60) return null; for (const q of v) { const b = Math.round(q / 0.08); h.set(b, (h.get(b) ?? 0) + 1); }
    const sm = (b: number) => (h.get(b - 1) ?? 0) + (h.get(b) ?? 0) + (h.get(b + 1) ?? 0), keys = [...h.keys()], top = Math.max(...keys.map(sm)); if (top < Math.max(40, wall.length * 0.035)) return null;
    const b = Math.max(...keys.filter((k) => sm(k) > top * 0.55 && sm(k) >= sm(k - 1) && sm(k) >= sm(k + 1))), near = v.filter((q) => Math.abs(q - b * 0.08) < 0.13); return Number.isFinite(b) ? pct(near, 0.5) : null;
  };
  const far = (axis: 0 | 2, sign: number, q: number) => pct(solid.map((p) => p[axis] * sign), q), backW = plane(2, -1), leftW = plane(0, -1), rightW = plane(0, 1);
  const zb = -(backW ?? Math.max(1.6, far(2, -1, 0.97))), depthIn = -zb;
  let xl = -(leftW ?? Math.max(1.1, far(0, -1, 0.985) + 0.08)), xr = rightW ?? Math.max(1.1, far(0, 1, 0.985) + 0.08); void floorP;
  if (xr - xl < 2.2) { const a = (2.2 - (xr - xl)) / 2; if (!leftW) xl -= leftW === null && rightW ? a * 2 : a; if (!rightW) xr += rightW === null && leftW ? a * 2 : a; }
  xl = Math.max(xl, -7); xr = Math.min(xr, 7);
  const zf = Math.max(0.45, clamp(depthIn, 2, 9) < 2.7 ? 2.7 - depthIn : 0.45), W = clamp(xr - xl, 2.2, 11), DP = clamp(depthIn + zf, 2.4, 11);
  const ceil = pts.filter((p, i) => kind[i] === C.ceiling && p[1] > 1.9).map((p) => p[1]), H = Math.round(clamp(ceil.length > 80 ? pct(ceil, 0.35) : Math.max(2.5, pct(wall.map((p) => p[1]), 0.99)), 2.3, 3.6) * 100) / 100;
  const ox = (xl + xr) / 2, oz = (zb + zf) / 2, put = (p: P3): P3 => [p[0] - ox, p[1], p[2] - oz], Q = pts.map(put), eye = put([0, camH, 0]);

  // ---- white balance (ceilings are nearly always white), then colours ----
  const sample = (ok: (i: number) => boolean) => { const o: Rgb[] = []; for (let i = 0; i < Q.length; i += 2) if (ok(i)) o.push(col(((i % gw) * step + 0.5) / D.w, (Math.floor(i / gw) * step + 0.5) / D.h)); return o; };
  const ceilC = sample((i) => kind[i] === C.ceiling), white = ceilC.length > 150 && Math.hypot(...lab(middle(ceilC)).slice(1)) < 32, ref = middle(white ? ceilC : sample((i) => kind[i] === C.ceiling || kind[i] === C.wall)), g = (ref[0] + ref[1] + ref[2]) / 3 || 128, chroma = lab(ref), warm = white ? 0.75 : Math.hypot(chroma[1], chroma[2]) < 22 ? 0.6 : 0.15, wb = ref.map((v) => 1 + (g / Math.max(v, 8) - 1) * warm) as Rgb;
  const light = (c: Rgb): Rgb => c.map((v, k) => v * wb[k]!) as Rgb, brighten = (c: Rgb, to: number): Rgb => { const l = lab(c)[0], k = clamp(1 + (to * (l / 100) ** 0.35 - l) / 130, 0.95, 1.5); return c.map((v) => clamp(v * k, 0, 244)) as Rgb; };
  const onWall = (w: Wall) => (i: number) => { const p = Q[i]!; return kind[i] === C.wall && p[1] > 0.25 && (w === "back" ? p[2] < -DP / 2 + 0.3 : w === "left" ? p[0] < -W / 2 + 0.3 : p[0] > W / 2 - 0.3); };
  const sides = (["back", "left", "right"] as Wall[]).map((w) => ({ w, c: sample(onWall(w)) })).filter((x) => x.c.length > 70).map((x) => ({ w: x.w, n: x.c.length, c: brighten(light(middle(x.c)), 92) })).sort((a, b) => b.n - a.n);
  /** Courses of brick: strong, close, mostly horizontal lines that paint and plaster don't have. */
  const lum = (x: number, y: number) => { const k = (y * pic.w + x) * 3; return pic.rgb[k]! * 0.299 + pic.rgb[k + 1]! * 0.587 + pic.rgb[k + 2]! * 0.114; };
  const rough = (w: Wall) => { let v = 0, h = 0, m = 0, n = 0; const ok = onWall(w), on = (x: number, y: number) => { const i = Math.floor((y / pic.h) * gh) * gw + Math.floor((x / pic.w) * gw); return i >= 0 && i < Q.length && ok(i); }; for (let y = 4; y < pic.h - 8; y += 2) for (let x = 4; x < pic.w - 8; x += 3) if (on(x, y) && on(x, y + 5) && on(x + 5, y) && on(x, y - 4)) { const a = lum(x, y); v += Math.abs(a - lum(x, y + 3)); h += Math.abs(a - lum(x + 3, y)); m += a; n++; } return n < 250 ? { v: 0, h: 0 } : { v: v / m, h: h / m }; };
  const all = sample((i) => kind[i] === C.wall), base = brighten(light(all.length > 40 ? middle(all) : [226, 222, 214]), 92); let wallC = base, accent: RoomDesign["accent"] = null;
  const made = (w: Wall, c: Rgb): RoomDesign["wall"] => { const { v, h } = rough(w), l = lab(c); if (v > 0.13 && v > h * 1.1) return l[0] > 62 && Math.hypot(l[1], l[2]) < 16 ? { finish: "white-brick", color: "#e4e1db" } : { finish: "brick", color: "#6e5951" }; if (h > 0.2 && h > v * 2.5 && l[2] > 8) return { finish: "slats", color: hex(brighten(c, 70)) }; return { finish: "paint", color: hex(c) }; };
  if (sides.length > 1) { const b = sides.find((x) => x.w === "back"), side = sides.filter((x) => x.w !== "back"), o = side.find((x) => b && x.n > side[0]!.n * 0.35 && Math.hypot(...lab(b.c).map((v, k) => v - lab(x.c)[k]!)) > 17); if (b && o) { const odd = b; wallC = o.c; accent = { wall: odd.w, ...made(odd.w, odd.c) }; } else wallC = sides[0]!.c; }
  const fc = sample((i) => kind[i] === C.floor), floorC = fc.length > 40 ? brighten(light(middle(fc)), 78) : null;
  const FL: FloorId[] = ["oak", "pale-oak", "walnut", "concrete", "marble", "carpet"], tex = TEXTURES as Record<string, { color: string }>, floor: RoomDesign["floor"] = floorC ? (() => { const id = FL.map((q) => ({ q, d: apart(floorC, unhex(tex[q]!.color)) + (q === "marble" || q === "carpet" ? 5 : 0) })).sort((a, b) => a.d - b.d)[0]!.q; return { finish: id, color: hex(floorC) }; })() : { finish: "pale-oak" };

  const d: RoomDesign = { v: 1, room, style, width: Math.round(W * 100) / 100, depth: Math.round(DP * 100) / 100, height: H, wall: !accent && sides[0] ? made(sides[0].w, wallC) : { finish: "paint", color: hex(wallC) }, accent, floor, windows: [], curtains: null, time: "day", items: [] };

  // ---- windows ----
  /** Where the line of sight through an image point meets the room's shell. */
  const shoot = (u: number, v: number, only?: Wall) => { const a = level([((u - 0.5) / fx), (-(v - 0.5) / fy), -1]), r: P3 = [a[0], a[1] - camH, a[2]], q: P3 = [r[0] * cy - r[2] * sy, r[1], r[0] * sy + r[2] * cy]; let t = Infinity, w: Wall = "back"; const tr = (n: number, k: Wall) => { if (n > 0 && n < t && (!only || k === only)) { t = n; w = k; } }; if (q[0] < 0) tr((-W / 2 - eye[0]) / q[0], "left"); else tr((W / 2 - eye[0]) / q[0], "right"); if (q[2] < 0) tr((-DP / 2 - eye[2]) / q[2], "back"); return { w, x: eye[0] + q[0] * t, y: eye[1] + q[1] * t, z: eye[2] + q[2] * t }; };
  const collect = (c: number[]) => { const by: Record<string, { a: number[]; y: number[] }> = {}; let n = 0; for (let y = 0; y < S.h; y += 2) for (let x = 0; x < S.w; x += 2) if (c.includes(S.c[y * S.w + x]!)) { n++; const h = shoot((x + 0.5) / S.w, (y + 0.5) / S.h), b = (by[h.w] ??= { a: [], y: [] }); b.a.push(h.w === "back" ? h.x : h.z); b.y.push(h.y); } return { by, n: (n * 4) / S.c.length }; };
  const panes = collect([C.window, C.blind]), cloth = collect([C.curtain]);
  for (const [w, q] of Object.entries(panes.by)) {
    if (q.a.length < 90) continue; const bins = new Map<number, number>(); q.a.forEach((v) => bins.set(Math.round(v / 0.15), (bins.get(Math.round(v / 0.15)) ?? 0) + 1)); const ks = [...bins.keys()].filter((k) => bins.get(k)! > Math.max(...bins.values()) * 0.18).sort((a, b) => a - b); let run = [ks[0]!]; const runs = [run]; for (const k of ks.slice(1)) { if (k - run.at(-1)! <= 3) run.push(k); else runs.push((run = [k])); }
    for (const r of runs.slice(0, 3)) { const a = r[0]! * 0.15 - 0.07, b = r.at(-1)! * 0.15 + 0.07, ys = q.y.filter((_, i) => q.a[i]! >= a && q.a[i]! <= b); if (b - a < 0.45 || ys.length < 60) continue; const y0 = clamp(pct(ys, 0.04), 0, H - 1), y1 = clamp(pct(ys, 0.97), y0 + 0.6, H - 0.12); d.windows.push(fitOpening(d, { wall: w as Wall, x: (a + b) / 2, y: y0 < 0.2 ? 0 : y0, w: b - a, h: y1 - (y0 < 0.2 ? 0 : y0) } as Opening)); }
  }
  // Black glass means the photo was taken after dark.
  const glass = sample((i) => kind[i] === C.window).map((c) => lab(c)[0]); if (glass.length > 60 && pct(glass, 0.6) < 24) d.time = "evening";
  if (cloth.n > 0.02) { const cc = sample((i) => kind[i] === C.curtain); d.curtains = hex(brighten(light(middle(cc)), 90)); if (!d.windows.length) { const [w, q] = Object.entries(cloth.by).sort((a, b) => b[1].a.length - a[1].a.length)[0]!, a = pct(q.a, 0.04), b = pct(q.a, 0.96); d.windows.push(fitOpening(d, { wall: w as Wall, x: (a + b) / 2, y: 0.3, w: Math.max(0.9, (b - a) * 0.72), h: H - 0.6 } as Opening)); } }
  if (!d.windows.length) d.windows.push(fitOpening(d, { wall: "front", x: 0, y: 0.85, w: Math.min(1.8, W * 0.5), h: H - 1.35 })); // daylight has to come from somewhere, so from behind the camera

  // ---- furniture ----
  const overlap = (a: Box, b: Box) => { const w = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0), h = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0); if (w <= 0 || h <= 0) return 0; const i = w * h; return i / Math.min((a.x1 - a.x0) * (a.y1 - a.y0), (b.x1 - b.x0) * (b.y1 - b.y0)); };
  /** What a bed looks like from the front: its frame, not its sheets. */
  const FRAME: Record<string, string> = { "velvet-channel-bed": "#1f4f60", "tufted-linen-bed": "#5d6066", "low-platform-bed": "#c9c6c0", "oak-chevron-bed": "#b98a55", "walnut-and-steel-bed": "#54342a", "mid-century-bed": "#9a7a68", "wingback-bed": "#b5aba2", "iron-bed": "#26272a", "navy-bed": "#27385f", "oak-platform-bed": "#a3845f" };
  const TABLES = ["desk", "dining-table", "coffee-table", "side-table", "nightstand"], need = (k: string) => (["bed", "sofa"].includes(k) ? 0.35 : ["art", "mirror", "tv", "lamp", "chair"].includes(k) ? 0.4 : 0.42), picks: (Box & { k: string })[] = [];
  /** One table often scores as desk, side table and coffee table at once. Those votes belong together. */
  const framed = (b: Box) => { let n = 0; for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) if (cls(b.x0 + ((x + 0.5) / 8) * (b.x1 - b.x0), b.y0 + ((y + 0.5) / 8) * (b.y1 - b.y0)) === C.art) n++; return n > 26; };
  const sure = (b: Box, k: string) => (k === "art" ? b.score >= (framed(b) ? 0.24 : 0.4) : !TABLES.includes(k) ? b.score >= need(k) : b.score >= 0.25 && 1 - s.boxes.reduce((n, o) => (TABLES.includes(K[o.label] ?? "") && Math.abs(o.x0 - b.x0) + Math.abs(o.x1 - b.x1) + Math.abs(o.y0 - b.y0) + Math.abs(o.y1 - b.y1) < 0.06 ? n * (1 - o.score) : n), 1) >= 0.45);
  for (const b of s.boxes) { const k = K[b.label]; if (!k || !sure(b, k) || (b.x1 - b.x0) * (b.y1 - b.y0) < 0.0012) continue; const fam = (q: string) => (TABLES.includes(q) ? "table" : ["chair", "stool", "sofa"].includes(q) ? "seat" : q); if (picks.some((p) => { const o = overlap(p, b); return fam(p.k) === fam(k) ? o > 0.62 : (p.k === "bed" && k === "sofa" && o > 0.6) || (k === "bed" && p.k === "sofa" && o > 0.6); })) continue; picks.push({ ...b, k }); }
  for (let i = picks.length - 1; i >= 0; i--) if (picks[i]!.k === "mirror" && picks.some((p) => p.k === "lamp" && overlap(p, picks[i]!) > 0.5)) picks.splice(i, 1);
  // Rugs are often segmented but not detected, and lie exactly on the floor, so their outline needs no depth.
  const onFloor: [number, number][] = []; for (let y = 0; y < S.h; y += 2) for (let x = 0; x < S.w; x += 2) if (S.c[y * S.w + x] === C.rug) { const a = level([(((x + 0.5) / S.w - 0.5) / fx), (-((y + 0.5) / S.h - 0.5) / fy), -1]), dy = a[1] - camH; if (dy < -0.05) { const t = camH / -dy, q: P3 = [a[0] * cy - a[2] * sy, 0, a[0] * sy + a[2] * cy]; onFloor.push([clamp(eye[0] + q[0] * t, -W / 2, W / 2), clamp(eye[2] + q[2] * t, -DP / 2, DP / 2)]); } }
  const rugBox = onFloor.length > 260 ? { x0: pct(onFloor.map((q) => q[0]), 0.02), x1: pct(onFloor.map((q) => q[0]), 0.98), z0: pct(onFloor.map((q) => q[1]), 0.02), z1: pct(onFloor.map((q) => q[1]), 0.98) } : null;
  if (rugBox) { for (let i = picks.length - 1; i >= 0; i--) if (picks[i]!.k === "rug") picks.splice(i, 1); picks.push({ label: 61, score: 1, x0: 0.1, y0: 0.5, x1: 0.9, y1: 0.99, k: "rug" }); }
  const one = (k: string) => { const f = picks.filter((p) => p.k === k); return (b: Box & { k: string }) => b.k !== k || f.indexOf(b) === 0; }, onlyBed = one("bed");
  const crops: Crop[] = []; let found = 0;
  const measure = (b: Box & { k: string }) => {
    const own = PART[b.k], ids: number[] = []; const x0 = Math.floor((b.x0 * D.w) / step), x1 = Math.ceil((b.x1 * D.w) / step), y0 = Math.floor((b.y0 * D.h) / step), y1 = Math.ceil((b.y1 * D.h) / step), ix = (x1 - x0) * 0.04, iy = (y1 - y0) * 0.04;
    for (let y = Math.max(0, Math.floor(y0 + iy)); y < Math.min(gh, y1 - iy); y++) for (let x = Math.max(0, Math.floor(x0 + ix)); x < Math.min(gw, x1 - ix); x++) { const i = y * gw + x, c = kind[i]!; if (![C.floor, C.ceiling, C.wall, C.window, C.curtain, C.rug].includes(c)) ids.push(i); }
    const mine = own ? ids.filter((i) => own.includes(kind[i]!)) : ids; let use = mine.length > Math.max(12, ids.length * 0.25) ? mine : ids;
    if (use.length < 8) for (let y = Math.max(0, y0); y < Math.min(gh, y1); y++) for (let x = Math.max(0, x0); x < Math.min(gw, x1); x++) use.push(y * gw + x);
    if (use.length < 4) return null;
    // Drop stray depth: keep what is near the bulk of the piece.
    const dist = (i: number) => Math.hypot(Q[i]![0] - eye[0], Q[i]![2] - eye[2]), m = pct(use.map(dist), 0.5), span = ["bed", "sofa", "cabinet", "dining-table", "desk"].includes(b.k) ? 2.2 : 0.75; use = use.filter((i) => Math.abs(dist(i) - m) < span);
    const ax = (k: 0 | 1 | 2, q: number) => pct(use.map((i) => Q[i]![k]), q), colour = light(middle(use.map((i) => col(((i % gw) * step + 0.5) / D.w, (Math.floor(i / gw) * step + 0.5) / D.h))));
    return { x0: ax(0, 0.03), x1: ax(0, 0.97), z0: ax(2, 0.03), z1: ax(2, 0.97), y0: ax(1, 0.03), y1: ax(1, 0.97), colour: brighten(colour, 84), use };
  };
  const choose = (kinds: string[], w: number, h: number, dp: number, c: Rgb, wt: [number, number, number] = [1, 1, 0.6]) => MODELS.filter((m) => kinds.includes(m.kind) && m.id !== "photo-frame").map((m) => ({ m, e: wt[0] * Math.abs(Math.log(m.size[0] / Math.max(w, 0.05))) + wt[1] * Math.abs(Math.log(m.size[1] / Math.max(h, 0.05))) + wt[2] * Math.abs(Math.log(m.size[2] / Math.max(dp, 0.05))) + apart(unhex(FRAME[m.id] ?? m.color), c) / 34 })).sort((a, b) => a.e - b.e)[0]!.m;
  const stretch = (size: Vec3, w: number, h: number, dp: number, r = 0.14): Vec3 => [clamp(w / size[0], 1 - r, 1 + r), clamp(h / size[1], 1 - r, 1 + r), clamp(dp / size[2], 1 - r, 1 + r)].map((v) => Math.round(v * 1000) / 1000) as Vec3;
  const add = (model: string, x: number, y: number, z: number, rot: number, extra: Partial<Item> = {}) => { const it = settle(d, { id: newItemId(), model, x, y, z, rot, ...extra }); d.items.push(it); found++; return it; };
  type M = NonNullable<ReturnType<typeof measure>>;
  const nearest = (m: M, only?: Wall[]): { w: Wall; gap: number } => ([["back", m.z0 + DP / 2], ["left", m.x0 + W / 2], ["right", W / 2 - m.x1]] as [Wall, number][]).filter(([w]) => !only || only.includes(w)).map(([w, gap]) => ({ w, gap })).sort((a, b) => a.gap - b.gap)[0]!;
  const against = (w: Wall, dp: number, m: M): [number, number] => (w === "back" ? [(m.x0 + m.x1) / 2, -DP / 2 + dp / 2 + 0.015] : w === "left" ? [-W / 2 + dp / 2 + 0.015, (m.z0 + m.z1) / 2] : [W / 2 - dp / 2 - 0.015, (m.z0 + m.z1) / 2]);
  /** Rays through the box edges at the piece's distance give its true width better than noisy depth does. */
  // A dark window can pass for a cupboard, but the outline of the glass gives it away.
  for (let i = picks.length - 1; i >= 0; i--) { const b = picks[i]!; if (b.k !== "cabinet") continue; let n = 0, w = 0; for (let y = 0; y < 12; y++) for (let x = 0; x < 12; x++) { n++; if ([C.window, C.blind, C.curtain, C.door].includes(cls(b.x0 + ((x + 0.5) / 12) * (b.x1 - b.x0), b.y0 + ((y + 0.5) / 12) * (b.y1 - b.y0)))) w++; } if (w > n * 0.4) picks.splice(i, 1); }
  // Globes hanging close together are one lamp.
  const hung = picks.filter((b) => b.k === "lamp" && b.y0 < 0.42 && (b.y0 + b.y1) / 2 < 0.4).sort((a, b) => (b.x1 - b.x0) * (b.y1 - b.y0) - (a.x1 - a.x0) * (a.y1 - a.y0)), hangs: typeof hung = [];
  for (const b of hung) { if (hangs.some((q) => Math.abs((q.x0 + q.x1) - (b.x0 + b.x1)) / 2 < 0.13 && Math.abs((q.y0 + q.y1) - (b.y0 + b.y1)) / 2 < 0.22)) picks.splice(picks.indexOf(b), 1); else hangs.push(b); }
  const order = ["rug", "bed", "sofa", "cabinet", "desk", "dining-table", "coffee-table", "side-table", "nightstand", "ottoman", "chair", "stool", "plant", "tv", "lamp", "vase", "laptop", "art", "mirror", "clock"]; picks.sort((a, b) => order.indexOf(a.k) - order.indexOf(b.k) || b.score - a.score);
  const under = (x: number, z: number) => d.items.filter((i) => mount(MODELS.find((q) => q.id === i.model)!.kind) === "floor" && !/rug/.test(i.model)).map((i) => ({ i, r: reach(i), h: sizeOf(i)[1] })).filter(({ i, r, h }) => h < 1.25 && Math.abs(i.x - x) < r[0] + 0.12 && Math.abs(i.z - z) < r[1] + 0.12).sort((a, b) => b.h - a.h)[0];

  const rugs: { m: M; tone: Rgb; vivid: number }[] = [];
  for (const b of picks) {
    if (!onlyBed(b)) continue; const m = measure(b); if (!m) continue; if (b.k === "rug" && rugBox) Object.assign(m, rugBox);
    if (["desk", "dining-table", "coffee-table", "side-table"].includes(b.k)) { const big = Math.max(m.x1 - m.x0, m.z1 - m.z0), tall = pct(m.use.map((i) => Q[i]![1]), 0.8); if (tall < 0.57 && big > 0.62) b.k = "coffee-table"; else if (big < 0.66 && tall < 0.72) b.k = "side-table"; else if (tall > 0.6 && b.k === "coffee-table") b.k = room === "dining" || room === "kitchen" ? "dining-table" : "desk"; }
    const w = m.x1 - m.x0, dz = m.z1 - m.z0, h = m.y1;
    if (b.k === "rug") {
      const c = sample((i) => kind[i] === C.rug), tone = c.length > 30 ? brighten(light(middle(c)), 84) : m.colour, vivid = c.length > 30 ? pct(c.map((q) => { const l = lab(q); return Math.hypot(l[1], l[2]); }), 0.6) : 0; rugs.push({ m, tone, vivid }); continue;
    }
    if (b.k === "bed") {
      // The head is the wall the bed runs away from: the one where the bed is tallest, or simply the nearest.
      const top = m.use.filter((i) => Q[i]![1] > m.y1 - 0.18), hx = pct(top.map((i) => Q[i]![0]), 0.5), hz = pct(top.map((i) => Q[i]![2]), 0.5), sc = (["back", "left", "right"] as Wall[]).map((q) => ({ q, g: (q === "back" ? m.z0 + DP / 2 : q === "left" ? m.x0 + W / 2 : W / 2 - m.x1) + 0.7 * (q === "back" ? hz + DP / 2 : q === "left" ? hx + W / 2 : W / 2 - hx) })).sort((p, q) => p.g - q.g)[0]!.q;
      const across = sc === "back" ? w : dz, wide = clamp(across, 1.0, 2.15), board = top.length > 12 ? brighten(light(middle(top.map((i) => col(((i % gw) * step + 0.5) / D.w, (Math.floor(i / gw) * step + 0.5) / D.h)))), 78) : m.colour, q = choose(["bed"], wide, clamp(m.y1, 0.8, 1.7), 2.2, board, [0.8, 0.5, 0]), [x, z] = against(sc, q.size[2], m); add(q.id, x, 0, z, facing[sc], { scale: stretch(q.size, wide, q.size[1], q.size[2], 0.2) }); continue;
    }
    if (b.k === "sofa" || b.k === "cabinet" || b.k === "desk") {
      const n = nearest(m), wallish = n.gap < (b.k === "sofa" ? 0.55 : 0.8) || b.k === "cabinet", sideways = n.w !== "back", len = clamp(sideways ? dz : w, b.k === "sofa" ? 1.3 : 0.5, 3.6); let kinds = [b.k];
      if (b.k === "cabinet") { if (room === "kitchen") { if (d.items.some((i) => i.model.startsWith("kitchen"))) continue; const q = choose(["kitchen"], 3, 2.25, 0.62, m.colour), [x, z] = against(n.w, 0.62, m); add(q.id, x, 0, z, facing[n.w], { scale: [clamp(len / 3, 0.75, 1.3), 1, 1] }); continue; } if (m.y0 > 0.95) continue; kinds = h > 1.5 ? (m.use.filter((i) => [24, 62].includes(kind[i]!)).length > m.use.length * 0.4 ? ["bookshelf"] : ["wardrobe"]) : h > 0.95 ? ["dresser", "bookshelf"] : len > 1.15 ? ["sideboard", "tv-stand", "dresser"] : ["dresser", "nightstand"]; }
      const q = choose(kinds, len, clamp(h, 0.4, 2.3), b.k === "sofa" ? 0.95 : 0.5, m.colour, [1.1, b.k === "desk" ? 0.3 : 0.7, 0]), [ax2, az] = against(n.w, q.size[2], m); let x = ax2, z = az, rot = facing[n.w];
      if (!wallish) { x = (m.x0 + m.x1) / 2; z = m.z1 - q.size[2] / 2; rot = b.k === "sofa" && z > eye[2] - 1.2 ? Math.PI : 0; }
      add(q.id, x, 0, z, rot, { scale: stretch(q.size, len, q.size[1], q.size[2], 0.2), ...(b.k === "sofa" && apart(unhex(q.color), m.colour) > 20 ? { tint: hex(m.colour) } : {}) }); continue;
    }
    if (TABLES.includes(b.k)) {
      const cx = (m.x0 + m.x1) / 2, cz = (m.z0 + m.z1) / 2, bed = d.items.find((i) => MODELS.find((q) => q.id === i.model)!.kind === "bed"), byBed = bed && Math.hypot(bed.x - cx, bed.z - cz) < 2 && Math.max(w, dz) < 0.85, k = byBed ? "nightstand" : b.k === "nightstand" ? "side-table" : b.k, turn = dz > w * 1.25 && k !== "side-table", L = turn ? dz : w, q = choose([k], clamp(L, 0.35, 2.4), clamp(h, 0.35, 0.95), clamp(turn ? w : dz, 0.35, 1.2), m.colour, [1, 0.6, 0.2]);
      if (byBed) { const n = Math.abs(Math.sin(bed.rot)) < 0.5 ? "back" : bed.rot > 0 ? "left" : "right", [bx, bz] = reach(bed), side = n === "back" ? Math.sign(cx - bed.x) || 1 : Math.sign(cz - bed.z) || 1; add(q.id, n === "back" ? bed.x + side * (bx + q.size[0] / 2 + 0.06) : bed.x > 0 ? W / 2 - 0.25 : -W / 2 + 0.25, 0, n === "back" ? -DP / 2 + q.size[2] / 2 + 0.03 : bed.z + side * (bz + q.size[0] / 2 + 0.06), facing[n]); } else add(q.id, cx, 0, m.z1 - Math.min(turn ? q.size[0] : q.size[2], dz + 0.3) / 2, turn ? Math.PI / 2 : 0, { scale: stretch(q.size, clamp(L, 0.35, 2.4), q.size[1], q.size[2], 0.2) }); continue;
    }
    if (["chair", "stool", "ottoman"].includes(b.k)) {
      const cx = (m.x0 + m.x1) / 2, cz = (m.z0 + m.z1) / 2, t = d.items.filter((i) => ["desk", "dining-table"].includes(MODELS.find((q) => q.id === i.model)!.kind)).map((i) => ({ i, g: Math.hypot(i.x - cx, i.z - cz) - Math.max(...reach(i)) })).sort((p, q) => p.g - q.g)[0], big = Math.max(w, dz) > 0.68, by = t && t.g < 0.75, desk = by && MODELS.find((q) => q.id === t.i.model)!.kind === "desk";
      const kinds = b.k === "chair" ? (desk ? ["office-chair", "chair"] : by ? ["chair"] : big ? ["armchair"] : ["armchair", "chair"]) : [b.k], q = choose(kinds, Math.max(0.4, Math.min(w, 0.95)), clamp(h, 0.35, 1.25), Math.max(0.4, Math.min(dz, 0.95)), m.colour, [0.7, 0.8, 0.2]); let rot = by ? Math.atan2(t.i.x - cx, t.i.z - cz) : Math.atan2(-cx * 0.8, -cz * 0.8 + 0.3); if (by) { const s90 = Math.round(rot / (Math.PI / 2)) * (Math.PI / 2); rot = s90 + clamp(rot - s90, -0.3, 0.3); }
      add(q.id, cx, 0, cz, b.k === "chair" ? rot : 0); continue;
    }
    if (b.k === "plant") { if (m.y1 - m.y0 < 0.35 && m.y0 > 0.5) { const u = under((m.x0 + m.x1) / 2, (m.z0 + m.z1) / 2); add("flowers-in-glass", (m.x0 + m.x1) / 2, u ? u.h : m.y0, (m.z0 + m.z1) / 2, 0); } else { const k = clamp(h / 0.84, 0.6, 2.1), u = m.y0 > 0.45 && under((m.x0 + m.x1) / 2, (m.z0 + m.z1) / 2); if (!u) add("potted-plant", (m.x0 + m.x1) / 2, 0, (m.z0 + m.z1) / 2, b.x0 * 6, { scale: [k, k, k] }); } continue; }
    if (b.k === "lamp") {
      const cx = (m.x0 + m.x1) / 2, cz = (m.z0 + m.z1) / 2, u = under(cx, cz), far = Math.hypot(cx - eye[0], cz - eye[2]), rise = (v: number) => { const a = level([(((b.x0 + b.x1) / 2 - 0.5) / fx), (-(v - 0.5) / fy), -1]); return camH + ((a[1] - camH) / Math.max(0.2, Math.hypot(a[0], a[2]))) * far; };
      m.y0 = clamp(rise(b.y1), 0, H); m.y1 = clamp(rise(b.y0), m.y0 + 0.1, H); const tall = m.y1 - m.y0;
      if (m.y1 > H - 0.35 || m.y0 > (u ? u.h + 0.3 : 1.2) || b.y0 < 0.02) { const q = choose(["pendant"], w, H - m.y0, dz, m.colour, [0.8, 0.5, 0]), k = clamp((H - Math.max(m.y0, 1.2)) / q.size[1], 0.55, 1.25); add(q.id, cx, H, cz, 0, { scale: [k, k, k] }); }
      else if (m.y0 > 0.3 && tall < 0.95) { const q = choose(["table-lamp"], w, clamp(tall, 0.3, 0.8), w, m.colour, [0.4, 0.8, 0]); add(q.id, cx, m.y0, cz, 0.4); }
      else if (tall > 0.55 || m.y1 > 1.1) { const q = choose(["floor-lamp"], w, clamp(m.y1, 1.2, 2), w, m.colour, [0.4, 0.8, 0]); add(q.id, cx, 0, cz, 0); } continue;
    }
    if (b.k === "tv" || b.k === "vase" || b.k === "laptop") {
      const cx = (m.x0 + m.x1) / 2, cz = (m.z0 + m.z1) / 2, u = under(cx, cz); if (b.k === "laptop") continue; if (b.k === "vase") { if (u) { const q = choose(["vase"], w, m.y1 - u.h, w, m.colour, [0.3, 0.5, 0]); add(q.id, clamp(cx, u.i.x - u.r[0] + 0.1, u.i.x + u.r[0] - 0.1), u.h, clamp(cz, u.i.z - u.r[1] + 0.1, u.i.z + u.r[1] - 0.1), 0); } continue; }
      const deskU = u && MODELS.find((q) => q.id === u.i.model)!.kind === "desk", L = Math.max(w, dz), a = shoot((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2), q = deskU ? (L > 0.75 ? "monitor-wide" : "monitor") : L > 1.45 ? "tv-75" : "tv-55"; if (u) add(q, u.i.x, u.h, u.i.z, u.i.rot); else { const [x, z] = a.w === "back" ? [a.x, -DP / 2 + 0.13] : a.w === "left" ? [-W / 2 + 0.13, a.z] : [W / 2 - 0.13, a.z]; add(q, x, Math.max(0.4, m.y0), z, facing[a.w]); } continue;
    }
    // things on walls
    const mid = shoot((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2), p0 = shoot(b.x0, b.y0, mid.w), p1 = shoot(b.x1, b.y1, mid.w), hw = Math.abs(mid.w === "back" ? p1.x - p0.x : p1.z - p0.z), hh = Math.abs(p0.y - p1.y); if (!Number.isFinite(hw + hh) || hw > 4 || hw < 0.12 || hh < 0.12 || mid.y < 0.5 || mid.y > H - 0.1) continue; const x = mid.x, z = mid.z;
    if (b.k === "art") { const it = add("photo-frame", x, mid.y, z, facing[mid.w], { scale: [clamp(hw / 0.6, 0.4, 2.5), clamp(hh / 0.8, 0.4, 2.5), 1] }); crops.push({ item: it.id, x0: b.x0, y0: b.y0, x1: b.x1, y1: b.y1 }); }
    else { const q = choose([b.k], hw, hh, 0.04, m.colour, [1, 1, 0]); add(q.id, x, mid.y, z, facing[mid.w], { scale: stretch(q.size, hw, hh, q.size[2], 0.35) }); }
  }
  for (const { m, tone, vivid } of rugs) {
    // The part under a bed or sofa is hidden, so carry the rug on underneath it.
    let { x0, x1, z0, z1 } = m; const on = d.items.find((i) => ["bed", "sofa"].includes(MODELS.find((q) => q.id === i.model)!.kind)); if (on) { const [ax, az] = reach(on); if (x0 < on.x + ax && x1 > on.x - ax && z0 < on.z + az + 0.4 && z1 > on.z - az) { const mid = on.x, half = Math.max(mid - x0, x1 - mid, 0.9); if (Math.abs(Math.sin(on.rot)) < 0.5) { x0 = Math.max(-W / 2 + 0.1, mid - half); x1 = Math.min(W / 2 - 0.1, mid + half); z0 = Math.min(z0, on.z + az * 0.1); } } }
    const rw = clamp(x1 - x0, 0.9, W - 0.1), rd = clamp(z1 - z0, 0.7, DP - 0.1), t = rw < rd, L = Math.max(rw, rd), N = Math.min(rw, rd), plain = vivid < 16, RUG: Record<string, string> = { "teal-vintage-rug": "#4f9a92", "vintage-red-rug": "#b0566b", "gold-medallion-rug": "#96804f", "denim-rug": "#7f90a6", "moroccan-rug": "#d8c49c", "black-and-white-rug": "#8d8c89" };
    const q = plain ? MODELS.find((k) => k.id === "wave-wool-rug")! : MODELS.filter((k) => RUG[k.id]).map((k) => ({ k, e: apart(unhex(RUG[k.id]!), tone) })).sort((a, b) => a.e - b.e)[0]!.k;
    add(q.id, (x0 + x1) / 2, 0, (z0 + z1) / 2, t ? Math.PI / 2 : 0, { scale: [clamp(L / q.size[0], 0.6, 1.8), 1, clamp(N / q.size[2], 0.6, 1.8)], ...(plain ? { tint: hex(tone) } : {}) });
  }
  // ---- nothing may stand inside something else ----
  const flat = (i: Item) => { const k = MODELS.find((q) => q.id === i.model)!.kind; return mount(k) !== "floor" || k === "rug"; }, soft = (i: Item) => ["chair", "office-chair", "stool"].includes(MODELS.find((q) => q.id === i.model)!.kind);
  const kept: Item[] = [];
  for (let it of d.items) {
    if (flat(it)) { kept.push(it); continue; } let ok = true;
    for (let pass = 0; pass < 8; pass++) { ok = true; for (const o of kept) { if (flat(o)) continue; const [ax, az] = reach(it), [bx, bz] = reach(o), slack = soft(it) || soft(o) ? 0.28 : 0.01, px = ax + bx - Math.abs(it.x - o.x) - slack, pz = az + bz - Math.abs(it.z - o.z) - slack; if (px > 0.002 && pz > 0.002) { ok = false; it = settle(d, px < pz ? { ...it, x: it.x + (Math.sign(it.x - o.x) || 1) * (px + 0.004) } : { ...it, z: it.z + (Math.sign(it.z - o.z) || 1) * (pz + 0.004) }); } } if (ok) break; }
    if (ok) kept.push(it); else found--;
  }
  // Small things follow the furniture they stand on. A lamp with nothing under it gets the side table that was hidden.
  d.items = kept.flatMap((i) => {
    const k = MODELS.find((q) => q.id === i.model)!; if (mount(k.kind) !== "top" || k.kind === "tv" && i.y > 0.3 && !under(i.x, i.z)) return [i];
    const on = kept.filter((o) => !flat(o)).map((o) => ({ o, r: reach(o), h: sizeOf(o)[1] })).filter((q) => q.h < 1.25 && !["chair", "office-chair", "stool", "armchair", "sofa", "bed", "plant", "floor-lamp", "ottoman"].includes(MODELS.find((z) => z.id === q.o.model)!.kind)).map((q) => ({ ...q, g: Math.max(Math.abs(i.x - q.o.x) - q.r[0], Math.abs(i.z - q.o.z) - q.r[1]) })).sort((a, b) => a.g - b.g)[0];
    if (on && on.g < 0.3) return [settle(d, { ...i, y: on.h, x: clamp(i.x, on.o.x - on.r[0] + 0.12, on.o.x + on.r[0] - 0.12), z: clamp(i.z, on.o.z - on.r[1] + 0.1, on.o.z + on.r[1] - 0.1) })];
    if (k.kind !== "table-lamp") return []; const q = choose(["side-table"], 0.45, 0.55, 0.45, [130, 100, 80]); return [settle(d, { id: newItemId(), model: q.id, x: i.x, y: 0, z: i.z, rot: 0 }), settle(d, { ...i, y: q.size[1] })];
  });
  // the photo's own viewpoint
  const fwd = level([0, 0, -1]), vx = fwd[0] * cy - fwd[2] * sy, vz = fwd[0] * sy + fwd[2] * cy, vy = fwd[1] - camH;
  d.view = { x: clamp(eye[0], -W / 2 + 0.25, W / 2 - 0.25), y: clamp(eye[1], 0.7, H - 0.3), z: clamp(eye[2], -DP / 2 + 0.3, DP / 2 - 0.25), yaw: Math.atan2(-vx, -vz), pitch: Math.atan2(vy, Math.hypot(vx, vz)), fov: clamp((2 * Math.atan(0.5 / f) * 180) / Math.PI, 40, 88) };
  return { design: d, crops: crops.filter((c) => d.items.some((i) => i.id === c.item)), found };
}
