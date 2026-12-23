import { Hono } from 'hono';
import { config } from '../config.ts';
import { audit, many, one, run } from '../db.ts';
import type { Issue, Spec } from '../domain/rules.ts';
import { queueMail } from '../services/mail.ts';
import { canOperate, refreshSupplier, supplierByLink, UserError } from '../services/suppliers.ts';
import { fmtDate, rateLimit } from '../util.ts';
import { tag, takeUpload, uploadFields } from './app.ts';
import { form, ip, type C, type Env } from './http.ts';
import { html, logo, shell, type H } from './layout.ts';

/** Supplier-facing upload page. No login: possession of the signed link is the credential, so it never shows document contents. */
export const portal = new Hono<Env>();
const frame = (c: C, title: string, body: H, status: 200 | 404 | 429 = 200) => { c.header('referrer-policy', 'no-referrer'); return c.html(shell({ title, noindex: true, chat: false }, html`<main id="main"><div class="wrap narrow" style="padding-block:34px 70px">${body}<p class="mute small" style="margin-top:36px"><span class="logo" style="font-size:1rem">${logo}בתוקף</span><br>הדף מופעל על ידי בתוקף עבור החברה שביקשה את המסמכים. <a href="/privacy">פרטיות</a></p></div></main>`), status); };
const invalid = (c: C) => frame(c, 'הקישור אינו פעיל', html`<h1 style="font-size:1.9rem">הקישור אינו פעיל</h1><p>ייתכן שהוחלף בקישור חדש. בקשו קישור עדכני מהחברה ששלחה לכם אותו.</p>`, 404);

async function view(c: C, s: Record<string, any>, token: string, msg?: { kind: string; text: string }) {
  const spec = ((await one('select spec from profiles where id=$1', [s.profile_id]))?.spec ?? null) as Spec | null;
  const docs = await many(`select kind,label,filename,status,verdict,created_at from documents where supplier_id=$1 and uploaded_by='supplier' order by created_at desc limit 20`, [s.id]);
  const issues = (s.issues as Issue[]).filter((i) => i.severity !== 'info'), waiting = docs.some((d) => ['queued', 'processing'].includes(d.status)), review = docs.some((d) => d.status === 'needs_review'), open = canOperate(s.org_status);
  return frame(c, `מסמכים עבור ${s.org_name}`, html`${msg ? html`<div class="msg ${msg.kind}" role="status"><p>${msg.text}</p></div>` : ''}${waiting ? html`<div class="msg" data-refresh role="status"><p>המסמך התקבל ונבדק עכשיו. התוצאה תופיע כאן.</p></div>` : review ? html`<div class="msg"><p>מסמך שהעליתם ממתין לאישור של ${s.org_name}.</p></div>` : ''}
<h1 style="font-size:1.9rem">מסמכים עבור ${s.org_name}</h1><p>הספק: <b>${s.name}</b></p>
${issues.length ? html`<section class="panel"><h2>מה צריך להעביר או לתקן</h2><ul class="find">${issues.map((i) => html`<li><span class="tag ${i.severity === 'fail' ? 'fail' : 'warn'}">${i.severity === 'fail' ? 'נדרש' : 'לתשומת לב'}</span><div><b>${i.title}</b><p>${i.detail}</p>${i.fix ? html`<p>${i.fix}</p>` : ''}</div></li>`)}</ul>${spec?.requireHolder ? html`<p class="small mute" style="margin-top:12px">מבקש האישור צריך להיות: <b>${s.holder_names[0] ?? s.org_name}</b>${s.org_tax_id ? html`, מספר חברה <span class="num">${s.org_tax_id}</span>` : ''}</p>` : ''}</section>` : !waiting && !review ? html`<section class="panel"><h2>${s.status === 'ok' ? 'הכול תקין' : 'אין כרגע דרישות פתוחות'}</h2><p>${s.next_expiry ? `המסמכים בתוקף עד ${fmtDate(s.next_expiry)}. נזכיר לפני כן.` : 'אין צורך בפעולה.'}</p></section>` : ''}
${open ? html`<section class="panel"><h2>העלאת מסמך</h2><p class="small">אפשר להעביר את הקישור לסוכן הביטוח והוא יעלה את האישור ישירות.</p><form method="post" enctype="multipart/form-data" action="/s/${token}">${uploadFields(spec)}<button class="btn">שליחת המסמך</button></form></section>` : html`<div class="msg warn"><p>אי אפשר להעלות מסמכים כרגע. פנו ישירות אל ${s.org_name}.</p></div>`}
${docs.length ? html`<section class="panel"><h2>מה כבר שלחתם</h2><ul class="find">${docs.map((d) => html`<li>${d.status === 'checked' ? tag(d.verdict, { pass: 'תקין', warn: 'התקבל', fail: 'לתיקון' }[d.verdict as string]) : d.status === 'rejected' ? tag('fail', 'נדחה') : tag('review', 'בבדיקה')}<div>${d.filename}</div></li>`)}</ul></section>` : ''}
<section class="panel" id="stop"><h2>לא עובדים עם ${s.org_name}?</h2>${s.stopped_at ? html`<p>ההודעות אליכם הופסקו.</p>` : html`<p>אפשר להפסיק את התזכורות. נעדכן את החברה.</p><form method="post" action="/s/${token}/stop" data-confirm="להפסיק את ההודעות?"><button class="btn alt">הפסקת הודעות</button></form>`}</section>`);
}
const MSG: Record<string, { kind: string; text: string }> = { ok: { kind: 'ok', text: 'המסמך התקבל, תודה.' }, dup: { kind: 'warn', text: 'המסמך הזה כבר התקבל. אם תיקנתם אותו, העלו את הקובץ המעודכן.' }, stop: { kind: 'ok', text: 'ההודעות הופסקו.' } };
portal.get('/:token', async (c) => { const t = c.req.param('token'), s = await supplierByLink(t); return s ? view(c, s, t, MSG[c.req.query('r') ?? '']) : invalid(c); });
portal.post('/:token', async (c) => {
  const t = c.req.param('token'), s = await supplierByLink(t); if (!s) return invalid(c);
  if (!canOperate(s.org_status)) return view(c, s, t);
  if (!rateLimit(`portal:${s.id}`, 20, 36e5) || !rateLimit(`portal:${ip(c)}`, 60, 36e5)) return view(c, s, t, { kind: 'bad', text: 'הועלו הרבה קבצים בזמן קצר. אפשר לנסות שוב בעוד שעה.' });
  try {
    const spec = ((await one('select spec from profiles where id=$1', [s.profile_id]))?.spec ?? null) as Spec | null, r = await takeUpload(await form(c), s.id, spec, 'supplier');
    if (!r.duplicate) await audit(s.org_id, 'supplier', 'document.uploaded', r.id);
    await refreshSupplier(s.id); return c.redirect(`/s/${t}?r=${r.duplicate ? 'dup' : 'ok'}`);
  } catch (e) { if (!(e instanceof UserError)) throw e; return view(c, s, t, { kind: 'bad', text: e.message }); }
});
portal.post('/:token/stop', async (c) => {
  const t = c.req.param('token'), s = await supplierByLink(t); if (!s) return invalid(c);
  if (await run('update suppliers set stopped_at=now() where id=$1 and stopped_at is null', [s.id])) {
    await audit(s.org_id, 'supplier', 'supplier.stopped', s.id);
    await queueMail({ kind: 'supplier_stopped', orgId: s.org_id, supplierId: s.id, to: s.billing_email, subject: `${s.name} ביקשו להפסיק את ההודעות`, heading: `${s.name} ביקשו להפסיק את ההודעות`, lines: ['לא נשלח להם עוד בקשות או תזכורות. אם עדיין עובדים איתם, כדאי לברר ישירות ולחדש את ההודעות בכרטיס הספק.'], cta: { label: 'לכרטיס הספק', url: `${config.appUrl}/app/suppliers/${s.id}` } });
  }
  return c.redirect(`/s/${t}?r=stop#stop`);
});
