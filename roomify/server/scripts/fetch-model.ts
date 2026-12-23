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
const all = await Promise.all(Object.entries(MODELS).map(async ([name, m]) => {
  const to = dir + m.file; if (existsSync(to) && good(readFileSync(to), m.sha256)) return true;
  for (let i = 1; i <= 4; i++) {
    try { await get(m.url, `${to}.part`); if (!good(readFileSync(`${to}.part`), m.sha256)) throw new Error("the file does not match its checksum"); renameSync(`${to}.part`, to); console.log(`Saved the ${name} model.`); return true; }
    catch (e) { if (i === 4) { console.error(`Could not download the ${name} model: ${(e as Error).message}`); return false; } await new Promise((ok) => setTimeout(ok, i * 2000)); }
  }
}));
if (all.every(Boolean)) console.log("Photo-to-3D models ready."); else { console.error("The app still runs, but uploaded photos get a standard room layout until this succeeds."); process.exit(1); }
