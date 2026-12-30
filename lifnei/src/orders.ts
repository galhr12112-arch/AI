import { randomInt } from "node:crypto";
import { config } from "./config.ts";
import { ils, planName, priceFrom, productBySku, RANK, type Plan, type Product } from "./catalog.ts";
import { event, id, one, q, tx, type Row } from "./db.ts";
import { queueMail, tellAdmin } from "./mail.ts";

const LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no look-alikes: people copy this into a bank form
const newRef = () => "LS" + Array.from({ length: 6 }, () => LETTERS[randomInt(LETTERS.length)]).join("");
export class PaymentError extends Error {}

export async function createOrder(user: Row, c: Row, p: Product, src: string): Promise<Row> {
  const price = priceFrom(c.plan, p);
  if (price <= 0) throw new PaymentError("החבילה הזו כבר פתוחה");
  // One live order per check. Something already reported stays until it is decided.
  const live = await one("SELECT * FROM orders WHERE case_id = $1 AND status IN ('claimed','pending','rejected') ORDER BY status = 'claimed' DESC, created_at DESC LIMIT 1", [c.id]);
  if (live && (live.status === "claimed" || (live.sku === p.sku && live.agorot === price))) return live;
  if (live) await q("UPDATE orders SET status = 'cancelled' WHERE id = $1 AND status IN ('pending','rejected')", [live.id]);
  const o = (await one("INSERT INTO orders (id, ref, user_id, case_id, sku, from_plan, agorot, src) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *", [id(), newRef(), user.id, c.id, p.sku, c.plan, price, src]))!;
  await event("order", src, { sku: p.sku });
  return o;
}

export interface Claim { method: "bit" | "bank"; payer: string; agorot: number; reference: string; day: string }
/** What the customer says they paid. It never opens anything by itself. */
export async function claimPaid(orderId: string, userId: string, c: Claim, proof?: { mime: string; b64: string }): Promise<boolean> {
  const o = await tx(async (t) => {
    const r = (await t("UPDATE orders SET status = 'claimed', claim = $3, claimed_at = now(), reject_reason = NULL WHERE id = $1 AND user_id = $2 AND status IN ('pending','rejected','cancelled') RETURNING *", [orderId, userId, JSON.stringify(c)]))[0];
    if (r && proof) await t("INSERT INTO proofs (order_id, mime, b64) VALUES ($1,$2,$3) ON CONFLICT (order_id) DO UPDATE SET mime = excluded.mime, b64 = excluded.b64", [r.id, proof.mime, proof.b64]);
    return r;
  });
  if (!o) return false;
  await event("claim", o.src);
  await tellAdmin(`תשלום לבדיקה: ${ils(o.agorot)}, הזמנה ${o.ref}`, `${c.payer} דיווח/ה על ${ils(c.agorot)} ב${c.method === "bit" ? "ביט" : "העברה בנקאית"}, ${c.day}, אסמכתא ${c.reference}.\nבדקו שהכסף נכנס לחשבון ורק אז אשרו:\n${config.appUrl}/admin/orders`);
  return true;
}

export interface Payment { agorot: number; via: "bit" | "bank"; reference: string; by: string; evidence: string }
/**
 * The only place an order becomes paid and the only place a plan opens.
 * Needs the exact amount and a reference that was never used before.
 */
export async function markPaid(where: { id?: string; ref?: string }, p: Payment): Promise<void> {
  const ref = p.reference.replace(/\s/g, "").toUpperCase();
  if (!ref) throw new PaymentError("חסר מספר אסמכתא מהחשבון");
  const o = await tx(async (t) => {
    const o = (await t("SELECT o.*, u.email FROM orders o JOIN users u ON u.id = o.user_id WHERE o.id = $1 OR o.ref = $2 FOR UPDATE OF o", [where.id ?? null, where.ref ?? null]))[0];
    if (!o) throw new PaymentError("ההזמנה לא נמצאה");
    if (!["pending", "claimed", "rejected", "cancelled"].includes(o.status)) throw new PaymentError("ההזמנה הזו כבר טופלה");
    if (o.agorot !== p.agorot) throw new PaymentError(`הסכום לא תואם: נכנסו ${ils(p.agorot)}, וההזמנה היא ${ils(o.agorot)}`);
    if ((await t("SELECT 1 FROM orders WHERE paid_via = $1 AND bank_ref = $2", [p.via, ref]))[0]) throw new PaymentError("האסמכתא הזו כבר שימשה לאישור הזמנה אחרת");
    const c = (await t("SELECT * FROM cases WHERE id = $1 FOR UPDATE", [o.case_id]))[0];
    if (!c) throw new PaymentError("הבדיקה של ההזמנה נמחקה. החזירו את הכסף ללקוח");
    if (RANK[c.plan as Plan] >= RANK[o.sku as Plan] || c.plan !== o.from_plan) throw new PaymentError("החבילה של הבדיקה השתנתה מאז ההזמנה. בדקו מול הלקוח");
    await t("UPDATE orders SET status = 'paid', paid_at = now(), paid_via = $2, bank_ref = $3, confirmed_by = $4, evidence = $5 WHERE id = $1", [o.id, p.via, ref, p.by, p.evidence.slice(0, 500)]);
    await t("UPDATE cases SET plan = $2, edits = 0, questions = 0, updated_at = now() WHERE id = $1", [c.id, o.sku]);
    return { ...o, token: c.token } as Row;
  });
  await event("paid", o.src, { sku: o.sku, agorot: o.agorot });
  await queueMail(o.email, `אישור רכישה, הזמנה ${o.ref}`, `התשלום אושר והחבילה "${productBySku(o.sku)!.name}" פתוחה.\n\nסכום: ${ils(o.agorot)}\nאמצעי תשלום: ${p.via === "bit" ? "ביט" : "העברה בנקאית"}\n\nלבדיקה שלכם: ${config.appUrl}/c/${o.token}\n\nזה אישור רכישה, ולא קבלה או חשבונית.`);
}

export async function rejectClaim(orderId: string, reason: string): Promise<void> {
  if (!reason.trim()) throw new PaymentError("כתבו ללקוח למה התשלום לא אושר");
  const o = await one("UPDATE orders o SET status = 'rejected', reject_reason = $2, reminded = true FROM users u WHERE u.id = o.user_id AND o.id = $1 AND o.status = 'claimed' RETURNING o.*, u.email", [orderId, reason.slice(0, 500)]);
  if (!o) throw new PaymentError("אין דיווח פתוח להזמנה הזו");
  await event("payment-rejected", o.src);
  await queueMail(o.email, `התשלום על הזמנה ${o.ref} עוד לא אושר`, `${reason}\n\nאפשר לתקן ולדווח שוב:\n${config.appUrl}/orders/${o.id}\nאם שילמתם ויש טעות, כתבו לנו: ${config.appUrl}/support`);
}

/** Records a refund the owner already sent, and closes what the order had opened. */
export async function markRefunded(orderId: string, evidence: string): Promise<void> {
  if (!evidence.trim()) throw new PaymentError("כתבו איך ומתי הוחזר הכסף");
  const o = await tx(async (t) => {
    const o = (await t("SELECT * FROM orders WHERE id = $1 FOR UPDATE", [orderId]))[0];
    if (o?.status !== "paid") throw new PaymentError("אפשר לרשום החזר רק להזמנה ששולמה");
    if ((await t("SELECT 1 FROM orders WHERE case_id = $1 AND status = 'paid' AND from_plan = $2", [o.case_id, o.sku]))[0]) throw new PaymentError("יש שדרוג ששולם אחרי ההזמנה הזו. קודם רשמו החזר לשדרוג");
    await t("UPDATE orders SET status = 'refunded', evidence = evidence || $2 WHERE id = $1", [o.id, ` | החזר: ${evidence.slice(0, 300)}`]);
    await t("UPDATE cases SET plan = $2 WHERE id = $1", [o.case_id, o.from_plan]);
    return o;
  });
  await event("refund", o.src, { agorot: o.agorot, plan: planName(o.from_plan) });
}

export interface Match { row: string; order: Row; amount: number; reference: string; why: string; exact: boolean }
/**
 * Reads rows the owner copied from the bank or Bit and points at the orders they probably pay for.
 * It only suggests. A person still approves each one.
 */
export async function matchRows(text: string): Promise<{ matches: Match[]; unmatched: string[] }> {
  const open = await q("SELECT o.*, u.name, u.email FROM orders o JOIN users u ON u.id = o.user_id WHERE o.status IN ('claimed','pending','rejected') ORDER BY o.status = 'claimed' DESC, o.created_at");
  const used = new Set((await q("SELECT bank_ref FROM orders WHERE bank_ref IS NOT NULL")).map((r) => r.bank_ref)), taken = new Set<string>();
  const matches: Match[] = [], unmatched: string[] = [];
  for (const row of text.split(/\r?\n/).map((r) => r.trim()).filter((r) => /\d/.test(r)).slice(0, 300)) {
    const noDates = row.replace(/\d{1,4}[./-]\d{1,2}[./-]\d{2,4}/g, " ");
    const sums = [...noDates.matchAll(/(?<![\d.,-])\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?(?![\d,]|\.\d)/g)].map((m) => Math.round(Number(m[0].replace(/,/g, "")) * 100));
    const codes = (noDates.match(/(?<![\d.,])\d{5,}(?![\d.,])/g) ?? []), up = row.toUpperCase().replace(/\s/g, "");
    if (codes.some((c) => used.has(c))) continue; // already approved earlier
    const fits = open.filter((o) => !taken.has(o.id) && sums.includes(o.agorot)).map((o) => {
      const c = o.claim ?? {}, words = String(c.payer ?? "").split(/\s+/).filter((w: string) => w.length > 1);
      return { o, code: up.includes(o.ref), score: (up.includes(o.ref) ? 8 : 0) + (c.reference && up.includes(String(c.reference).toUpperCase().replace(/\s/g, "")) ? 6 : 0) + (words.length && words.every((w: string) => row.includes(w)) ? 3 : 0) };
    }).filter((x) => x.score > 0).sort((a, b) => b.score - a.score);
    const best = fits[0];
    if (!best || fits[1]?.score === best.score) { if (sums.some((s) => open.some((o) => o.agorot === s))) unmatched.push(row.slice(0, 200)); continue; }
    taken.add(best.o.id);
    matches.push({ row: row.slice(0, 200), order: best.o, amount: best.o.agorot, reference: String(best.o.claim?.reference && up.includes(String(best.o.claim.reference).toUpperCase()) ? best.o.claim.reference : codes[0] ?? ""), exact: best.score >= 6, why: best.code ? "קוד ההזמנה והסכום מופיעים בשורה" : best.score >= 6 ? "האסמכתא והסכום תואמים לדיווח" : "השם והסכום תואמים לדיווח" });
  }
  return { matches, unmatched };
}
