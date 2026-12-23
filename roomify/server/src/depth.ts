import { existsSync } from "node:fs";
import sharp from "sharp";
import type { Pic } from "./images.ts";

// Depth Anything V2 Small, Apache-2.0. Runs on this server's CPU: no API, no key, no cost per use.
export const MODEL = {
  url: "https://huggingface.co/onnx-community/depth-anything-v2-small/resolve/4472b7362082ad9968fee890ca0f1e5aca36b93d/onnx/model_quantized.onnx",
  file: "depth-anything-v2-small-q8.onnx",
  size: 27258801,
  sha256: "fcf51f1b230362b28690bb9d1809bf0431f29cad20534e3f589bd7285547f20d",
};

export interface DepthEstimator { available: boolean; estimate(jpeg: Buffer): Promise<Pic> }

export function depthEstimator(path: string): DepthEstimator {
  type Ort = typeof import("onnxruntime-node");
  let session: Promise<{ ort: Ort; s: import("onnxruntime-node").InferenceSession }> | null = null;
  let chain: Promise<unknown> = Promise.resolve();
  const open = async () => {
    const mod = await import("onnxruntime-node");
    const ort = ((mod as unknown as { default?: Ort }).default ?? mod) as Ort;
    // Arena off and one thread: fits a 512 MB free host.
    const s = await ort.InferenceSession.create(path, { enableCpuMemArena: false, enableMemPattern: false, intraOpNumThreads: 1, interOpNumThreads: 1 });
    return { ort, s };
  };
  const run = async (jpeg: Buffer): Promise<Pic> => {
    const { ort, s } = await (session ??= open().catch((e) => { session = null; throw e; }));
    const m = await sharp(jpeg).metadata();
    const k = 434 / Math.max(m.width!, m.height!);
    const w = Math.max(8, Math.round((m.width! * k) / 14)) * 14, h = Math.max(8, Math.round((m.height! * k) / 14)) * 14;
    const px = await sharp(jpeg).removeAlpha().resize(w, h, { fit: "fill" }).raw().toBuffer();
    const n = w * h, input = new Float32Array(3 * n), mean = [0.485, 0.456, 0.406], sd = [0.229, 0.224, 0.225];
    for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) input[c * n + i] = (px[i * 3 + c]! / 255 - mean[c]!) / sd[c]!;
    const out = (await s.run({ [s.inputNames[0]!]: new ort.Tensor("float32", input, [1, 3, h, w]) }))[s.outputNames[0]!]!;
    const d = out.data as Float32Array, [, oh, ow] = out.dims as [number, number, number];
    const sorted = Float32Array.from(d).sort(), lo = sorted[Math.floor(sorted.length * 0.005)]!, hi = sorted[Math.floor(sorted.length * 0.995)]!;
    const g = Buffer.alloc(d.length);
    for (let i = 0; i < d.length; i++) g[i] = Math.max(0, Math.min(255, ((d[i]! - lo) / (hi - lo || 1)) * 255));
    const r = await sharp(g, { raw: { width: ow, height: oh, channels: 1 } }).png().toBuffer({ resolveWithObject: true });
    return { bytes: r.data, mime: "image/png", width: ow, height: oh };
  };
  return {
    get available() { return existsSync(path); },
    estimate(jpeg) { const p = chain.then(() => run(jpeg)); chain = p.catch(() => {}); return p; },
  };
}
