import type { AddressInfo } from "node:net";
Object.assign(process.env, { NODE_ENV: "test", DATA_DIR: "", DATABASE_URL: process.env.TEST_DATABASE_URL ?? "", ALLOW_PRIVATE_SCAN: "1", SCAN_UPSTREAM_PROXY: "", ADMIN_EMAIL: "owner@example.com", ADMIN_PASSWORD: "owner-password-1", PAYMENT_WEBHOOK_SECRET: "whsec-test", CRON_SECRET: "cron-test", BACKUP_KEY: "backup-key-for-tests", ANTHROPIC_API_KEY: "", GEMINI_API_KEY: "", BREVO_API_KEY: "", FREE_SCANS_PER_DAY: "3" });
export async function boot() {
  const db = await import("../src/db.ts"), auth = await import("../src/auth.ts"), { createApp } = await import("../src/server.ts");
  await db.openDb(); await auth.ensureAdmin();
  const server = createApp().listen(0, "127.0.0.1");
  await new Promise((ok) => server.once("listening", ok));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { db, url, close: async () => { server.closeAllConnections(); server.close(); await db.closeDb(); } };
}
/** A tiny browser: keeps cookies, follows nothing. */
export function agent(url: string, ip = `10.0.0.${Math.floor(Math.random() * 250)}`) {
  let cookie = "";
  const go = async (path: string, body?: Record<string, string | string[]>, headers: Record<string, string> = {}) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(body ?? {})) for (const x of [v].flat()) p.append(k, x);
    const r = await fetch(url + path, { method: body ? "POST" : "GET", redirect: "manual", body: body ? p : undefined, headers: { cookie, "x-forwarded-for": ip, ...(body ? { origin: url } : {}), ...headers } });
    const c = r.headers.get("set-cookie"); if (c) cookie = c.split(";")[0];
    return { status: r.status, to: r.headers.get("location") ?? "", text: await r.text(), headers: r.headers };
  };
  return { get: (p: string, h?: Record<string, string>) => go(p, undefined, h), post: (p: string, b: Record<string, string | string[]> = {}, h?: Record<string, string>) => go(p, b, h) };
}
export const signup = async (a: ReturnType<typeof agent>, email: string) => a.post("/signup", { name: "סטודיו בדיקה", email, password: "long-password-1", terms: "1" });
export const SELLER = { businessName: "בודק מערכות", ownerId: "000000000", contactEmail: "owner@example.com", contactPhone: "", bank: "בנק לבדיקה 00, סניף 000, חשבון 000000", bit: "", paymentLink: "", taxNote: "" };
