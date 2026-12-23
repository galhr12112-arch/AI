import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, scrypt as _scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { config } from './config.ts';

const scrypt = promisify(_scrypt) as (p: string, s: Buffer, n: number) => Promise<Buffer>;

export const randomToken = (bytes = 32) => randomBytes(bytes).toString('base64url');
export const sha256 = (v: string | Buffer) => createHash('sha256').update(v).digest('hex');
export const hmac = (v: string, purpose: string) => createHmac('sha256', `${purpose}:${config.secret}`).update(v).digest('base64url');
export function safeEqual(a: string, b: string) {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
export async function hashPassword(pw: string) {
  const salt = randomBytes(16);
  return `${salt.toString('base64')}.${(await scrypt(pw.normalize('NFKC'), salt, 64)).toString('base64')}`;
}
export async function verifyPassword(pw: string, stored: string) {
  const [s, h] = stored.split('.');
  const got = await scrypt(pw.normalize('NFKC'), Buffer.from(s!, 'base64'), 64);
  return timingSafeEqual(got, Buffer.from(h!, 'base64'));
}
const key = () => createHash('sha256').update(`encryption:${config.secret}`).digest();
/** AES-256-GCM: iv(12) | tag(16) | ciphertext */
export function encrypt(data: Buffer): Buffer {
  const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', key(), iv);
  const body = Buffer.concat([c.update(data), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]);
}
export function decrypt(blob: Buffer): Buffer {
  const d = createDecipheriv('aes-256-gcm', key(), blob.subarray(0, 12));
  d.setAuthTag(blob.subarray(12, 28));
  return Buffer.concat([d.update(blob.subarray(28)), d.final()]);
}
export const encryptStr = (s: string) => encrypt(Buffer.from(s)).toString('base64');
export const decryptStr = (s: string) => decrypt(Buffer.from(s, 'base64')).toString();

// ---- dates: calendar dates are 'YYYY-MM-DD' strings in Israel time ----
const ilDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit' });
let fakeNow: Date | null = null;
/** Tests only. */
export const setNow = (d: Date | null) => { fakeNow = d; };
export const now = () => (fakeNow ? new Date(fakeNow) : new Date());
export const today = () => ilDate.format(now());
export const toIlDate = (d: Date) => ilDate.format(d);
export const isDate = (s: unknown): s is string => {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};
export function addDays(date: string, n: number) { const d = new Date(`${date}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
export function addMonths(date: string, n: number) {
  const [y, m, day] = date.split('-').map(Number) as [number, number, number];
  const last = new Date(Date.UTC(y, m - 1 + n + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + n, Math.min(day, last))).toISOString().slice(0, 10);
}
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000);
export const fmtDate = (d?: string | null) => (d ? d.slice(0, 10).split('-').reverse().join('/') : '—');
export const fmtDateTime = (d: Date | string) => new Intl.DateTimeFormat('he-IL', { timeZone: 'Asia/Jerusalem', dateStyle: 'short', timeStyle: 'short' }).format(new Date(d));
export const weekday = (date: string) => new Date(`${date}T12:00:00Z`).getUTCDay(); // 0 = Sunday
export const ilHour = () => Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', hour: '2-digit', hour12: false }).format(now())) % 24;

export const fmtInt = (n: number) => new Intl.NumberFormat('he-IL').format(n);
/** Money is stored in agorot. */
export const fmtMoney = (agorot: number) => `${new Intl.NumberFormat('he-IL', { minimumFractionDigits: agorot % 100 ? 2 : 0, maximumFractionDigits: 2 }).format(agorot / 100)} ₪`;

export const isEmail = (s: string) => s.length <= 254 && /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]{2,}$/.test(s);
/** Israeli ID / company number check digit. */
export function isIsraeliId(raw: string) {
  const s = raw.replace(/\D/g, '').padStart(9, '0');
  if (s.length !== 9 || s === '000000000') return false;
  let sum = 0;
  for (let i = 0; i < 9; i++) { let d = Number(s[i]) * ((i % 2) + 1); if (d > 9) d -= 9; sum += d; }
  return sum % 10 === 0;
}
export const clamp = (s: unknown, n: number) => String(s ?? '').trim().slice(0, n);

/** In-memory fixed-window rate limit. One web instance is the supported topology. */
const buckets = new Map<string, { n: number; reset: number }>();
export function rateLimit(k: string, max: number, windowMs: number) {
  const t = Date.now(), b = buckets.get(k);
  if (!b || b.reset < t) { if (buckets.size > 50_000) buckets.clear(); buckets.set(k, { n: 1, reset: t + windowMs }); return true; }
  return ++b.n <= max;
}
export const resetRateLimits = () => buckets.clear();
