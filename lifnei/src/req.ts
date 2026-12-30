import type { NextFunction, Request, Response } from "express";
import { config } from "./config.ts";
export const str = (v: unknown, max = 200) => (typeof v === "string" ? v.trim().slice(0, max) : "");
export const isEmail = (s: string) => /^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"'.]{2,}$/.test(s) && s.length <= 200;
const clean = (v: unknown) => (typeof v === "string" && /^[A-Za-z0-9_-]{1,40}$/.test(v) ? v.toLowerCase() : "");
/** The link or post that brought the visitor. First one wins for 30 days. */
export const srcOf = (req: Request) => clean(/(?:^|;\s*)src=([\w-]+)/.exec(req.headers.cookie ?? "")?.[1]) || clean(req.query.ref);
export function trackSource(req: Request, res: Response, next: NextFunction) {
  const r = clean(req.query.ref ?? req.query.utm_source);
  if (r && !/(?:^|;\s*)src=/.test(req.headers.cookie ?? "")) res.cookie("src", r, { httpOnly: true, sameSite: "lax", secure: config.appUrl.startsWith("https"), maxAge: 30 * 864e5, path: "/" });
  next();
}
export const isBot = (req: Request) => /bot|crawl|spider|slurp|preview|facebookexternalhit|whatsapp|curl|wget|python|headless|monitor|uptime/i.test(req.headers["user-agent"] ?? "bot");
/** Postgres refuses the zero character, and nobody types it by accident. */
export const noNul = (b: Record<string, unknown>) => { for (const k of Object.keys(b)) { const v = b[k]; b[k] = typeof v === "string" ? v.replaceAll("\0", "") : Array.isArray(v) ? v.map((x) => (typeof x === "string" ? x.replaceAll("\0", "") : x)) : v; } return b; };
