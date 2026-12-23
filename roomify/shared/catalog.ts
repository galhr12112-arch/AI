// Single source of truth for room types, styles and the 3D scene format.
// Used by the app, the server and the 3D engine. Plain TypeScript, no dependencies.

export const ROOM_TYPES = [
  { id: "bedroom", name: "Bedroom", size: [4.4, 4.2, 2.7] },
  { id: "living", name: "Living room", size: [5.4, 4.6, 2.8] },
  { id: "office", name: "Home office", size: [4.0, 3.8, 2.7] },
  { id: "gaming", name: "Gaming room", size: [4.2, 3.9, 2.7] },
  { id: "dining", name: "Dining room", size: [4.8, 4.4, 2.8] },
  { id: "kitchen", name: "Kitchen", size: [4.8, 4.2, 2.7] },
] as const;
export type RoomTypeId = (typeof ROOM_TYPES)[number]["id"];

export const STYLE_IDS = [
  "modern-luxury",
  "minimalist",
  "scandinavian",
  "gaming",
  "futuristic",
  "industrial",
  "cozy",
  "japanese",
  "luxury-hotel",
  "contemporary",
] as const;
export type StyleId = (typeof STYLE_IDS)[number];
export type Tier = "free" | "pro" | "premium";

export interface StyleInfo {
  id: StyleId;
  name: string;
  tagline: string;
  tier: Tier;
  /** What the image model is asked for. */
  prompt: string;
}

export const STYLES: StyleInfo[] = [
  { id: "modern-luxury", name: "Modern Luxury", tagline: "Fluted walnut, marble, warm brass", tier: "free",
    prompt: "modern luxury interior, fluted walnut wall panelling, honed marble, brushed brass details, bouclé and velvet upholstery, layered warm cove lighting, tailored curtains, refined and expensive" },
  { id: "minimalist", name: "Minimalist", tagline: "Quiet surfaces, nothing extra", tier: "free",
    prompt: "minimalist interior, smooth white and warm grey surfaces, a few low simple pieces of furniture, concealed storage, soft even daylight, uncluttered, calm" },
  { id: "scandinavian", name: "Scandinavian", tagline: "Pale oak, wool, daylight", tier: "free",
    prompt: "Scandinavian interior, pale oak floor and furniture, white walls, wool and linen textiles, muted sage and grey accents, simple pendant lamp, plants, airy natural light" },
  { id: "cozy", name: "Cozy", tagline: "Low lamps, thick knits, clay", tier: "free",
    prompt: "cozy interior, warm clay and ochre walls, chunky knit throws, layered rugs, many cushions, soft low lamp light, books, plants, lived-in and inviting" },
  { id: "contemporary", name: "Contemporary", tagline: "Curves, colour, one bold piece", tier: "free",
    prompt: "contemporary interior, curved sculptural furniture, one bold accent colour, large abstract art, matte neutral walls, mixed materials, gallery-like lighting" },
  { id: "gaming", name: "Gaming Room", tagline: "Dark walls, RGB, serious desk", tier: "pro",
    prompt: "premium gaming room, dark charcoal walls, RGB LED strip lighting in violet and cyan, large desk with ultrawide monitor, ergonomic gaming chair, hexagonal light panels, acoustic panels, tidy cables" },
  { id: "futuristic", name: "Futuristic", tagline: "Seamless white, lines of light", tier: "pro",
    prompt: "futuristic interior, seamless glossy white curved surfaces, integrated lines of cool light, floating furniture, polished floor reflections, chrome and glass, spacecraft-like precision" },
  { id: "industrial", name: "Industrial", tagline: "Brick, black steel, old leather", tier: "pro",
    prompt: "industrial loft interior, exposed brick wall, polished concrete floor, black steel frames, reclaimed wood, cognac leather, filament bulb lamps, metal shelving" },
  { id: "japanese", name: "Japanese", tagline: "Tatami, paper light, low lines", tier: "pro",
    prompt: "Japanese interior, tatami mats, shoji paper screens, low platform furniture, light cedar wood, paper lantern, a single branch in a vase, wabi-sabi plaster, serene" },
  { id: "luxury-hotel", name: "Luxury Hotel", tagline: "Suite lighting, upholstered walls", tier: "pro",
    prompt: "five-star hotel suite interior, upholstered wall panels, deep navy and champagne palette, crisp white bedding, bedside pendants, backlit headboard, thick carpet, symmetrical, immaculate" },
];

export const styleById = (id: string) => STYLES.find((s) => s.id === id);
export const roomById = (id: string) => ROOM_TYPES.find((r) => r.id === id);

export const FLOORS = ["oak", "pale-oak", "walnut", "herringbone", "concrete", "marble", "tatami", "carpet", "gloss"] as const;
export type FloorId = (typeof FLOORS)[number];

/** Optional things that can be added to, or taken out of, a 3D room. */
export const EXTRAS = ["plants", "led", "mirror", "art", "rug", "curtains", "bookshelf", "floor-lamp", "armchair", "pendant"] as const;
export type ExtraId = (typeof EXTRAS)[number];

export interface RoomSpec {
  room: RoomTypeId;
  style: StyleId;
  /** Metres. */
  width: number;
  depth: number;
  height: number;
  windowWall: "left" | "right" | "back";
  time: "day" | "evening";
  wallColor?: string;
  accentColor?: string;
  floor?: FloorId;
  add?: ExtraId[];
  remove?: ExtraId[];
}

export const LIMITS = { width: [2.4, 9], depth: [2.4, 9], height: [2.2, 4] } as const;
const clamp = (v: number, [a, b]: readonly [number, number]) => Math.min(b, Math.max(a, v));
const HEX = /^#[0-9a-f]{6}$/i;

export function defaultSpec(room: RoomTypeId, style: StyleId): RoomSpec {
  const [width, depth, height] = roomById(room)!.size;
  return { room, style, width, depth, height, windowWall: "left", time: "day" };
}

/** Applies untrusted changes (from an AI reply or a client) and drops anything invalid. */
export function patchSpec(base: RoomSpec, patch: Record<string, unknown> | null | undefined): RoomSpec {
  const out: RoomSpec = { ...base };
  if (!patch) return out;
  const p = patch as Partial<Record<keyof RoomSpec, unknown>>;
  if (typeof p.room === "string" && roomById(p.room)) out.room = p.room as RoomTypeId;
  if (typeof p.style === "string" && styleById(p.style)) out.style = p.style as StyleId;
  for (const k of ["width", "depth", "height"] as const) {
    const v = p[k];
    if (typeof v === "number" && Number.isFinite(v) && v > 0) out[k] = Math.round(clamp(v, LIMITS[k]) * 10) / 10;
  }
  if (p.windowWall === "left" || p.windowWall === "right" || p.windowWall === "back") out.windowWall = p.windowWall;
  if (p.time === "day" || p.time === "evening") out.time = p.time;
  for (const k of ["wallColor", "accentColor"] as const) {
    const v = p[k];
    if (v === null || v === "") delete out[k];
    else if (typeof v === "string" && HEX.test(v)) out[k] = v.toLowerCase();
  }
  if (p.floor === null || p.floor === "") delete out.floor;
  else if (FLOORS.includes(p.floor as FloorId)) out.floor = p.floor as FloorId;
  const list = (v: unknown) => (Array.isArray(v) ? [...new Set(v.filter((e): e is ExtraId => EXTRAS.includes(e as ExtraId)))] : undefined);
  const add = list(p.add);
  const remove = list(p.remove);
  if (add) {
    out.add = [...new Set([...(out.add ?? []), ...add])];
    out.remove = (out.remove ?? []).filter((e) => !add.includes(e));
  }
  if (remove) {
    out.remove = [...new Set([...(out.remove ?? []), ...remove])];
    out.add = (out.add ?? []).filter((e) => !remove.includes(e));
  }
  return out;
}

/** "Japanese bedroom", and "Gaming bedroom" rather than "Gaming Room bedroom". */
export const designTitle = (style: string, room: string) => `${(styleById(style)?.name ?? "New").replace(/ Room$/, "")} ${(roomById(room)?.name ?? "Room").toLowerCase().replace(/^gaming room$/, style === "gaming" ? "room" : "gaming room")}`;
