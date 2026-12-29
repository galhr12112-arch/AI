import { randomInt } from "node:crypto";
import { config } from "./config.ts";
import { ils, MAX_PAGES, PROJECT_DAYS, RESCANS, type Product } from "./catalog.ts";
import { event, id, one, q, token, tx, type Q, type Row } from "./db.ts";
import { queueMail } from "./mail.ts";

const LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no look-alikes: people copy this into a bank form
const newRef = () => "TK" + Array.from({ length: 6 }, () => LETTERS[randomInt(LETTERS.length)]).join("");

export async function createOrder(userId: string, p: Product): Promise<Row> {
  const open = await one("SELECT * FROM orders WHERE user_id = $1 AND sku = $2 AND agorot = $3 AND status = 'pending' AND created_at > now() - interval '7 days'", [userId, p.sku, p.agorot]);
  if (open) return open;
  const o = (await one("INSERT INTO orders (id, ref, user_id, sku, credits, agorot) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *", [id(), newRef(), userId, p.sku, p.credits, p.agorot]))!;
  await event("order", { sku: p.sku });
  return o;
}

export class PaymentError extends Error {}
export interface Payment { agorot: number; via: string; externalId?: string; by: string; evidence: string }
/**
 * The only place an order becomes paid. Needs the exact amount and evidence, and is safe to repeat.
 * Returns false when the order had already been paid by this same payment.
 */
export async function markPaid(where: { id?: string; ref?: string }, p: Payment): Promise<boolean> {
  if (!p.evidence.trim()) throw new PaymentError("חסר אישור לקבלת התשלום");
  const done = await tx(async (t) => {
    const o = (await t("SELECT o.*, u.email FROM orders o JOIN users u ON u.id = o.user_id WHERE o.id = $1 OR o.ref = $2 FOR UPDATE OF o", [where.id ?? null, where.ref ?? null]))[0];
    if (!o) throw new PaymentError("ההזמנה לא נמצאה");
    if (o.status === "paid" && p.externalId && o.external_id === p.externalId) return null;
    if (!["pending", "claimed", "cancelled"].includes(o.status)) throw new PaymentError(`אי אפשר לאשר הזמנה במצב ${o.status}`);
    if (o.agorot !== p.agorot) throw new PaymentError(`הסכום לא תואם: התקבלו ${ils(p.agorot)}, ההזמנה היא ${ils(o.agorot)}`);
    if (p.externalId && (await t("SELECT 1 FROM orders WHERE external_id = $1", [p.externalId]))[0]) throw new PaymentError("התשלום הזה כבר שויך להזמנה אחרת");
    await t("UPDATE orders SET status = 'paid', paid_at = now(), paid_via = $2, external_id = $3, confirmed_by = $4, evidence = $5 WHERE id = $1", [o.id, p.via, p.externalId ?? null, p.by, p.evidence.slice(0, 500)]);
    await t("INSERT INTO credit_ledger (id, user_id, delta, reason, order_id) VALUES ($1,$2,$3,'purchase',$4)", [id(), o.user_id, o.credits, o.id]);
    await t("UPDATE leads SET status = 'customer' WHERE user_id = $1", [o.user_id]);
    return o;
  });
  if (!done) return false;
  await event("paid", { sku: done.sku, agorot: done.agorot });
  await queueMail(done.email, `התשלום על הזמנה ${done.ref} אושר`, `התשלום בסך ${ils(done.agorot)} התקבל ואושר.\nנוספו לחשבון ${done.credits} פרויקטים.\n\nפתיחת פרויקט: ${config.appUrl}/app`);
  return true;
}

const balanceOf = async (t: Q, userId: string) => (await t<{ n: number }>("SELECT coalesce(sum(delta), 0)::int AS n FROM credit_ledger WHERE user_id = $1", [userId]))[0].n;
export const credits = (userId: string) => balanceOf(q, userId);

/**
 * Records a refund that the owner already sent. Takes back whatever part of the pack is still unused;
 * the amount is the matching share of the price. Returns that amount.
 */
export async function markRefunded(orderId: string, evidence: string): Promise<number> {
  if (!evidence.trim()) throw new PaymentError("כתבו איך ומתי הוחזר הכסף");
  const amount = await tx(async (t) => {
    const o = (await t("SELECT * FROM orders WHERE id = $1 FOR UPDATE", [orderId]))[0];
    if (o?.status !== "paid" || o.refunded_agorot) throw new PaymentError("אפשר להחזיר רק הזמנה ששולמה ועוד לא הוחזרה");
    await t("SELECT id FROM users WHERE id = $1 FOR UPDATE", [o.user_id]);
    const unused = Math.min(await balanceOf(t, o.user_id), o.credits);
    if (unused < 1) throw new PaymentError("כל הפרויקטים בהזמנה הזו כבר נפתחו");
    const back = Math.round((o.agorot * unused) / o.credits);
    await t("INSERT INTO credit_ledger (id, user_id, delta, reason, order_id) VALUES ($1,$2,$3,'refund',$4)", [id(), o.user_id, -unused, o.id]);
    await t("UPDATE orders SET status = $2, refunded_agorot = $3, evidence = evidence || $4 WHERE id = $1", [o.id, unused === o.credits ? "refunded" : "paid", back, ` | החזר: ${evidence.slice(0, 300)}`]);
    return back;
  });
  await event("refund", { orderId, amount });
  return amount;
}

export const queueScan = async (t: Q, s: { url: string; pages: number; userId?: string | null; projectId?: string | null }) =>
  (await t("INSERT INTO scans (id, token, url, max_pages, user_id, project_id) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *", [id(), token(), s.url, s.pages, s.userId ?? null, s.projectId ?? null]))[0];

/** Spends one credit and starts the project. Null when there are no credits. */
export async function openProject(userId: string, name: string, url: string): Promise<string | null> {
  const pid = await tx(async (t) => {
    await t("SELECT id FROM users WHERE id = $1 FOR UPDATE", [userId]); // one spend at a time per customer
    if ((await balanceOf(t, userId)) < 1) return null;
    const p = id();
    await t("INSERT INTO projects (id, user_id, name, url, share_token, rescans_left, expires_at) VALUES ($1,$2,$3,$4,$5,$6, now() + make_interval(days => $7))", [p, userId, name, url, token(), RESCANS, PROJECT_DAYS]);
    await t("INSERT INTO credit_ledger (id, user_id, delta, reason, project_id) VALUES ($1,$2,-1,'project',$3)", [id(), userId, p]);
    await queueScan(t, { url, pages: MAX_PAGES, userId, projectId: p });
    return p;
  });
  if (pid) await event("project");
  return pid;
}
/** Gives the credit back when the site could never be scanned. */
export const returnProject = (userId: string, projectId: string) => tx(async (t) => {
  const p = (await t("SELECT id FROM projects WHERE id = $1 AND user_id = $2 FOR UPDATE", [projectId, userId]))[0];
  if (!p || (await t("SELECT 1 FROM scans WHERE project_id = $1 AND status <> 'failed'", [projectId]))[0]) return false;
  await t("DELETE FROM projects WHERE id = $1", [projectId]);
  await t("INSERT INTO credit_ledger (id, user_id, delta, reason, project_id) VALUES ($1,$2,1,'scan-failed',$3)", [id(), userId, projectId]);
  return true;
});
export const startRescan = (userId: string, projectId: string) => tx(async (t) => {
  const p = (await t("SELECT * FROM projects WHERE id = $1 AND user_id = $2 AND expires_at > now() FOR UPDATE", [projectId, userId]))[0];
  if (!p || (await t("SELECT 1 FROM scans WHERE project_id = $1 AND status IN ('queued','running')", [projectId]))[0]) return false;
  const first = !(await t("SELECT 1 FROM scans WHERE project_id = $1 AND status = 'done'", [projectId]))[0]; // retries until the first success are free
  if (!first && p.rescans_left < 1) return false;
  if (!first) await t("UPDATE projects SET rescans_left = rescans_left - 1 WHERE id = $1", [projectId]);
  await queueScan(t, { url: p.url, pages: MAX_PAGES, userId, projectId });
  return true;
});
