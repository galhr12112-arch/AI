import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { promisify } from "node:util";
import { MODELS } from "../src/vision.ts";

// Downloads the three open-source models once (63 MB) and checks each is exactly the file we expect.
const dir = new URL("../models/", import.meta.url).pathname, run = promisify(execFile);
const good = (b: Buffer, sha: string) => createHash("sha256").update(b).digest("hex") === sha;
mkdirSync(dir, { recursive: true });
const get = async (url: string, to: string) => {
  try { const r = await fetch(url); if (!r.ok) throw new Error(`HTTP ${r.status}`); writeFileSync(to, Buffer.from(await r.arrayBuffer())); }
  catch { await run("curl", ["-fsSL", "--retry", "2", "-o", to, url]); } // some networks only let curl through their proxy
};
/** The segmentation model ends by enlarging its answer to 157 MB, which a small host can't hold. This cuts that last step off (ONNX files are protobuf messages) and ends at the 64 × 64 answer. */
const trim = (b: Buffer) => {
  const fields = (m: Buffer) => { const out: { no: number; from: number; data: Buffer; to: number }[] = []; let i = 0; const num = () => { let v = 0, k = 1, c; do { c = m[i++]!; v += (c & 127) * k; k *= 128; } while (c & 128); return v; }; while (i < m.length) { const from = i, tag = num(), kind = tag & 7; let data = m.subarray(0, 0); if (kind === 2) { const n = num(); data = m.subarray(i, i + n); i += n; } else if (kind === 0) num(); else i += kind === 1 ? 8 : 4; out.push({ no: tag >> 3, from, data, to: i }); } return out; };
  const size = (n: number) => { const o: number[] = []; while (n > 127) { o.push((n & 127) | 128); n = Math.floor(n / 128); } return Buffer.from([...o, n]); }, field = (no: number, d: Buffer) => Buffer.concat([Buffer.from([(no << 3) | 2]), size(d.length), d]);
  const top = fields(b), graph = top.find((f) => f.no === 7)!, inner = fields(graph.data), last = inner.filter((f) => f.no === 1).at(-1)!;
  const output = field(12, Buffer.concat([field(1, Buffer.from("conv2d_91.tmp_0")), field(2, field(1, Buffer.from([8, 1])))]));
  const g = Buffer.concat([...inner.filter((f) => f.no !== 12 && f !== last).map((f) => graph.data.subarray(f.from, f.to)), output]);
  return Buffer.concat([...top.filter((f) => f !== graph).map((f) => b.subarray(f.from, f.to)), field(7, g)]);
};
const all = await Promise.all(Object.entries(MODELS).map(async ([name, m]) => {
  const to = dir + m.file; if (existsSync(to) && good(readFileSync(to), "trimmed" in m ? m.trimmed : m.sha256)) return true;
  for (let i = 1; i <= 4; i++) {
    try { await get(m.url, `${to}.part`); if (!good(readFileSync(`${to}.part`), m.sha256)) throw new Error("the file does not match its checksum"); if ("trimmed" in m) { const t = trim(readFileSync(`${to}.part`)); if (!good(t, m.trimmed)) throw new Error("the trimmed file is not what we expect"); writeFileSync(`${to}.part`, t); } renameSync(`${to}.part`, to); console.log(`Saved the ${name} model.`); return true; }
    catch (e) { if (i === 4) { console.error(`Could not download the ${name} model: ${(e as Error).message}`); return false; } await new Promise((ok) => setTimeout(ok, i * 2000)); }
  }
}));
if (all.every(Boolean)) console.log("Photo-to-3D models ready."); else { console.error("The app still runs, but uploaded photos get a standard room layout until this succeeds."); process.exit(1); }
