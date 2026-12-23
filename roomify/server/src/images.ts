import sharp, { type Metadata, type OutputInfo } from "sharp";
sharp.cache(false);
sharp.concurrency(1);

export class UserError extends Error {
  constructor(public status: 400 | 401 | 402 | 403 | 404 | 409 | 413 | 415 | 422 | 429 | 502 | 503, message: string, public code = "error") { super(message); }
}
export interface Pic { bytes: Buffer; mime: string; width: number; height: number }

export const MAX_UPLOAD = 12 * 1024 * 1024;

/** The lens, as a 35 mm equivalent, from a photo's EXIF block. It tells how wide the picture looks. */
export function focal35(exif: Buffer | undefined): number | null {
  if (!exif) return null;
  try {
    const at = exif.subarray(0, 4).toString("latin1") === "Exif" ? 6 : 0, le = exif.toString("latin1", at, at + 2) === "II", u16 = (o: number) => (le ? exif.readUInt16LE(at + o) : exif.readUInt16BE(at + o)), u32 = (o: number) => (le ? exif.readUInt32LE(at + o) : exif.readUInt32BE(at + o));
    const find = (dir: number, tag: number) => { for (let i = 0, n = u16(dir); i < n; i++) if (u16(dir + 2 + i * 12) === tag) return dir + 2 + i * 12 + 8; return null; };
    const sub = find(u32(4), 0x8769), f = sub === null ? null : find(u32(sub), 0xa405), v = f === null ? 0 : u16(f);
    return v >= 9 && v <= 200 ? v : null;
  } catch { return null; }
}

const pic = (r: { data: Buffer; info: OutputInfo }, mime: string): Pic => ({ bytes: r.data, mime, width: r.info.width, height: r.info.height });

/** Checks the real file content (not the claimed type), turns it upright and drops EXIF, including GPS location. */
export async function readUpload(bytes: Buffer): Promise<Pic & { focal: number | null }> {
  if (!bytes.length) throw new UserError(400, "That photo is empty. Choose another one.");
  if (bytes.length > MAX_UPLOAD) throw new UserError(413, "That photo is over 12 MB. Choose a smaller one.");
  let meta: Metadata;
  try { meta = await sharp(bytes, { limitInputPixels: 60_000_000 }).metadata(); } catch { throw new UserError(415, "We can't open that file. Use a JPEG, PNG or WebP photo."); }
  if (!["jpeg", "png", "webp", "heif"].includes(meta.format ?? "")) throw new UserError(415, "We can't open that file. Use a JPEG, PNG or WebP photo.");
  if (Math.min(meta.width ?? 0, meta.height ?? 0) < 320) throw new UserError(422, "That photo is too small. Use one at least 320 pixels on its short side.");
  const ratio = (meta.width ?? 1) / (meta.height ?? 1);
  if (ratio > 3.2 || ratio < 0.3) throw new UserError(422, "That photo is too narrow. Use a normal photo instead of a panorama.");
  try {
    return { focal: focal35(meta.exif), ...pic(await sharp(bytes, { limitInputPixels: 60_000_000 }).rotate().resize(1600, 1600, { fit: "inside", withoutEnlargement: true }).flatten({ background: "#fff" }).jpeg({ quality: 84, mozjpeg: true }).toBuffer({ resolveWithObject: true }), "image/jpeg") };
  } catch { throw new UserError(415, "That photo looks damaged. Choose another one."); }
}

export const thumb = async (b: Buffer) => pic(await sharp(b).resize(560, 560, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 74, mozjpeg: true }).toBuffer({ resolveWithObject: true }), "image/jpeg");

/** Fits an AI result to exactly the original's shape so the before/after slider lines up. */
export async function matchShape(b: Buffer, w: number, h: number) {
  return pic(await sharp(b).resize(w, h, { fit: "cover" }).jpeg({ quality: 86, mozjpeg: true }).toBuffer({ resolveWithObject: true }), "image/jpeg");
}

/** Largest size on a 16 px grid, close to the target long side, that keeps the photo's proportions. */
export function gridSize(w: number, h: number, long: number, step = 16) {
  const s = long / Math.max(w, h);
  const r = (v: number) => Math.max(step * 16, Math.round((v * s) / step) * step);
  return { width: r(w), height: r(h) };
}
export const shrink = (b: Buffer, w: number, h: number, format: "jpeg" | "webp" = "jpeg") => sharp(b).resize(w, h, { fit: "fill" })[format]({ quality: 90 }).toBuffer();

/** The photo's five main colours, measured from its pixels. */
export async function palette(b: Buffer): Promise<string[]> {
  const { data } = await sharp(b).resize(80, 80, { fit: "fill" }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const bins = new Map<number, [number, number, number, number]>();
  for (let i = 0; i < data.length; i += 3) {
    const [r, g, bl] = [data[i]!, data[i + 1]!, data[i + 2]!];
    const k = ((r >> 5) << 6) | ((g >> 5) << 3) | (bl >> 5);
    const e = bins.get(k) ?? [0, 0, 0, 0];
    e[0] += r; e[1] += g; e[2] += bl; e[3]++;
    bins.set(k, e);
  }
  const picked: number[][] = [];
  for (const [r, g, bl, n] of [...bins.values()].sort((a, c) => c[3] - a[3])) {
    const c = [r / n, g / n, bl / n];
    if (picked.every((p) => Math.hypot(p[0]! - c[0]!, p[1]! - c[1]!, p[2]! - c[2]!) > 42)) picked.push(c);
    if (picked.length === 5) break;
  }
  return picked.map((c) => "#" + c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join(""));
}
