import { config, integrations } from '../config.ts';
import { audit, many, one, run, tx, type Q } from '../db.ts';
import { planOf, price } from '../domain/plans.ts';
import { addDays, addMonths, decryptStr, encryptStr, fmtDate, fmtMoney, randomToken, sha256, today } from '../util.ts';
import { captureError } from './errors.ts';
import { queueMail } from './mail.ts';

type Row = Record<string, any>;
export const DUE_DAYS = 7, SUSPEND_AFTER = 14, INVOICE_AHEAD = 7;

// ---------- Cardcom (cards + Bit). Shapes follow API v11 as used by public SDKs; needs a live-terminal check before launch. ----------
async function cardcom(path: string, body: Record<string, unknown>): Promise<Row> {
  const res = await fetch(`${config.cardcom.baseUrl}/api/v11/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ TerminalNumber: config.cardcom.terminal, ApiName: config.cardcom.apiName, ...body }), signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`Cardcom ${path} HTTP ${res.status}`);
  return (await res.json()) as Row;
}
const shekels = (agorot: number) => agorot / 100;
const describe = (c: Row) => `בתוקף, מסלול ${planOf(c.plan).name}, ${fmtDate(c.period_start)} עד ${fmtDate(c.period_end)}`;
const document = (c: Row, org: Row) => config.cardcom.documents ? { Document: { DocumentTypeToCreate: config.cardcom.documentType, Name: org.name, Email: org.billing_email, TaxId: org.tax_id ?? undefined, IsSendByEmail: true, Language: 'he', ExternalId: String(c.no), IsVatFree: config.business.vatRate === 0, Products: [{ Description: describe(c), UnitCost: shekels(c.total), Quantity: 1 }] } } : {};

export async function startCheckout(chargeId: string, method: 'card' | 'bit') {
  const c = await one('select * from charges where id=$1', [chargeId]), org = c && (await one('select * from orgs where id=$1', [c.org_id]));
  if (!c || !org || c.status !== 'open') throw new Error('charge is not open');
  // A previous page may have been paid moments ago; never open a second one before checking.
  if (await verifyCardcom(c.id)) return null;
  const r = await cardcom('LowProfile/Create', {
    Operation: method === 'card' ? 'ChargeAndCreateToken' : 'ChargeOnly', Amount: shekels(c.total), ReturnValue: c.id, ISOCoinId: 1, Language: 'he', ProductName: describe(c),
    SuccessRedirectUrl: `${config.appUrl}/app/billing/return?c=${c.id}`, FailedRedirectUrl: `${config.appUrl}/app/billing/return?c=${c.id}`, WebHookUrl: `${config.appUrl}/hooks/cardcom`, ...document(c, org),
  });
  if (r.ResponseCode !== 0 || !r.LowProfileId || !r.Url) throw new Error(`Cardcom create failed (${r.ResponseCode})`);
  await run('insert into checkouts(provider_id,charge_id,op) values($1,$2,$3)', [r.LowProfileId, c.id, method]);
  return String((method === 'bit' && r.UrlToBit) || r.Url);
}

/** Asks Cardcom directly about every page opened for this charge. Redirects and webhooks only trigger this; their contents are never trusted. */
export async function verifyCardcom(chargeId: string): Promise<boolean> {
  for (const k of await many(`select * from checkouts where charge_id=$1 and not settled and created_at>now()-interval '14 days' order by created_at`, [chargeId])) await verifyCheckout(k);
  return (await one('select status from charges where id=$1', [chargeId]))?.status === 'paid';
}
async function verifyCheckout(k: Row) {
  const c = (await one('select * from charges where id=$1', [k.charge_id]))!;
  const r = await cardcom('LowProfile/GetLpResult', { LowProfileId: k.provider_id });
  const t = r.TranzactionInfo ?? {}, txId = t.TranzactionId ?? r.TranzactionId;
  if (r.ResponseCode !== 0 || t.ResponseCode !== 0 || !txId) return;
  const amountOk = Math.round(Number(t.Amount) * 100) === c.total, refOk = r.ReturnValue === c.id, terminalOk = Number(r.TerminalNumber ?? t.TerminalNumber) === config.cardcom.terminal, currencyOk = t.CoinId == null || Number(t.CoinId) === 1;
  if (!amountOk || !refOk || !terminalOk || !currencyOk) { await captureError(new Error('Cardcom result does not match the charge'), { kind: 'billing', route: 'verify' }); return; }
  await settle(c.id, { source: 'cardcom', externalId: String(txId), amount: c.total, matchedBy: 'provider', evidence: { transaction: txId, approval: t.ApprovalNumber, document: r.DocumentInfo?.DocumentNumber }, documentUrl: r.DocumentInfo?.DocumentUrl ?? null });
  await run('update checkouts set settled=true where provider_id=$1', [k.provider_id]);
  const token = r.TokenInfo?.Token as string | undefined;
  if (k.op === 'card' && token && r.TokenInfo.CardMonth && r.TokenInfo.CardYear) {
    const exp = `${String(r.TokenInfo.CardMonth).padStart(2, '0')}${String(r.TokenInfo.CardYear).slice(-2)}`;
    await run(`update orgs set pay_method='card', card_token=$2, card_exp=$3, card_last4=$4 where id=$1`, [c.org_id, encryptStr(token), exp, String(t.Last4CardDigitsString ?? t.Last4CardDigits ?? '').slice(-4).padStart(4, '0')]);
  }
}
export const chargeByCheckout = (providerId: string) => one<{ charge_id: string }>('select charge_id from checkouts where provider_id=$1', [providerId]);

/** Charges a saved card. The transaction key is stored first, so an interrupted attempt is retried with the same key and cannot charge twice. */
export async function chargeSavedCard(chargeId: string): Promise<'paid' | 'declined'> {
  const c = (await one('select * from charges where id=$1', [chargeId]))!, org = (await one('select * from orgs where id=$1', [c.org_id]))!;
  if (c.status === 'paid') return 'paid';
  if (!org.card_token) return 'declined';
  const key = c.attempt_key ?? `${c.no}-${c.attempts + 1}-${randomToken(6)}`;
  if (!c.attempt_key) await run('update charges set attempt_key=$2 where id=$1', [c.id, key]);
  const r = await cardcom('Transactions/Transaction', { Amount: shekels(c.total), ExternalUniqTranId: key, ExternalUniqUniqTranIdResponse: true, NumOfPayments: 1, ISOCoinId: 1, Token: decryptStr(org.card_token), CardExpirationMMYY: org.card_exp, ...document(c, org) });
  if (r.ResponseCode === 0 && r.TranzactionId && Math.round(Number(r.Amount) * 100) === c.total) {
    await settle(c.id, { source: 'cardcom', externalId: String(r.TranzactionId), amount: c.total, matchedBy: 'provider', evidence: { transaction: r.TranzactionId, approval: r.ApprovalNumber, document: r.DocumentNumber, key }, documentUrl: r.DocumentUrl ?? null });
    return 'paid';
  }
  await run('update charges set attempts=attempts+1, attempt_key=null, last_error=$2 where id=$1', [c.id, `${r.ResponseCode}: ${String(r.Description ?? '').slice(0, 200)}`]);
  return 'declined';
}

// ---------- ledger ----------
export interface Settlement { source: 'cardcom' | 'bank'; externalId: string; amount: number; matchedBy: string; evidence: unknown; documentUrl?: string | null }
/** The only place where a charge becomes paid. Requires evidence, checks the amount, and is idempotent. */
export async function settle(chargeId: string, s: Settlement, outer?: Q) {
  const work = async (q: Q) => {
    const c = await one('select * from charges where id=$1 for update', [chargeId], q);
    if (!c) throw new Error('unknown charge');
    if (s.amount !== c.total) throw new Error('payment amount does not match the charge');
    const p = await one('insert into payments(org_id,charge_id,source,external_id,amount,evidence,matched_by) values($1,$2,$3,$4,$5,$6,$7) on conflict(source,external_id) do nothing returning id', [c.org_id, c.id, s.source, s.externalId, s.amount, JSON.stringify(s.evidence), s.matchedBy], q);
    if (!p) { if (c.status === 'paid') return false; throw new Error('this payment was already used for another charge'); }
    const other = c.status === 'paid' ? c : await one(`select * from charges where org_id=$1 and period_start=$2 and status<>'void' and id<>$3 for update`, [c.org_id, c.period_start, c.id], q);
    if (other?.status === 'paid') {
      // Real money for a period that is already paid: keep the record and alert the owner so it can be refunded.
      await run('update payments set charge_id=null, matched_by=$2 where id=$1', [p.id, `duplicate_of:${c.no}`], q);
      await queueMail({ kind: 'owner_alert', to: config.adminEmail || config.business.email || 'owner@localhost', dedupe: `dup:${p.id}`, subject: `תשלום כפול לדרישה ${c.no}`, heading: 'התקבל תשלום כפול', lines: [`התקבלו ${fmtMoney(s.amount)} (${s.source} ${s.externalId}) עבור תקופה שכבר שולמה. יש לבדוק החזר ללקוח.`] }, q);
      return false;
    }
    if (other) await run(`update charges set status='void' where id=$1`, [other.id], q);
    await run(`update charges set status='paid', paid_at=now(), paid_via=$2, document_url=$3, attempt_key=null where id=$1`, [c.id, s.source, s.documentUrl ?? null], q);
    await run(`update orgs set status='active', plan=$2, cycle=$3, period_end=$4, pay_method=case when pay_method='none' then 'bank' else pay_method end where id=$1`, [c.org_id, c.plan, c.cycle, c.period_end], q);
    const org = (await one('select name,billing_email from orgs where id=$1', [c.org_id], q))!;
    await queueMail({ kind: 'payment_received', orgId: c.org_id, to: org.billing_email, dedupe: `paid:${c.id}`, subject: `התשלום התקבל: דרישת תשלום ${c.no}`, heading: 'התשלום התקבל, תודה', lines: [`קיבלנו ${fmtMoney(c.total)} עבור ${describe(c)}.`, s.source === 'cardcom' && config.cardcom.documents ? 'מסמך חשבונאי נשלח בנפרד מחברת הסליקה.' : 'מסמך חשבונאי יישלח בנפרד.'], cta: { label: 'צפייה בחיובים', url: `${config.appUrl}/app/billing` } }, q);
    return true;
  };
  const changed = outer ? await work(outer) : await tx(work);
  if (changed) await audit(null, 'system', 'charge.paid', chargeId, { source: s.source });
  return changed;
}

async function insertCharge(orgId: string, plan: string, cycle: string, start: string, due: string, q: Q) {
  const no = (await one<{ n: number }>(`select nextval('charge_no') n`, [], q))!.n, p = price(plan, cycle), end = addDays(addMonths(start, cycle === 'annual' ? 12 : 1), -1);
  return one(`insert into charges(no,org_id,plan,cycle,period_start,period_end,net,vat,total,due,reference) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) on conflict do nothing returning *`, [no, orgId, plan, cycle, start, end, p.net, p.vat, p.total, due, `BT${no}`], q);
}
/** Customer picks a plan: replaces any unpaid charge with one for the chosen plan. */
export async function choosePlan(orgId: string, plan: string, cycle: string) {
  return tx(async (q) => {
    const org = (await one('select * from orgs where id=$1 for update', [orgId], q))!;
    const start = org.period_end && org.period_end >= today() ? addDays(org.period_end, 1) : today();
    if (await one(`select 1 from charges where org_id=$1 and status='open' and attempt_key is not null`, [orgId], q)) throw new Error('a card charge is in progress');
    await run(`update charges set status='void' where org_id=$1 and status='open'`, [orgId], q);
    return (await insertCharge(orgId, plan, cycle, start, start > today() ? start : addDays(today(), DUE_DAYS), q))!;
  });
}

/** Daily: renewals, saved-card charges, reminders, suspension. Safe to run repeatedly. */
export async function billingRun() {
  const t = today();
  for (const org of await many(`select * from orgs where status<>'canceled'`)) {
    try { await billOrg(org, t); } catch (e) { await captureError(e, { kind: 'billing', route: 'run' }); }
  }
}
async function billOrg(org: Row, t: string) {
  if (integrations.cardcom) for (const k of await many(`select distinct k.charge_id from checkouts k join charges c on c.id=k.charge_id where c.org_id=$1 and c.status='void' and not k.settled and k.created_at>now()-interval '14 days'`, [org.id])) await verifyCardcom(k.charge_id);
  const url = `${config.appUrl}/app/billing`;
  if (org.cancel_at_end) {
    const end = org.period_end ?? org.trial_ends;
    if (end < t) { await run(`update orgs set status='canceled' where id=$1`, [org.id]); await run(`update charges set status='void' where org_id=$1 and status='open' and attempt_key is null`, [org.id]); }
    return;
  }
  if (org.status === 'trialing') {
    if (org.trial_ends < t) {
      await run(`update orgs set status='suspended' where id=$1`, [org.id]);
      await queueMail({ kind: 'trial_ended', orgId: org.id, to: org.billing_email, dedupe: `trial_end:${org.id}`, subject: 'תקופת הניסיון הסתיימה', heading: 'תקופת הניסיון הסתיימה', lines: ['הנתונים שמורים ואפשר לצפות בהם ולייצא אותם. הבדיקות והתזכורות לספקים נעצרו עד לבחירת מסלול.'], cta: { label: 'בחירת מסלול', url } });
    } else for (const left of [5, 1]) if (addDays(t, left) === org.trial_ends)
      await queueMail({ kind: 'trial_ending', orgId: org.id, to: org.billing_email, dedupe: `trial:${org.id}:${left}`, subject: left === 1 ? 'תקופת הניסיון מסתיימת מחר' : `נשארו ${left} ימים לתקופת הניסיון`, heading: left === 1 ? 'תקופת הניסיון מסתיימת מחר' : `נשארו ${left} ימים`, lines: ['כדי שהבדיקות והתזכורות לספקים ימשיכו ברצף, צריך לבחור מסלול. לא מתבצע חיוב אוטומטי בסוף הניסיון.'], cta: { label: 'בחירת מסלול', url } });
  }
  if (org.period_end && ['active', 'past_due'].includes(org.status) && addDays(t, INVOICE_AHEAD) >= org.period_end) {
    const start = addDays(org.period_end, 1);
    if (!(await one(`select 1 from charges where org_id=$1 and period_start=$2 and status<>'void'`, [org.id, start]))) {
      const c = await tx((q) => insertCharge(org.id, org.plan, org.cycle, start, start, q));
      if (c) await queueMail({ kind: 'charge_opened', orgId: org.id, to: org.billing_email, dedupe: `open:${c.id}`, subject: `דרישת תשלום ${c.no}: ${fmtMoney(c.total)}`, heading: `${fmtMoney(c.total)} עד ${fmtDate(c.due)}`, lines: [describe(c), org.pay_method === 'card' ? `נחייב את הכרטיס שמסתיים ב-${org.card_last4} בתאריך ${fmtDate(start)}. אין צורך בפעולה.` : `אפשר לשלם בקישור. בהעברה בנקאית יש לציין את האסמכתא ${c.reference}.`, 'זו דרישת תשלום ואינה חשבונית מס.'], cta: { label: org.pay_method === 'card' ? 'צפייה בחיוב' : 'לתשלום', url } });
    }
  }
  for (const c of await many(`select * from charges where org_id=$1 and status='open' order by period_start`, [org.id])) {
    if (integrations.cardcom && (await verifyCardcom(c.id))) continue;
    // First payments are only ever made by the customer; renewals may use the saved card.
    if (org.pay_method === 'card' && org.card_token && integrations.cardcom && org.period_end && c.period_start <= t && c.attempts < 4 && t >= addDays(c.period_start, [0, 2, 5, 9][c.attempts]!)) {
      if ((await chargeSavedCard(c.id)) === 'paid') continue;
      await queueMail({ kind: 'card_declined', orgId: org.id, to: org.billing_email, dedupe: `declined:${c.id}:${c.attempts}`, subject: 'חיוב הכרטיס לא הצליח', heading: 'חיוב הכרטיס לא הצליח', lines: [`ניסינו לחייב ${fmtMoney(c.total)} בכרטיס שמסתיים ב-${org.card_last4} והחיוב נדחה.`, 'אפשר לעדכן כרטיס או לשלם בדרך אחרת. השירות ממשיך לפעול בינתיים.'], cta: { label: 'עדכון תשלום', url } });
    }
    if (!org.period_end) continue; // an abandoned first checkout is not a debt
    const late = Math.round((Date.parse(t) - Date.parse(c.due)) / 864e5);
    if (late > 0 && org.status === 'active') await run(`update orgs set status='past_due' where id=$1 and status='active'`, [org.id]);
    for (const d of [1, 5, 10]) if (late >= d && (d === 10 || late < { 1: 5, 5: 10 }[d]!))
      await queueMail({ kind: 'payment_reminder', orgId: org.id, to: org.billing_email, dedupe: `late:${c.id}:${d}`, subject: `תזכורת: דרישת תשלום ${c.no} עדיין פתוחה`, heading: `דרישת תשלום ${c.no} עדיין פתוחה`, lines: [`${fmtMoney(c.total)} עבור ${describe(c)}. המועד לתשלום היה ${fmtDate(c.due)}.`, 'אם שילמתם בימים האחרונים בהעברה בנקאית, ייתכן שהיא עוד לא נקלטה אצלנו.', ...(d === 10 ? [`אם התשלום לא יוסדר עד ${fmtDate(addDays(c.due, SUSPEND_AFTER))}, הבדיקות והתזכורות לספקים ייעצרו. הנתונים יישמרו.`] : [])], cta: { label: 'לתשלום', url } });
    if (late > SUSPEND_AFTER && org.status !== 'suspended') {
      await run(`update orgs set status='suspended' where id=$1`, [org.id]);
      await queueMail({ kind: 'suspended', orgId: org.id, to: org.billing_email, dedupe: `susp:${c.id}`, subject: 'השירות הושהה עד להסדרת התשלום', heading: 'השירות הושהה', lines: ['הנתונים שמורים ואפשר לצפות בהם ולייצא אותם. השירות חוזר מיד כשהתשלום נקלט.'], cta: { label: 'לתשלום', url } });
    }
  }
}

/** Customer-requested erasure. Payment records stay, because they are accounting documents; everything else goes. */
export async function deleteOrg(orgId: string) {
  await tx(async (q) => {
    if (!(await one('select 1 from payments where org_id=$1 limit 1', [orgId], q))) {
      await run('update bank_lines set suggestion=null where suggestion in(select id from charges where org_id=$1)', [orgId], q);
      await run('delete from charges where org_id=$1', [orgId], q); await run('delete from orgs where id=$1', [orgId], q); return;
    }
    for (const t of ['suppliers', 'profiles', 'emails', 'tickets', 'conversations', 'tokens', 'audit', 'users']) await run(`delete from ${t} where org_id=$1`, [orgId], q);
    await run(`update charges set status='void' where org_id=$1 and status='open'`, [orgId], q);
    await run(`update orgs set status='canceled', cancel_at_end=true, card_token=null, card_exp=null, card_last4=null, phone=null, billing_email='deleted', holder_names='{}' where id=$1`, [orgId], q);
  });
  await audit(null, 'user', 'org.deleted', orgId);
}

// ---------- bank transfers ----------
export interface BankLine { date: string; amount: number; description: string; externalId?: string }
export function parseCsv(text: string): string[][] {
  const rows: string[][] = []; let row: string[] = [], cell = '', quoted = false;
  const src = text.replace(/^\uFEFF/, ''), sep = (src.split('\n')[0]!.match(/\t/g) ?? []).length > 1 ? '\t' : ',';
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]!;
    if (quoted) { if (ch === '"') { if (src[i + 1] === '"') { cell += '"'; i++; } else quoted = false; } else cell += ch; }
    else if (ch === '"' && cell === '') quoted = true;
    else if (ch === sep) { row.push(cell); cell = ''; }
    else if (ch === '\n') { row.push(cell.replace(/\r$/, '')); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell || row.length) { row.push(cell.replace(/\r$/, '')); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim()));
}
/** Reads a bank statement export: finds the date, credit and description columns by their Hebrew or English headers. */
export function parseStatement(text: string): BankLine[] {
  const rows = parseCsv(text), H = { date: /תאריך|date/i, credit: /זכות|credit/i, amount: /^(סכום|amount)/i, desc: /תיאור|תאור|פרטים|פעולה|אסמכתא|הערה|description|details|reference|memo/i };
  const hi = rows.findIndex((r) => r.some((c) => H.date.test(c)) && r.some((c) => H.credit.test(c) || H.amount.test(c.trim())));
  if (hi < 0) throw new Error('לא נמצאה שורת כותרות עם תאריך וזכות');
  const head = rows[hi]!.map((c) => c.trim()), di = head.findIndex((c) => H.date.test(c)), ci = head.findIndex((c) => H.credit.test(c)), ai = ci >= 0 ? ci : head.findIndex((c) => H.amount.test(c)), dx = head.flatMap((c, i) => (H.desc.test(c) && i !== di ? [i] : []));
  const out: BankLine[] = [];
  for (const r of rows.slice(hi + 1)) {
    const m = (r[di] ?? '').trim().match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})$/), iso = (r[di] ?? '').trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
    const amount = Math.round(Number((r[ai] ?? '').replace(/[₪,\s]/g, '')) * 100);
    if ((!m && !iso) || !(amount > 0)) continue;
    out.push({ date: iso ? iso[0] : `${m![3]!.length === 2 ? `20${m![3]}` : m![3]}-${m![2]!.padStart(2, '0')}-${m![1]!.padStart(2, '0')}`, amount, description: dx.map((i) => (r[i] ?? '').trim()).filter(Boolean).join(' | ').slice(0, 300) });
  }
  return out;
}
/** Exact reference + exact amount settles automatically. Anything less certain is only suggested to the owner. */
export async function ingestBank(lines: BankLine[]) {
  const seen = new Map<string, number>(), res = { matched: 0, suggested: 0, unmatched: 0, known: 0 };
  for (const l of lines) {
    const base = l.externalId ?? `${l.date}|${l.amount}|${l.description}`, nth = (seen.get(base) ?? 0) + 1; seen.set(base, nth);
    const id = sha256(`${base}|${l.externalId ? 1 : nth}`);
    if (await one('select 1 from bank_lines where id=$1', [id])) { res.known++; continue; }
    const refs = [...l.description.toUpperCase().matchAll(/BT\s?-?(\d{4,})/g)].map((m) => `BT${m[1]}`);
    const byRef = refs.length ? await one(`select id,total,status from charges where reference=any($1) order by status='open' desc limit 1`, [refs]) : undefined;
    let status: 'matched' | 'suggested' | 'unmatched' = 'unmatched', charge: string | null = null, suggestion: string | null = null;
    if (byRef?.status === 'open' && byRef.total === l.amount) { status = 'matched'; charge = byRef.id; }
    else if (byRef?.status === 'open') { status = 'suggested'; suggestion = byRef.id; }
    else { const same = await many(`select id from charges where status='open' and total=$1`, [l.amount]); if (same.length === 1) { status = 'suggested'; suggestion = same[0]!.id; } }
    await tx(async (q) => {
      if (status === 'matched') await settle(charge!, { source: 'bank', externalId: id, amount: l.amount, matchedBy: 'reference', evidence: l }, q);
      await run('insert into bank_lines(id,date,amount,description,status,charge_id,suggestion) values($1,$2,$3,$4,$5,$6,$7)', [id, l.date, l.amount, l.description, status, charge, suggestion], q);
    });
    res[status]++;
  }
  return res;
}
export async function confirmBankLine(lineId: string, admin: string) {
  await tx(async (q) => {
    const l = await one(`select * from bank_lines where id=$1 and status='suggested' for update`, [lineId], q);
    if (!l) throw new Error('not a suggested line');
    await settle(l.suggestion, { source: 'bank', externalId: l.id, amount: l.amount, matchedBy: `admin:${admin}`, evidence: { date: l.date, amount: l.amount, description: l.description } }, q);
    await run(`update bank_lines set status='matched', charge_id=suggestion where id=$1`, [lineId], q);
  });
}
