// Drives the built web app like a person would. Usage: node e2e/run.mjs [design,account,desktop] [screenshot-dir] [photo]
// Needs: app/dist built, the photo models fetched, Playwright available. The parts don't depend on each other.
import { spawn } from "node:child_process";
import { mkdirSync, statSync } from "node:fs";
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
const root = new URL("../", import.meta.url).pathname, parts = (process.argv[2] || "design,account,desktop").split(","), dir = process.argv[3], photo = process.argv[4] ?? `${root}server/tests/fixtures/living-room.jpg`;
if (dir) mkdirSync(dir, { recursive: true });
const start = (port, env = {}) => new Promise((ok, no) => {
  const p = spawn("node", ["--import", "tsx", "tests/fixture-server.ts"], { cwd: `${root}server`, env: { ...process.env, PORT: String(port), ...env }, stdio: ["ignore", "pipe", "inherit"] });
  p.stdout.on("data", (d) => String(d).includes("fixture on") && ok(p));
  p.on("exit", (c) => no(new Error(`server exited ${c}`)));
});
const PORT = { design: 8791, account: 8792, desktop: 8793 }, servers = await Promise.all(parts.map((p) => start(PORT[p], p === "account" ? {} : { AI: "off" }))), at = (p) => `http://localhost:${PORT[p]}`;
const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
let pass = 0, failed = 0;
const problems = [];
const ok = (c, m) => { if (c) { pass++; console.log("  ok  ", m); } else { failed++; console.log("  FAIL", m); } };
const watch = (page, tag) => { page.on("pageerror", (e) => problems.push(`${tag}: ${e.message}`)); page.on("console", (m) => { if (m.type() === "error" && !/status of (4|5)\d\d|net::ERR_FAILED/.test(m.text())) problems.push(`${tag}: ${m.text().slice(0, 300)}`); }); };
const btn = (p, name, exact = false) => p.getByRole("button", { name, exact }).last();
const shot = async (p, n) => { if (dir) { await p.waitForTimeout(350); await p.screenshot({ path: `${dir}/${n}.png` }); } };
const engine = (p) => p.frames().find((f) => f.parentFrame() && f.url() === "about:srcdoc");
const until = async (p, f, ms = 30000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await (async () => f())().catch(() => false)) return true; await p.waitForTimeout(250); } return false; };
const drawn = (p) => until(p, () => engine(p).evaluate(() => { const e = roomify.engine(); return e.pieces.size > 3 && e.baker.rounds > 1; }), 60000);
const items = (p) => engine(p).evaluate(() => [...roomify.engine().pieces.values()].map((x) => ({ ...x.item })));
/** Where on the screen a piece can be tapped. */
const find = (p, model) => engine(p).evaluate((model) => {
  const e = roomify.engine(), q = [...e.pieces.values()].find((x) => x.item.model === model), k = e.canvas, b = k.getBoundingClientRect();
  for (const dy of [0.3, 0.45, 0.6, 0.2, 0.75, 1]) for (const dx of [0, 0.2, -0.2]) { const w = q.group.position.clone(); w.y += dy; w.x += dx; w.project(e.cam); const x = ((w.x + 1) / 2) * k.clientWidth, y = ((1 - w.y) / 2) * k.clientHeight; if (x > 5 && y > 140 && x < k.clientWidth - 5 && y < k.clientHeight - 70 && e.pick({ clientX: x + b.left, clientY: y + b.top })?.id === q.item.id) return { x, y }; }
  return null;
}, model);
const tab = (p, name) => p.getByRole("tab", { name }).click();
const addPhoto = async (p) => { const [fc] = await Promise.all([p.waitForEvent("filechooser"), btn(p, "Add a photo of your room").click()]); await fc.setFiles(photo); await p.getByText("What room is this?").waitFor(); };
const project = (p, id) => p.evaluate(async (id) => { const t = localStorage.getItem("roomify.token"); return (await (await fetch(`/api/projects/${id}`, { headers: { authorization: `Bearer ${t}` } })).json()).project; }, id);
const phonePage = async (tag) => { const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true, acceptDownloads: true, permissions: ["clipboard-read", "clipboard-write"] }), p = await ctx.newPage(); watch(p, tag); await p.addInitScript(() => { try { localStorage.setItem("roomify.onboarded", "1"); } catch {} }); await p.goto(`${at(tag)}/`); return { ctx, p }; };

/** Photo to 3D room, every kind of change, options, undo, and saving only on SAVE. */
async function design() {
  const { ctx, p } = await phonePage("design");
  await addPhoto(p); await btn(p, "Living room", true).click(); await btn(p, "Build my living room in 3D").click(); await p.waitForURL(/\/3d/);
  const id = p.url().split("/room/")[1].split("/")[0];
  ok(await drawn(p), "a photo becomes a 3D room"); let list = await items(p); await shot(p, "01-from-photo");
  ok(["cognac-leather-sofa"].every((m) => list.some((i) => i.model === m)) && list.length > 6, "with the furniture seen in it");
  const first = JSON.stringify((await project(p, id)).design), sofa = list.find((i) => i.model === "cognac-leather-sofa"), mine = async () => (await items(p)).find((i) => i.id === sofa.id);
  let s = await find(p, sofa.model); await p.touchscreen.tap(s.x, s.y); await p.getByText("Cognac leather sofa").first().waitFor(); await shot(p, "02-selected");
  await btn(p, /^Swap for Green velvet sofa/).click(); ok(await until(p, async () => (await mine()).model === "green-velvet-sofa"), "tapping a piece and swapping it changes only that piece");
  ok((await items(p)).length === list.length, "everything else stays");
  s = await find(p, "green-velvet-sofa"); const b0 = await mine(); await p.mouse.move(s.x, s.y); await p.mouse.down(); await p.mouse.move(s.x + 20, s.y + 20, { steps: 3 }); await p.mouse.move(s.x + 60, s.y + 70, { steps: 4 }); await p.mouse.up();
  ok(await until(p, async () => Math.hypot((await mine()).x - b0.x, (await mine()).z - b0.z) > 0.1), "dragging moves it");
  const r0 = (await mine()).rot; await btn(p, "Turn", true).click(); ok(await until(p, async () => (await mine()).rot !== r0), "it turns");
  await btn(p, "Colour", true).click(); await btn(p, "Pine", true).click(); ok(await until(p, async () => !!(await mine()).tint), "it takes a new colour"); await shot(p, "03-recoloured");
  for (let i = 0; i < 4; i++) { await btn(p, "Undo").click(); await p.waitForTimeout(150); }
  ok(await until(p, async () => JSON.stringify(await mine()) === JSON.stringify(sofa)), "undo goes all the way back");
  await btn(p, "Redo").click(); ok(await until(p, async () => (await mine()).model === "green-velvet-sofa"), "redo brings it back");
  await btn(p, "Done with this piece").click(); await tab(p, "Options"); await btn(p, "Keep this as an option").click(); await btn(p, "Delete Option A").waitFor({ timeout: 40000 });
  await tab(p, "Style"); await btn(p, "Restyle in Scandinavian").click(); ok(await until(p, async () => (await mine()).model !== "green-velvet-sofa"), "one tap restyles the room");
  await btn(p, "Compare", true).click(); await btn(p, "Option A").click(); await p.getByText("Option A and now").waitFor({ timeout: 60000 }); ok(await until(p, () => p.getByRole("slider").isVisible(), 40000), "two designs can be compared side by side"); await shot(p, "04-compare"); await btn(p, "Close comparison").click();
  let q = await project(p, id); ok(!q.saved && JSON.stringify(q.design) === first, "nothing is kept before SAVE");
  await btn(p, "Back", true).click(); await p.getByText("Save before you go?").waitFor(); ok(true, "leaving with changes asks first"); await btn(p, "Keep designing").click(); await p.waitForTimeout(400);
  const want = await items(p); await btn(p, "Save", true).click(); ok(await until(p, () => btn(p, "Saved", true).isVisible(), 60000), "SAVE");
  q = await project(p, id); const flat = (l) => JSON.stringify(l.map((i) => [i.id, i.model, i.x, i.z, i.rot, i.tint ?? null]).sort()); ok(q.saved && !!q.cover && q.options.length === 1 && flat(q.design.items) === flat(want), "the whole room is stored exactly as designed");
  await p.goto(`${at("design")}/`); await btn(p, /^Open /).waitFor(); await shot(p, "05-home"); await btn(p, /^Open /).click(); await btn(p, "Open my 3D room").waitFor(); await shot(p, "06-room"); await btn(p, "Open my 3D room").click();
  ok((await drawn(p)) && flat(await items(p)) === flat(want), "the saved room opens again as it was");
  await btn(p, "Switch to daytime").click(); await p.waitForTimeout(900); p.on("dialog", (d) => void d.accept()); await p.goto(`${at("design")}/room/${id}/3d`); await p.getByText("Pick up where you left off?").waitFor(); ok(true, "unsaved changes survive the app closing, and are offered, not applied");
  await btn(p, "Open the saved room").click(); ok((await drawn(p)) && (await until(p, () => btn(p, "Switch to daytime").isVisible())) && flat(await items(p)) === flat(want), "the saved room is still untouched");
  await ctx.close();
}

/** AI redesign (stand-in), assistant, sharing, account and deletion. */
async function account() {
  const { ctx, p } = await phonePage("account");
  await addPhoto(p); await btn(p, "Bedroom", true).click(); await btn(p, "No", true).click(); await btn(p, /^Japanese/).click(); await p.getByLabel("Your instructions, optional").fill("Low bed by the window"); await shot(p, "10-create");
  await btn(p, "Build my bedroom in 3D").click(); await p.getByText("Before your first photo").waitFor(); ok(true, "asks before sending a photo to an AI service"); await btn(p, "Agree and continue").click(); await p.waitForURL(/\/3d/); const id = p.url().split("/room/")[1].split("/")[0], room = `${at("account")}/room/${id}`;
  await until(p, async () => (await project(p, id)).versions?.[0]?.status === "done"); await p.goto(room);
  await btn(p, "Ask AI").waitFor({ timeout: 40000 }); await p.getByRole("slider").first().waitFor(); await p.waitForTimeout(1200); await shot(p, "11-redesign"); ok(true, "the photo redesign becomes a before and after");
  await btn(p, "Ask AI").click(); await p.getByText("What would you change?").waitFor(); await btn(p, "Turn this into a gaming setup").click(); await p.getByText("Test reply to: Turn this into a gaming setup").waitFor(); await shot(p, "12-assistant");
  const was = JSON.stringify((await project(p, id)).design); await btn(p, "Show it in the 3D room").click(); await drawn(p); ok(await until(p, () => btn(p, "Switch to daytime").isVisible()), "the assistant's idea shows in the 3D room"); await shot(p, "13-assistant-3d"); ok(JSON.stringify((await project(p, id)).design) === was, "without being saved");
  p.on("dialog", (d) => void d.accept()); await p.goto(room); await btn(p, "Ask AI").click(); await btn(p, "Create this version").click(); await p.getByRole("button", { name: /Version 2, Gaming Room$/ }).waitFor({ timeout: 40000 }); ok(true, "an assistant suggestion becomes a version");
  await btn(p, "Share", true).click(); await p.getByAltText(/Preview of your 9:16/).first().waitFor({ timeout: 20000 }); await shot(p, "14-share");
  for (const f of ["Instagram post", "Pinterest", "Square"]) { await btn(p, f).click(); await p.getByAltText(/Preview of your/).first().waitFor({ timeout: 20000 }); }
  await btn(p, "TikTok and Reels").click(); await p.getByAltText(/Preview of your 9:16/).first().waitFor();
  await p.evaluate(() => { navigator.canShare = () => false; }); // the headless browser has no share sheet, so test the download path
  const [d1] = await Promise.all([p.waitForEvent("download"), btn(p, "Share image").click()]); ok(d1.suggestedFilename().endsWith("9x16.jpg"), "vertical image export");
  const [d2] = await Promise.all([p.waitForEvent("download", { timeout: 60000 }), btn(p, "Make a reveal video").click()]), size = statSync(await d2.path()).size; ok(size > 50000, `reveal video export (${d2.suggestedFilename()}, ${(size / 1024) | 0} KB)`);
  await btn(p, "Create link").click(); await btn(p, "Switch link off").waitFor();
  const link = await p.evaluate(() => navigator.clipboard.readText()), sp = await ctx.newPage(); watch(sp, "share page"); await sp.goto(link); ok(await sp.getByRole("slider").isVisible(), "public share page opens"); await sp.close(); await btn(p, "Back").click();
  await btn(p, "New version").click(); await p.getByLabel("Your instructions, optional").fill("FAIL please"); await p.getByRole("button", { name: /^Create in/ }).click(); await p.getByText("This version didn't work out").waitFor({ timeout: 30000 }); ok(true, "a failed redesign is explained with a retry");
  await btn(p, "Room options").click(); await btn(p, "Rename").click(); await p.getByLabel("Room name").fill("Guest bedroom"); await btn(p, "Save name").click(); await p.getByText("Guest bedroom").first().waitFor();
  await p.goto(`${at("account")}/you`); await btn(p, "Create account").click(); await p.getByLabel("Email", { exact: true }).fill("e2e@example.com"); await p.getByLabel("Password", { exact: true }).fill("a-long-password"); await btn(p, "Create account").click(); await p.getByText("e2e@example.com").waitFor(); await shot(p, "15-you");
  await p.goto(`${at("account")}/rooms`); await btn(p, /Open Guest bedroom/).waitFor(); await shot(p, "16-rooms"); ok(true, "guest rooms move into the new account");
  await p.goto(`${at("account")}/plans`); await p.getByText("Paid plans aren't open yet").waitFor(); ok(true, "plans take no money");
  await p.goto(`${at("account")}/credits`); await p.getByText(/Amazon Berkeley Objects/).first().waitFor(); await shot(p, "17-credits");
  await p.goto(room); await btn(p, "Room options").click(); await btn(p, "Delete room").click(); await p.getByText("Delete Guest bedroom?").waitFor(); await btn(p, "Delete room").click(); await p.waitForURL((u) => !u.pathname.includes(id)); await p.goto(`${at("account")}/rooms`); await p.getByText("Your rooms").first().waitFor(); await p.waitForTimeout(800); ok(!(await btn(p, /Open Guest bedroom/).isVisible().catch(() => false)), "deleting a room removes it");
  await p.goto(`${at("account")}/you`); await btn(p, "Sign out").click(); await p.getByRole("dialog").getByRole("button", { name: "Sign out" }).click(); await p.getByText("You're using Roomify as a guest").waitFor(); ok(true, "sign out");
  await p.goto(`${at("account")}/nowhere`); await p.getByText("This page doesn't exist").waitFor(); await ctx.close();
}

async function desktop() {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 860 } }), p = await ctx.newPage(), U = at("desktop"); watch(p, "desktop");
  await p.goto(`${U}/`); await btn(p, "Show me more").waitFor(); await p.waitForTimeout(1500); await shot(p, "30-welcome"); await btn(p, "Show me more").click(); ok(await drawn(p), "the first visit shows a live 3D room"); await shot(p, "31-welcome-3d"); await btn(p, "Skip").click(); await btn(p, "Add a photo of your room").waitFor(); await p.waitForTimeout(900); await shot(p, "32-home");
  await p.goto(`${U}/showroom?style=contemporary`); ok(await drawn(p), "the showroom works without a photo or AI keys"); await p.waitForTimeout(1500); await shot(p, "33-showroom");
  const n = (await items(p)).length; await tab(p, "Add"); await btn(p, "Lamps", false).click().catch(() => {}); await btn(p, /^Add /).click(); ok(await until(p, async () => (await items(p)).length === n + 1), "adding a piece"); await shot(p, "34-added"); await btn(p, "Remove", true).click(); ok(await until(p, async () => (await items(p)).length === n), "removing it");
  await tab(p, "Overview"); await p.waitForTimeout(1500); await shot(p, "35-overview"); ok(await engine(p).evaluate(() => roomify.engine().capture(64, 64).length > 900), "the overview draws");
  await addPhotoFrom(p, U); await btn(p, "Build my living room in 3D").waitFor(); await shot(p, "36-create"); ok(!(await p.getByText("Redesign the photo too?").isVisible()), "AI redesign isn't offered without keys");
  await ctx.route("**/api/**", (r) => r.abort()); await p.goto(`${U}/rooms`); await p.getByText("We can't connect right now").waitFor(); ok(true, "offline screen with retry");
  await ctx.unroute("**/api/**"); await btn(p, "Try again").click(); await p.getByText("Your rooms").first().waitFor(); ok(true, "recovers when the connection returns"); await ctx.close();
}
const addPhotoFrom = async (p, U) => { p.once("dialog", (d) => void d.accept()); await p.goto(`${U}/`); await addPhoto(p); await btn(p, "Living room", true).click(); };
const r = await Promise.allSettled(parts.map((x) => ({ design, account, desktop })[x]()));
for (const x of r) if (x.status === "rejected") { failed++; console.log("  FAIL", String(x.reason).slice(0, 900)); }
ok(problems.length === 0, `no page errors${problems.length ? `:\n${[...new Set(problems)].slice(0, 12).join("\n")}` : ""}`);
await browser.close(); servers.forEach((s) => { s.removeAllListeners("exit"); s.kill(); });
console.log(`${pass} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
