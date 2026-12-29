import { html, type Html } from "../html.ts";
import { GUIDE } from "../scan/rules.ts";
import { IMPACT_HE, type Issue, type ScanResult } from "../scan/types.ts";

const plural = (n: number, one: string, many: string) => (n === 1 ? one : `${n} ${many}`);
export function issueCard(i: Issue, no: number, pages: ScanResult["pages"], open: boolean): Html {
  const g = GUIDE[i.rule];
  return html`<details class="issue"${open ? html` open` : null}><summary><span class="no" aria-hidden="true">${no}</span><h3>${i.title}</h3><span class="tag ${i.impact}">${IMPACT_HE[i.impact]}</span><span class="soft">${plural(i.places, "מקום אחד", "מקומות שונים")}</span></summary>
<div class="in">${g ? html`<h4>למי זה מפריע</h4><p>${g.who}</p><h4>איך מתקנים</h4><p>${g.fix}</p>${g.wp ? html`<p><strong>בוורדפרס:</strong> ${g.wp}</p>` : null}` : null}
${i.base ? null : html`<p class="soft">הבדיקה הזו שייכת ל־WCAG 2.1, מעבר לגרסה 2.0 שעליה מבוסס ת״י 5568.</p>`}
${i.nodes[0]?.html ? html`<h4>מה נמצא</h4>${i.nodes.slice(0, 4).map((n) => html`<pre class="bad">${n.html}</pre><p class="soft">${n.why}${n.suggest ? html`<br><strong>${n.suggest}</strong>` : null}${pages.length > 1 && pages[n.page] ? html`<br>בעמוד: <span class="ltr">${pathOf(pages[n.page].url)}</span>` : null}</p>`)}` : html`<p class="soft">${i.nodes[0]?.why}</p>`}
${i.aiFix ? html`<h4>הצעת תיקון לקוד הזה (נכתבה ב־AI, בדקו לפני שימוש)</h4><pre class="good">${i.aiFix}</pre>` : g?.code ? html`<h4>דוגמה לקוד תקין</h4><pre class="good">${g.code}</pre>` : null}</div></details>`;
}
export const pathOf = (u: string) => { try { return decodeURI(new URL(u).pathname); } catch { return u; } };
export const scoreHead = (score: number, r: ScanResult) => html`<div class="score"><div class="n">${score}<small> מתוך 100</small></div><div><strong>${r.issues.length ? `נמצאו ${plural(r.issues.length, "סוג ליקוי אחד", "סוגי ליקויים")}` : "הבדיקה האוטומטית לא מצאה ליקויים"}</strong><br><span class="soft">${plural(r.pages.filter((p) => !p.error).length, "נבדק עמוד אחד", "עמודים נבדקו")}${r.manual ? `, ו־${plural(r.manual, "נושא אחד דורש", "נושאים דורשים")} בדיקה ידנית` : ""}</span></div></div>`;
export const limits = html`<p class="soft">זו בדיקה אוטומטית. היא מוצאת חלק מהליקויים ולא מחליפה בדיקה ידנית עם מקלדת וקורא מסך. ציון גבוה אינו אישור שהאתר עומד בתקן.</p>`;
export const notesBlock = (r: ScanResult) => (r.notes.length ? html`<section><h2>עוד דברים ששמנו לב אליהם</h2><ul>${r.notes.map((n) => html`<li>${n.text}</li>`)}</ul></section>` : null);
export const pagesBlock = (r: ScanResult) => (r.pages.length > 1 ? html`<section><h2>העמודים שנבדקו</h2><ul>${r.pages.map((p) => html`<li>${p.title || "ללא כותרת"} <span class="ltr soft">${pathOf(p.url)}</span>${p.error ? html` <strong>${p.error}</strong>` : null}</li>`)}</ul></section>` : null);
/** What changed between the first scan and the latest one. */
export function compare(a: ScanResult, b: ScanResult) {
  const now = new Map(b.issues.map((i) => [i.rule, i.places]));
  const before = new Map(a.issues.map((i) => [i.rule, i.places]));
  return { gone: a.issues.filter((i) => !now.has(i.rule)), less: a.issues.filter((i) => (now.get(i.rule) ?? Infinity) < i.places).map((i) => ({ ...i, now: now.get(i.rule)! })), fresh: b.issues.filter((i) => !before.has(i.rule)) };
}
