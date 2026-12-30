import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { chromium, type Page } from "playwright-core";
import { boot, SELLER } from "./helpers.ts";
import { A, B } from "../src/samples.ts";
/** A customer and the owner go through the whole purchase in a real browser, on a computer and on a phone. */
const axe = readFileSync(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8"), shots = process.env.SHOTS ?? "", s = await boot(), faults: string[] = [];
if (shots) mkdirSync(shots, { recursive: true });
const b = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
async function look(p: Page, name: string) {
  await p.evaluate(`${axe};0`);
  const v: any[] = await p.evaluate(async () => (await (window as any).axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"] })).violations.map((x: any) => `${x.id}: ${x.nodes[0].html.slice(0, 160)}`));
  const over = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth); // wide tables scroll inside their own box
  for (const x of v) faults.push(`${name}: ${x}`); if (over > 1) faults.push(`${name}: page is ${over}px too wide`);
  if (shots) await p.screenshot({ path: `${shots}/${name}.png`, fullPage: true });
}
let n = 0;
for (const [dev, w, h] of [["desktop", 1280, 860], ["phone", 390, 844]] as const) {
  const open = async () => { const c = await b.newContext({ viewport: { width: w, height: h }, permissions: ["clipboard-read", "clipboard-write"] }), p = await c.newPage(); p.setDefaultTimeout(15_000); p.on("pageerror", (e) => faults.push(`${dev} script: ${e.message}`)); p.on("console", (m) => { if (m.type() === "error" && !/404/.test(m.text())) faults.push(`${dev} console: ${m.text()}`); }); p.on("dialog", (d) => void d.accept()); return p; };
  const snap = (p: Page, x: string) => look(p, `${dev}-${x}`), me = await open(), boss = await open(), mail = `${dev}@example.com`;
  await boss.goto(`${s.url}/admin`); await boss.fill("#email", "owner@example.com"); await boss.fill("#password", "owner-password-1"); await boss.click("main button"); await boss.waitForURL("**/admin");
  if (!n) { await boss.goto(`${s.url}/admin/settings`); for (const k of ["businessName", "ownerId", "contactEmail", "bank", "bit"] as const) await boss.fill(`#${k}`, SELLER[k]); await boss.click("text=שמירה"); }
  for (const p of ["", "sample", "pricing", "prices", "check", "check/kitchen", "support", "terms", "privacy", "accessibility", "login", "signup"]) { await me.goto(`${s.url}/${p}`); await snap(me, p.replace("/", "-") || "home"); }
  await me.goto(s.url); await me.fill("#text", A); await me.click("text=בדיקה חינם"); await me.waitForURL("**/q/*"); await snap(me, "confirm");
  await me.click("text=הכול נכון, לבדיקה"); await me.waitForSelector(".verdict"); await snap(me, "free-report"); const base = me.url().replace(/\?.*/, "");
  await me.click("text=פתיחת הדוח"); await me.waitForURL("**/buy"); await me.click(".pack.main button"); await me.waitForURL("**/signup**");
  await me.fill("#name", "דנה כהן"); await me.fill("#email", mail); await me.fill("#password", "long-password-1"); await me.check("[name=terms]"); await me.click("main button"); await me.waitForURL("**/buy**"); await snap(me, "buy");
  await me.click(".pack:last-child button"); await me.waitForURL("**/orders/*"); await snap(me, "pay");
  await me.fill("#payer", "דנה כהן"); await me.fill("#amount", "179"); await me.fill("#reference", `90210${n}`); await me.click("text=שילמתי, אפשר לבדוק"); await me.waitForSelector(".msg.ok"); await snap(me, "claimed");
  await me.goto(base); if (!(await me.$(".locked"))) faults.push(`${dev}: a claim opened the report`);
  await boss.goto(`${s.url}/admin/orders`); await snap(boss, "admin-orders"); await boss.fill("#rows", `01/01/2026 דנה כהן 90210${n} 179.00`); await boss.click("text=חיפוש התאמות"); await boss.waitForSelector("text=התאמה חזקה"); await snap(boss, "admin-match");
  await boss.check("[name=seen]"); await boss.click("text=אישור ופתיחה"); await boss.waitForSelector(".msg.ok");
  await me.goto(base); await snap(me, "paid-report"); await me.click("text=העתקה"); if (!/לפני שאני/.test(await me.evaluate(() => navigator.clipboard.readText()))) faults.push(`${dev}: message was not copied`);
  await me.goto(`${base}/add`); await me.fill("#text", B); await me.click("main button.go"); await me.waitForURL("**/q/*"); await me.click("text=עוד סעיף"); await me.click("text=הכול נכון, לבדיקה"); await me.waitForSelector(".pick");
  await me.goto(`${base}/compare`); await snap(me, "compare"); await me.goto(`${base}/annex`); await me.fill("#owner", "דנה כהן"); await me.fill("#price", "47200"); await me.click("text=עדכון המסמך"); await snap(me, "annex");
  await me.goto(`${base}/changes`); await me.fill("#body", "נקודת מים נוספת"); await me.fill("#amount", "600"); await me.click("text=הוספה"); await snap(me, "changes");
  await me.goto(`${s.url}/app`); await snap(me, "my-checks"); await boss.goto(`${s.url}/admin`); await (await import("../src/operator.ts")).tick();
  for (const p of ["", "content", "partners", "drafts", "support", "log", "settings"]) { await boss.goto(`${s.url}/admin/${p}`); await snap(boss, `admin-${p || "home"}`); }
  if (dev === "desktop") { await boss.goto(`${s.url}/admin`); await boss.hover(".chart .hit:last-of-type"); if (!(await boss.$(".tip"))) faults.push("no chart tooltip"); }
  n++;
}
await b.close(); await s.close();
console.log(faults.length ? `${new Set(faults).size} problems:\n${[...new Set(faults)].join("\n")}` : "The whole purchase works on both screens, with no accessibility, layout or script problems.");
process.exit(faults.length ? 1 : 0);
