import express, { Router } from "express";
import { equal, hmac } from "../auth.ts";
import { makeBackup } from "../backup.ts";
import { config } from "../config.ts";
import { logError, one, event } from "../db.ts";
import { tellAdmin } from "../mail.ts";
import { tick } from "../operator.ts";
import { markPaid, PaymentError } from "../orders.ts";
import { runQueue } from "../worker.ts";

export const hooks = Router();
hooks.get("/health", async (_q, res) => { try { await one("SELECT 1"); res.json({ ok: true }); } catch { res.status(503).json({ ok: false }); } });

/**
 * Payment confirmation from a processor, directly or through an automation tool.
 * Headers: x-timestamp (unix seconds), x-signature = hex HMAC-SHA256(secret, timestamp + "." + body).
 * Body: {"transaction_id","order_ref","amount","currency":"ILS","status":"paid"}
 */
hooks.post("/webhooks/payment", express.raw({ type: () => true, limit: "20kb" }), async (req, res) => {
  if (!config.paymentWebhookSecret) return void res.status(404).end();
  const ts = String(req.headers["x-timestamp"] ?? ""), sig = String(req.headers["x-signature"] ?? "");
  const body = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
  if (!/^\d+$/.test(ts) || Math.abs(Date.now() / 1000 - Number(ts)) > 300 || !equal(sig, hmac(config.paymentWebhookSecret, Buffer.concat([Buffer.from(ts + "."), body])))) return void res.status(401).json({ error: "bad signature" });
  let d: any;
  try { d = JSON.parse(body.toString()); } catch { return void res.status(400).json({ error: "bad json" }); }
  if (d?.status !== "paid") return void res.json({ ignored: true });
  const amount = Math.round(Number(d.amount) * 100);
  if (typeof d.transaction_id !== "string" || !d.transaction_id || typeof d.order_ref !== "string" || d.currency !== "ILS" || !Number.isFinite(amount)) return void res.status(400).json({ error: "missing fields" });
  try {
    const fresh = await markPaid({ ref: d.order_ref.trim().toUpperCase() }, { agorot: amount, via: "webhook", externalId: d.transaction_id, by: "webhook", evidence: `עסקה ${d.transaction_id}` });
    res.json({ ok: true, repeated: !fresh });
  } catch (e) {
    if (!(e instanceof PaymentError)) throw e;
    await logError("payment-webhook", new Error(`${e.message} (order ${d.order_ref.slice(0, 20)}, transaction ${d.transaction_id.slice(0, 60)})`));
    await tellAdmin("תשלום שלא הותאם להזמנה", `${e.message}\nהזמנה: ${d.order_ref}\nעסקה: ${d.transaction_id}\nסכום: ${d.amount}`);
    res.status(422).json({ error: "not matched" });
  }
});

const cron = (req: any, res: any, next: any) => (config.cronSecret && equal(String(req.headers.authorization ?? ""), `Bearer ${config.cronSecret}`) ? next() : res.status(404).end());
hooks.post("/cron/tick", cron, async (_q, res) => { void runQueue().catch((e) => logError("queue", e)); await tick(); res.json({ ok: true }); });
hooks.post("/cron/backup", cron, async (_q, res) => {
  if (config.backupKey.length < 16) return void res.status(503).json({ error: "BACKUP_KEY is missing or shorter than 16 characters" });
  const b = await makeBackup(config.backupKey);
  await event("backup", { bytes: b.length });
  res.type("application/octet-stream").send(b);
});
