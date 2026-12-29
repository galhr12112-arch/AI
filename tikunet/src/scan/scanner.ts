import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { chromium, type Browser, type Page, type LaunchOptions } from "playwright-core";
import { config } from "../config.ts";
import { fixColor } from "./color.ts";
import { resolvePublic, startEgress } from "./egress.ts";
import { GUIDE } from "./rules.ts";
import { bySeverity, type Impact, type Issue, type Note, type ScanResult } from "./types.ts";

const require = createRequire(import.meta.url);
const AXE = readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");
const LOCALE = JSON.parse(readFileSync(require.resolve("axe-core/locales/he.json"), "utf8"));

/** A message meant for the person who asked for the scan. */
export class ScanError extends Error {}

export function normalizeUrl(input: unknown): string {
  let s = String(input ?? "").trim();
  if (!s || s.length > 500 || /\s/.test(s)) throw new ScanError("כתבו כתובת אתר, למשל example.co.il");
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) s = "https://" + s;
  let u: URL;
  try { u = new URL(s); } catch { throw new ScanError("הכתובת לא תקינה. נסו למשל example.co.il"); }
  if (u.protocol !== "http:" && u.protocol !== "https:") throw new ScanError("אפשר לסרוק רק כתובות http או https");
  if (u.username || u.password) throw new ScanError("אי אפשר לסרוק כתובת עם שם משתמש או סיסמה");
  if (!config.allowPrivateScan && (!u.hostname.includes(".") || (u.port && u.port !== "80" && u.port !== "443"))) throw new ScanError("הכתובת לא תקינה. נסו למשל example.co.il");
  u.hash = "";
  return u.href;
}

interface RawNode { rule: string; impact: Impact; base: boolean; help: string; html: string; target: string; why: string; color?: { fg: string; bg: string; need: number } }
interface RawPage { title: string; nodes: RawNode[]; notes: Note[]; manual: number; passed: number; links: string[]; hasStatement: boolean }

const TRACKERS: [RegExp, string][] = [
  [/google-analytics\.com|googletagmanager\.com\/gtag/, "Google Analytics"], [/connect\.facebook\.net|facebook\.com\/tr/, "Meta Pixel"],
  [/analytics\.tiktok\.com/, "TikTok Pixel"], [/clarity\.ms/, "Microsoft Clarity"], [/hotjar\.com/, "Hotjar"], [/doubleclick\.net|googleadservices\.com/, "Google Ads"],
];
const OVERLAYS: [RegExp, string][] = [
  [/acsbapp|accessibe/, "accessiBe"], [/userway\.org/, "UserWay"], [/equalweb/, "EqualWeb"], [/nagich|nagish/, "תוסף נגישות"], [/enable\.co\.il/, "Enable"], [/tabnav/, "tabnav"],
];

async function inspect(page: Page, requests: string[]): Promise<RawPage> {
  await page.evaluate(AXE);
  const ax = await page.evaluate(async (locale) => {
    const axe = (window as any).axe;
    axe.configure({ locale });
    const r = await axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"], resultTypes: ["violations", "incomplete"], iframes: false });
    const short = (s: string) => (s.length > 400 ? s.slice(0, 400) + "…" : s);
    return {
      nodes: r.violations.flatMap((v: any) => v.nodes.slice(0, 60).map((n: any) => {
        const c = [...n.any, ...n.all, ...n.none];
        const d = v.id === "color-contrast" ? c[0]?.data : null;
        return { rule: v.id, impact: n.impact ?? v.impact ?? "moderate", base: v.tags.includes("wcag2a") || v.tags.includes("wcag2aa"), help: v.help, html: short(n.html), target: n.target.flat().join(" ").slice(0, 200), why: c.map((x: any) => x.message).filter((m: string) => m && /[\u05d0-\u05ea]/.test(m)).slice(0, 2).join(" · ").slice(0, 300), color: d?.fgColor && d?.bgColor ? { fg: d.fgColor, bg: d.bgColor, need: parseFloat(d.expectedContrastRatio) || 4.5 } : undefined };
      })),
      manual: r.incomplete.length as number, passed: r.passes.length as number,
    };
  }, LOCALE);

  const dom = await page.evaluate(() => {
    const text = (document.body?.innerText ?? "").slice(0, 20000);
    const he = (text.match(/[\u05d0-\u05ea]/g) ?? []).length, lat = (text.match(/[a-z]/gi) ?? []).length;
    const links = [...document.querySelectorAll("a[href]")] as HTMLAnchorElement[];
    const has = (re: RegExp) => links.some((a) => re.test(`${a.textContent} ${a.getAttribute("aria-label") ?? ""} ${decodeURI(a.pathname.replace(/%(?![0-9a-f]{2})/gi, ""))}`));
    let statement = false, privacy = false;
    try { statement = has(/הצהרת[\s-]*נגישות|הסדרי נגישות|accessibility/i); privacy = has(/פרטיות|privacy/i); } catch { /* odd link encodings */ }
    return { hebrew: he > 80 && he > lat, lang: document.documentElement.lang.toLowerCase(), htmlTag: (document.documentElement.cloneNode(false) as Element).outerHTML.slice(0, 300), statement, privacy, links: links.map((a) => a.href), forms: document.querySelectorAll("form").length };
  });
  const nodes: RawNode[] = ax.nodes;
  const own = (rule: string, impact: Impact, base: boolean, html: string, why: string) => nodes.push({ rule, impact, base, help: GUIDE[rule].t, html, target: "", why });
  if (dom.hebrew && dom.lang && !/^(he|iw)\b/.test(dom.lang)) own("tk-lang-he", "serious", true, dom.htmlTag, `השפה מוגדרת ״${dom.lang}״ אבל רוב הטקסט בעברית`);

  // Tab through the page and compare each element's look with and without keyboard focus.
  await page.evaluate(() => { (document.activeElement as HTMLElement | null)?.blur?.(); window.scrollTo(0, 0); });
  const invisible: { html: string }[] = [];
  let checked = 0;
  for (let i = 0; i < 15; i++) {
    await page.keyboard.press("Tab");
    const r = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el || el === document.body || el.tagName === "IFRAME" || (el as any).__tk) return null;
      (el as any).__tk = true;
      const box = el.getBoundingClientRect();
      if (box.width < 2 || box.height < 2) return { skip: true };
      const look = () => [el, el.parentElement, el.firstElementChild].map((n) => { if (!n) return ""; const s = getComputedStyle(n); return [s.outlineStyle === "none" || s.outlineWidth === "0px" ? "" : s.outline, s.boxShadow, s.border, s.background, s.color, s.textDecoration, s.opacity, s.transform].join("|"); }).join("#") + ["::before", "::after"].map((p) => { const s = getComputedStyle(el, p); return s.content + s.border + s.background + s.opacity + s.transform; }).join("#");
      const freeze = document.createElement("style"); freeze.textContent = "*,*::before,*::after{transition:none!important;animation:none!important}"; document.head.append(freeze);
      const on = look(); el.blur(); const off = look(); el.focus({ preventScroll: true }); freeze.remove();
      return { same: on === off, html: (el.cloneNode(false) as Element).outerHTML.slice(0, 300) + (el.textContent ? ` ${el.textContent.trim().slice(0, 40)}` : "") };
    }).catch(() => null);
    if (!r) break;
    if ("skip" in r) continue;
    checked++;
    if (r.same) invisible.push({ html: r.html! });
  }
  if (checked >= 3 && invisible.length >= Math.max(2, checked / 3)) for (const n of invisible.slice(0, 5)) own("tk-focus", "serious", true, n.html, `ב־${invisible.length} מתוך ${checked} אלמנטים שנבדקו לא נראה שינוי כשעוברים אליהם במקלדת`);

  const notes: Note[] = [];
  const seen = new Set<string>();
  for (const [re, name] of TRACKERS) if (requests.some((r) => re.test(r)) && !seen.has(name)) { seen.add(name); notes.push({ kind: "tracker", text: `${name} נטען מיד עם פתיחת העמוד, לפני שהגולש בחר דבר. כדאי לבדוק מול הייעוץ המשפטי של הלקוח אם נדרשת הסכמה.` }); }
  for (const [re, name] of OVERLAYS) if (requests.some((r) => re.test(r)) && !seen.has("overlay")) { seen.add("overlay"); notes.push({ kind: "overlay", text: `באתר פועל רכיב נגישות (${name}). רכיב כזה לא מתקן את הקוד, והליקויים כאן נמצאו כשהוא פעיל.` }); }
  if (!dom.privacy && dom.forms) notes.push({ kind: "privacy", text: "יש בעמוד טופס, אבל לא נמצא קישור למדיניות פרטיות." });
  return { title: (await page.title()).slice(0, 200), nodes, notes, manual: ax.manual, passed: ax.passed, links: dom.links, hasStatement: dom.statement };
}

export function pickPages(start: string, links: string[], max: number): string[] {
  const home = new URL(start);
  const host = home.hostname.replace(/^www\./, "");
  const seen = new Set([home.pathname.replace(/\/$/, "")]), perSection = new Map<string, number>();
  const found: { url: string; rank: number }[] = [];
  for (const l of links) {
    let u: URL;
    try { u = new URL(l); } catch { continue; }
    const path = u.pathname.replace(/\/$/, "");
    if (!/^https?:$/.test(u.protocol) || u.hostname.replace(/^www\./, "") !== host || u.port !== home.port || seen.has(path)) continue;
    if (/\.(pdf|jpe?g|png|gif|webp|svg|zip|docx?|xlsx?|mp4|mp3|xml|ics|txt|json)$/i.test(path) || /logout|signout|wp-admin|wp-login|add-to-cart|\/feed$/i.test(u.href)) continue;
    seen.add(path);
    const parts = path.split("/").filter(Boolean);
    if (parts.length > 1) { const n = (perSection.get(parts[0]) ?? 0) + 1; perSection.set(parts[0], n); if (n > 2) continue; } // similar pages share a template
    let p = path; try { p = decodeURI(path); } catch { /* keep encoded */ }
    found.push({ url: u.origin + u.pathname, rank: (/contact|צור|קשר/i.test(p) ? 0 : /נגישות|access/i.test(p) ? 1 : /about|אודות|shop|חנות|service|שירות/i.test(p) ? 2 : 3) + parts.length });
  }
  return found.sort((a, b) => a.rank - b.rank).slice(0, max - 1).map((f) => f.url);
}

export function merge(perPage: { index: number; raw: RawPage }[]): Pick<ScanResult, "issues" | "notes" | "manual" | "passed"> {
  const map = new Map<string, Issue & { keys: Set<string> }>();
  for (const { index, raw } of perPage) for (const n of raw.nodes) {
    let i = map.get(n.rule);
    if (!i) map.set(n.rule, (i = { rule: n.rule, title: GUIDE[n.rule]?.t ?? n.help, impact: n.impact, base: n.base, count: 0, places: 0, pages: [], nodes: [], keys: new Set() }));
    i.count++;
    if (!i.pages.includes(index)) i.pages.push(index);
    const key = n.color ? `${n.color.fg}/${n.color.bg}` : n.rule === "image-alt" ? n.html : n.html.replace(/\d+/g, "0"); // the same component on many pages is one repair; each image needs its own text
    if (i.keys.has(key)) continue;
    i.keys.add(key);
    i.places++;
    if (i.nodes.length < 8) {
      const c = n.color && fixColor(n.color.fg, n.color.bg, n.color.need);
      i.nodes.push({ page: index, html: n.html, target: n.target, why: n.why, ...(c ? { suggest: `צבע טקסט ${c} במקום ${n.color!.fg} על רקע ${n.color!.bg}` } : {}) });
    }
  }
  const notes = [...new Map(perPage.flatMap((p) => p.raw.notes).map((n) => [n.text, n])).values()];
  return { issues: [...map.values()].map(({ keys, ...i }) => i).sort(bySeverity), notes, manual: Math.max(0, ...perPage.map((p) => p.raw.manual)), passed: Math.max(0, ...perPage.map((p) => p.raw.passed)) };
}

async function shoot(page: Page): Promise<string | null> {
  try {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.evaluate(() => window.scrollTo(0, 0));
    return (await page.screenshot({ type: "jpeg", quality: 55, timeout: 10_000, animations: "disabled" })).toString("base64");
  } catch { return null; }
}

let sandbox = true;
/** Uses Chromium's own sandbox where the host allows it. Many container hosts do not, and then the container is the boundary. */
async function launch(o: LaunchOptions): Promise<Browser> {
  if (sandbox) try { return await chromium.launch({ ...o, chromiumSandbox: true }); } catch { sandbox = false; console.warn("Chromium's sandbox is not available on this host"); }
  return chromium.launch(o);
}

export async function scanSite(startUrl: string, maxPages: number, progress: (t: string) => Promise<void> = async () => {}): Promise<{ result: ScanResult; shot: string | null }> {
  const start = normalizeUrl(startUrl);
  const host = new URL(start).hostname;
  if (!config.upstreamProxy) await resolvePublic(host).catch((e) => { throw new ScanError(e.message === "private address" ? "אי אפשר לסרוק את הכתובת הזו" : "לא מצאנו אתר בכתובת הזו. בדקו שאין טעות בהקלדה."); });
  const egress = await startEgress();
  let browser: Browser | null = null;
  // Scans are capped so that one stuck site cannot block the queue.
  const timer = setTimeout(() => void browser?.close().catch(() => {}), 60_000 + maxPages * 45_000);
  try {
    browser = await launch({
      ...(config.chromiumPath ? { executablePath: config.chromiumPath } : {}),
      proxy: { server: egress.url, bypass: "<-loopback>" },
      args: ["--disable-dev-shm-usage", "--force-webrtc-ip-handling-policy=disable_non_proxied_udp", "--disable-gpu", "--js-flags=--max-old-space-size=192"],
      env: { PATH: process.env.PATH ?? "", HOME: config.upstreamProxy ? process.env.HOME ?? "/tmp" : "/tmp" }, // the browser never sees our keys
    });
    const ctx = await browser.newContext({ locale: "he-IL", timezoneId: "Asia/Jerusalem", viewport: { width: 1280, height: 900 }, acceptDownloads: false, serviceWorkers: "block" });
    await ctx.addInitScript("globalThis.__name = (f) => f;"); // the TypeScript loader refers to this helper
    await ctx.route("**/*", (r) => (r.request().resourceType() === "media" ? r.abort() : r.continue()));
    const pages: ScanResult["pages"] = [];
    const good: { index: number; raw: RawPage }[] = [];
    let shot: string | null = null;
    let todo = [start];
    for (let i = 0; i < todo.length && i < maxPages; i++) {
      await progress(`בודקים עמוד ${i + 1}${todo.length > 1 ? ` מתוך ${todo.length}` : ""}`);
      const page = await ctx.newPage();
      const requests: string[] = [];
      page.on("request", (r) => { if (requests.length < 1500) requests.push(r.url()); });
      page.on("dialog", (d) => void d.dismiss().catch(() => {}));
      try {
        const res = await page.goto(todo[i], { waitUntil: "domcontentloaded", timeout: 30_000 });
        await page.waitForLoadState("load", { timeout: 10_000 }).catch(() => {});
        await page.waitForTimeout(1200); // late menus and widgets
        const status = res?.status() ?? 0;
        if (/just a moment|attention required|access denied/i.test(await page.title())) throw new ScanError("האתר חוסם בדיקות אוטומטיות, ולכן אי אפשר לסרוק אותו.");
        if (status >= 400) throw new ScanError(status === 403 || status === 429 ? "האתר חסם את הבדיקה (שגיאה " + status + ")." : `העמוד החזיר שגיאה ${status}.`);
        if (!/html/.test(res?.headers()["content-type"] ?? "html")) throw new ScanError("הכתובת מובילה לקובץ ולא לעמוד אינטרנט.");
        const raw = await inspect(page, requests);
        if (i === 0) shot = await shoot(page);
        await page.setViewportSize({ width: 320, height: 800 });
        await page.waitForTimeout(250);
        const wide = await page.evaluate(() => {
          const over = document.documentElement.scrollWidth - 320;
          if (over < 8 || ["hidden", "clip"].includes(getComputedStyle(document.documentElement).overflowX) || (document.body && ["hidden", "clip"].includes(getComputedStyle(document.body).overflowX))) return null;
          const el = [...document.body.querySelectorAll("*")].find((e) => { const b = e.getBoundingClientRect(); return b.width > 328 && !e.querySelector(":scope > *"); });
          return { over, html: el ? (el.cloneNode(false) as Element).outerHTML.slice(0, 300) : "" };
        }).catch(() => null);
        if (wide) raw.nodes.push({ rule: "tk-reflow", impact: "moderate", base: false, help: "", html: wide.html, target: "", why: `ברוחב 320 פיקסלים התוכן חורג ב־${wide.over} פיקסלים` });
        good.push({ index: pages.length, raw });
        const final = page.url();
        pages.push({ url: final, title: raw.title });
        if (i === 0 && maxPages > 1) todo = [start, ...pickPages(final, raw.links, maxPages)];
      } catch (e) {
        const msg = e instanceof ScanError ? e.message : /closed/i.test((e as Error).message) ? "הבדיקה נמשכה זמן רב מדי והופסקה." : /timeout/i.test((e as Error).message) ? "העמוד לא נטען בזמן." : "לא הצלחנו לפתוח את העמוד.";
        if (i === 0) throw new ScanError(msg, { cause: e });
        pages.push({ url: todo[i], title: "", error: msg });
        if (!browser.isConnected()) break;
      } finally { await page.close().catch(() => {}); }
    }
    // Judged over the whole site, so it is added once.
    if (good.length && !good.some((g) => g.raw.hasStatement)) good[0].raw.nodes.push({ rule: "tk-statement", impact: "serious", base: true, help: "", html: "", target: "", why: "לא נמצא קישור להצהרת נגישות בעמודים שנבדקו" });
    return { result: { pages, ...merge(good) }, shot };
  } finally {
    clearTimeout(timer);
    await browser?.close().catch(() => {});
    egress.close();
  }
}
