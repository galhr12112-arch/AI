import { config } from "./config.ts";
import { getSettings, id, q } from "./db.ts";
export const mailOn = () => Boolean(config.brevoKey && config.mailFrom);
export async function queueMail(to: string, subject: string, body: string) {
  await q("INSERT INTO outbox (id, recipient, subject, body, status) VALUES ($1,$2,$3,$4,$5)", [id(), to, subject, body, mailOn() ? "queued" : "skipped"]);
}
export async function tellAdmin(subject: string, body: string) {
  const to = (await getSettings()).contactEmail || config.adminEmail;
  if (to) await queueMail(to, subject, body);
}
export async function flushMail() {
  if (!mailOn()) return;
  const s = await getSettings();
  const batch = await q("UPDATE outbox SET status = 'sending', attempts = attempts + 1 WHERE id IN (SELECT id FROM outbox WHERE status = 'queued' ORDER BY created_at LIMIT 10) RETURNING *");
  for (const m of batch) {
    try {
      const r = await fetch("https://api.brevo.com/v3/smtp/email", {
        method: "POST", signal: AbortSignal.timeout(20_000), headers: { "api-key": config.brevoKey, "content-type": "application/json" },
        body: JSON.stringify({ sender: { name: "לפני שחותמים", email: config.mailFrom }, to: [{ email: m.recipient }], subject: m.subject, textContent: `${m.body}\n\n${s.businessName || "לפני שחותמים"}\n${config.appUrl}` }),
      });
      if (!r.ok) throw new Error(`Brevo ${r.status}: ${(await r.text()).slice(0, 200)}`);
      await q("UPDATE outbox SET status = 'sent', error = NULL WHERE id = $1", [m.id]);
    } catch (e) { await q("UPDATE outbox SET status = CASE WHEN attempts >= 5 THEN 'failed' ELSE 'queued' END, error = $2 WHERE id = $1", [m.id, (e as Error).message]); }
  }
}
