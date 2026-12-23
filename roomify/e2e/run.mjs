// Drives the built web app like a person would. Usage: node e2e/run.mjs [screenshot-dir] [photo]
// Needs: app/dist built, playwright available.
import { spawn } from "node:child_process";
import { mkdirSync, statSync } from "node:fs";
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
const root = new URL("../", import.meta.url).pathname, dir = process.argv[2], photo = process.argv[3] ?? `${root}app/assets/renders/before.jpg`;
if (dir) mkdirSync(dir, { recursive: true });
const start = (port, env = {}) => new Promise((ok, no) => {
  const p = spawn("node", ["--import", "tsx", "tests/fixture-server.ts"], { cwd: `${root}server`, env: { ...process.env, PORT: String(port), ...env }, stdio: ["ignore", "pipe", "inherit"] });
  p.stdout.on("data", (d) => String(d).includes("fixture on") && ok(p));
  p.on("exit", (c) => no(new Error(`server exited ${c}`)));
});
const servers = await Promise.all([start(8791), start(8792, { AI: "off" })]);
const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
let pass = 0, failed = 0;
const problems = [];
const ok = (c, m) => { if (c) { pass++; console.log("  ok  ", m); } else { failed++; console.log("  FAIL", m); } };
const watch = (page, tag) => { page.on("pageerror", (e) => problems.push(`${tag}: ${e.message}`)); page.on("console", (m) => { if (m.type() === "error" && !/status of (4|5)\d\d|net::ERR_FAILED/.test(m.text())) problems.push(`${tag}: ${m.text().slice(0, 300)}`); }); };
const btn = (p, name, exact = false) => p.getByRole("button", { name, exact }).last();
const shot = async (p, n) => { if (dir) { await p.waitForTimeout(350); await p.screenshot({ path: `${dir}/${n}.png` }); } };
const engine = (p) => p.frames().find((f) => f.parentFrame() && f.url() === "about:srcdoc");
const sceneDrawn = async (p) => { await p.getByText(/Building|Measuring/).waitFor({ state: "detached", timeout: 40000 }).catch(() => {}); await p.waitForTimeout(500); return engine(p)?.evaluate(() => { const v = roomify.viewer(); const u = v.capture(64, 64); return u.length; }); };
const addPhoto = async (p) => { const [fc] = await Promise.all([p.waitForEvent("filechooser"), btn(p, "Add a photo of your room").click()]); await fc.setFiles(photo); await p.getByText("What room is this?").waitFor(); };

async function phone() {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: dir ? 2 : 1, hasTouch: true, isMobile: true, acceptDownloads: true, permissions: ["clipboard-read", "clipboard-write"] });
  const p = await ctx.newPage(); watch(p, "phone");
  await p.goto("http://localhost:8791/");
  await p.getByText("Your dream room starts here").waitFor(); await p.waitForTimeout(3300);
  await shot(p, "01-welcome");
  await btn(p, "Show me more").click();
  ok((await sceneDrawn(p)) > 900, "intro 3D room draws");
  await btn(p, "Industrial").click(); await p.waitForTimeout(2500); await shot(p, "02-welcome-3d");
  await btn(p, "Next", true).click(); await p.getByRole("radio", { name: "Bedroom" }).click(); await shot(p, "03-welcome-room");
  await btn(p, "Add my photo").click();
  await p.getByText("Walk through a style").waitFor(); await p.waitForTimeout(3200); await shot(p, "04-home");
  await addPhoto(p);
  await btn(p, /^Japanese/).click(); await p.getByLabel("Your instructions, optional").fill("Low bed by the window"); await shot(p, "05-create");
  await btn(p, "Redesign my bedroom").click(); await p.getByText("Before your first photo").waitFor(); await shot(p, "06-consent");
  await btn(p, "Agree and continue").click(); await p.waitForURL(/\/room\//); await p.waitForTimeout(700); await shot(p, "07-working");
  const url = p.url();
  await p.getByRole("slider").waitFor({ timeout: 40000 }); await p.waitForTimeout(3300); await shot(p, "08-result");
  ok(true, "photo becomes a before and after");
  const s = p.getByRole("slider"), bx = await s.boundingBox(), v0 = await s.getAttribute("aria-valuenow");
  await p.mouse.move(bx.x + bx.width / 2, bx.y + 150); await p.mouse.down(); await p.mouse.move(bx.x + bx.width / 2 + 40, bx.y + 150, { steps: 4 }); await p.mouse.move(bx.x + bx.width * 0.85, bx.y + 150, { steps: 8 }); await p.mouse.up(); await p.waitForTimeout(200);
  ok(Number(await s.getAttribute("aria-valuenow")) > Number(v0) + 20, "dragging moves the slider");
  // 3D
  await btn(p, "Explore in 3D").click(); ok((await sceneDrawn(p)) > 900, "photo depth view draws"); await shot(p, "09-photo-3d");
  await p.getByRole("tab", { name: "3D room" }).click(); await p.waitForTimeout(500); await sceneDrawn(p); await p.waitForTimeout(1500); await shot(p, "10-room-3d");
  await p.getByRole("tab", { name: "Walls" }).click(); await btn(p, "Sage").click(); await btn(p, "Switch to evening").click(); await p.waitForTimeout(1500);
  await btn(p, "Step inside").click(); await p.waitForTimeout(1500); await shot(p, "11-walk");
  const saved = await p.evaluate(async (id) => { const t = localStorage.getItem("roomify.token"); return (await (await fetch(`/api/projects/${id}`, { headers: { authorization: `Bearer ${t}` } })).json()).project.scene; }, url.split("/").pop().split("?")[0]);
  ok(saved.wallColor === "#c9cfc2" && saved.time === "evening" && saved.style === "japanese", "3D follows the redesign style and saves changes");
  await btn(p, "Back").click();
  // assistant
  await btn(p, "Ask AI").click(); await p.getByText("What would you change?").waitFor(); await btn(p, "Turn this into a gaming setup").click();
  await p.getByText("Test reply to: Turn this into a gaming setup").waitFor(); await shot(p, "12-assistant");
  await btn(p, "Create this version").click(); await p.getByRole("button", { name: /Version 2, Gaming Room$/ }).waitFor({ timeout: 40000 }); await p.waitForTimeout(3200);
  ok(true, "assistant suggestion becomes a version");
  await btn(p, "Compare", true).click(); await btn(p, "Compare with Japanese").click(); await p.waitForTimeout(3000); await shot(p, "13-compare-versions");
  ok(await p.getByRole("slider", { name: /Japanese and the Gaming Room/ }).isVisible(), "two versions can be compared");
  // share
  await btn(p, "Share", true).click(); await p.getByAltText(/Preview of your 9:16/).first().waitFor({ timeout: 20000 }); await shot(p, "14-share");
  for (const f of ["Instagram post", "Pinterest", "Square"]) { await btn(p, f).click(); await p.getByAltText(/Preview of your/).first().waitFor({ timeout: 20000 }); }
  await btn(p, "TikTok and Reels").click(); await p.getByAltText(/Preview of your 9:16/).first().waitFor();
  await p.evaluate(() => { navigator.canShare = () => false; }); // the headless browser has no share sheet, so test the download path
  const [d1] = await Promise.all([p.waitForEvent("download"), btn(p, "Share image").click()]); if (dir) await d1.saveAs(`${dir}/export.jpg`);
  ok(d1.suggestedFilename().endsWith("9x16.jpg"), "vertical image export");
  const [d2] = await Promise.all([p.waitForEvent("download", { timeout: 60000 }), btn(p, "Make a reveal video").click()]); const vp = await d2.path();
  if (dir) await d2.saveAs(`${dir}/${d2.suggestedFilename()}`);
  ok(statSync(vp).size > 50000, `reveal video export (${d2.suggestedFilename()}, ${(statSync(vp).size / 1024) | 0} KB)`);
  await btn(p, "Create link").click(); await btn(p, "Switch link off").waitFor();
  const link = await p.evaluate(() => navigator.clipboard.readText()), sp = await ctx.newPage(); watch(sp, "share page"); await sp.goto(link);
  ok(await sp.getByRole("slider").isVisible(), "public share page opens"); await shot(sp, "15-share-page"); await sp.close();
  await btn(p, "Back").click();
  // failure, rename, delete
  await btn(p, "New version").click(); await p.getByLabel("Your instructions, optional").fill("FAIL please"); await p.getByRole("button", { name: /^Create in/ }).click();
  await p.getByText("This version didn't work out").waitFor({ timeout: 30000 }); await shot(p, "16-failed"); ok(true, "a failed redesign is explained with a retry");
  await btn(p, "Room options").click(); await btn(p, "Rename").click(); await p.getByLabel("Room name").fill("Guest bedroom"); await btn(p, "Save name").click(); await p.getByText("Guest bedroom").first().waitFor();
  // account
  await p.goto("http://localhost:8791/you"); await btn(p, "Create account").waitFor(); await shot(p, "17-you"); await btn(p, "Create account").click();
  await p.getByLabel("Email", { exact: true }).fill("e2e@example.com"); await p.getByLabel("Password", { exact: true }).fill("a-long-password"); await shot(p, "18-auth"); await btn(p, "Create account").click(); await p.getByText("e2e@example.com").waitFor();
  await p.getByRole("button", { name: "Rooms" }).or(p.getByRole("link", { name: "Rooms" })).first().click(); await btn(p, /Open Guest bedroom/).waitFor(); await p.waitForTimeout(500); await shot(p, "19-rooms"); ok(true, "guest rooms move into the new account");
  await p.goto("http://localhost:8791/plans"); await p.getByText("Paid plans aren't open yet").waitFor(); await shot(p, "20-plans"); await btn(p, "I'd want Pro").click(); await p.getByText("Thanks, noted").waitFor();
  await p.goto("http://localhost:8791/rooms"); await btn(p, /Open Guest bedroom/).click(); await btn(p, "Room options").click(); await btn(p, "Delete room").click(); await p.getByText(/can't be undone|for good/).first().waitFor({ timeout: 3000 }).catch(() => {}); await btn(p, "Delete room").click(); await p.getByText("No rooms yet").waitFor(); ok(true, "a room can be deleted");
  await p.goto("http://localhost:8791/you"); await btn(p, "Sign out").click(); await p.getByRole("dialog").getByRole("button", { name: "Sign out" }).click(); await p.getByText("You're using Roomify as a guest").waitFor(); ok(true, "sign out");
  await p.goto("http://localhost:8791/nowhere"); await p.getByText("This page doesn't exist").waitFor();
  await ctx.close();
}
async function desktop() {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 860 } }), p = await ctx.newPage(); watch(p, "desktop");
  await p.goto("http://localhost:8792/"); await btn(p, "Skip").waitFor(); await p.waitForTimeout(3300); await shot(p, "30-desktop-welcome"); await btn(p, "Skip").click();
  await p.getByText("Walk through a style").waitFor(); await p.waitForTimeout(3300); await shot(p, "31-desktop-home");
  ok(await p.getByText(/AI redesign isn't switched on/).isVisible(), "without AI keys the app says so");
  await addPhoto(p); await shot(p, "32-desktop-create"); await btn(p, "Save and open in 3D").click(); await p.waitForURL(/\/room\//); await btn(p, "Explore in 3D").waitFor({ timeout: 30000 }); await shot(p, "33-desktop-room");
  ok(!(await btn(p, "Share", true).isVisible().catch(() => false)), "no share button before there is a design");
  await btn(p, "Explore in 3D").click(); ok((await sceneDrawn(p)) > 900, "3D works with no AI keys"); await shot(p, "34-desktop-3d");
  await p.goto("http://localhost:8792/showroom?style=contemporary"); await p.waitForTimeout(500); await sceneDrawn(p); await p.waitForTimeout(1500); await shot(p, "35-desktop-showroom");
  const fr = await p.locator("iframe").boundingBox(); let hit = false;
  for (const [x, y] of [[0.5, 0.55], [0.45, 0.6], [0.55, 0.5]]) { await p.mouse.click(fr.x + fr.width * x, fr.y + fr.height * y); await p.waitForTimeout(400); if (await p.getByText(/\d+ × \d+ × \d+ cm/).isVisible()) { hit = true; break; } }
  ok(hit, "tapping furniture shows its name and size");
  await btn(p, "Kitchen").click(); await p.waitForTimeout(2500); await shot(p, "36-desktop-kitchen");
  await ctx.route("**/api/**", (r) => r.abort()); await p.goto("http://localhost:8792/rooms"); await p.getByText("We can't connect right now").waitFor(); ok(true, "offline screen with retry");
  await ctx.unroute("**/api/**"); await btn(p, "Try again").click(); await p.getByText("Your rooms").first().waitFor(); ok(true, "recovers when the connection returns");
  await ctx.close();
}
const r = await Promise.allSettled([phone(), desktop()]);
for (const x of r) if (x.status === "rejected") { failed++; console.log("  FAIL", String(x.reason).slice(0, 900)); }
ok(problems.length === 0, `no page errors${problems.length ? `:\n${[...new Set(problems)].slice(0, 12).join("\n")}` : ""}`);
await browser.close(); servers.forEach((s) => { s.removeAllListeners("exit"); s.kill(); });
console.log(`${pass} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
