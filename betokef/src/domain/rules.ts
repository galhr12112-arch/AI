import { addDays, daysBetween, fmtDate, fmtInt } from '../util.ts';
import { codeLabel, POLICY_TYPES, type PolicyType } from './codes.ts';

export interface PolicyRule { type: PolicyType; minLimit: number; codes: string[] }
export interface Spec {
  policies: PolicyRule[];
  requireTax: boolean;
  requireHolder: boolean;
  throughEngagement: boolean;
  minNoticeDays: number; // 0 = not checked
  otherDocs: { label: string }[];
}
export interface ExtractedPolicy { type: PolicyType; policyNumber: string | null; insurer: string | null; start: string | null; end: string | null; limit: number | null; currency: 'ILS' | 'USD' | 'EUR' | 'other' | null; codes: string[]; notes: string | null }
export interface Extraction {
  documentKind: 'insurance_certificate' | 'consent_to_insure' | 'tax_certificate' | 'other';
  issueDate: string | null; requesterName: string | null; requesterTaxId: string | null; insuredName: string | null; insuredTaxId: string | null;
  policies: ExtractedPolicy[]; cancellationNoticeDays: number | null; signed: boolean | null;
  validUntil: string | null; withholdingRate: string | null; booksKept: boolean | null;
}
export type Severity = 'fail' | 'warn' | 'info';
export interface Finding { code: string; severity: Severity; title: string; detail: string; fix?: string }
export interface CheckResult { verdict: 'pass' | 'warn' | 'fail'; findings: Finding[]; validFrom: string | null; validUntil: string | null }

export const EXPIRY_WARN_DAYS = 30;

const stripName = (s: string) => s.normalize('NFKC').toLowerCase()
  .replace(/["'״׳`´.,()\-–/\\]/g, ' ').replace(/(^|\s)(בעמ|בע מ|ltd|limited|inc|חברת|ו או|מ מ)(?=\s|$)/g, ' ').replace(/\s+/g, ' ').trim();
/** True when every meaningful word of the shorter name appears in the longer one. */
export function namesMatch(a: string, b: string) {
  const x = stripName(a).split(' ').filter((w) => w.length > 1), y = stripName(b).split(' ').filter((w) => w.length > 1);
  if (!x.length || !y.length) return false;
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  return short.every((w) => long.includes(w));
}
const digits = (s: string | null) => (s ?? '').replace(/\D/g, '').replace(/^0+/, '');

export interface Context { today: string; holderNames: string[]; holderTaxId?: string | null; supplierName: string; supplierTaxId?: string | null; engagementEnd?: string | null }

export function checkInsurance(x: Extraction, spec: Spec, ctx: Context): CheckResult {
  const f: Finding[] = [];
  const add = (code: string, severity: Severity, title: string, detail: string, fix?: string) => f.push({ code, severity, title, detail, fix });

  if (x.documentKind === 'consent_to_insure') add('consent_only', 'fail', 'זה אישור על הסכמה לביטוח, לא על ביטוח בתוקף', 'המסמך מעיד על הסכמה לערוך ביטוח בעתיד. הוא אינו מאשר שיש פוליסה בתוקף.', 'יש להעביר אישור קיום ביטוחים אחרי שהפוליסות הופקו.');
  else if (x.documentKind !== 'insurance_certificate') add('wrong_doc', 'fail', 'המסמך אינו אישור קיום ביטוחים', 'סוג המסמך שזוהה אינו מתאים לדרישה.', 'יש להעביר אישור קיום ביטוחים בנוסח האחיד.');

  if (spec.requireHolder && ctx.holderNames.length) {
    const byId = Boolean(ctx.holderTaxId && x.requesterTaxId && digits(ctx.holderTaxId) === digits(x.requesterTaxId));
    const byName = Boolean(x.requesterName && ctx.holderNames.some((h) => namesMatch(h, x.requesterName!)));
    if (!byId && !byName) add('holder', 'fail', 'האישור לא הונפק עבורכם', x.requesterName ? `מבקש האישור במסמך הוא "${x.requesterName}".` : 'לא מופיע שם של מבקש האישור.', `יש להנפיק את האישור כך שמבקש האישור יהיה "${ctx.holderNames[0]}".`);
  }
  if (x.insuredName || x.insuredTaxId) {
    const idKnown = ctx.supplierTaxId && x.insuredTaxId;
    const idOk = idKnown && digits(ctx.supplierTaxId!) === digits(x.insuredTaxId);
    if (idKnown && !idOk) add('insured_id', 'fail', 'מספר החברה של המבוטח אינו תואם', `במסמך מופיע ${x.insuredTaxId}, ואצלכם רשום ${ctx.supplierTaxId}.`, 'יש להנפיק את האישור על שם הישות שהתקשרה בהסכם.');
    else if (!idOk && x.insuredName && !namesMatch(x.insuredName, ctx.supplierName)) add('insured_name', 'warn', 'שם המבוטח שונה משם הספק', `במסמך: "${x.insuredName}". אצלכם: "${ctx.supplierName}".`, 'כדאי לוודא שמדובר באותה ישות משפטית.');
  } else add('insured_missing', 'warn', 'לא זוהה שם המבוטח', 'לא ניתן לוודא שהאישור שייך לספק.');

  if (x.signed === false) add('unsigned', 'fail', 'האישור אינו חתום', 'לא זוהתה חתימה של המבטח או סוכן הביטוח.', 'יש להעביר אישור חתום.');
  if (spec.minNoticeDays > 0) {
    if (x.cancellationNoticeDays == null) add('notice_unknown', 'info', 'לא זוהתה תקופת הודעה על ביטול', `הדרישה שלכם היא ${spec.minNoticeDays} ימים.`);
    else if (x.cancellationNoticeDays < spec.minNoticeDays) add('notice', 'warn', 'תקופת הודעה קצרה מהנדרש', `במסמך: ${x.cancellationNoticeDays} ימים. הדרישה: ${spec.minNoticeDays} ימים.`, `יש לעדכן הודעה מוקדמת של ${spec.minNoticeDays} ימים לפחות.`);
  }

  let from: string | null = null, until: string | null = null;
  for (const rule of spec.policies) {
    const name = POLICY_TYPES[rule.type];
    const found = x.policies.filter((p) => p.type === rule.type);
    if (!found.length) { add(`missing_${rule.type}`, 'fail', `חסר ביטוח ${name}`, 'הפרק נדרש אבל אינו מופיע באישור.', `יש להוסיף לאישור פוליסת ${name}${rule.minLimit ? ` בגבול אחריות של ${fmtInt(rule.minLimit)} ₪ לפחות` : ''}.`); continue; }
    // Prefer a policy in force today; otherwise the one that ends last.
    const p = found.find((q) => q.start && q.end && q.start <= ctx.today && q.end >= ctx.today) ?? [...found].sort((a, b) => (b.end ?? '').localeCompare(a.end ?? ''))[0]!;
    const meets = (q: ExtractedPolicy) => (rule.minLimit === 0 || (q.limit != null && q.limit >= rule.minLimit && (!q.currency || q.currency === 'ILS'))) && rule.codes.every((c) => q.codes.includes(c));
    // A qualifying renewal that starts no later than the day after extends the covered period.
    let end = p.end;
    for (let grew = true; end && grew;) { grew = false; for (const q of found) if (q !== p && q.start && q.end && q.start <= addDays(end, 1) && q.end > end && meets(q)) { end = q.end; grew = true; } }
    if (!end) add(`dates_${rule.type}`, 'fail', `${name}: לא זוהה תאריך סיום`, 'אי אפשר לקבוע שהפוליסה בתוקף.', 'יש להעביר אישור שבו מופיעים תאריכי התחלה וסיום.');
    else {
      if (!until || end < until) until = end;
      if (end < ctx.today) add(`expired_${rule.type}`, 'fail', `${name}: הפוליסה פגה`, `הסתיימה ב-${fmtDate(end)}.`, `יש להעביר אישור מחודש לביטוח ${name}.`);
      else {
        if (daysBetween(ctx.today, end) <= EXPIRY_WARN_DAYS) add(`expiring_${rule.type}`, 'warn', `${name}: מסתיימת בקרוב`, `בתוקף עד ${fmtDate(end)}.`, 'יש להעביר אישור מחודש לפני מועד הסיום.');
        if (spec.throughEngagement && ctx.engagementEnd && end < ctx.engagementEnd) add(`engagement_${rule.type}`, 'info', `${name}: מסתיימת לפני סוף ההתקשרות`, `ההתקשרות עד ${fmtDate(ctx.engagementEnd)}. נבקש חידוש לפני שהפוליסה מסתיימת.`);
      }
    }
    if (p.start) { if (!from || p.start > from) from = p.start; if (p.start > ctx.today) add(`future_${rule.type}`, 'fail', `${name}: הפוליסה עוד לא התחילה`, `תאריך התחלה: ${fmtDate(p.start)}.`, 'יש להעביר גם אישור שמכסה את התקופה הנוכחית.'); }
    if (rule.minLimit > 0) {
      if (p.limit == null) add(`limit_unknown_${rule.type}`, 'fail', `${name}: לא זוהה גבול אחריות`, `הדרישה: ${fmtInt(rule.minLimit)} ₪.`, 'יש לציין את גבול האחריות.');
      else if (p.currency && p.currency !== 'ILS') add(`currency_${rule.type}`, 'warn', `${name}: גבול האחריות במטבע זר`, `${fmtInt(p.limit)} ${p.currency}. הדרישה: ${fmtInt(rule.minLimit)} ₪. נדרשת השוואה ידנית.`);
      else if (p.limit < rule.minLimit) add(`limit_${rule.type}`, 'fail', `${name}: גבול האחריות נמוך מהנדרש`, `באישור: ${fmtInt(p.limit)} ₪. הדרישה: ${fmtInt(rule.minLimit)} ₪.`, `יש להגדיל את גבול האחריות ל-${fmtInt(rule.minLimit)} ₪ לפחות.`);
    }
    const missing = rule.codes.filter((c) => !p.codes.includes(c));
    if (missing.length) add(`codes_${rule.type}`, 'fail', `${name}: חסרות ${missing.length === 1 ? 'הרחבה אחת' : `${missing.length} הרחבות`}`, missing.map((c) => `${c} – ${codeLabel(c)}`).join('; '), `יש להוסיף לפרק ${name} את הקודים: ${missing.join(', ')}.`);
  }
  if (!spec.policies.length) { until = x.policies.map((p) => p.end).filter((d): d is string => Boolean(d)).sort()[0] ?? null; }
  return { verdict: f.some((q) => q.severity === 'fail') ? 'fail' : f.some((q) => q.severity === 'warn') ? 'warn' : 'pass', findings: f, validFrom: from, validUntil: until };
}

export function checkTax(x: Extraction, ctx: Context): CheckResult {
  const f: Finding[] = [];
  if (x.documentKind !== 'tax_certificate') f.push({ code: 'wrong_doc', severity: 'fail', title: 'המסמך אינו אישור ניהול ספרים וניכוי מס', detail: 'סוג המסמך שזוהה אינו מתאים.', fix: 'יש להעביר אישור מעודכן מרשות המסים.' });
  if (!x.validUntil) f.push({ code: 'tax_dates', severity: 'fail', title: 'לא זוהה תאריך תוקף', detail: 'אי אפשר לקבוע שהאישור בתוקף.', fix: 'יש להעביר אישור שבו מופיע תאריך התוקף.' });
  else if (x.validUntil < ctx.today) f.push({ code: 'tax_expired', severity: 'fail', title: 'אישור המס פג', detail: `היה בתוקף עד ${fmtDate(x.validUntil)}.`, fix: 'יש להעביר אישור לשנת המס הנוכחית.' });
  else if (daysBetween(ctx.today, x.validUntil) <= EXPIRY_WARN_DAYS) f.push({ code: 'tax_expiring', severity: 'warn', title: 'אישור המס מסתיים בקרוב', detail: `בתוקף עד ${fmtDate(x.validUntil)}.`, fix: 'יש להעביר אישור מעודכן לפני מועד הסיום.' });
  if (x.booksKept === false) f.push({ code: 'books', severity: 'fail', title: 'אין אישור על ניהול ספרים', detail: 'לפי המסמך, לספק אין אישור תקף על ניהול ספרים.', fix: 'יש להסדיר את האישור מול רשות המסים.' });
  if (ctx.supplierTaxId && x.insuredTaxId && digits(ctx.supplierTaxId) !== digits(x.insuredTaxId)) f.push({ code: 'tax_id', severity: 'fail', title: 'מספר העוסק אינו תואם', detail: `במסמך מופיע ${x.insuredTaxId}, ואצלכם רשום ${ctx.supplierTaxId}.`, fix: 'יש להעביר אישור על שם הישות שמוציאה לכם חשבוניות.' });
  if (x.withholdingRate) f.push({ code: 'tax_rate', severity: 'info', title: 'שיעור ניכוי במקור', detail: x.withholdingRate });
  return { verdict: f.some((q) => q.severity === 'fail') ? 'fail' : f.some((q) => q.severity === 'warn') ? 'warn' : 'pass', findings: f, validFrom: null, validUntil: x.validUntil };
}

export type SupplierStatus = 'ok' | 'expiring' | 'issues' | 'expired' | 'missing' | 'review' | 'none';
export const STATUS_LABEL: Record<SupplierStatus, string> = { ok: 'בתוקף', expiring: 'מסתיים בקרוב', issues: 'לא עומד בדרישות', expired: 'פג תוקף', missing: 'חסר מסמך', review: 'ממתין לבדיקה', none: 'אין דרישות' };

export interface DocRow { id: string; kind: 'insurance' | 'tax' | 'other'; label: string | null; status: string; extraction: Extraction | null; findings: Finding[]; valid_until: string | null }
export interface Issue extends Finding { doc: string }
export interface SupplierState { status: SupplierStatus; issues: Issue[]; nextExpiry: string | null }
const DOC_LEVEL = new Set(['consent_only', 'wrong_doc', 'holder', 'insured_id', 'unsigned']);

/** Several certificates may together satisfy the requirement (separate insurers, early renewals). Newest first. */
export function mergeCertificates(docs: Extraction[], spec: Spec, ctx: Context): Extraction | null {
  if (!docs.length) return null;
  const good = docs.filter((d) => !checkInsurance(d, spec, ctx).findings.some((f) => DOC_LEVEL.has(f.code)));
  if (!good.length) return docs[0]!;
  return { ...good[0]!, policies: good.flatMap((d) => d.policies) };
}

/** Rolls all of a supplier's documents (newest first) into one status. */
export function assess(spec: Spec | null, ctx: Context, docs: DocRow[]): SupplierState {
  if (!spec || (!spec.policies.length && !spec.requireTax && !spec.otherDocs.length)) return { status: 'none', issues: [], nextExpiry: null };
  const issues: Issue[] = [], seen = new Set<SupplierStatus>();
  let nextExpiry: string | null = null;
  const consider = (name: string, mine: DocRow[], evaluate: (checked: DocRow[]) => CheckResult) => {
    const checked = mine.filter((d) => d.status === 'checked'), waiting = mine.find((d) => d.status !== 'checked' && d.status !== 'rejected');
    const res = checked.length ? evaluate(checked) : null;
    if (res && res.verdict !== 'fail') {
      if (res.validUntil && (!nextExpiry || res.validUntil < nextExpiry)) nextExpiry = res.validUntil;
      if (res.validUntil && res.validUntil <= addDays(ctx.today, EXPIRY_WARN_DAYS)) seen.add('expiring');
      issues.push(...res.findings.filter((f) => f.severity === 'warn').map((f) => ({ ...f, doc: name })));
      return;
    }
    if (waiting) { seen.add('review'); issues.push({ doc: name, code: 'waiting', severity: 'info', title: waiting.status === 'needs_review' ? 'ממתין לאישור שלכם' : 'בבדיקה', detail: '' }); return; }
    if (!res) { seen.add('missing'); issues.push({ doc: name, code: 'missing_doc', severity: 'fail', title: `חסר: ${name}`, detail: 'לא התקבל מסמך.', fix: `יש להעביר ${name}.` }); return; }
    if (res.validUntil && (!nextExpiry || res.validUntil < nextExpiry)) nextExpiry = res.validUntil;
    const fails = res.findings.filter((f) => f.severity === 'fail');
    seen.add(fails.every((f) => /expired/.test(f.code)) ? 'expired' : 'issues');
    issues.push(...res.findings.filter((f) => f.severity !== 'info').map((f) => ({ ...f, doc: name })));
  };
  if (spec.policies.length) consider('אישור קיום ביטוחים', docs.filter((d) => d.kind === 'insurance'), (c) => checkInsurance(mergeCertificates(c.map((d) => d.extraction!), spec, ctx)!, spec, ctx));
  if (spec.requireTax) consider('אישור ניהול ספרים וניכוי מס', docs.filter((d) => d.kind === 'tax'), (c) => c.map((d) => checkTax(d.extraction!, ctx)).sort((a, b) => Number(a.verdict === 'fail') - Number(b.verdict === 'fail') || (b.validUntil ?? '').localeCompare(a.validUntil ?? ''))[0]!);
  for (const o of spec.otherDocs) consider(o.label, docs.filter((d) => d.kind === 'other' && d.label === o.label), (c) => c.map((d) => checkOther(d.extraction, ctx)).sort((a, b) => (b.validUntil ?? '9').localeCompare(a.validUntil ?? '9'))[0]!);
  const status = (['expired', 'issues', 'missing', 'review', 'expiring'] as const).find((s) => seen.has(s)) ?? 'ok';
  return { status, issues, nextExpiry };
}
/** Free-form documents are only tracked for expiry; a person confirms their content. */
export function checkOther(x: Extraction | null, ctx: Context): CheckResult {
  const until = x?.validUntil ?? null;
  const findings: Finding[] = until && until < ctx.today ? [{ code: 'other_expired', severity: 'fail', title: 'המסמך פג', detail: `היה בתוקף עד ${fmtDate(until)}.`, fix: 'יש להעביר מסמך מעודכן.' }]
    : until && daysBetween(ctx.today, until) <= EXPIRY_WARN_DAYS ? [{ code: 'other_expiring', severity: 'warn', title: 'המסמך מסתיים בקרוב', detail: `בתוקף עד ${fmtDate(until)}.`, fix: 'יש להעביר מסמך מעודכן לפני מועד הסיום.' }] : [];
  return { verdict: findings[0]?.severity === 'fail' ? 'fail' : findings.length ? 'warn' : 'pass', findings, validFrom: null, validUntil: until };
}
