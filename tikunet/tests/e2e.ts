// The whole customer journey in a real browser, against the real server process. Screenshots go to SHOTS (default: data/shots).
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import assert from "node:assert/strict";
import { chromium, type Page } from "playwright-core";
import { startFixture } from "./fixture.ts";
import { SELLER } from "./helpers.ts";
const axe = createRequire(import.meta.url).resolve("axe-core/axe.min.js");
const shots = process.env.SHOTS ?? "data/shots"; mkdirSync(shots, { recursive: true });
const port = 8000 + Math.floor(Math.random() * 1000), base = `http://127.0.0.1:${port}`;
const fx = await startFixture();
const srv = spawn(process.execPath, ["--import", "tsx", "src/index.ts"], { env: { ...process.env, NODE_ENV: "test", DATA_DIR: "memory://", PORT: String(port), APP_URL: base }, stdio: ["ignore", "inherit", "inherit"] });
const browser = await chromium.launch();
const problems: string[] = []; const seen = new Set<string>();
async function look(p: Page, name: string, wide = false) {
  const size = p.viewportSize()!.width < 600 ? "m" : "d";
  await p.addScriptTag({ path: axe }).catch(() => {});
  const v = await p.evaluate(async () => { const r = await (globalThis as any).axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"] }); return r.violations.map((x: any) => `${x.id}: ${x.nodes.slice(0, 2).map((n: any) => n.html.slice(0, 110)).join(" | ")}`); });
  for (const x of v) problems.push(`${name}-${size} axe ${x}`);
  const over = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  if (over > 1) problems.push(`${name}-${size} overflows by ${over}px`);
  if (!seen.has(name + size)) { seen.add(name + size); await p.screenshot({ path: `${shots}/${name}-${size}.png`, fullPage: !wide }); }
}
const newPage = async (mobile = false) => {
  const c = await browser.newContext({ locale: "he-IL", bypassCSP: true, viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 900 } }); c.setDefaultTimeout(10_000);
  await c.addInitScript("globalThis.__name = (f) => f;");
  const p = await c.newPage();
  p.on("console", (m) => { if (m.type() === "error" && !/404|409|400/.test(m.text())) problems.push(`console: ${m.text()}`); });
  p.on("pageerror", (e) => problems.push(`page error: ${e.message}`));
  p.on("dialog", (d) => void d.accept());
  return p;
};
const login = async (p: Page, email: string, password: string) => { await p.goto(base + "/login"); await p.fill("[name=email]", email); await p.fill("[name=password]", password); await p.click("main button"); await p.waitForURL(/\/(app|admin)/); };
try {
  for (let i = 0; i < 60; i++) { if (await fetch(base + "/health").then((r) => r.ok, () => false)) break; await new Promise((r) => setTimeout(r, 500)); }
  const owner = await newPage(); await login(owner, "owner@example.com", "owner-password-1");
  await owner.goto(base + "/admin/settings"); await look(owner, "admin-settings");
  for (const [k, v] of Object.entries(SELLER)) if (v) await owner.fill(`[name=${k}]`, v);
  await owner.click("form:has([name=bank]) button"); await owner.waitForLoadState();

  const p = await newPage(), m = await newPage(true);
  for (const [path, name] of [["/", "home"], ["/sample", "sample"], ["/pricing", "pricing"], ["/guides", "guides"], ["/guides/pricing-accessibility", "guide"], ["/support", "support"], ["/terms", "terms"], ["/privacy", "privacy"], ["/accessibility", "a11y"], ["/signup", "signup"], ["/login", "login"], ["/forgot", "forgot"]]) await Promise.all([p, m].map(async (x) => { await x.goto(base + path); await look(x, name); }));
  // Keyboard only: the skip link is first, focus is always visible, and the form can be used.
  await p.goto(base + "/"); await p.keyboard.press("Tab");
  assert.equal(await p.evaluate(() => document.activeElement!.className), "skip"); await p.keyboard.press("Enter");
  for (let i = 0; i < 12; i++) { await p.keyboard.press("Tab"); const ok = await p.evaluate(() => { const e = document.activeElement as HTMLElement; if (e === document.body) return true; const s = getComputedStyle(e); return s.outlineStyle !== "none" && parseFloat(s.outlineWidth) >= 2; }); if (!ok) problems.push("home: focus not visible on " + (await p.evaluate(() => document.activeElement!.outerHTML.slice(0, 90)))); }

  await m.goto(base + "/"); await m.fill("[name=url]", fx.url); await m.press("[name=url]", "Enter"); await m.waitForURL(/\/s\//);
  await m.waitForSelector("text=סוגי ליקויים", { timeout: 60_000 }); await look(m, "free-scan");

  await p.goto(base + "/signup"); await p.fill("[name=name]", "סטודיו ענבר"); await p.fill("[name=email]", "studio@example.com"); await p.fill("[name=password]", "long-password-1"); await p.check("[name=terms]"); await p.click("main button"); await p.waitForURL(/\/app/); await look(p, "app-empty");
  await p.goto(base + "/app/buy"); await look(p, "buy"); await p.click("form:has([value=one]) button"); await p.waitForURL(/orders\//); await look(p, "order");
  await p.fill("[name=payer]", "ענבר כהן"); await p.click("form[action$=claim] button"); await p.waitForLoadState(); await look(p, "order-claimed");
  await owner.goto(base + "/admin/orders"); await look(owner, "admin-orders");
  const f = owner.locator("form[action$=paid]").first(); await f.evaluate((e) => { const d = e.closest("details"); if (d) d.open = true; });
  await f.locator("[name=amount]").fill("119"); await f.locator("[name=evidence]").fill("אסמכתא 123"); await f.locator("[name=seen]").check(); await f.locator("button").first().click(); await owner.waitForLoadState();
  await p.goto(base + "/app/brand"); await p.fill("[name=studio]", "סטודיו ענבר"); await look(p, "brand"); await p.locator("form:has([name=studio]) button").last().click(); await p.waitForLoadState();
  await p.goto(base + "/app/new"); await p.fill("[name=name]", "מאפיית הדגמה"); await p.fill("[name=url]", fx.url); await p.check("[name=ok]"); await look(p, "new"); await p.click("main form button"); await p.waitForURL(/\/app\/p\//); await look(p, "waiting", true);
  await p.waitForSelector("text=העמודים שנבדקו", { timeout: 60_000 }); const project = p.url().split("?")[0]; await look(p, "project");
  await m.context().addCookies(await p.context().cookies()); await m.goto(project); await look(m, "project");
  await p.goto(project + "/quote"); await look(p, "quote-edit"); await m.goto(project + "/quote"); await look(m, "quote-edit");
  const rows = await p.locator(".lines tbody tr").count(); await p.click("[data-addline]"); assert.equal(await p.locator(".lines tbody tr").count(), rows + 1);
  await p.locator(".lines tbody tr").last().locator("[name=title]").fill("הדרכה לעורכי התוכן"); await p.locator(".lines tbody tr").last().locator("[name=hours]").fill("1"); await p.locator(".lines tbody tr").last().locator("[name=price]").fill("350");
  await p.locator("button", { hasText: "שמירה" }).first().click(); await p.waitForLoadState();
  await p.click("form[action$='/quote/send'] button"); await p.waitForLoadState(); await look(p, "quote-sent");
  const link = await p.evaluate(() => /https?:\/\/[^\s"<]+\/q\/[\w-]+/.exec(document.body.outerHTML)![0]);
  const c = await newPage(true), d = await newPage(); await c.goto(link); await look(c, "client-quote"); await d.goto(link); await look(d, "client-quote");
  assert.ok((await c.textContent("body"))!.includes("הדרכה לעורכי התוכן")); assert.ok(!(await c.content()).includes("תיקונט"));
  await c.fill("[name=name]", "נועה לוי"); await c.check("[name=ok]"); await c.locator("form:has([name=ok]) button").click(); await c.waitForLoadState(); await look(c, "client-approved"); assert.match((await c.textContent("body"))!, /נועה לוי/);
  await p.goto(project + "/statement"); await look(p, "statement");
  await p.goto(base + "/app"); await look(p, "app");
  for (const x of ["", "/orders", "/approvals", "/leads", "/support", "/log", "/settings"]) { await owner.goto(base + "/admin" + x); await look(owner, "admin" + x.replace("/", "-")); }
  const om = await newPage(true); await om.context().addCookies(await owner.context().cookies()); for (const x of ["", "/orders", "/settings"]) { await om.goto(base + "/admin" + x); await look(om, "admin" + x.replace("/", "-")); }
  console.log("journey complete");
} finally { await browser.close(); srv.kill("SIGTERM"); fx.close(); }
for (const x of new Set(problems)) console.log("PROBLEM", x);
process.exit(problems.length ? 1 : 0);
