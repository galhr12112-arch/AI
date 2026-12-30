/** A contractor's quote as data, and a reader for plain text (pasted text or the text layer of a PDF). */
export interface Line { t: string; qty: number | null; unit: string; price: number | null; total: number | null }
export interface Pay { t: string; pct: number | null }
export interface Quote { contractor: string; license: string; lines: Line[]; total: number | null; vat: "in" | "out" | "?"; pay: Pay[]; notes: string }
export const VAT = 0.18;

const HEB = /[\u05d0-\u05ea]/;
const tidy = (s: string) => s.replace(/[\0\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "").replace(/[״“”]|''/g, '"').replace(/[׳’‘`]/g, "'").replace(/[\u00a0\t]/g, " ").replace(/[–—−]/g, "-").trim();

/** Some PDFs store Hebrew letters in the order they look, not the order they are read. Final letters at word starts give it away. */
export function fixVisual(text: string): string {
  const words = text.match(/[\u05d0-\u05ea]{2,}/g) ?? [];
  const wrong = words.filter((w) => /^[םןץףך]/.test(w)).length, right = words.filter((w) => /[םןץףך]$/.test(w)).length;
  if (wrong <= right) return text;
  return text.split("\n").map((l) => (HEB.test(l) ? [...l].reverse().join("").replace(/[\d.,%:/-]*\d[\d.,%:/-]*|[A-Za-z][A-Za-z0-9.@_-]*/g, (m) => [...m].reverse().join("")).replace(/[()]/g, (c) => (c === "(" ? ")" : "(")) : l)).join("\n");
}

const UNIT = `מ"ר|מ'ר|מטר רבוע|מטרים רבועים|מ"א|מטר רץ|מטר|מ'|נקודות|נקודה|נק'|יחידות|יחידה|יח'?|קומפלט|קומפ'?|חדרים`;
const NUM = String.raw`\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?`;
const n = (s: string) => Number(s.replace(/,/g, ""));
const TOTAL = /סה"?כ|סך הכו?ל|לתשלום|מחיר סופי|מחיר כולל/;
const VAT_OUT = /(?:לא|אינו|אינם|ללא|לפני|בתוספת|ועוד|פלוס|\+)\s*(?:כוללי?ם?\s*)?מע"?מ/;
const VAT_IN = /כולל(?:ים|ת)?\s*(?:את ה)?מע"?מ/;
const PAYWORD = /תשלום|מקדמה|חתימה|סיום|גמר|תחילת|התחלת|מסירה|לאחר|אחרי|שלב|יתרה/;
const same = (a: number, b: number) => Math.abs(a - b) <= Math.max(1, Math.abs(b) * 0.005);

export function parseText(input: string): Quote {
  const q: Quote = { contractor: "", license: "", lines: [], total: null, vat: "?", pay: [], notes: "" };
  const notes: string[] = [], totals: { v: number; vat: "in" | "out" | "?" }[] = [];
  let vatLine = false;
  const rows = fixVisual(input.slice(0, 40_000)).split(/\r?\n/).map(tidy).filter(Boolean).slice(0, 400);
  rows.forEach((row, i) => {
    const lic = /(?:קבלן רשום|רישיון|רשם הקבלנים)[^\d]{0,14}(\d{3,7})/.exec(row);
    if (lic) { q.license = lic[1]; if (!/₪|ש"ח/.test(row)) { if (!q.contractor && lic.index > 3) q.contractor = row.slice(0, lic.index).replace(/[\s,|-]+$/, ""); return; } }
    const out = VAT_OUT.test(row), inn = !out && VAT_IN.test(row);
    // Payment terms, possibly several on one row
    const pcts = [...row.matchAll(/(\d{1,3}(?:\.\d+)?)\s*%/g)].filter((m) => !/מע"?מ|הנחה/.test(row.slice(Math.max(0, m.index - 8), m.index + m[0].length + 8)));
    if (pcts.length && (PAYWORD.test(row) || pcts.length > 1) && pcts.every((m) => n(m[1]) <= 100)) {
      const parts = row.replace(/^.*?(?:תנאי|לוח) תשלום(?:ים)?\s*[:-]?\s*/, "").split(/(?<=\S)[,;+]\s*(?=[^,;+]*\d{1,3}(?:\.\d+)?\s*%)/);
      if (parts.length === pcts.length) parts.forEach((t) => q.pay.push({ t: t.trim(), pct: n(/(\d{1,3}(?:\.\d+)?)\s*%/.exec(t)![1]) }));
      else pcts.forEach((m) => q.pay.push({ t: row, pct: n(m[1]) }));
      return;
    }
    if (/^(?:[^\d]*[\s:|])?(?:טל|טלפון|נייד|פלאפון|פקס|ח\.?פ|ע\.מ|עוסק מורשה|עוסק פטור|ת\.?ז|תאריך(?! (?:ה)?(?:התחל|תחיל|סיום|גמר|מסיר))|מייל|אימייל|כתובת)[.'\s:]/.test(row) && !/₪|ש"ח/.test(row) || /\b0\d{1,2}-?\d{7}\b|@/.test(row)) { if (i > 0 || /\d{5}/.test(row)) return; }
    const body = row.replace(/^\s*(?:\d{1,2}[.)]\s+|[-•*·]\s*)/, "");
    // The number that counts something, and the numbers that are money
    const qm = new RegExp(`(${NUM})\\s*(${UNIT})(?![\\u05d0-\\u05ea])`).exec(body);
    const rest = (qm ? body.slice(0, qm.index) + " ".repeat(qm[0].length) + body.slice(qm.index + qm[0].length) : body).replace(/\d{1,2}[./]\d{1,2}[./]\d{2,4}|\d+(?:\.\d+)?\s*(?:%|ס"מ|מ"מ|חודשים|חודש|שנים|שנה|שבועות|ימים|ימי|שעות|ליטר|קומה)|\d+\s*[x×*]\s*\d+/g, (m) => " ".repeat(m.length));
    let money = [...rest.matchAll(new RegExp(`(${NUM})(\\s*(?:₪|ש"?ח|שקלים|שקל))?`, "g"))].map((m) => ({ v: n(m[1]), sure: Boolean(m[2]) || m[1].includes(","), at: m.index }));
    if (/מע"?מ/.test(row) && !TOTAL.test(row) && !out && !inn && money.length) { vatLine = true; return; }
    if (TOTAL.test(row) && money.some((x) => x.v >= 100)) { totals.push({ v: money.filter((x) => x.v >= 100).at(-1)!.v, vat: out ? "out" : inn ? "in" : "?" }); return; }
    if (out || inn) q.vat = out ? "out" : q.vat === "?" ? "in" : q.vat;
    let qty = qm ? n(qm[1]) : null, unit = qm?.[2] ?? "";
    // "35 250 8750": a table row that lost its columns
    if (qty === null && money.length >= 3) { const [a, b, c] = money.slice(-3); if (same(a.v * b.v, c.v)) { qty = a.v; money = [b, c]; } }
    const cash = money.filter((x) => x.sure || x.v >= 50);
    const cut = (from: string, m: { index: number; 0: string }) => from.slice(0, m.index) + " ".repeat(m[0].length) + from.slice(m.index + m[0].length);
    let text = qm && cash.length && !/חדר/.test(qm[2]) ? cut(body, qm) : body;
    for (const m of rest.matchAll(new RegExp(`(?:${NUM})(?:\\s*(?:₪|ש"?ח|שקלים|שקל))?`, "g"))) if (cash.some((c) => c.at === m.index) || (money.length < 3 && qty !== null && !qm)) text = cut(text, m);
    if (!cash.length || !HEB.test(body)) {
      if (!q.contractor && i < 3 && HEB.test(row) && row.length < 60 && !/הצעת מחיר|לכבוד|שיפוץ/.test(row)) q.contractor = row; else notes.push(row);
      return;
    }
    const per = new RegExp(`(?:^|\\s)(?:ל-?|/)\\s*(?:מ"ר|מטר|נקודה|יחידה|יח')`).test(body);
    if (per && qty === null && totals.length) { notes.push(row); return; }
    let price: number | null = null, total: number | null = null;
    if (cash.length > 1) { price = cash.at(-2)!.v; total = cash.at(-1)!.v; if (qty === null && !same(price, total)) price = null; }
    else if (per && qty !== null) { price = cash[0].v; total = Math.round(price * qty); }
    else if (per) price = cash[0].v;
    else total = cash[0].v;
    const t = text.replace(/(^|\s)(?:ל-?|\/)\s*(?:מ"ר|מטר|נקודה|יחידה|יח'?)(?=\s|$)/g, " ").replace(/\s{2,}/g, " ").replace(/^[\s:|,.=-]+|[\s:|,.=-]+$/g, "").trim();
    q.lines.push({ t: (t || body).slice(0, 300), qty, unit, price, total });
  });
  const pick = totals.filter((t) => t.vat === "in").at(-1) ?? totals.at(-1);
  if (pick) { q.total = pick.v; if (pick.vat !== "?") q.vat = pick.vat; else if (vatLine) q.vat = "in"; }
  q.notes = notes.join("\n").slice(0, 8000);
  return q;
}

const num = (v: unknown, max = 1e8) => { const x = typeof v === "number" ? v : Number(String(v ?? "").replace(/[₪,\s]/g, "") || NaN); return Number.isFinite(x) && x >= 0 && x <= max ? Math.round(x * 100) / 100 : null; };
/** Makes anything (a form, a model's answer) into a safe Quote. */
export function cleanQuote(o: any): Quote {
  const s = (v: unknown, m: number) => (typeof v === "string" ? tidy(v).slice(0, m) : "");
  return {
    contractor: s(o.contractor, 80), license: s(o.license, 20), total: num(o.total) || null, vat: ["in", "out"].includes(o.vat) ? o.vat : "?",
    lines: (Array.isArray(o.lines) ? o.lines : []).slice(0, 150).map((l: any) => ({ t: s(l.t, 300), qty: num(l.qty, 1e5), unit: s(l.unit, 20), price: num(l.price), total: num(l.total) })).filter((l: Line) => l.t),
    pay: (Array.isArray(o.pay) ? o.pay : []).slice(0, 12).map((p: any) => ({ t: s(p.t, 200), pct: num(p.pct, 100) })).filter((p: Pay) => p.t || p.pct),
    notes: (typeof o.notes === "string" ? o.notes : "").split("\n").map(tidy).filter(Boolean).join("\n").slice(0, 8000),
  };
}
export const sumLines = (x: Quote) => x.lines.reduce((a, l) => a + (l.total ?? 0), 0);
/** What the customer would pay including VAT. When the quote does not say, both answers. */
export function withVat(x: Quote): { min: number; max: number } | null {
  const t = x.total ?? (sumLines(x) || null);
  if (!t) return null;
  const plus = Math.round(t * (1 + VAT));
  return x.vat === "in" ? { min: t, max: t } : x.vat === "out" ? { min: plus, max: plus } : { min: t, max: plus };
}
/** Personal details are not needed for the check, so they are cut before any text leaves the server. */
export const redact = (s: string) => s.replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, "[אימייל]").replace(/(?<!\d)(?:\+972|0)[-\s]?\d{1,2}[-\s]?\d{3}[-\s]?\d{4}(?!\d)/g, "[טלפון]").replace(/(ת\.?ז\.?|תעודת זהות)[^\d]{0,5}\d{7,9}/g, "$1 [הוסר]");
