import { config } from '../config.ts';
import { audit, many, one, run, tx } from '../db.ts';
import { assess, checkInsurance, checkOther, checkTax, mergeCertificates, type CheckResult, type Context, type DocRow, type Extraction, type Issue, type Spec } from '../domain/rules.ts';
import { addDays, daysBetween, decrypt, encrypt, fmtDate, hmac, now, safeEqual, sha256, today } from '../util.ts';
import { AiUnavailable, extractDocument } from './ai.ts';
import { captureError } from './errors.ts';
import { queueMail } from './mail.ts';
import { disagreements, pdfText, sniff, unsupportedValues } from './pdf.ts';
import { enqueue } from './queue.ts';

export const TRIAL_DOC_LIMIT = 60;
export const MAX_FILE = 10 * 1024 * 1024;
export class UserError extends Error {}

// ---- supplier upload links: stateless, revocable by bumping link_version ----
export const portalUrl = (s: { id: string; link_version: number }) => `${config.appUrl}/s/${s.id}.${hmac(`${s.id}.${s.link_version}`, 'portal').slice(0, 32)}`;
export async function supplierByLink(token: string) {
  const [id, sig] = token.split('.');
  if (!id || !sig || !/^[0-9a-f-]{36}$/.test(id)) return undefined;
  const s = await one('select s.*, o.name org_name, o.billing_email, o.status org_status, o.holder_names, o.tax_id org_tax_id from suppliers s join orgs o on o.id=s.org_id where s.id=$1 and s.archived_at is null', [id]);
  return s && safeEqual(sig, hmac(`${s.id}.${s.link_version}`, 'portal').slice(0, 32)) ? s : undefined;
}

export const canOperate = (status: string) => ['trialing', 'active', 'past_due'].includes(status);

async function load(supplierId: string) {
  const s = await one(`select s.*, p.spec, p.name profile_name, o.holder_names, o.tax_id org_tax_id, o.name org_name, o.billing_email, o.status org_status, o.auto_requests
    from suppliers s join orgs o on o.id=s.org_id left join profiles p on p.id=s.profile_id where s.id=$1`, [supplierId]);
  if (!s) throw new Error('supplier not found');
  const ctx: Context = { today: today(), holderNames: s.holder_names, holderTaxId: s.org_tax_id, supplierName: s.name, supplierTaxId: s.tax_id, engagementEnd: s.engagement_end };
  return { s, ctx, spec: (s.spec ?? null) as Spec | null };
}
const docsOf = (supplierId: string) => many<DocRow>(`select id,kind,label,status,extraction,findings,valid_until from documents where supplier_id=$1 and status<>'rejected' order by created_at desc`, [supplierId]);

export async function refreshSupplier(supplierId: string) {
  const { s, ctx, spec } = await load(supplierId);
  const docs = await docsOf(supplierId);
  for (const d of docs) if (d.status === 'checked') {
    const r = evaluate(d.kind, d.extraction, spec, ctx);
    await run('update documents set verdict=$2, findings=$3, valid_from=$4, valid_until=$5 where id=$1', [d.id, r.verdict, JSON.stringify(r.findings), r.validFrom, r.validUntil]);
  }
  const st = assess(spec, ctx, docs);
  await run('update suppliers set status=$2, issues=$3, next_expiry=$4 where id=$1', [supplierId, st.status, JSON.stringify(st.issues), st.nextExpiry]);
  return { ...st, supplier: s };
}
function evaluate(kind: string, x: Extraction | null, spec: Spec | null, ctx: Context): CheckResult {
  if (kind === 'insurance' && x) return checkInsurance(x, spec ?? { policies: [], requireTax: false, requireHolder: false, throughEngagement: false, minNoticeDays: 0, otherDocs: [] }, ctx);
  if (kind === 'tax' && x) return checkTax(x, ctx);
  return checkOther(x, ctx);
}

export async function addDocument(supplierId: string, kind: 'insurance' | 'tax' | 'other', label: string | null, file: { name: string; data: Buffer }, by: string): Promise<{ id: string; duplicate: boolean }> {
  if (!file.data.length) throw new UserError('הקובץ ריק.');
  if (file.data.length > MAX_FILE) throw new UserError('הקובץ גדול מ-10MB. אפשר לשמור אותו כ-PDF קטן יותר ולנסות שוב.');
  const mime = sniff(file.data);
  if (!mime) throw new UserError('אפשר להעלות PDF, JPG או PNG. הקובץ שנבחר הוא בפורמט אחר.');
  const s = await one('select org_id from suppliers where id=$1', [supplierId]);
  if (!s) throw new UserError('הספק לא נמצא.');
  const sum = sha256(file.data);
  return tx(async (q) => {
    const row = await one<{ id: string }>(`insert into documents(org_id,supplier_id,kind,label,filename,mime,size,sha256,content,uploaded_by) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
      on conflict(supplier_id,sha256) where status<>'rejected' do nothing returning id`,
      [s.org_id, supplierId, kind, label, file.name.replace(/[\u0000-\u001f"\\/<>]/g, '_').slice(-120) || 'document', mime, file.data.length, sum, encrypt(file.data), by], q);
    if (!row) return { id: (await one<{ id: string }>(`select id from documents where supplier_id=$1 and sha256=$2 and status<>'rejected'`, [supplierId, sum], q))!.id, duplicate: true };
    await enqueue('process_document', { id: row.id }, { dedupe: `doc:${row.id}`, max: 4 }, q);
    return { id: row.id, duplicate: false };
  });
}
export async function readContent(id: string, orgId: string) {
  const d = await one('select filename,mime,content from documents where id=$1 and org_id=$2', [id, orgId]);
  return d ? { filename: d.filename as string, mime: d.mime as string, data: decrypt(d.content) } : undefined;
}

const review = async (id: string, reason: string, extraction: Extraction | null = null, supplierId?: string) => {
  await run(`update documents set status='needs_review', review_reason=$2, extraction=coalesce($3,extraction), extraction_source=case when $3::jsonb is null then extraction_source else 'ai' end where id=$1`, [id, reason, extraction ? JSON.stringify(extraction) : null]);
  if (supplierId) await refreshSupplier(supplierId);
};

/** Reads a document. It is only accepted automatically when an independent check supports the reading. */
export async function processDocument(id: string) {
  const d = await one('select * from documents where id=$1', [id]);
  if (!d || !['queued', 'processing'].includes(d.status)) return;
  await run(`update documents set status='processing' where id=$1`, [id]);
  await refreshSupplier(d.supplier_id);
  if (d.kind === 'other') return review(id, 'מסמך כללי: יש לאשר את התוכן ולהזין תאריך תוקף.', null, d.supplier_id);
  const data = decrypt(d.content);
  let text = '';
  if (d.mime === 'application/pdf') {
    try { const r = await pdfText(data); text = r.text; if (r.pages > 25) return review(id, `המסמך ארוך (${r.pages} עמודים). יש להזין את הפרטים ידנית.`, null, d.supplier_id); }
    catch { return review(id, 'לא הצלחנו לפתוח את ה-PDF. ייתכן שהוא מוגן בסיסמה או פגום.', null, d.supplier_id); }
  }
  const usage = (await one(`select o.status, (select count(*)::int from documents where org_id=o.id) docs from orgs o where o.id=$1`, [d.org_id]))!;
  if (!canOperate(usage.status)) return review(id, 'המנוי אינו פעיל, ולכן המסמך לא נקרא אוטומטית.', null, d.supplier_id);
  if (usage.status === 'trialing' && usage.docs > TRIAL_DOC_LIMIT) return review(id, `בתקופת הניסיון נקראים אוטומטית עד ${TRIAL_DOC_LIMIT} מסמכים.`, null, d.supplier_id);
  let x: Extraction;
  try {
    x = await extractDocument(d.mime, data, d.org_id);
    const digital = (text.match(/\d/g) ?? []).length > 40;
    const problems = digital ? unsupportedValues(x, text) : disagreements(x, await extractDocument(d.mime, data, d.org_id));
    if (problems.length) return review(id, digital ? `ערכים שלא אומתו מול הטקסט במסמך: ${problems.slice(0, 6).join(', ')}` : `המסמך סרוק ושתי הקריאות לא הסכימו לגבי: ${problems.join(', ')}`, x, d.supplier_id);
    if (d.kind === 'insurance' && x.documentKind === 'insurance_certificate' && !x.policies.length) return review(id, 'לא זוהו פוליסות במסמך.', x, d.supplier_id);
  } catch (e) {
    if (e instanceof AiUnavailable) return review(id, e.message === 'budget' ? 'הקריאה האוטומטית מושהית כרגע. אפשר להזין את הפרטים ידנית.' : 'הקריאה האוטומטית אינה פעילה. אפשר להזין את הפרטים ידנית.', null, d.supplier_id);
    const j = await one<{ attempts: number; max_attempts: number }>('select attempts,max_attempts from jobs where dedupe=$1', [`doc:${id}`]);
    if (!j || j.attempts >= j.max_attempts) { await captureError(e, { kind: 'ai', route: 'extract' }); return review(id, 'הקריאה האוטומטית נכשלה. אפשר להזין את הפרטים ידנית.', null, d.supplier_id); }
    throw e;
  }
  await acceptExtraction(id, x, 'ai', null);
}

export async function acceptExtraction(id: string, x: Extraction | null, source: 'ai' | 'manual', reviewer: string | null) {
  const d = (await one('select org_id,supplier_id from documents where id=$1', [id]))!;
  await run(`update documents set status='checked', review_reason=null, extraction=$2, extraction_source=$3, reviewed_by=$4, checked_at=now() where id=$1`, [id, x ? JSON.stringify(x) : null, source, reviewer]);
  const before = (await one('select status from suppliers where id=$1', [d.supplier_id]))!.status;
  const st = await refreshSupplier(d.supplier_id);
  await audit(d.org_id, source === 'ai' ? 'system' : 'user', 'document.checked', id, { status: st.status, before }, reviewer);
  const s = st.supplier;
  if (!canOperate(s.org_status) || !s.email || s.stopped_at) return;
  if (st.status === 'ok' || st.status === 'expiring') await supplierMail(s, 'supplier_ok', `המסמכים שלכם אושרו: ${s.org_name}`, 'הכול תקין, תודה', [`בדקנו את המסמכים מול הדרישות של ${s.org_name} ואין צורך בפעולה נוספת.`, st.nextExpiry ? `נזכיר לכם לפני שהתוקף מסתיים ב-${fmtDate(st.nextExpiry)}.` : ''].filter(Boolean), [], `ok:${id}`);
  else if (s.auto_requests && st.issues.some((i) => i.severity === 'fail' && i.code !== 'missing_doc')) await sendRequest(s.id, 'supplier_fix', `fix:${id}`);
}

type Sup = any;
function supplierMail(s: Sup, kind: string, subject: string, heading: string, lines: string[], items: string[], dedupe?: string) {
  return queueMail({
    kind, orgId: s.org_id, supplierId: s.id, to: s.email, subject, heading, lines, dedupe, fromName: `${s.org_name} (דרך בתוקף)`, replyTo: s.billing_email,
    list: items.length ? { title: 'מה צריך לתקן או להשלים', items } : undefined,
    cta: items.length ? { label: 'העלאת מסמכים', url: portalUrl(s) } : undefined,
    after: items.length ? ['אפשר להעביר את ההודעה ישירות לסוכן הביטוח. הקישור עובד בלי הרשמה.'] : undefined,
    footer: `ההודעה נשלחה בשם ${s.org_name}. אם פנינו אליכם בטעות או שההתקשרות הסתיימה, אפשר לעדכן בקישור: ${portalUrl(s)}#stop`,
  });
}
/** Sends the supplier the exact list of what is missing. Returns false if nothing was queued. */
export async function sendRequest(supplierId: string, kind: 'supplier_request' | 'supplier_fix' | 'supplier_reminder' | 'supplier_expiry', dedupe?: string): Promise<boolean> {
  const st = await refreshSupplier(supplierId), s = st.supplier;
  if (!s.email || s.stopped_at || !canOperate(s.org_status)) return false;
  const items = st.issues.filter((i: Issue) => i.severity !== 'info').map((i: Issue) => i.fix ? `${i.title}. ${i.fix}` : `${i.title}. ${i.detail}`);
  if (!items.length) return false;
  const text = {
    supplier_request: [`${s.org_name}: נדרשים מסמכי ספק`, `${s.org_name} מבקשת מכם מסמכים`, `כדי לעבוד מול ${s.org_name}, צריך להשלים את המסמכים הבאים.`],
    supplier_fix: [`${s.org_name}: נדרש תיקון במסמכים`, 'המסמך התקבל, אבל חסר בו משהו', `השווינו את המסמכים לדרישות של ${s.org_name}. אלה הפערים.`],
    supplier_reminder: [`תזכורת מ-${s.org_name}: עדיין חסרים מסמכים`, 'עדיין חסרים לנו מסמכים', `${s.org_name} עדיין מחכה למסמכים הבאים.`],
    supplier_expiry: [`${s.org_name}: מסמך שלכם ${s.next_expiry && s.next_expiry < today() ? 'פג' : 'עומד לפוג'}`, 'הגיע הזמן לחדש', `כדי להמשיך לעבוד מול ${s.org_name} ברצף, צריך להעביר מסמכים מחודשים.`],
  }[kind];
  const ok = await supplierMail(s, kind, text[0]!, text[1]!, [s.contact_name ? `שלום ${s.contact_name},` : 'שלום,', text[2]!], items, dedupe);
  if (ok) await run('update suppliers set requested_at=coalesce(requested_at,now()) where id=$1', [supplierId]);
  return ok;
}

export const EXPIRY_STAGES = [30, 14, 7, 1], MISSING_STAGES = [3, 7, 14, 28], EXPIRED_STAGES = [0, 7, 14, 28];
/** Which reminder is due today, as a dedupe key. Pure, so the schedule can be tested. */
export function dueReminder(s: { id: string; status: string; next_expiry: string | null; requested_on: string | null }, day: string): { key: string; kind: 'supplier_reminder' | 'supplier_expiry' } | null {
  if (s.status === 'expiring' && s.next_expiry) {
    const left = daysBetween(day, s.next_expiry), stage = [...EXPIRY_STAGES].reverse().find((t) => left <= t);
    return stage === undefined ? null : { key: `exp:${s.id}:${s.next_expiry}:${stage}`, kind: 'supplier_expiry' };
  }
  if (s.status === 'expired' && s.next_expiry) {
    const ago = daysBetween(s.next_expiry, day), stage = [...EXPIRED_STAGES].reverse().find((t) => ago >= t);
    return stage === undefined ? null : { key: `expired:${s.id}:${s.next_expiry}:${stage}`, kind: 'supplier_expiry' };
  }
  if (['missing', 'issues'].includes(s.status) && s.requested_on) {
    const ago = daysBetween(s.requested_on, day), stage = [...MISSING_STAGES].reverse().find((t) => ago >= t);
    return stage === undefined ? null : { key: `miss:${s.id}:${s.requested_on}:${stage}`, kind: 'supplier_reminder' };
  }
  return null;
}

/** Daily: re-evaluates every supplier (dates move even when nobody uploads) and sends due reminders. */
export async function sweepOrg(orgId: string, sendMail: boolean) {
  const org = await one('select * from orgs where id=$1', [orgId]);
  if (!org || !canOperate(org.status)) return;
  for (const { id } of await many<{ id: string }>('select id from suppliers where org_id=$1 and archived_at is null', [orgId])) {
    const st = await refreshSupplier(id), s = st.supplier;
    if (!sendMail || !org.auto_requests || !s.email || s.stopped_at) continue;
    const due = dueReminder({ id, status: st.status, next_expiry: st.nextExpiry, requested_on: s.requested_at ? new Date(s.requested_at).toISOString().slice(0, 10) : null }, today());
    if (due) await sendRequest(id, due.kind, due.key);
  }
  if (sendMail && org.digest && new Date(`${today()}T12:00:00Z`).getUTCDay() === 0) await weeklyDigest(org);
}
async function weeklyDigest(org: Sup) {
  const rows = await many<{ status: string; n: number }>('select status,count(*)::int n from suppliers where org_id=$1 and archived_at is null group by 1', [org.id]);
  const n = (s: string) => rows.find((r) => r.status === s)?.n ?? 0, total = rows.reduce((a, r) => a + r.n, 0);
  if (!total) return;
  const top = await many(`select name,issues from suppliers where org_id=$1 and archived_at is null and status in('expired','issues') order by name limit 8`, [org.id]);
  await queueMail({
    kind: 'digest', orgId: org.id, to: org.billing_email, dedupe: `digest:${org.id}:${today()}`, subject: `מצב הספקים השבוע: ${n('ok') + n('expiring')} מתוך ${total} בתוקף`, heading: `${n('ok') + n('expiring')} מתוך ${total} ספקים בתוקף`,
    lines: [`לא עומדים בדרישות: ${n('issues')}. פג תוקף: ${n('expired')}. חסר מסמך: ${n('missing')}. ממתינים לאישור שלכם: ${n('review')}. מסתיימים ב-30 הימים הקרובים: ${n('expiring')}.`],
    list: top.length ? { title: 'דורשים תשומת לב', items: top.map((t) => `${t.name}: ${t.issues.find((i: Issue) => i.severity === 'fail')?.title ?? ''}`) } : undefined,
    cta: { label: 'פתיחת לוח הספקים', url: `${config.appUrl}/app` }, footer: 'סיכום שבועי מבתוקף. אפשר לכבות אותו בהגדרות.',
  });
}
export const upcoming = (orgId: string) => many('select id,name,next_expiry from suppliers where org_id=$1 and archived_at is null and next_expiry between $2 and $3 order by next_expiry', [orgId, today(), addDays(today(), 60)]);
export { mergeCertificates, now };
