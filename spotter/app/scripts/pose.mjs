// Copies the on-device pose runtime next to public/pose/index.html. The files are large, so they are not committed.
import { copyFile, mkdir, stat, writeFile } from 'node:fs/promises';
const root = new URL('../', import.meta.url), out = new URL('public/pose/', root), pkg = new URL('node_modules/@mediapipe/tasks-vision/', root);
const MODEL = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';
await mkdir(new URL('wasm/', out), { recursive: true });
for (const f of ['vision_bundle.mjs', 'wasm/vision_wasm_internal.js', 'wasm/vision_wasm_internal.wasm', 'wasm/vision_wasm_module_internal.js', 'wasm/vision_wasm_module_internal.wasm']) await copyFile(new URL(f, pkg), new URL(f, out));
const model = new URL('pose_landmarker_lite.task', out);
if (!(await stat(model).catch(() => null))) {
  const r = await fetch(MODEL);
  if (!r.ok) throw new Error(`Model download failed: ${r.status}`);
  await writeFile(model, Buffer.from(await r.arrayBuffer()));
}
console.log('Pose runtime ready in public/pose');
