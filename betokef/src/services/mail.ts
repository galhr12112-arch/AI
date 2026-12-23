import nodemailer, { type Transporter } from 'nodemailer';
import { html } from 'hono/html';
import { config, integrations } from '../config.ts';
import { many, one, pool, run, type Q } from '../db.ts';
import { enqueue } from './queue.ts';

let transport: Transporter | null = null;
export const setTransport = (t: Transporter | null) => { transport = t; };
const mailer = () => (transport ??= nodemailer.createTransport(config.mail.smtpUrl));
interface Outgoing { fromName: string; address: string; to: string; replyTo?: string; subject: string; html: string; text: string; headers: Record<string, string> }
async function send(m: Outgoing) {
  if (transport || !config.mail.brevoKey) { await mailer().sendMail({ from: { name: m.fromName, address: m.address }, to: m.to, replyTo: m.replyTo, subject: m.subject, html: m.html, text: m.text, headers: m.headers }); return; }
  const r = await fetch(`${config.mail.brevoUrl}/v3/smtp/email`, { method: 'POST', headers: { 'api-key': config.mail.brevoKey, 'content-type': 'application/json', accept: 'application/json' }, signal: AbortSignal.timeout(20_000),
    body: JSON.stringify({ sender: { name: m.fromName, email: m.address }, to: [{ email: m.to }], ...(m.replyTo ? { replyTo: { email: m.replyTo } } : {}), subject: m.subject, htmlContent: m.html, textContent: m.text, headers: m.headers }) });
  if (!r.ok) throw new Error(`Brevo HTTP ${r.status}: ${(await r.text()).slice(0, 300)}`);
}
export const mailReady = () => Boolean(transport) || integrations.mail;

export interface Mail { to: string; subject: string; heading: string; lines: string[]; list?: { title: string; items: string[] }; cta?: { label: string; url: string }; after?: string[]; kind: string; orgId?: string | null; supplierId?: string | null; replyTo?: string; fromName?: string; dedupe?: string; footer?: string }

export function render(m: Mail) {
  const p = 'margin:0 0 14px;font-size:16px;line-height:1.6;color:#161b2e';
  const body = html`<!doctype html><html lang="he" dir="rtl"><body style="margin:0;background:#edf3ee;font-family:'IBM Plex Sans Hebrew',Arial,sans-serif" dir="rtl">
<div style="max-width:560px;margin:0 auto;padding:28px 16px"><div style="font-weight:700;font-size:20px;color:#2b3fd1;margin-bottom:16px">${m.fromName ?? 'בתוקף'}</div>
<div style="background:#fff;border:1px solid #cfdcd2;border-radius:6px;padding:28px 24px"><h1 style="margin:0 0 16px;font-size:22px;line-height:1.35;color:#161b2e">${m.heading}</h1>
${m.lines.map((l) => html`<p style="${p}">${l}</p>`)}
${m.list ? html`<p style="${p};font-weight:700">${m.list.title}</p><ul style="margin:0 0 16px;padding:0 20px 0 0">${m.list.items.map((i) => html`<li style="margin:0 0 8px;font-size:16px;line-height:1.5;color:#161b2e">${i}</li>`)}</ul>` : ''}
${m.cta ? html`<p style="margin:22px 0"><a href="${m.cta.url}" style="display:inline-block;background:#2b3fd1;color:#fff;text-decoration:none;font-weight:700;padding:12px 22px;border-radius:5px;font-size:16px">${m.cta.label}</a></p>` : ''}
${(m.after ?? []).map((l) => html`<p style="${p}">${l}</p>`)}</div>
<p style="font-size:13px;line-height:1.5;color:#55607a;margin:16px 4px">${m.footer ?? 'הודעת שירות מבתוקף.'}</p></div></body></html>`;
  const text = [m.heading, '', ...m.lines, ...(m.list ? ['', m.list.title, ...m.list.items.map((i) => `- ${i}`)] : []), ...(m.cta ? ['', `${m.cta.label}: ${m.cta.url}`] : []), ...(m.after?.length ? ['', ...m.after] : []), '', m.footer ?? 'הודעת שירות מבתוקף.'].join('\n');
  return { html: String(body), text };
}

/** Writes to the outbox. Returns false when an e-mail with the same dedupe key already exists. */
export async function queueMail(m: Mail, q: Q = pool): Promise<boolean> {
  const r = render(m);
  const clean = (s: string) => s.replace(/[\r\n]+/g, ' ').slice(0, 200);
  const row = await one<{ id: number }>(`insert into emails(org_id,supplier_id,to_addr,subject,html,text,kind,reply_to,from_name,dedupe) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) on conflict(dedupe) do nothing returning id`,
    [m.orgId ?? null, m.supplierId ?? null, m.to, clean(m.subject), r.html, r.text, m.kind, m.replyTo ?? null, m.fromName ? clean(m.fromName) : null, m.dedupe ?? null], q);
  if (!row) return false;
  await enqueue('send_email', { id: row.id }, { dedupe: `email:${row.id}` }, q);
  return true;
}
export async function deliver(id: number) {
  const e = await one('select * from emails where id=$1', [id]);
  if (!e || e.status === 'sent') return;
  if (!mailReady()) { await run(`update emails set status='not_sent', error='E-mail is not configured' where id=$1`, [id]); return; }
  const address = config.mail.from.match(/<([^>]+)>/)?.[1] ?? config.mail.from;
  try {
    await send({ fromName: e.from_name ?? (config.mail.from.match(/^\s*"?([^"<]+?)"?\s*</)?.[1] ?? 'בתוקף'), address, to: e.to_addr, replyTo: e.reply_to ?? undefined, subject: e.subject, html: e.html, text: e.text, headers: { 'X-Betokef-Id': String(e.id), 'Auto-Submitted': 'auto-generated' } });
    await run(`update emails set status='sent', sent_at=now(), error=null where id=$1`, [id]);
  } catch (err) {
    await run(`update emails set status='failed', error=$2 where id=$1`, [id, (err as Error).message.slice(0, 500)]);
    throw err;
  }
}
export const recentMail = (orgId: string, limit = 50) => many('select id,to_addr,subject,kind,status,created_at,sent_at,supplier_id from emails where org_id=$1 order by id desc limit $2', [orgId, limit]);
