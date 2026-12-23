// The editable 3D room: what is in it, where it stands, and every operation on it.
// Pure functions, shared by the app, the server and the 3D engine.
import type { FloorId, RoomTypeId, StyleId } from "./catalog.ts";
import FURNITURE from "./furniture.json" with { type: "json" };

export type Vec3 = [number, number, number];
export type Wall = "back" | "front" | "left" | "right";
export type WallFinish = "paint" | "plaster" | "brick" | "white-brick" | "concrete" | "wood" | "slats";
export interface Model { id: string; kind: string; name: string; size: Vec3; color: string }
/** x runs along the wall from its centre (left to right in world axes), y is the sill. Metres. */
export interface Opening { wall: Wall; x: number; y: number; w: number; h: number }
export interface Item { id: string; model: string; x: number; y: number; z: number; rot: number; scale?: Vec3; tint?: string; img?: string }
export interface View { x: number; y: number; z: number; yaw: number; pitch: number; fov: number }
export interface RoomDesign {
  v: 1; room: RoomTypeId; style: StyleId; width: number; depth: number; height: number;
  wall: { finish: WallFinish; color: string }; accent: { wall: Wall; finish: WallFinish; color: string } | null;
  floor: { finish: FloorId; color?: string }; windows: Opening[]; curtains: string | null; time: "day" | "evening"; items: Item[]; view?: View;
}

/** Pieces the engine builds itself because no scanned product exists for them. */
const BUILT: Model[] = [
  { id: "tv-55", kind: "tv", name: "55 inch TV", size: [1.23, 0.74, 0.2], color: "#0c0d0f" }, { id: "tv-75", kind: "tv", name: "75 inch TV", size: [1.67, 1.0, 0.26], color: "#0c0d0f" },
  { id: "monitor", kind: "monitor", name: "Monitor", size: [0.61, 0.46, 0.18], color: "#141518" }, { id: "monitor-wide", kind: "monitor", name: "Ultrawide monitor", size: [0.86, 0.48, 0.22], color: "#141518" },
  { id: "books", kind: "books", name: "Stack of books", size: [0.25, 0.11, 0.18], color: "#a89a86" }, { id: "books-row", kind: "books", name: "Row of books", size: [0.36, 0.25, 0.17], color: "#8d8071" },
  { id: "photo-frame", kind: "art", name: "Your picture", size: [0.6, 0.8, 0.03], color: "#d8d4cc" },
  { id: "kitchen-white", kind: "kitchen", name: "White kitchen", size: [3.0, 2.25, 0.62], color: "#e8e6e1" }, { id: "kitchen-walnut", kind: "kitchen", name: "Walnut kitchen", size: [3.0, 2.25, 0.62], color: "#7d583d" }, { id: "kitchen-ink", kind: "kitchen", name: "Ink kitchen", size: [3.0, 2.25, 0.62], color: "#2b3238" },
  { id: "island-white", kind: "island", name: "White island", size: [1.8, 0.92, 0.85], color: "#e8e6e1" }, { id: "island-walnut", kind: "island", name: "Walnut island", size: [1.8, 0.92, 0.85], color: "#7d583d" }, { id: "island-ink", kind: "island", name: "Ink island", size: [1.8, 0.92, 0.85], color: "#2b3238" },
  { id: "light-bar", kind: "led", name: "Light bar", size: [1.2, 0.03, 0.03], color: "#ffffff" },
];
export const MODELS: Model[] = [...(FURNITURE as unknown as Model[]), ...BUILT];
const BY_ID = new Map(MODELS.map((m) => [m.id, m]));
export const modelById = (id: string) => BY_ID.get(id);
export const isBuilt = (id: string) => BUILT.some((b) => b.id === id);

/** What the person sees when browsing. Kinds in one group can stand in for each other. */
export const GROUPS: { id: string; name: string; kinds: string[] }[] = [
  { id: "bed", name: "Beds", kinds: ["bed"] }, { id: "sofa", name: "Sofas", kinds: ["sofa"] }, { id: "armchair", name: "Armchairs", kinds: ["armchair", "ottoman"] },
  { id: "chair", name: "Chairs", kinds: ["chair", "office-chair", "stool"] }, { id: "desk", name: "Desks", kinds: ["desk"] }, { id: "table", name: "Tables", kinds: ["dining-table", "coffee-table", "side-table"] },
  { id: "nightstand", name: "Nightstands", kinds: ["nightstand"] }, { id: "wardrobe", name: "Wardrobes", kinds: ["wardrobe"] }, { id: "storage", name: "Storage", kinds: ["dresser", "sideboard", "tv-stand", "bookshelf", "cart"] },
  { id: "lamp", name: "Lamps", kinds: ["table-lamp", "floor-lamp", "pendant", "led"] }, { id: "rug", name: "Rugs", kinds: ["rug"] }, { id: "wall", name: "Wall decor", kinds: ["art", "mirror", "clock"] },
  { id: "decor", name: "Decor", kinds: ["plant", "vase", "planter", "books"] }, { id: "screen", name: "Screens", kinds: ["tv", "monitor"] }, { id: "kitchen", name: "Kitchen", kinds: ["kitchen", "island"] },
];
export const groupOf = (kind: string) => GROUPS.find((g) => g.kinds.includes(kind)) ?? GROUPS[0]!;
/** Best stand-ins first: the same kind, then the rest of the group. */
export const alternatives = (kind: string) => { const g = groupOf(kind); return [...MODELS.filter((m) => m.kind === kind), ...MODELS.filter((m) => m.kind !== kind && g.kinds.includes(m.kind) && mount(m.kind) === mount(kind))].filter((m) => m.id !== "photo-frame"); };

export type Mount = "floor" | "wall" | "ceiling" | "top";
export const mount = (kind: string): Mount => (["art", "mirror", "clock", "led"].includes(kind) ? "wall" : kind === "pendant" ? "ceiling" : ["table-lamp", "vase", "books", "tv", "monitor", "planter"].includes(kind) ? "top" : "floor");
export const isLamp = (kind: string) => ["table-lamp", "floor-lamp", "pendant", "led"].includes(kind);
export const sizeOf = (i: Pick<Item, "model" | "scale">): Vec3 => { const s = modelById(i.model)!.size, k = i.scale ?? [1, 1, 1]; return [s[0] * k[0], s[1] * k[1], s[2] * k[2]]; };
/** Half extents on the floor after rotation. */
export const reach = (i: Item): [number, number] => { const [w, , d] = sizeOf(i), c = Math.abs(Math.cos(i.rot)), s = Math.abs(Math.sin(i.rot)); return [(w * c + d * s) / 2, (w * s + d * c) / 2]; };

const r3 = (v: number) => Math.round(v * 1000) / 1000, clamp = (v: number, a: number, b: number) => Math.min(Math.max(v, Math.min(a, b)), Math.max(a, b));
export const newItemId = () => Math.random().toString(36).slice(2, 9);
const angle = (a: number) => r3(Math.atan2(Math.sin(a), Math.cos(a)));

/** Which wall a wall piece hangs on, from where it faces. */
export const wallOf = (i: Item): Wall => { const x = Math.sin(i.rot), z = Math.cos(i.rot); return Math.abs(z) >= Math.abs(x) ? (z > 0 ? "back" : "front") : x > 0 ? "left" : "right"; };
export const facing: Record<Wall, number> = { back: 0, front: Math.PI, left: Math.PI / 2, right: -Math.PI / 2 };

/** Keeps a piece inside the room, and flush where it should be. */
export function settle(d: RoomDesign, i: Item): Item {
  const kind = modelById(i.model)!.kind, [w, h] = sizeOf(i), m = mount(kind), W = d.width / 2, D = d.depth / 2, o = { ...i, rot: angle(i.rot) };
  if (m === "wall") {
    const wall = wallOf(o); o.rot = r3(facing[wall]);
    o.y = clamp(o.y, h / 2 + 0.05, d.height - h / 2 - 0.05);
    if (wall === "back" || wall === "front") { o.z = wall === "back" ? -D + 0.004 : D - 0.004; o.x = clamp(o.x, -W + w / 2, W - w / 2); } else { o.x = wall === "left" ? -W + 0.004 : W - 0.004; o.z = clamp(o.z, -D + w / 2, D - w / 2); }
  } else {
    const [rx, rz] = reach(o), gap = kind === "rug" ? 0.02 : 0.015;
    o.x = clamp(o.x, -W + rx + gap, W - rx - gap); o.z = clamp(o.z, -D + rz + gap, D - rz - gap);
    if (m === "ceiling") o.y = d.height; else if (m === "floor") o.y = 0; else o.y = clamp(o.y, 0, d.height - h);
  }
  return { ...o, x: r3(o.x), y: r3(o.y), z: r3(o.z) };
}

/** Swaps one piece for another in the same spot. A piece that stood against a wall still does. */
export function replaceItem(d: RoomDesign, id: string, model: string): RoomDesign {
  const at = d.items.find((i) => i.id === id), to = modelById(model);
  if (!at || !to) return d;
  const kindFrom = modelById(at.model)!.kind, before = sizeOf(at), next: Item = { id: at.id, model, x: at.x, y: at.y, z: at.z, rot: at.rot };
  const after = to.size, W = d.width / 2, D = d.depth / 2;
  if (mount(to.kind) === "floor" && mount(kindFrom) === "floor") {
    // Its back is on local minus z. Hold that edge still when it is near a wall.
    const bx = at.x - (Math.sin(at.rot) * before[2]) / 2, bz = at.z - (Math.cos(at.rot) * before[2]) / 2;
    if (W - Math.abs(bx) < 0.3 || D - Math.abs(bz) < 0.3) { next.x = bx + (Math.sin(at.rot) * after[2]) / 2; next.z = bz + (Math.cos(at.rot) * after[2]) / 2; }
  }
  const rise = after[1] - before[1], [rx, rz] = reach(at);
  return { ...d, items: d.items.map((i) => {
    if (i.id === id) return settle(d, next);
    // Things standing on it follow its new height.
    if (mount(kindFrom) === "floor" && mount(modelById(i.model)!.kind) === "top" && i.y > 0.05 && Math.abs(i.x - at.x) < rx && Math.abs(i.z - at.z) < rz && Math.abs(i.y - before[1]) < 0.12) return { ...i, y: r3(i.y + rise) };
    return i;
  }) };
}
const kindOf = (i: Item) => modelById(i.model)!.kind;
/** Small things standing on a piece. */
export function riders(d: RoomDesign, id: string): Item[] {
  const at = d.items.find((i) => i.id === id); if (!at || mount(kindOf(at)) !== "floor" || kindOf(at) === "rug") return [];
  const [rx, rz] = reach(at), h = sizeOf(at)[1]; return d.items.filter((i) => i.id !== id && mount(kindOf(i)) === "top" && i.y > 0.05 && Math.abs(i.x - at.x) <= rx && Math.abs(i.z - at.z) <= rz && Math.abs(i.y - h) < 0.15);
}
/** Moves or turns a piece, and whatever stands on it goes along. */
export function moveItem(d: RoomDesign, id: string, p: Partial<Pick<Item, "x" | "y" | "z" | "rot">>): RoomDesign {
  const at = d.items.find((i) => i.id === id); if (!at) return d;
  const to = settle(d, { ...at, ...p }), on = new Set(riders(d, id).map((i) => i.id)), a = to.rot - at.rot, c = Math.cos(a), s = Math.sin(a);
  return { ...d, items: d.items.map((i) => { if (i.id === id) return to; if (!on.has(i.id)) return i; const dx = i.x - at.x, dz = i.z - at.z; return { ...i, x: r3(to.x + dx * c + dz * s), z: r3(to.z - dx * s + dz * c), rot: angle(i.rot + a) }; }) };
}
/** Same place, look and size. */
export const sameItem = (a: Item, b: Item) => a.model === b.model && a.x === b.x && a.y === b.y && a.z === b.z && a.rot === b.rot && a.tint === b.tint && a.img === b.img && JSON.stringify(a.scale) === JSON.stringify(b.scale);

/** Adds a piece where there is space for it, near where the person is looking. */
export function addItem(d: RoomDesign, model: string, extra: Partial<Item> = {}): { design: RoomDesign; id: string } | null {
  const m = modelById(model); if (!m) return null;
  const id = newItemId(), W = d.width / 2, D = d.depth / 2, how = mount(m.kind), base: Item = { id, model, x: 0, y: 0, z: 0, rot: 0, ...extra }, out = (i: Item) => ({ design: { ...d, items: [...d.items, settle(d, i)] }, id });
  if (how === "ceiling") return out({ ...base, x: 0, z: 0, y: d.height });
  const solid = d.items.filter((i) => mount(kindOf(i)) === "floor" && kindOf(i) !== "rug");
  if (how === "wall") {
    const y = m.kind === "led" ? d.height - 0.15 : 1.6;
    for (const w of ["back", "left", "right", "front"] as Wall[]) { const L = wallLength(d, w); for (let k = 0; k < 24; k++) { const a = (k % 2 ? -1 : 1) * Math.ceil(k / 2) * (L / 26); if (Math.abs(a) + m.size[0] / 2 + 0.1 > L / 2) continue; const i = settle(d, { ...base, rot: facing[w], y, x: w === "back" || w === "front" ? a : 0, z: w === "left" || w === "right" ? a : 0 }); if (w === "left" || w === "right") i.x = w === "left" ? -W + 0.004 : W - 0.004; const hitW = d.windows.some((o) => o.wall === w && Math.abs(o.x - a) < (o.w + m.size[0]) / 2 + 0.08), hitI = d.items.some((o) => mount(kindOf(o)) === "wall" && wallOf(o) === w && Math.abs((w === "back" || w === "front" ? o.x : o.z) - a) < (sizeOf(o)[0] + m.size[0]) / 2 + 0.06 && Math.abs(o.y - y) < (sizeOf(o)[1] + m.size[1]) / 2), tall = solid.some((o) => { const [rx, rz] = reach(o), near = w === "back" ? o.z - rz + D : w === "front" ? D - o.z - rz : w === "left" ? o.x - rx + W : W - o.x - rx; return near < 0.3 && sizeOf(o)[1] > y - m.size[1] / 2 && Math.abs((w === "back" || w === "front" ? o.x : o.z) - a) < (w === "back" || w === "front" ? rx : rz) + m.size[0] / 2; }); if (!hitW && !hitI && !tall) return { design: { ...d, items: [...d.items, i] }, id }; } }
    return out({ ...base, y, z: -D, rot: 0 });
  }
  if (how === "top") {
    const tops = solid.filter((o) => ["nightstand", "desk", "dining-table", "coffee-table", "side-table", "dresser", "sideboard", "tv-stand", "island"].includes(kindOf(o)) && sizeOf(o)[0] > m.size[0] * 0.8).sort((a, b) => (m.kind === "tv" ? Number(kindOf(b) === "tv-stand") - Number(kindOf(a) === "tv-stand") : m.kind === "monitor" ? Number(kindOf(b) === "desk") - Number(kindOf(a) === "desk") : 0));
    for (const o of tops) for (const f of [0, -0.3, 0.3]) { const w = sizeOf(o)[0], x = o.x + Math.cos(o.rot) * w * f, z = o.z - Math.sin(o.rot) * w * f; if (!riders(d, o.id).some((r) => Math.hypot(r.x - x, r.z - z) < (sizeOf(r)[0] + m.size[0]) / 2)) return out({ ...base, x, z, y: sizeOf(o)[1], rot: o.rot }); }
    return m.kind === "tv" ? out({ ...base, x: 0, z: -D + 0.14, y: 0.9 }) : out(base);
  }
  if (m.kind === "rug") return out(base);
  const free = (i: Item) => { const [ax, az] = reach(i); return Math.max(0, ...solid.map((o) => { const [bx, bz] = reach(o); return Math.min(ax + bx + 0.04 - Math.abs(i.x - o.x), az + bz + 0.04 - Math.abs(i.z - o.z)); })); }, hug = !["chair", "office-chair", "stool", "armchair", "ottoman", "coffee-table", "dining-table", "side-table", "plant", "floor-lamp", "island"].includes(m.kind);
  let best = settle(d, base), score = Infinity;
  const look = d.view ? { x: d.view.x - Math.sin(d.view.yaw) * 2.4, z: d.view.z - Math.cos(d.view.yaw) * 2.4 } : { x: 0, z: 0 };
  for (const w of hug ? (["back", "right", "left", "front"] as Wall[]) : ([null] as (Wall | null)[])) for (let a = 0; a <= 16; a++) for (let b = 0; b <= (w ? 0 : 16); b++) {
    const u = a / 8 - 1, v = b / 8 - 1, i = settle(d, w === null ? { ...base, x: u * W, z: v * D } : { ...base, rot: facing[w], x: w === "left" ? -W : w === "right" ? W : u * W, z: w === "back" ? -D : w === "front" ? D : u * D });
    const blocks = w && m.size[1] > 1 ? d.windows.some((o) => o.wall === w && Math.abs(o.x - (w === "back" || w === "front" ? i.x : i.z)) < (o.w + m.size[0]) / 2) : false, eye = d.view ? Math.max(0, 0.9 - Math.hypot(i.x - d.view.x, i.z - d.view.z)) * 4 : 0, c = free(i) * 20 + (blocks ? 3 : 0) + eye + Math.hypot(i.x - look.x, i.z - look.z) * 0.4 + (w === "front" ? 1 : 0) + (["plant", "floor-lamp", "side-table"].includes(m.kind) ? Math.max(0, Math.min(W - Math.abs(i.x), D - Math.abs(i.z)) - 0.5) * 2 : 0); if (c < score) { score = c; best = i; }
  }
  return { design: { ...d, items: [...d.items, best] }, id };
}

/** Applies a suggestion from the assistant (style, colours, floor, time, size, extras) to the room. */
export function applyScene(d: RoomDesign, p: Record<string, unknown>): RoomDesign {
  let n = d; const hex = (v: unknown) => (typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : null), size: Partial<RoomDesign> = {};
  if (typeof p.style === "string" && p.style !== d.style && p.style in LOOKS3D) n = restyle(n, p.style as StyleId);
  if (hex(p.wallColor)) n = { ...n, wall: { finish: "paint", color: hex(p.wallColor)! }, accent: null };
  if (hex(p.accentColor)) n = { ...n, accent: { wall: n.accent?.wall ?? accentWall(n), finish: "paint", color: hex(p.accentColor)! } };
  if (typeof p.floor === "string" && ["oak", "pale-oak", "walnut", "herringbone", "concrete", "marble", "tatami", "carpet", "gloss"].includes(p.floor)) n = { ...n, floor: { finish: p.floor as FloorId } };
  if (p.time === "day" || p.time === "evening") n = { ...n, time: p.time };
  for (const k of ["width", "depth", "height"] as const) if (typeof p[k] === "number" && Number.isFinite(p[k])) size[k] = clamp(p[k] as number, LIMITS3D[k][0], LIMITS3D[k][1]);
  if (Object.keys(size).length) n = resize(n, size);
  const KIND: Record<string, string> = { plants: "plant", led: "led", mirror: "mirror", art: "art", rug: "rug", bookshelf: "bookshelf", "floor-lamp": "floor-lamp", armchair: "armchair", pendant: "pendant" }, list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
  for (const x of list(p.remove)) n = x === "curtains" ? { ...n, curtains: null } : KIND[x] ? { ...n, items: n.items.filter((i) => kindOf(i) !== KIND[x]) } : n;
  for (const x of list(p.add)) { if (x === "curtains") n = { ...n, curtains: n.curtains ?? LOOKS3D[n.style].curtains ?? "#e6e2d8" }; else if (KIND[x] && !n.items.some((i) => kindOf(i) === KIND[x])) n = addItem(n, x === "plants" ? "potted-plant" : x === "led" ? "light-bar" : picked(n.style, KIND[x]!)!)?.design ?? n; }
  return n;
}
export const patchItem = (d: RoomDesign, id: string, p: Partial<Item>): RoomDesign => ({ ...d, items: d.items.map((i) => (i.id === id ? settle(d, { ...i, ...p, id }) : i)) });
/** Takes a piece out, with the small things on it. A television stays, as if on the wall. */
export const removeItem = (d: RoomDesign, id: string): RoomDesign => { const gone = new Set([id, ...riders(d, id).filter((i) => kindOf(i) !== "tv").map((i) => i.id)]); return { ...d, items: d.items.filter((i) => !gone.has(i.id)) }; };
export function resize(d: RoomDesign, p: Partial<Pick<RoomDesign, "width" | "depth" | "height">>): RoomDesign {
  const n = { ...d, ...p }, fx = n.width / d.width, fz = n.depth / d.depth;
  n.windows = d.windows.map((o) => fitOpening(n, o));
  n.items = d.items.map((i) => {
    // Pieces keep their distance to the nearest wall, so a bigger room opens up in the middle.
    const [rx, rz] = reach(i), near = (v: number, half: number, r: number, f: number, now: number) => (half - Math.abs(v) - r < 0.6 ? Math.sign(v) * (now - (half - Math.abs(v))) : v * f);
    return settle(n, { ...i, x: near(i.x, d.width / 2, rx, fx, n.width / 2), z: near(i.z, d.depth / 2, rz, fz, n.depth / 2) });
  });
  if (n.view) n.view = { ...n.view, x: clamp(n.view.x, -n.width / 2 + 0.3, n.width / 2 - 0.3), z: clamp(n.view.z, -n.depth / 2 + 0.3, n.depth / 2 - 0.3) };
  return n;
}
export const wallLength = (d: Pick<RoomDesign, "width" | "depth">, w: Wall) => (w === "back" || w === "front" ? d.width : d.depth);
export function fitOpening(d: Pick<RoomDesign, "width" | "depth" | "height">, o: Opening): Opening {
  const L = wallLength(d, o.wall), w = clamp(o.w, 0.4, L - 0.3), y = clamp(o.y, 0, d.height - 0.7), h = clamp(o.h, 0.4, d.height - y - 0.12);
  return { wall: o.wall, x: r3(clamp(o.x, -L / 2 + w / 2 + 0.12, L / 2 - w / 2 - 0.12)), y: r3(y), w: r3(w), h: r3(h) };
}

// ---- styles ----
type Pick1 = Record<string, string | string[]>;
interface Look { wall: RoomDesign["wall"]; accent: Omit<NonNullable<RoomDesign["accent"]>, "wall"> | null; floor: FloorId; curtains: string | null; pick: Pick1 }
export const LOOKS3D: Record<StyleId, Look> = {
  "modern-luxury": { wall: { finish: "paint", color: "#ddd6ca" }, accent: { finish: "slats", color: "#7d583d" }, floor: "herringbone", curtains: "#d8cfc0", pick: { bed: "wingback-bed", nightstand: "walnut-nightstand", sofa: "green-velvet-sofa", armchair: "olive-velvet-armchair", chair: "green-velvet-chair", "office-chair": "executive-chair", stool: "leather-bar-stool", desk: "dark-oak-desk", "dining-table": "walnut-table", "coffee-table": "glass-and-brass-table", "side-table": "marble-tier-table", wardrobe: "mirrored-wardrobe", dresser: "walnut-dresser", sideboard: "parquet-cabinet", "tv-stand": "carved-media-unit", bookshelf: "steel-bookcase", "table-lamp": "brass-hourglass-lamp", "floor-lamp": "arc-lamp", pendant: "globe-chandelier", rug: "wave-wool-rug", art: ["navy-and-gold", "blush-abstract"], mirror: "round-mirror", vase: "amber-vase", planter: "white-planter", ottoman: "cream-ottoman", kitchen: "kitchen-walnut", island: "island-walnut" } },
  minimalist: { wall: { finish: "paint", color: "#ecebe6" }, accent: null, floor: "pale-oak", curtains: "#f1efe9", pick: { bed: "low-platform-bed", nightstand: "white-oak-nightstand", sofa: "slim-linen-sofa", armchair: "white-armchair", chair: "grey-shell-chair", "office-chair": "white-ribbed-chair", stool: "wood-and-steel-stool", desk: "white-drawer-desk", "dining-table": "round-white-table", "coffee-table": "round-oak-coffee-table", "side-table": "black-tripod-table", wardrobe: "white-wardrobe", dresser: "white-chest", sideboard: "white-sideboard", "tv-stand": "oak-media-unit", bookshelf: "white-bookcase", "table-lamp": "matte-white-lamp", "floor-lamp": "dome-lamp", pendant: "drum-pendant", rug: "oatmeal-rug", art: ["gold-triangle", "blush-abstract"], mirror: "pill-mirror", vase: "etched-vase", planter: "white-planter", ottoman: "cream-ottoman", kitchen: "kitchen-white", island: "island-white" } },
  scandinavian: { wall: { finish: "paint", color: "#e9e8e2" }, accent: { finish: "paint", color: "#b9c3b8" }, floor: "oak", curtains: "#eeece5", pick: { bed: "oak-platform-bed", nightstand: "chevron-nightstand", sofa: "light-tufted-sofa", armchair: "plywood-lounge-chair", chair: "oak-upholstered-chair", "office-chair": "cushioned-task-chair", stool: "wood-and-steel-stool", desk: "white-retro-desk", "dining-table": "solid-oak-table", "coffee-table": "round-oak-coffee-table", "side-table": "black-tripod-table", wardrobe: "two-door-wardrobe", dresser: "oak-tallboy", sideboard: "oak-sideboard", "tv-stand": "oak-media-unit", bookshelf: "ladder-shelf", "table-lamp": "white-ceramic-lamp", "floor-lamp": "walnut-tripod-lamp", pendant: "globe-cluster", rug: "trellis-shag-rug", art: ["bauhaus-print", "watercolour"], mirror: "hexagon-mirror", vase: "flowers-in-glass", planter: "terrazzo-planter", ottoman: "tweed-cube", kitchen: "kitchen-white", island: "island-walnut" } },
  cozy: { wall: { finish: "plaster", color: "#e2d3bf" }, accent: { finish: "plaster", color: "#b98a68" }, floor: "oak", curtains: "#cdb79a", pick: { bed: "mid-century-bed", nightstand: "reclaimed-nightstand", sofa: "leather-loveseat", armchair: "club-chair", chair: "cane-chair", "office-chair": "cushioned-task-chair", stool: "wood-and-steel-stool", desk: "oak-and-steel-desk", "dining-table": "reclaimed-table", "coffee-table": "drum-coffee-table", "side-table": "steel-cross-table", wardrobe: "oak-wardrobe", dresser: "oak-tallboy", sideboard: "carved-sideboard", "tv-stand": "carved-media-unit", bookshelf: "farmhouse-bookcase", "table-lamp": "glass-globe-lamp", "floor-lamp": "walnut-tripod-lamp", pendant: "drum-pendant", rug: "moroccan-rug", art: ["watercolour", "bird-print"], mirror: "hexagon-mirror", vase: "glazed-jar", planter: "dipped-planter", ottoman: "tweed-cube", kitchen: "kitchen-white", island: "island-walnut" } },
  contemporary: { wall: { finish: "paint", color: "#e6e3dc" }, accent: { finish: "paint", color: "#3d4a5a" }, floor: "pale-oak", curtains: "#e6e2d8", pick: { bed: "navy-bed", nightstand: "two-tone-nightstand", sofa: "blue-three-seater", armchair: "swivel-chair", chair: "leather-frame-chair", "office-chair": "white-ribbed-chair", stool: "leather-bar-stool", desk: "trestle-desk", "dining-table": "round-pedestal-table", "coffee-table": "marble-coffee-table", "side-table": "marble-tier-table", wardrobe: "two-door-wardrobe", dresser: "navy-chest", sideboard: "parquet-cabinet", "tv-stand": "steel-media-unit", bookshelf: "steel-bookcase", "table-lamp": "blue-pattern-lamp", "floor-lamp": "five-arm-arc-lamp", pendant: "globe-cluster", rug: "black-and-white-rug", art: ["coral-abstract", "bauhaus-print"], mirror: "round-mirror", vase: "blue-ribbed-vase", planter: "terrazzo-planter", ottoman: "tweed-cube", kitchen: "kitchen-white", island: "island-ink" } },
  gaming: { wall: { finish: "paint", color: "#4a4d55" }, accent: { finish: "slats", color: "#2c2d31" }, floor: "walnut", curtains: "#2f3036", pick: { bed: "walnut-and-steel-bed", nightstand: "two-tone-nightstand", sofa: "charcoal-sectional", armchair: "swivel-chair", chair: "black-cross-back-chair", "office-chair": "racing-chair", stool: "black-stool", desk: "gaming-desk", "dining-table": "reclaimed-table", "coffee-table": "walnut-and-steel-table", "side-table": "black-tripod-table", wardrobe: "black-sliding-wardrobe", dresser: "walnut-dresser", sideboard: "parquet-cabinet", "tv-stand": "steel-media-unit", bookshelf: "cube-shelf", "table-lamp": "workshop-lamp", "floor-lamp": "black-tripod-lamp", pendant: "copper-dome", rug: "black-and-white-rug", art: ["city-map", "skyline"], mirror: "round-mirror", vase: "blue-ribbed-vase", planter: "dipped-planter", ottoman: "grey-footstool", kitchen: "kitchen-ink", island: "island-ink" } },
  futuristic: { wall: { finish: "paint", color: "#e3e7ea" }, accent: { finish: "concrete", color: "#d5d9db" }, floor: "gloss", curtains: "#eef0f1", pick: { bed: "low-platform-bed", nightstand: "textured-white-nightstand", sofa: "cream-sectional", armchair: "swivel-chair", chair: "grey-shell-chair", "office-chair": "white-ribbed-chair", stool: "black-stool", desk: "white-drawer-desk", "dining-table": "round-white-table", "coffee-table": "marble-coffee-table", "side-table": "marble-tier-table", wardrobe: "white-wardrobe", dresser: "white-chest", sideboard: "white-sideboard", "tv-stand": "steel-media-unit", bookshelf: "white-bookcase", "table-lamp": "matte-white-lamp", "floor-lamp": "dome-lamp", pendant: "mirror-globe", rug: "wave-wool-rug", art: ["skyline", "gold-triangle"], mirror: "pill-mirror", vase: "etched-vase", planter: "white-planter", ottoman: "cream-ottoman", kitchen: "kitchen-white", island: "island-white" } },
  industrial: { wall: { finish: "plaster", color: "#d3cfc8" }, accent: { finish: "brick", color: "#6e5951" }, floor: "concrete", curtains: null, pick: { bed: "iron-bed", nightstand: "reclaimed-nightstand", sofa: "cognac-leather-sofa", armchair: "leather-lounge-chair", chair: "leather-frame-chair", "office-chair": "executive-chair", stool: "wood-and-steel-stool", desk: "trestle-desk", "dining-table": "reclaimed-table", "coffee-table": "hairpin-coffee-table", "side-table": "steel-cross-table", wardrobe: "black-sliding-wardrobe", dresser: "walnut-dresser", sideboard: "carved-sideboard", "tv-stand": "steel-media-unit", bookshelf: "steel-bookcase", "table-lamp": "workshop-lamp", "floor-lamp": "black-tripod-lamp", pendant: "copper-dome", rug: "vintage-red-rug", art: ["city-map", "skyline"], mirror: "round-mirror", vase: "glazed-jar", planter: "dipped-planter", ottoman: "grey-footstool", kitchen: "kitchen-ink", island: "island-walnut" } },
  japanese: { wall: { finish: "plaster", color: "#e8dfcf" }, accent: { finish: "slats", color: "#b48a5e" }, floor: "tatami", curtains: "#efe7d6", pick: { bed: "oak-platform-bed", nightstand: "reclaimed-nightstand", sofa: "slim-linen-sofa", armchair: "plywood-lounge-chair", chair: "oak-upholstered-chair", "office-chair": "cushioned-task-chair", stool: "wood-and-steel-stool", desk: "oak-and-steel-desk", "dining-table": "solid-oak-table", "coffee-table": "round-oak-coffee-table", "side-table": "steel-cross-table", wardrobe: "two-door-wardrobe", dresser: "oak-tallboy", sideboard: "oak-sideboard", "tv-stand": "oak-media-unit", bookshelf: "ladder-shelf", "table-lamp": "white-ceramic-lamp", "floor-lamp": "dome-lamp", pendant: "drum-pendant", rug: "oatmeal-rug", art: ["bird-print", "snow-forest"], mirror: "hexagon-mirror", vase: "etched-vase", planter: "white-planter", ottoman: "tweed-cube", kitchen: "kitchen-white", island: "island-walnut" } },
  "luxury-hotel": { wall: { finish: "paint", color: "#d6cdbf" }, accent: { finish: "wood", color: "#6b4a35" }, floor: "carpet", curtains: "#b9ab97", pick: { bed: "tufted-linen-bed", nightstand: "walnut-nightstand", sofa: "navy-velvet-loveseat", armchair: "wingback-chair", chair: "green-velvet-chair", "office-chair": "executive-chair", stool: "leather-bar-stool", desk: "dark-oak-desk", "dining-table": "walnut-table", "coffee-table": "marble-coffee-table", "side-table": "marble-tier-table", wardrobe: "mirrored-wardrobe", dresser: "walnut-dresser", sideboard: "carved-sideboard", "tv-stand": "carved-media-unit", bookshelf: "steel-bookcase", "table-lamp": "brass-hourglass-lamp", "floor-lamp": "glass-column-lamp", pendant: "globe-chandelier", rug: "gold-medallion-rug", art: ["navy-and-gold", "gold-triangle"], mirror: "round-mirror", vase: "amber-vase", planter: "white-planter", ottoman: "cream-ottoman", kitchen: "kitchen-walnut", island: "island-ink" } },
};
const picked = (s: StyleId, kind: string, n = 0) => { const p = LOOKS3D[s].pick[kind]; return Array.isArray(p) ? p[n % p.length]! : (p ?? MODELS.find((m) => m.kind === kind)?.id); };
const accentWall = (d: Pick<RoomDesign, "windows">): Wall => (d.windows.some((w) => w.wall === "back") ? "left" : "back");

/** Same layout, new pieces, walls and floor. */
export function restyle(d: RoomDesign, style: StyleId): RoomDesign {
  const l = LOOKS3D[style], seen = new Map<string, number>();
  let n: RoomDesign = { ...d, style, wall: { ...l.wall }, accent: l.accent ? { ...l.accent, wall: d.accent?.wall ?? accentWall(d) } : null, floor: { finish: l.floor }, curtains: d.curtains === null && !d.windows.length ? null : l.curtains };
  for (const i of d.items) {
    if (i.model === "photo-frame") continue;
    const k = modelById(i.model)!.kind, c = seen.get(k) ?? 0, to = l.pick[k] && picked(style, k, c);
    seen.set(k, c + 1);
    if (to && to !== i.model) n = replaceItem(n, i.id, to); else if (i.tint) n = patchItem(n, i.id, { tint: undefined });
  }
  return n;
}

/** A complete furnished room in a style, laid out by simple interior rules. */
export function furnish(room: RoomTypeId, style: StyleId, size: [number, number, number], windows?: Opening[]): RoomDesign {
  const [W, D, H] = size, l = LOOKS3D[style], base: RoomDesign = { v: 1, room, style, width: W, depth: D, height: H, wall: { ...l.wall }, accent: null, floor: { finish: l.floor }, windows: [], curtains: l.curtains, time: "day", items: [] };
  base.windows = (windows ?? [{ wall: "left", x: 0, y: 0.35, w: Math.min(2.4, D * 0.52), h: H - 0.7 }]).map((o) => fitOpening(base, o));
  if (l.accent) base.accent = { ...l.accent, wall: accentWall(base) };
  const S = (k: string, n = 0) => modelById(picked(style, k, n)!)!.size;
  const add = (kind: string, x: number, z: number, rot = 0, y = 0, n = 0, model?: string) => { const id = model ?? picked(style, kind, n)!; const i = settle(base, { id: `${kind}-${base.items.length}`, model: id, x, y, z, rot }); base.items.push(i); return i; };
  const pair = (y: number, at = 0) => { const a = S("art", 0)[0], b = S("art", 1)[0], g = 0.14; add("art", at - (b + g) / 2, -D / 2, 0, y, 0); add("art", at + (a + g) / 2, -D / 2, 0, y, 1); };
  const back = -D / 2, right = W / 2, front = D / 2, win = base.windows[0]?.wall ?? "left", s = win === "right" ? -1 : 1; // s=1: window on the left, storage on the right
  if (room === "bedroom") {
    const b = S("bed"), t = S("nightstand"), bz = back + b[2] / 2 + 0.03, gap = b[0] / 2 + t[0] / 2 + 0.08;
    add("rug", 0, bz + 0.75, W > 3.6 ? 0 : Math.PI / 2); add("bed", 0, bz);
    for (const k of [-1, 1]) if (gap + t[0] / 2 < W / 2) { const n = add("nightstand", k * gap, back + t[2] / 2 + 0.03); add("table-lamp", n.x, n.z, 0, t[1]); }
    if (D > 3.7) add("ottoman", 0, bz + b[2] / 2 + S("ottoman")[2] / 2 + 0.12);
    const w = S("wardrobe"); if (W > 3.9) add("wardrobe", s * (right - w[2] / 2), Math.min(front - w[0] / 2 - 0.15, 0.9), s === 1 ? -Math.PI / 2 : Math.PI / 2);
    if (D > 3.6) { add("armchair", -s * (W / 2 - 0.75), front - 0.85, s === 1 ? 2.3 : -2.3); add("floor-lamp", -s * (W / 2 - 0.35), front - 0.35, s === 1 ? 2.3 : -2.3); }
    pair(Math.min(b[1] + 0.55, H - 0.5)); add("pendant", 0, 0.5, 0, H);
    add("plant", -s * (W / 2 - 0.45), back + 0.45 + 0, 0);
  } else if (room === "living") {
    const f = S("sofa"), c = S("coffee-table"), sz = back + f[2] / 2 + 0.12, cz = sz + f[2] / 2 + c[2] / 2 + 0.42;
    add("rug", 0, cz - 0.1); add("sofa", 0, sz); add("coffee-table", 0, cz); add("vase", 0.12, cz, 0, c[1]); add("books", -0.18, cz + 0.05, 0.3, c[1], 0, "books");
    add("armchair", -s * Math.min(W / 2 - 0.8, 1.75), cz + 0.15, s === 1 ? 1.9 : -1.9);
    add("side-table", s * (f[0] / 2 + 0.3), sz); add("table-lamp", s * (f[0] / 2 + 0.3), sz, 0, S("side-table")[1]);
    add("floor-lamp", -s * (f[0] / 2 + 0.4), back + 0.45);
    const tv = S("tv-stand"); add("tv-stand", 0, front - tv[2] / 2, Math.PI); add("tv", 0, front - tv[2] / 2, Math.PI, tv[1], 0, "tv-55");
    const bk = S("bookshelf"); add("bookshelf", s * (right - bk[2] / 2 - 0.02), Math.min(cz + 0.3, front - bk[0] / 2 - 0.4), s === 1 ? -Math.PI / 2 : Math.PI / 2);
    pair(1.62); add("plant", s * (right - 0.5), back + 0.5); add("pendant", 0, cz, 0, H);
  } else if (room === "office" || room === "gaming") {
    const t = S("desk"), dz = back + t[2] / 2 + 0.03;
    add("rug", 0, dz + 1.0); add("desk", 0, dz); add("office-chair", 0.05, dz + t[2] / 2 + 0.42, Math.PI + 0.35);
    add("monitor", 0, dz - t[2] * 0.18, 0, t[1], 0, room === "gaming" ? "monitor-wide" : "monitor"); add("table-lamp", -t[0] / 2 + 0.2, dz - 0.05, 0.6, t[1]); add("books", t[0] / 2 - 0.2, dz - 0.05, 0.2, t[1], 0, "books");
    const bk = S("bookshelf"); add("bookshelf", s * (right - bk[2] / 2 - 0.02), back + bk[0] / 2 + 0.25, s === 1 ? -Math.PI / 2 : Math.PI / 2);
    if (room === "gaming") { add("sofa", 0, front - S("sofa")[2] / 2 - 0.1, Math.PI); add("led", -0.62, back, 0, H - 0.12, 0, "light-bar"); add("led", 0.62, back, 0, H - 0.12, 0, "light-bar"); } else { add("armchair", -s * (W / 2 - 0.8), front - 0.9, s === 1 ? 2.4 : -2.4); add("sideboard", s * (right - S("sideboard")[2] / 2 - 0.02), Math.min(front - S("sideboard")[0] / 2 - 0.2, 0.9), s === 1 ? -Math.PI / 2 : Math.PI / 2); }
    pair(1.75); add("plant", -s * (W / 2 - 0.45), back + 0.45); add("pendant", 0, 0.3, 0, H);
  } else if (room === "dining") {
    const t = S("dining-table"), c = S("chair"), n = t[0] > 1.35 ? 2 : 1;
    add("rug", 0, 0.1); add("dining-table", 0, 0.1);
    for (const k of [-1, 1]) for (let j = 0; j < n; j++) add("chair", n === 1 ? 0 : (j - 0.5) * t[0] * 0.5, 0.1 + k * (t[2] / 2 + c[2] * 0.22), k > 0 ? Math.PI : 0);
    for (const k of [-1, 1]) add("chair", k * (t[0] / 2 + c[2] * 0.22), 0.1, k > 0 ? -Math.PI / 2 : Math.PI / 2);
    const b = S("sideboard"); add("sideboard", 0, back + b[2] / 2 + 0.02); add("table-lamp", -b[0] / 2 + 0.25, back + b[2] / 2, 0, b[1]); add("vase", b[0] / 2 - 0.3, back + b[2] / 2, 0, b[1]);
    add("vase", 0.1, 0.1, 0, t[1], 0, "flowers-in-glass"); add("pendant", 0, 0.1, 0, H); pair(1.6); add("plant", s * (right - 0.5), back + 0.5); add("floor-lamp", -s * (right - 0.4), front - 0.4);
  } else {
    add("kitchen", 0, back + 0.32); const i = S("island"), iz = back + 0.62 + 1.05 + i[2] / 2;
    add("island", 0, iz); for (const k of [-1, 0, 1]) add("stool", k * 0.55, iz + i[2] / 2 + 0.12, Math.PI); for (const k of [-1, 1]) add("pendant", k * 0.5, iz, 0, H);
    add("vase", 0.45, iz, 0, i[1], 0, "flowers-in-glass"); add("books", -0.5, iz - 0.1, 0.4, i[1], 0, "books"); add("plant", s * (right - 0.5), front - 0.6); add("cart", s * (right - 0.32), 0.7, s === 1 ? -Math.PI / 2 : Math.PI / 2); add("art", s * right, -0.4, s === 1 ? -Math.PI / 2 : Math.PI / 2, 1.6, 0);
  }
  base.view = { x: s * W * 0.14, y: 1.45, z: front - 0.3, yaw: s * 0.3, pitch: -0.14, fov: 84 };
  return base;
}

// ---- untrusted input ----
const FIN: WallFinish[] = ["paint", "plaster", "brick", "white-brick", "concrete", "wood", "slats"], WALLS: Wall[] = ["back", "front", "left", "right"], HEX = /^#[0-9a-f]{6}$/i;
export const LIMITS3D = { width: [2, 12], depth: [2, 12], height: [2.1, 4.5] } as const;
/** Checks a design from outside and returns a safe copy, or null. */
export function readDesign(raw: unknown, rooms: readonly string[], styles: readonly string[], floors: readonly string[]): RoomDesign | null {
  const d = raw as RoomDesign, num = (v: unknown, a: number, b: number) => (typeof v === "number" && Number.isFinite(v) ? clamp(v, a, b) : NaN), hex = (v: unknown) => (typeof v === "string" && HEX.test(v) ? v.toLowerCase() : null);
  if (!d || typeof d !== "object" || d.v !== 1 || !rooms.includes(d.room) || !styles.includes(d.style) || !Array.isArray(d.items) || d.items.length > 120 || !Array.isArray(d.windows) || d.windows.length > 6) return null;
  const size = { width: num(d.width, ...LIMITS3D.width), depth: num(d.depth, ...LIMITS3D.depth), height: num(d.height, ...LIMITS3D.height) };
  if (Object.values(size).some(Number.isNaN) || !FIN.includes(d.wall?.finish) || !hex(d.wall.color) || !floors.includes(d.floor?.finish)) return null;
  const out: RoomDesign = { v: 1, room: d.room, style: d.style, ...size, wall: { finish: d.wall.finish, color: hex(d.wall.color)! }, accent: d.accent && WALLS.includes(d.accent.wall) && FIN.includes(d.accent.finish) && hex(d.accent.color) ? { wall: d.accent.wall, finish: d.accent.finish, color: hex(d.accent.color)! } : null, floor: { finish: d.floor.finish, ...(hex(d.floor.color) ? { color: hex(d.floor.color)! } : {}) }, windows: [], curtains: hex(d.curtains), time: d.time === "evening" ? "evening" : "day", items: [] };
  for (const w of d.windows) { if (!w || !WALLS.includes(w.wall) || [w.x, w.y, w.w, w.h].some((v) => typeof v !== "number" || !Number.isFinite(v))) return null; out.windows.push(fitOpening(out, w)); }
  const ids = new Set<string>();
  for (const i of d.items) {
    if (!i || typeof i.id !== "string" || !/^[\w-]{1,40}$/.test(i.id) || ids.has(i.id) || typeof i.model !== "string" || !modelById(i.model)) return null;
    const n = [i.x, i.y, i.z, i.rot]; if (n.some((v) => typeof v !== "number" || !Number.isFinite(v))) return null;
    ids.add(i.id);
    const o: Item = { id: i.id, model: i.model, x: i.x, y: i.y, z: i.z, rot: i.rot };
    if (Array.isArray(i.scale) && i.scale.length === 3) { const s = i.scale.map((v) => num(v, 0.4, 2.5)); if (s.some(Number.isNaN)) return null; o.scale = s as Vec3; }
    if (hex(i.tint)) o.tint = hex(i.tint)!;
    if (typeof i.img === "string" && /^\/i\/[\w-]{8,40}$/.test(i.img)) o.img = i.img;
    out.items.push(settle(out, o));
  }
  const v = d.view; if (v && [v.x, v.y, v.z, v.yaw, v.pitch, v.fov].every((q) => typeof q === "number" && Number.isFinite(q))) out.view = { x: clamp(v.x, -out.width / 2, out.width / 2), y: clamp(v.y, 0.4, out.height - 0.2), z: clamp(v.z, -out.depth / 2, out.depth / 2), yaw: v.yaw, pitch: clamp(v.pitch, -1.2, 1.2), fov: clamp(v.fov, 25, 95) };
  return out;
}
