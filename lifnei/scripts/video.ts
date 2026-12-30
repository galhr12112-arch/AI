import { mkdirSync, readFileSync, rmSync, writeFileSync, mkdtempSync } from "node:fs";
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import { chromium } from "playwright-core";
import { PIECES, type Piece } from "../src/content.ts";
import { html } from "../src/html.ts";
/** Makes the vertical videos (1080x1920) from the scenes in src/content.ts. Usage: npm run video [piece ids]. Needs Chromium and ffmpeg. */
const root = new URL("..", import.meta.url).pathname, out = `${root}public/media`, font = (n: string) => readFileSync(`${root}public/fonts/rubik-${n}.woff2`).toString("base64"), icon = readFileSync(`${root}public/icon.svg`, "utf8");
const css = `@font-face{font-family:R;font-weight:300 900;src:url(data:font/woff2;base64,${font("latin")})}@font-face{font-family:R;font-weight:300 900;src:url(data:font/woff2;base64,${font("hebrew")});unicode-range:U+0590-05FF,U+20AA}
*{box-sizing:border-box;margin:0}body{width:1080px;height:1920px;background:#ffc91a;color:#16181d;font:500 52px/1.3 R;overflow:hidden;padding:250px 80px 0}
.say{height:420px;display:flex;flex-direction:column;justify-content:center}.say b{font-size:98px;line-height:1.1;font-weight:850;text-wrap:balance}.say i{font-style:normal;font-size:58px;margin-top:20px}
.paper{background:#fff;padding:36px 52px;margin-top:44px;box-shadow:0 30px 60px -30px #0007}.paper:empty{display:none}.r{display:flex;justify-content:space-between;gap:30px;padding:26px 0;border-bottom:3px dashed #d4d8dd;font-size:56px}.r:last-child{border:0}.r span{white-space:nowrap;font-weight:650}
.mark{color:#c62f1b;font-weight:700}.mark span{border:6px solid #c62f1b;border-radius:50%;padding:2px 32px;transform:rotate(-3deg)}.sum{display:block;text-align:center}.sum span{display:block;font-size:170px;line-height:1.1;font-weight:900}
.end{position:absolute;inset:0;background:#16181d;color:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:0 90px 160px}.end svg{width:230px;margin-bottom:50px}.end b{font-size:118px;font-weight:850;line-height:1.1}.end i{font-style:normal;font-size:60px;margin-top:36px;color:#ffc91a}`;
const FR = 8; // drawn frames per entrance, at 25 a second; the rest of the scene is held still
const run = (a: string[]) => new Promise<void>((ok, no) => { const p = spawn("ffmpeg", ["-y", "-loglevel", "error", ...a], { stdio: ["ignore", "inherit", "inherit"] }); p.once("error", no); p.once("exit", (c) => (c ? no(new Error(`ffmpeg ${c}`)) : ok())); });

async function make(b: Awaited<ReturnType<typeof chromium.launch>>, p: Piece) {
  const dir = mkdtempSync(`${tmpdir()}/video-`), page = await b.newPage({ viewport: { width: 1080, height: 1920 } }), list: string[] = [];
  try {
    let say = html``, rows: { h: ReturnType<typeof html> }[] = [], n = 0;
    for (const s of p.scenes) {
      if (s.k === "say") { if (rows.length > 4) rows = []; say = html`<b>${s.t}</b>${s.s ? html`<i>${s.s}</i>` : null}`; }
      else if (s.k !== "end") rows.push({ h: html`<div class="r ${s.k}">${s.t}${s.s ? html`<span>${s.s}</span>` : null}</div>` });
      await page.setContent(`<!doctype html><html lang="he" dir="rtl"><style>${css}</style><body><div class="say${s.k === "say" ? " new" : ""}">${say.s}</div><div class="paper">${rows.map((x, i) => (s.k !== "say" && i === rows.length - 1 ? `<div class="new">${x.h.s}</div>` : x.h.s)).join("")}</div>${s.k === "end" ? `<div class="end new">${icon}<b>${html`${s.t}`.s}</b><i>${html`${s.s}`.s}</i></div>` : ""}</body></html>`);
      await page.evaluate(() => document.fonts.ready.then(() => 0));
      for (let i = 1; i <= FR; i++) {
        const e = 1 - (1 - i / FR) ** 3;
        await page.evaluate(([v, end]) => { const x = document.querySelector(".new") as HTMLElement; x.style.opacity = String(v); if (!end) x.style.transform = `translateY(${(1 - Number(v)) * 60}px)`; }, [e, s.k === "end"] as const);
        const f = `${dir}/${String(n++).padStart(4, "0")}.png`; await page.screenshot({ path: f });
        const hold = 0.9 + (s.t.length + (s.s?.length ?? 0)) * 0.045 + (s.k === "end" ? 0.8 : 0); // long enough to read
        list.push(`file '${f}'\nduration ${i < FR ? 0.04 : hold.toFixed(2)}`);
      }
    }
    writeFileSync(`${dir}/l.txt`, `${list.join("\n")}\nfile '${dir}/${String(n - 1).padStart(4, "0")}.png'\n`);
    await run(["-f", "concat", "-safe", "0", "-i", `${dir}/l.txt`, "-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo", "-shortest", "-vf", "fps=25,format=yuv420p", "-c:v", "libx264", "-preset", "medium", "-crf", "24", "-c:a", "aac", "-b:a", "64k", "-movflags", "+faststart", `${out}/${p.id}.mp4`]);
    console.log(p.id);
  } finally { await page.close(); rmSync(dir, { recursive: true, force: true }); }
}
mkdirSync(out, { recursive: true });
const want = process.argv.slice(2), b = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}), todo = PIECES.filter((p) => !want.length || want.includes(p.id));
await Promise.all([0, 1, 2].map(async () => { for (let p; (p = todo.shift()); ) await make(b, p); }));
await b.close();
