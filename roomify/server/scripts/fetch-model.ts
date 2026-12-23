import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { MODEL } from "../src/depth.ts";

// Downloads the open-source depth model once and checks it is exactly the file we expect.
const dir = new URL("../models/", import.meta.url).pathname, dest = dir + MODEL.file;
const good = (b: Buffer) => createHash("sha256").update(b).digest("hex") === MODEL.sha256;
if (existsSync(dest) && good(readFileSync(dest))) {
  console.log("Depth model already present.");
  process.exit(0);
}
mkdirSync(dir, { recursive: true });
console.log("Downloading the depth model (27 MB)...");
for (let i = 1; ; i++) {
  try {
    const r = await fetch(MODEL.url);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const b = Buffer.from(await r.arrayBuffer());
    if (!good(b)) throw new Error("the file does not match its checksum");
    writeFileSync(dest + ".part", b);
    renameSync(dest + ".part", dest);
    console.log("Saved.");
    break;
  } catch (e) {
    if (i === 4) { console.error(`Could not download the depth model: ${(e as Error).message}. The app still runs, without the photo depth view.`); process.exit(1); }
    await new Promise((ok) => setTimeout(ok, i * 2000));
  }
}
