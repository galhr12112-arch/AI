import { limits, PRODUCTS, ils, type Plan } from "../catalog.ts";
import { compare, message, nis, stages, type Cover, type Finding, type Report } from "../engine.ts";
import { html, type Html } from "../html.ts";
import type { Quote } from "../quote.ts";
import { KINDS, type Kind } from "../topics.ts";

const LV = { high: "לסגור לפני חתימה", mid: "כדאי לברר", low: "קטן" } as const;
export const card = (f: Finding, i: number, h = "h3") => html`<li class="find ${f.level}"><span class="lv">${LV[f.level]}</span>${h === "h2" ? html`<h2>${f.title}</h2>` : html`<h3>${f.title}</h3>`}<p>${f.why}${f.src ? html` <a href="${f.src.url}" rel="noopener noreferrer">מקור: ${f.src.by}</a>` : null}</p><p class="ask"><strong>מה לבקש:</strong> ${f.ask}</p></li>`;
const count = (n: number, one: string, many: string) => (n === 1 ? one : `${n} ${many}`);
export const range = (r: { min: number | null; max: number | null }) => (r.min === null ? "לא ידוע" : r.min === r.max ? nis(r.min) : html`<bdi>${nis(r.min)}</bdi> עד <bdi>${nis(r.max!)}</bdi>`);

export function headline(r: Report): Html {
  const high = r.findings.filter((f) => f.level === "high").length, n = r.findings.length;
  return html`<div class="verdict"><p class="big">${n ? html`${count(n, "נקודה אחת לברר", "נקודות לברר")}${high ? html`, <mark>${count(high, "אחת מהן", "מהן")} לפני שחותמים</mark>` : null}` : "לא מצאנו מה להעיר"}</p>
<dl class="facts"><div><dt>המחיר כולל מע"מ</dt><dd>${range(r)}</dd></div><div><dt>סכום שלא סגור בהצעה</dt><dd>${r.open ? nis(r.open) : "אין"}</dd></div><div><dt>דברים שכן סגורים</dt><dd>${r.good.length}</dd></div></dl></div>`;
}
/** The quote as a sheet of paper, with the rows that raised a question marked in red pen. */
export function sheet(q: Quote, r: Report, max = 99): Html {
  const marked = new Set(r.findings.map((f) => f.line).filter(Boolean)), miss = r.findings.filter((f) => f.id.startsWith("miss-") && f.level === "high").slice(0, 3);
  return html`<div class="sheet"><p class="who">${q.contractor || "הצעת מחיר"}</p><table><caption class="vh">סעיפי ההצעה</caption><thead class="vh"><tr><th>סעיף</th><th>סכום</th></tr></thead><tbody>${q.lines.slice(0, max).map((l) => html`<tr${marked.has(l.t) ? html` class="red"` : null}><td>${l.t}${l.qty && l.unit ? html` <span class="soft">${l.qty} ${l.unit}</span>` : null}</td><td class="num">${l.total !== null ? nis(l.total) : l.price !== null ? nis(l.price) : ""}</td></tr>`)}</tbody>${r.base ? html`<tfoot><tr${q.vat === "in" ? null : html` class="red"`}><td>סה"כ${q.vat === "?" ? html` <span class="pen">כולל מע"מ?</span>` : q.vat === "out" ? " לפני מע\"מ" : " כולל מע\"מ"}</td><td class="num">${nis(r.base)}</td></tr></tfoot>` : null}</table>${miss.length ? html`<p class="pen missing">חסר: ${miss.map((f) => f.title.replace(/^[^:]*: /, "")).join(", ")}</p>` : null}</div>`;
}
const CELL: Record<Cover, [string, string]> = { yes: ["כתוב", "yes"], no: ["הוחרג", "no"], none: ["לא כתוב", "none"] };
export function matrix(xs: { label: string; q: Quote }[], kind: Kind): Html {
  const c = compare(xs, kind);
  return html`${c.summary.length ? html`<ul class="summary">${c.summary.map((s) => html`<li>${s}</li>`)}</ul>` : null}<div class="scroll" tabindex="0" role="region" aria-label="השוואת ההצעות"><table class="matrix"><thead><tr><th scope="col">נושא</th>${xs.map((x) => html`<th scope="col">${x.label}</th>`)}</tr></thead><tbody>
<tr><th scope="row">מחיר כולל מע"מ</th>${c.money.map((m) => html`<td><strong>${range(m)}</strong></td>`)}</tr><tr><th scope="row">סכום שלא סגור</th>${c.money.map((m) => html`<td>${m.open ? nis(m.open) : "אין"}</td>`)}</tr><tr><th scope="row">מקדמה</th>${xs.map((x) => html`<td>${x.q.pay.find((p) => p.pct !== null) ? `${x.q.pay.find((p) => p.pct !== null)!.pct}%` : "לא כתוב"}</td>`)}</tr>
${c.rows.map((r) => html`<tr><th scope="row">${r.topic.name}</th>${r.cover.map((v) => html`<td><span class="cell ${CELL[v][1]}">${CELL[v][0]}</span></td>`)}</tr>`)}</tbody></table></div>`;
}
export const packs = (buy: (sku: Plan) => Html | null, h = "h3") => html`<div class="packs">${PRODUCTS.map((p) => html`<div class="pack${p.sku === "pro" ? " main" : ""}"><p class="moment">${p.moment}</p>${h === "h2" ? html`<h2>${p.name}</h2>` : html`<h3>${p.name}</h3>`}<p class="price">${ils(p.agorot)} <small>תשלום אחד</small></p><ul>${p.gets.map((g) => html`<li>${g}</li>`)}</ul>${buy(p.sku)}</div>`)}</div>`;

export interface AnnexForm { owner?: string; contractor?: string; address?: string; start?: string; days?: string; late?: string; warranty?: string; price?: string }
export function annexDoc(q: Quote, r: Report, kind: Kind, a: AnnexForm): Html {
  const v = (x: string | undefined, n = 16) => (x ? html`<strong>${x}</strong>` : html`<span class="blank">${"_".repeat(n)}</span>`), base = Number(String(a.price ?? "").replace(/[^\d.]/g, "")) || (r.min !== null && r.min === r.max ? r.min : 0);
  const out = r.findings.filter((f) => f.id.startsWith("out-")).map((f) => f.title.replace(/^[^:]*: /, "")), open = r.findings.filter((f) => f.id.startsWith("miss-")).map((f) => f.title.replace(/^[^:]*: /, ""));
  let no = 0;
  const h = (t: string) => html`<h2>${++no}. ${t}</h2>`;
  return html`<article class="doc"><h1>נספח להצעת מחיר: ${KINDS[kind]}</h1><p>בין המזמין או המזמינה ${v(a.owner)} לבין הקבלן ${v(a.contractor || q.contractor)}. כתובת העבודה: ${v(a.address, 28)}.</p>
${h("מה כלול במחיר")}<ol>${q.lines.map((l) => html`<li>${l.t}${l.qty && l.unit ? `, ${l.qty} ${l.unit}` : ""}</li>`)}</ol>
${h("מה לא כלול")}${out.length ? html`<ul>${out.map((o) => html`<li>${o}</li>`)}</ul>` : html`<p>${v(undefined, 60)}</p>`}
${open.length ? html`${h("נושאים שסוכמו בנספח הזה")}<p>הנושאים האלה לא היו כתובים בהצעה. סמנו מה סוכם.</p><div class="scroll" tabindex="0" role="region" aria-label="נושאים שסוכמו"><table><thead><tr><th>נושא</th><th>כלול / לא כלול</th><th>פירוט</th></tr></thead><tbody>${open.map((o) => html`<tr><td>${o}</td><td>☐ כלול ☐ לא כלול</td><td class="wide"></td></tr>`)}</tbody></table></div>` : null}
${h("מחיר")}<p>המחיר הסופי, כולל מע"מ: ${base ? html`<strong>${nis(base)}</strong>` : v(undefined, 14)}.</p>
${h("תשלומים לפי שלבים שהסתיימו")}<div class="scroll" tabindex="0" role="region" aria-label="לוח תשלומים"><table><thead><tr><th>שלב</th><th>אחוז</th><th>סכום</th><th>שולם בתאריך</th></tr></thead><tbody>${stages(kind).map((s) => html`<tr><td>${s.t}</td><td>${s.pct}%</td><td>${base ? nis((base * s.pct) / 100) : ""}</td><td class="wide"></td></tr>`)}</tbody></table></div>
${h("מועדים")}<p>תחילת העבודה: ${v(a.start)}. משך: ${v(a.days, 6)} ימי עבודה. על כל יום איחור שלא נגרם בגלל המזמין: ${v(a.late, 8)} ₪.</p>
${h("שינויים ותוספות")}<p>שינוי במחיר או בעבודה תקף רק אם נכתבו לו תיאור ומחיר והמזמין אישר אותו בכתב לפני הביצוע.</p>
${h("אחריות")}<p>הקבלן אחראי לתקן על חשבונו ליקויים בעבודה במשך ${v(a.warranty, 6)} חודשים ממועד הסיום. אין בכך כדי לגרוע מזכות שקיימת לפי דין.</p>
<table class="sign"><tbody><tr><td>חתימת המזמין: ________________<br>תאריך: ____________</td><td>חתימת הקבלן: ________________<br>תאריך: ____________</td></tr></tbody></table>
<p class="soft">זו טיוטה שהוכנה אוטומטית מתוך ההצעה ומהפרטים שהוזנו. היא לא ייעוץ משפטי. לעבודה גדולה כדאי להראות אותה לעורך דין.</p></article>`;
}
export { limits, message };
