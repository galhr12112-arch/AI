import { Router } from "express";
import { equal } from "../auth.ts";
import { makeBackup } from "../backup.ts";
import { config } from "../config.ts";
import { event, one } from "../db.ts";
import { tick } from "../operator.ts";

export const hooks = Router();
hooks.get("/health", async (_q, res) => { try { await one("SELECT 1"); res.json({ ok: true }); } catch { res.status(503).json({ ok: false }); } });

const cron = (req: any, res: any, next: any) => (config.cronSecret && equal(String(req.headers.authorization ?? ""), `Bearer ${config.cronSecret}`) ? next() : res.status(404).end());
hooks.post("/cron/tick", cron, async (_q, res) => { await tick(); res.json({ ok: true }); });
hooks.post("/cron/backup", cron, async (_q, res) => {
  if (config.backupKey.length < 16) return void res.status(503).json({ error: "BACKUP_KEY is missing or shorter than 16 characters" });
  const b = await makeBackup(config.backupKey);
  await event("backup", "", { bytes: b.length });
  res.type("application/octet-stream").send(b);
});
