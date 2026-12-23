import type { Context, MiddlewareHandler } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { config } from '../config.ts';
import { one, run } from '../db.ts';
import { randomToken, sha256, today } from '../util.ts';

export interface User { id: string; org_id: string; email: string; name: string; role: 'owner' | 'member'; verified_at: Date | null; org: Record<string, any> }
export type Env = { Variables: { user: User | null; nonce: string } };
export type C = Context<Env>;

const COOKIE = config.production ? '__Host-bt' : 'bt';
const opts = { httpOnly: true, sameSite: 'Lax', path: '/', secure: config.production } as const;
export async function login(c: C, userId: string) {
  const t = randomToken();
  await run(`insert into sessions(id_hash,user_id,expires_at) values($1,$2,now()+interval '30 days')`, [sha256(t), userId]);
  await run('update users set last_login=now() where id=$1', [userId]);
  setCookie(c, COOKIE, t, { ...opts, maxAge: 30 * 86400 });
}
export async function logout(c: C) { const t = getCookie(c, COOKIE); if (t) await run('delete from sessions where id_hash=$1', [sha256(t)]); deleteCookie(c, COOKIE, { path: '/', secure: config.production }); }

export const session: MiddlewareHandler<Env> = async (c, next) => {
  const t = getCookie(c, COOKIE); let user: User | null = null;
  if (t) {
    const r = await one(`select u.id,u.org_id,u.email,u.name,u.role,u.verified_at,to_jsonb(o)-'card_token' org from sessions s join users u on u.id=s.user_id join orgs o on o.id=u.org_id where s.id_hash=$1 and s.expires_at>now()`, [sha256(t)]);
    user = (r as User | undefined) ?? null;
  }
  c.set('user', user); await next();
};
export const isAdmin = (u: User | null) => Boolean(u && u.verified_at && config.adminEmail && u.email === config.adminEmail);

/** State-changing requests must come from our own pages. */
export const sameOrigin: MiddlewareHandler = async (c, next) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(c.req.method) || c.req.path.startsWith('/hooks/')) return next();
  const origin = c.req.header('origin'), site = c.req.header('sec-fetch-site');
  if (origin ? origin !== new URL(config.appUrl).origin : site !== 'same-origin') return c.text('Cross-site request refused', 403);
  return next();
};
export const headers: MiddlewareHandler = async (c, next) => {
  await next();
  const h = c.res.headers;
  if (!h.has('content-security-policy')) h.set('content-security-policy', "default-src 'self'; script-src 'self'; style-src 'self'; style-src-attr 'unsafe-inline'; img-src 'self' data:; font-src 'self'; object-src 'none'; frame-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
  h.set('x-content-type-options', 'nosniff'); h.set('referrer-policy', 'strict-origin-when-cross-origin'); h.set('permissions-policy', 'camera=(), microphone=(), geolocation=()');
  if (!h.has('x-frame-options')) h.set('x-frame-options', 'DENY');
  if (config.production) h.set('strict-transport-security', 'max-age=31536000; includeSubDomains');
  if (!h.has('cache-control')) h.set('cache-control', 'private, no-store');
};
/** The first X-Forwarded-For entry can be forged by the client, so only the value added by the nearest proxy is used. */
export const ip = (c: Context) => (config.trustProxy && (c.req.header('cf-connecting-ip') || c.req.header('x-forwarded-for')?.split(',').at(-1)?.trim())) || (c.env as any)?.incoming?.socket?.remoteAddress || 'local';

/** Cookieless analytics: a visitor id that cannot be linked across days. */
export const visitorOf = (c: Context) => sha256(`${ip(c)}|${c.req.header('user-agent')}|${today()}|${config.secret}`).slice(0, 16);
export async function track(c: C, name: string, props?: Record<string, unknown>) {
  const ua = c.req.header('user-agent') ?? '';
  if (/bot|crawl|spider|preview|monitor|curl|HeadlessChrome/i.test(ua) && config.production) return;
  let ref: string | null = null; try { const u = new URL(c.req.header('referer') ?? ''); if (u.origin !== new URL(config.appUrl).origin) ref = u.hostname; } catch { /* no referrer */ }
  await run('insert into events(name,path,org_id,visitor,ref,props) values($1,$2,$3,$4,$5,$6)', [name, c.req.path.slice(0, 200), c.get('user')?.org_id ?? null, visitorOf(c), ref, props ? JSON.stringify(props) : null]).catch(() => {});
}
export async function form(c: Context) { return (await c.req.parseBody({ all: true })) as Record<string, string | File | (string | File)[]>; }
export const val = (f: Record<string, unknown>, k: string, max = 200) => { const v = Array.isArray(f[k]) ? (f[k] as unknown[])[0] : f[k]; return typeof v === 'string' ? v.trim().slice(0, max) : ''; };
export const list = (f: Record<string, unknown>, k: string) => (Array.isArray(f[k]) ? (f[k] as unknown[]) : f[k] === undefined ? [] : [f[k]]).filter((x): x is string => typeof x === 'string');
