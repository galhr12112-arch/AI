import type { AddressInfo } from "node:net";
Object.assign(process.env, { NODE_ENV: "test", DATA_DIR: "", DATABASE_URL: process.env.TEST_DATABASE_URL ?? "", ADMIN_EMAIL: "owner@example.com", ADMIN_PASSWORD: "owner-password-1", CRON_SECRET: "cron-test", BACKUP_KEY: "backup-key-for-tests", ANTHROPIC_API_KEY: "", GEMINI_API_KEY: "", BREVO_API_KEY: "", FREE_CHECKS_PER_DAY: "4", META_PAGE_TOKEN: "test-token", META_PAGE_ID: "111", META_INSTAGRAM_ID: "222", ...(process.env.META_BASE ? {} : { META_BASE: "http://127.0.0.1:9" }) });
export async function boot() {
  const db = await import("../src/db.ts"), auth = await import("../src/auth.ts"), { createApp } = await import("../src/server.ts");
  await db.openDb(); await auth.ensureAdmin();
  const server = createApp().listen(0, "127.0.0.1");
  await new Promise((ok) => server.once("listening", ok));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { db, url, close: async () => { server.closeAllConnections(); server.close(); await db.closeDb(); } };
}
export type Body = Record<string, string | string[] | Blob>;
/** A tiny browser: keeps cookies, follows nothing. Any Blob makes the form multipart. */
export function agent(url: string, ip = `10.0.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`) {
  const jar = new Map<string, string>();
  const go = async (path: string, body?: Body, headers: Record<string, string> = {}, multi = false) => {
    let data: BodyInit | undefined;
    if (body) { const f: any = multi ? new FormData() : new URLSearchParams(); for (const [k, v] of Object.entries(body)) for (const x of [v].flat()) x instanceof Blob ? f.append(k, x, "file") : f.append(k, x); data = f; }
    const r = await fetch(url + path, { method: body ? "POST" : "GET", redirect: "manual", body: data, headers: { "user-agent": "Mozilla/5.0 Chrome", cookie: [...jar].map(([k, v]) => `${k}=${v}`).join("; "), "x-forwarded-for": ip, ...(body ? { origin: url } : {}), ...headers } });
    for (const c of r.headers.getSetCookie()) { const [k, v] = c.split(";")[0].split("="); v && !/Expires=Thu, 01 Jan 1970/.test(c) ? jar.set(k, v) : jar.delete(k); }
    return { status: r.status, to: r.headers.get("location") ?? "", text: await r.text(), headers: r.headers };
  };
  return { get: (p: string, h?: Record<string, string>) => go(p, undefined, h), post: (p: string, b: Body = {}, h?: Record<string, string>) => go(p, b, h), up: (p: string, b: Body) => go(p, b, {}, true) };
}
export type Agent = ReturnType<typeof agent>;
export const signup = (a: Agent, email: string, next = "/app") => a.post("/signup", { name: "לקוח בדיקה", email, password: "long-password-1", terms: "1", next });
export const SELLER = { businessName: "בודק מערכות", ownerId: "000000000", contactEmail: "owner@example.com", contactPhone: "", bank: "בנק לבדיקה 00, סניף 000, חשבון 000000", bit: "050-0000000, בודק", taxNote: "" };
/** Fills the confirmation form from the page, the way a browser would. */
export function formOf(text: string): Record<string, string[]> {
  const un = (s: string) => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&"), out: Record<string, string[]> = {};
  for (const m of text.matchAll(/<input ([^>]*name="(\w+)"[^>]*)>/g)) { if (/type="radio"/.test(m[1]) && !/ checked/.test(m[1])) continue; (out[m[2]] ??= []).push(un(/value="([^"]*)"/.exec(m[1])?.[1] ?? "")); }
  for (const m of text.matchAll(/<textarea [^>]*name="(\w+)"[^>]*>([\s\S]*?)<\/textarea>/g)) out[m[1]] = [un(m[2])];
  return out;
}
export const fromPage = (u: string) => u.replace(/\?.*/, "");
/** Sends a quote as text and confirms what was read. Returns the address of the check. */
export async function check(a: Agent, text: string, extra: Record<string, string> = {}) {
  const r = await a.up("/check", { kind: "bath", text, ...extra });
  if (!/\/q\//.test(r.to)) throw new Error(`check went to ${decodeURIComponent(r.to)}`);
  const s = await a.post(r.to, formOf((await a.get(r.to)).text));
  return { base: fromPage(s.to), quote: r.to };
}
