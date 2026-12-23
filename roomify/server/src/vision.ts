import { existsSync } from "node:fs";
import sharp from "sharp";
import type { Pic } from "./images.ts";

// Three open models, all Apache-2.0, all on this server's CPU: no API, no key, no cost per use.
const HF = "https://huggingface.co";
export const MODELS = {
  depth: { url: `${HF}/Rishabh12j/depth-anything-v2-metric-indoor-small-ONNX/resolve/main/onnx/model_quantized.onnx`, file: "depth-metric-indoor-small-q8.onnx", size: 27284935, sha256: "8f2f0517c453c2f92020ba69bd954557d58e318a2aec9bb76dd8bbfd507b386e" },
  detect: { url: `${HF}/onnx-community/dfine_s_obj365-ONNX/resolve/main/onnx/model_quantized.onnx`, file: "dfine-s-obj365-q8.onnx", size: 11333821, sha256: "6f4343599a65e57cc299980db0cca320d7fc27e92c57d682a12fe0d7daf891db" },
  segment: { url: `${HF}/srom5/pp-mobileseg-base-ade20k-onnx/resolve/main/pp-mobileseg-base.onnx`, file: "pp-mobileseg-ade20k-64.onnx", size: 24139151, sha256: "7ce5e6dd5ca4496bab5b995dc14b6c5218d48f75c0abbb5c90093473614c033f", /** After fetch-model cuts off the last, memory-hungry step. */ trimmed: "06c2e6014189764efc384a1a749d64dce25e7d393090b7e68f3376d9b8bfc08d" },
} as const;
type Name = keyof typeof MODELS;

export interface DepthMap { w: number; h: number; z: Float32Array }
export interface Box { label: number; score: number; x0: number; y0: number; x1: number; y1: number }
export interface Classes { w: number; h: number; c: Uint8Array }
export interface Sight { depth: DepthMap; boxes: Box[]; classes: Classes }
export interface Vision {
  /** Enough to turn a photo into relief. */ available: boolean;
  /** Everything needed to rebuild a room. */ full: boolean;
  depth(jpeg: Buffer): Promise<DepthMap>;
  look(jpeg: Buffer): Promise<Sight>;
}

export function vision(dir: string): Vision {
  type Ort = typeof import("onnxruntime-node");
  const path = (n: Name) => `${dir}/${MODELS[n].file}`;
  let chain: Promise<unknown> = Promise.resolve();
  const next = <T>(fn: () => Promise<T>) => { const p = chain.then(fn); chain = p.catch(() => {}); return p; };
  // One model in memory at a time, one thread, no arena: this has to fit a 512 MB free host.
  const infer = async (n: Name, input: Float32Array, dims: number[]) => {
    const mod = await import("onnxruntime-node"), ort = ((mod as unknown as { default?: Ort }).default ?? mod) as Ort;
    const s = await ort.InferenceSession.create(path(n), { enableCpuMemArena: false, enableMemPattern: false, intraOpNumThreads: 1, interOpNumThreads: 1, logSeverityLevel: 3 });
    try { const r = await s.run({ [s.inputNames[0]!]: new ort.Tensor("float32", input, dims) }); return s.outputNames.map((o) => ({ data: r[o]!.data as Float32Array, dims: r[o]!.dims as number[] })); } finally { await s.release(); }
  };
  const pixels = async (jpeg: Buffer, w: number, h: number, norm: boolean) => {
    const px = await sharp(jpeg).removeAlpha().toColourspace("srgb").resize(w, h, { fit: "fill" }).raw().toBuffer(), n = w * h, f = new Float32Array(3 * n), mean = [0.485, 0.456, 0.406], sd = [0.229, 0.224, 0.225];
    for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) f[c * n + i] = norm ? (px[i * 3 + c]! / 255 - mean[c]!) / sd[c]! : px[i * 3 + c]! / 255;
    return f;
  };
  const depth = async (jpeg: Buffer): Promise<DepthMap> => {
    const m = await sharp(jpeg).metadata(), k = 434 / Math.max(m.width!, m.height!), w = Math.max(8, Math.round((m.width! * k) / 14)) * 14, h = Math.max(8, Math.round((m.height! * k) / 14)) * 14;
    const [o] = await infer("depth", await pixels(jpeg, w, h, true), [1, 3, h, w]);
    return { z: Float32Array.from(o!.data), w: o!.dims.at(-1)!, h: o!.dims.at(-2)! };
  };
  const detect = async (jpeg: Buffer): Promise<Box[]> => {
    const [l, b] = await infer("detect", await pixels(jpeg, 640, 640, false), [1, 3, 640, 640]), C = l!.dims[2]!, out: Box[] = [];
    for (let q = 0; q < l!.dims[1]!; q++) for (let c = 0; c < C; c++) { const s = 1 / (1 + Math.exp(-l!.data[q * C + c]!)); if (s < 0.22) continue; const [x, y, w, h] = [0, 1, 2, 3].map((k) => b!.data[q * 4 + k]!) as [number, number, number, number]; out.push({ label: c, score: s, x0: x - w / 2, y0: y - h / 2, x1: x + w / 2, y1: y + h / 2 }); }
    return out.sort((p, q) => q.score - p.score);
  };
  const segment = async (jpeg: Buffer): Promise<Classes> => {
    const [o] = await infer("segment", await pixels(jpeg, 512, 512, true), [1, 3, 512, 512]), S = 256, G = 64, c = new Uint8Array(S * S), d = o!.data;
    // The model answers on a 64 × 64 grid. Blend its scores, not its decisions, to get clean outlines.
    const at = (p: number) => { const u = Math.max(0, (2 * p + 0.5) / 8 - 0.5), a = Math.min(G - 1, Math.floor(u)); return [a, Math.min(G - 1, a + 1), u - a] as const; };
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const [x0, x1, fx] = at(x), [y0, y1, fy] = at(y); let m = -1e9, k = 0; for (let j = 0; j < 150; j++) { const q = j * G * G, v = (d[q + y0 * G + x0]! * (1 - fx) + d[q + y0 * G + x1]! * fx) * (1 - fy) + (d[q + y1 * G + x0]! * (1 - fx) + d[q + y1 * G + x1]! * fx) * fy; if (v > m) { m = v; k = j; } } c[y * S + x] = k; }
    return { w: S, h: S, c };
  };
  return {
    get available() { return existsSync(path("depth")); },
    get full() { return (Object.keys(MODELS) as Name[]).every((n) => existsSync(path(n))); },
    depth: (j) => next(() => depth(j)),
    look: (j) => next(async () => ({ depth: await depth(j), boxes: await detect(j), classes: await segment(j) })),
  };
}

/** The relief view wants nearness as brightness. */
export async function depthPicture(d: DepthMap): Promise<Pic> {
  const v = Float32Array.from(d.z, (z) => 1 / Math.max(0.05, z)), s = Float32Array.from(v).sort(), lo = s[Math.floor(s.length * 0.005)]!, hi = s[Math.floor(s.length * 0.995)]!, g = Buffer.alloc(v.length);
  for (let i = 0; i < v.length; i++) g[i] = Math.max(0, Math.min(255, ((v[i]! - lo) / (hi - lo || 1)) * 255));
  const r = await sharp(g, { raw: { width: d.w, height: d.h, channels: 1 } }).png().toBuffer({ resolveWithObject: true });
  return { bytes: r.data, mime: "image/png", width: d.w, height: d.h };
}
