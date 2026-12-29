import { createHash, createHmac, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import type { NextFunction, Request, Response } from "express";
import { config } from "./config.ts";
import { id, one, q, token } from "./db.ts";

export interface Brand { studio?: string; phone?: string; email?: string; color?: string; logo?: string; rate?: number; vat?: number; terms?: string }
export interface User { id: string; email: string; name: string; is_admin: boolean; marketing_ok: boolean; brand: Brand; created_at: Date }
declare global { namespace Express { interface Request { user?: User } } }

const kdf = promisify(scrypt) as (p: string, s: Buffer, n: number) => Promise<Buffer>;
export const sha = (s: string) => createHash("sha256").update(s).digest("hex");
export async function hashPassword(p: string) {
  const salt = randomBytes(16);
  return `${salt.toString("hex")}:${(await kdf(p, salt, 32)).toString("hex")}`;
}
export async function checkPassword(p: string, stored: string) {
  const [salt, hash] = stored.split(":");
  return timingSafeEqual(await kdf(p, Buffer.from(salt, "hex"), 32), Buffer.from(hash, "hex"));
}
const DUMMY = `${"00".repeat(16)}:${"00".repeat(32)}`;
export async function login(email: string, password: string): Promise<User | null> {
  const u = await one("SELECT * FROM users WHERE email = $1", [email.trim().toLowerCase()]);
  const ok = await checkPassword(password, u?.pass_hash ?? DUMMY); // same work whether or not the account exists
  return u && ok ? (u as User) : null;
}
export async function createUser(email: string, name: string, password: string, marketing: boolean, admin = false): Promise<User | null> {
  return ((await one("INSERT INTO users (id, email, name, pass_hash, marketing_ok, is_admin) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (email) DO NOTHING RETURNING *",
    [id(), email.trim().toLowerCase(), name, await hashPassword(password), marketing, admin])) as User) ?? null;
}
const COOKIE = "tk";
const DAYS = 30;
export async function startSession(res: Response, userId: string) {
  const t = token();
  await q("INSERT INTO sessions VALUES ($1, $2, now() + make_interval(days => $3))", [sha(t), userId, DAYS]);
  res.cookie(COOKIE, t, { httpOnly: true, sameSite: "lax", secure: config.appUrl.startsWith("https"), maxAge: DAYS * 864e5, path: "/" });
}
const cookieOf = (req: Request) => /(?:^|;\s*)tk=([\w-]+)/.exec(req.headers.cookie ?? "")?.[1];
export async function endSession(req: Request, res: Response) {
  const t = cookieOf(req);
  if (t) await q("DELETE FROM sessions WHERE token_hash = $1", [sha(t)]);
  res.clearCookie(COOKIE, { path: "/" });
}
export async function loadUser(req: Request, _res: Response, next: NextFunction) {
  const t = cookieOf(req);
  if (t) req.user = (await one("SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = $1 AND s.expires_at > now()", [sha(t)])) as User | undefined;
  next();
}
export const needUser = (req: Request, res: Response, next: NextFunction) =>
  req.user ? next() : res.redirect(`/login?next=${encodeURIComponent(req.method === "GET" ? req.originalUrl : "/app")}`);
/** Admin pages look like they do not exist to everyone else. */
export const needAdmin = (req: Request, res: Response, next: NextFunction) =>
  req.user?.is_admin ? next() : req.user ? next("router") : res.redirect("/login?next=/admin");

/** Blocks form posts that come from other sites (works together with SameSite=Lax). */
export function sameOrigin(req: Request, res: Response, next: NextFunction) {
  if (req.method === "GET" || req.method === "HEAD") return next();
  const site = req.headers["sec-fetch-site"];
  const origin = req.headers.origin;
  const good = origin ? origin === config.appUrl || origin === `${req.protocol}://${req.headers.host}` : site === "same-origin" || site === "none";
  if (good) return next();
  res.status(403).send("הבקשה נחסמה: היא הגיעה מאתר אחר.");
}
export const safeNext = (n: unknown) => (typeof n === "string" && /^\/(?![/\\])[^\\\r\n]*$/.test(n) ? n : "/app");
export const equal = (a: string, b: string) => { const x = createHash("sha256").update(a).digest(), y = createHash("sha256").update(b).digest(); return timingSafeEqual(x, y); };
export const hmac = (secret: string, data: string | Buffer) => createHmac("sha256", secret).update(data).digest("hex");
/** Address of the visitor, hashed with a value that changes daily: only used for rate limits. */
// Render sits behind Cloudflare, which overwrites cf-connecting-ip with the visitor's address. Elsewhere anyone could send that header, so it is ignored.
const visitorIp = (req: Request) => (process.env.RENDER && String(req.headers["cf-connecting-ip"] ?? "")) || req.ip;
export const ipKey = (req: Request) => sha(`${new Date().toDateString()}|${config.cronSecret}|${visitorIp(req)}`).slice(0, 24);

export async function ensureAdmin() {
  if (!config.adminEmail || !config.adminPassword) return;
  const u = await one("SELECT id, is_admin FROM users WHERE email = $1", [config.adminEmail]);
  if (!u) await createUser(config.adminEmail, "מנהל", config.adminPassword, false, true);
  else if (!u.is_admin) console.error("ADMIN_EMAIL already belongs to a customer account; it was not made admin. Use another address.");
}
