import { createHash, randomBytes, scrypt as _scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import type { Db, Row } from "./db.ts";
import { newId } from "./db.ts";
import { UserError } from "./images.ts";

const scrypt = promisify(_scrypt) as (p: string, s: Buffer, n: number) => Promise<Buffer>;
const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");
const DAYS = 90;

export async function hashPassword(p: string) { const s = randomBytes(16); return `${s.toString("hex")}:${(await scrypt(p, s, 32)).toString("hex")}`; }
async function verify(p: string, stored: string | null) {
  const [s, h] = (stored ?? `${"00".repeat(16)}:${"00".repeat(32)}`).split(":");
  return timingSafeEqual(await scrypt(p, Buffer.from(s!, "hex"), 32), Buffer.from(h!, "hex")) && !!stored;
}

export class Auth {
  constructor(private db: Db) {}
  private async session(userId: string) {
    const token = randomBytes(32).toString("base64url");
    await this.db.q(`insert into sessions(token_hash,user_id,expires_at) values($1,$2, now() + interval '${DAYS} days')`, [hashToken(token), userId]);
    return token;
  }
  async guest() { const id = newId(); await this.db.q("insert into users(id) values($1)", [id]); return { token: await this.session(id), userId: id }; }
  async user(token: string | undefined): Promise<Row | null> {
    if (!token) return null;
    return (await this.db.q("select u.* from sessions s join users u on u.id=s.user_id where s.token_hash=$1 and s.expires_at > now()", [hashToken(token)]))[0] ?? null;
  }
  /** Turns the current guest into an account, keeping their rooms, or creates a fresh account. */
  async signup(current: Row | null, email: string, password: string) {
    const hash = await hashPassword(password);
    if ((await this.db.q("select 1 from users where email=$1", [email]))[0]) throw new UserError(409, "There's already an account with this email. Sign in instead.", "email_taken");
    try {
      if (current && !current.email) {
        await this.db.q("update users set email=$2,password_hash=$3 where id=$1", [current.id, email, hash]);
        await this.db.q("delete from sessions where user_id=$1", [current.id]);
        return this.session(current.id);
      }
      const id = newId();
      await this.db.q("insert into users(id,email,password_hash) values($1,$2,$3)", [id, email, hash]);
      return this.session(id);
    } catch (e) {
      if ((e as { code?: string }).code === "23505") throw new UserError(409, "There's already an account with this email. Sign in instead.", "email_taken");
      throw e;
    }
  }
  async login(current: Row | null, email: string, password: string) {
    const u = (await this.db.q("select * from users where email=$1", [email]))[0];
    if (!(await verify(password, u?.password_hash ?? null)) || !u) throw new UserError(401, "That email and password don't match. Try again.", "bad_login");
    // Rooms made as a guest on this device move into the account.
    if (current && !current.email && current.id !== u.id)
      await this.db.tx(async (t) => {
        for (const table of ["images", "projects", "versions"]) await t.q(`update ${table} set user_id=$2 where user_id=$1`, [current.id, u.id]);
        await t.q("update users set consent_at=coalesce(consent_at,$2) where id=$1", [u.id, current.consent_at]);
        await t.q("delete from users where id=$1", [current.id]);
      });
    return this.session(u.id);
  }
  async logout(token: string) { await this.db.q("delete from sessions where token_hash=$1 or expires_at < now()", [hashToken(token)]); }
}

/** Fixed-window limiter kept in memory: enough for a single free instance. */
export class Limiter {
  private hits = new Map<string, { n: number; until: number }>();
  check(key: string, max: number, ms: number, message = "Too many tries. Wait a few minutes and try again.") {
    const now = Date.now();
    if (this.hits.size > 20_000) for (const [k, v] of this.hits) if (v.until < now) this.hits.delete(k);
    const h = this.hits.get(key);
    if (!h || h.until < now) { this.hits.set(key, { n: 1, until: now + ms }); return; }
    if (++h.n > max) throw new UserError(429, message, "rate_limited");
  }
}
