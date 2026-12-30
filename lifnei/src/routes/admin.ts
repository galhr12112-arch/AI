import { Router } from "express";
import { needAdmin, sha } from "../auth.ts";
import { aiProvider } from "../ai.ts";
import { makeBackup } from "../backup.ts";
import { ils, planName, PRODUCTS, productBySku } from "../catalog.ts";
import { config } from "../config.ts";
import { addContent, CHANNELS, connected, fullText, israelTime, metaCheck } from "../content.ts";
import { canSell, event, getSettings, getState, id, one, q, saveSettings, token, type Row, type Settings } from "../db.ts";
import { day, html, isoDay, when, type Html } from "../html.ts";
import { draftAnswer, draftForLead, importLeads, SEARCHES } from "../leads.ts";
import { mailOn, queueMail } from "../mail.ts";
import { common, daily, health, products, reportBody, sources, stats, waiting } from "../operator.ts";
import { markPaid, markRefunded, matchRows, PaymentError, rejectClaim } from "../orders.ts";
import { str } from "../req.ts";
import { bars } from "../views/charts.ts";
import { notice, page, say } from "../views/layout.ts";

export const admin = Router();
admin.use("/admin", needAdmin);
const NAV = [["/admin", "סיכום"], ["/admin/orders", "תשלומים"], ["/admin/content", "תוכן"], ["/admin/partners", "שותפים"], ["/admin/drafts", "טיוטות"], ["/admin/support", "פניות"], ["/admin/log", "תקלות ויומן"], ["/admin/settings", "הגדרות"]];
const view = (req: any, res: any, title: string, body: Html) => void res.send(page({ title: `${title} | ניהול`, noindex: true, user: req.user, path: "/admin", body: html`<div class="wrap"><nav class="subnav" aria-label="ניהול">${NAV.map(([h, t]) => (h === req.path || h === `${req.baseUrl}${req.path}` ? html`<a href="${h}" aria-current="page">${t}</a>` : html`<a href="${h}">${t}</a>`))}</nav>${notice(req)}<h1>${title}</h1>${body}</div>` }));
const table = (label: string, head: string[], rows: Html[]) => (rows.length ? html`<div class="scroll" tabindex="0" role="region" aria-label="${label}"><table class="${label === "הזמנות" || label === "שותפים" ? "stack" : ""}"><thead><tr>${head.map((h) => html`<th>${h}</th>`)}</tr></thead><tbody>${rows}</tbody></table></div>` : html`<p class="soft">אין כאן כלום עדיין.</p>`);
const fail = (res: any, to: string, e: unknown) => { if (!(e instanceof PaymentError)) throw e; res.redirect(303, `${to}?${say(e.message)}`); };
const pct = (a: number, b: number) => (b ? `${((a / b) * 100).toFixed(1)}%` : "–");

const SRC: Record<string, string> = { "": "ישיר או לא ידוע" };
const srcName = (s: string) => SRC[s] ?? s;
admin.get("/admin", async (req, res) => {
  const days = [7, 30, 90].includes(Number(req.query.days)) ? Number(req.query.days) : 30, from = new Date(Date.now() - days * 864e5);
  const [all, m, w, s, ds, src, sold, faults, com] = [await stats(new Date(0)), await stats(from), await waiting(), await getSettings(), await daily(days), await sources(days), await products(), await health(), await common()];
  const ai = (await one("SELECT count(*)::int AS n, count(*) FILTER (WHERE ok)::int AS good FROM ai_log WHERE created_at > $1", [from]))!, auto = (await one("SELECT count(*)::int AS n FROM events WHERE name = 'auto-answer' AND created_at > $1", [from]))!.n;
  const customers = (await one("SELECT count(DISTINCT user_id)::int AS n, count(DISTINCT user_id) FILTER (WHERE paid_at > $1)::int AS fresh FROM orders WHERE status = 'paid'", [from]))!, rep = await one("SELECT day::text AS day, body FROM reports ORDER BY day DESC LIMIT 1");
  const setup = [!canSell(s) && html`<a href="/admin/settings">פרטי המוכר ואמצעי התשלום</a>. עד אז אי אפשר לקנות באתר.`, !mailOn() && html`שליחת אימייל כבויה. התשובות וההתראות מופיעות רק באתר.`, !aiProvider() && html`AI כבוי. אפשר לבדוק טקסט ו־PDF רגיל, אבל לא צילומים.`, !config.cronSecret && html`חסר CRON_SECRET, ולכן אין הפעלה חיצונית וגיבוי אוטומטי.`].filter(Boolean) as Html[];
  const todo = [w.claimed && ["/admin/orders", `${w.claimed} תשלומים לבדיקה`], w.tickets && ["/admin/support", `${w.tickets} פניות`], w.content && ["/admin/content", `${w.content} פוסטים לאישור לשבוע הקרוב`], w.drafts && ["/admin/drafts", `${w.drafts} טיוטות`]].filter(Boolean) as [string, string][];
  view(req, res, "סיכום", html`${faults.length ? html`<div class="msg err"><strong>תקלות:</strong> ${faults.map((f) => f.text).join(". ")}. <a href="/admin/log">לפרטים</a></div>` : null}
<section class="card"><h2>מחכה לך</h2>${todo.length ? html`<ul>${todo.map(([h, t]) => html`<li><a href="${h}">${t}</a></li>`)}</ul>` : html`<p class="nomargin">אין משימות.</p>`}</section>${setup.length ? html`<section class="card"><h2>עוד לא מוגדר</h2><ul>${setup.map((x) => html`<li>${x}</li>`)}</ul></section>` : null}
<h2>מההתחלה</h2><dl class="kpis"><div><dt>הכנסות מאושרות</dt><dd>${ils(all.revenue)}</dd></div><div><dt>מהיעד של ₪5,000</dt><dd>${Math.floor(all.revenue / 5000)}%</dd></div><div><dt>הוצאות</dt><dd>${ils(all.costs)}</dd></div><div><dt>רווח משוער</dt><dd><bdi>${ils(all.revenue - all.costs)}</bdi></dd></div><div><dt>רכישות</dt><dd>${all.paid}</dd></div><div><dt>ממתינות לאישור</dt><dd>${w.claimed}</dd></div><div><dt>ממתינות לתשלום</dt><dd>${w.pending}</dd></div><div><dt>לקוחות משלמים</dt><dd>${customers.n}</dd></div></dl>
<nav class="pick" aria-label="תקופה">${[7, 30, 90].map((d) => html`<a href="/admin?days=${d}"${d === days ? html` aria-current="true"` : null}>${d} ימים</a>`)}</nav>
<div class="two charts">${bars({ id: "rev", title: "הכנסה מאושרת ליום", days: ds.map((d) => ({ day: d.day, v: d.revenue / 100 })), fmt: (v) => `₪${v.toLocaleString("en-US")}` })}${bars({ id: "vis", title: "כניסות ליום", days: ds.map((d) => ({ day: d.day, v: d.visits })), fmt: (v) => v.toLocaleString("en-US") })}</div>
<details class="q"><summary>המספרים בטבלה</summary>${table("נתונים יומיים", ["יום", "כניסות", "בדיקות", "הכנסה"], [...ds].reverse().map((d) => html`<tr><td>${day(d.day)}</td><td>${d.visits}</td><td>${d.checks}</td><td>${ils(d.revenue)}</td></tr>`))}</details>
<section class="after"><h2>המרה, ${days} ימים</h2>${table("משפך המכירה", ["שלב", "כמות", "מהשלב הקודם"], ([["כניסות", m.visits, null], ["בדיקות שהתחילו", m.checks, m.visits], ["ראו ממצאים", m.reports, m.checks], ["הזמנות", m.orders, m.reports], ["תשלומים מאושרים", m.paid, m.orders]] as [string, number, number | null][]).map(([t, n, p]) => html`<tr><td>${t}</td><td>${n}</td><td>${p === null ? "" : pct(n, p)}</td></tr>`))}</section>
<section><h2>מאיפה מגיעים לקוחות</h2>${table("מקורות", ["מקור", "כניסות", "בדיקות", "הזמנות", "רכישות", "הכנסה"], src.map((x) => html`<tr><td>${srcName(x.src)}</td><td>${x.visits}</td><td>${x.checks}</td><td>${x.orders}</td><td>${x.paid}</td><td>${ils(x.revenue)}</td></tr>`))}</section>
<div class="two"><section><h2>מוצרים שנמכרו</h2>${table("מוצרים", ["חבילה", "כמות", "הכנסה"], PRODUCTS.map((p) => { const r = sold.find((x) => x.sku === p.sku); return html`<tr><td>${p.name}</td><td>${r?.n ?? 0}</td><td>${ils(r?.agorot ?? 0)}</td></tr>`; }))}</section><section><h2>פעילות, ${days} ימים</h2>${table("פעילות", ["מה", "כמות"], ([["לקוחות משלמים חדשים", customers.fresh], ["הרשמות", m.signups], ["פעולות AI", ai.n], ["מהן הצליחו", ai.good], ["פניות שנענו לבד", auto], ["שגיאות", m.errors]] as [string, number][]).map(([t, n]) => html`<tr><td>${t}</td><td>${n}</td></tr>`))}</section></div>
<section><h2>מה חסר בהצעות של אנשים</h2>${com.top.length ? html`<p>מתוך ${com.n} ההצעות האחרונות, בלי פרטים מזהים. כל שורה היא רעיון לסרטון.</p>${table("ממצאים נפוצים", ["ממצא", "בכמה הצעות"], com.top.map((x) => html`<tr><td>${x.title}</td><td>${x.n}</td></tr>`))}` : html`<p class="soft">יופיע אחרי 20 בדיקות. כרגע ${com.n}.</p>`}</section>
${rep ? html`<section class="card"><h2>הדוח היומי, ${day(rep.day)}</h2><div class="prewrap">${rep.body}</div></section>` : null}<form method="post" action="/admin/report"><button class="small alt">דוח על 24 השעות האחרונות עכשיו</button></form>`);
});
admin.post("/admin/report", async (req, res) => view(req, res, "דוח", html`<section class="card prewrap">${await reportBody()}</section>`));

const ST: Record<string, string> = { pending: "מחכה לתשלום", claimed: "דווח, לבדיקה", rejected: "נדחה", paid: "שולם", cancelled: "נסגר", refunded: "הוחזר" }, MET: Record<string, string> = { bank: "העברה", bit: "ביט" };
const approve = (o: Row, v: { amount?: string; via?: string; reference?: string; row?: string } = {}) => html`<form method="post" action="/admin/orders/${o.id}/paid"><label for="a${o.id}">הסכום שנכנס (₪)</label><input id="a${o.id}" name="amount" inputmode="decimal" value="${v.amount}" required><label for="v${o.id}">איך</label><select id="v${o.id}" name="via"><option value="bit"${v.via === "bit" ? html` selected` : null}>ביט</option><option value="bank"${v.via !== "bit" ? html` selected` : null}>העברה</option></select><label for="e${o.id}">אסמכתא כפי שמופיעה בחשבון</label><input id="e${o.id}" name="reference" class="ltr" value="${v.reference}" required>${v.row ? html`<input type="hidden" name="row" value="${v.row}">` : null}<label class="check"><input type="checkbox" name="seen" value="1" required><span>ראיתי את הכסף בחשבון</span></label><button class="small">אישור ופתיחה</button></form>`;
const orderRows = () => q("SELECT o.*, u.email, u.name, p.mime, (SELECT count(*)::int FROM orders x WHERE x.id <> o.id AND x.claim->>'reference' = o.claim->>'reference') AS dup FROM orders o JOIN users u ON u.id = o.user_id LEFT JOIN proofs p ON p.order_id = o.id ORDER BY o.status = 'claimed' DESC, o.created_at DESC LIMIT 200");
admin.get("/admin/orders", async (req, res) => {
  const os = await orderRows();
  const act = (o: Row) => o.status === "claimed" ? html`<details open><summary>אישור</summary>${approve(o, { via: o.claim.method })}</details><details><summary>דחייה</summary><form method="post" action="/admin/orders/${o.id}/reject"><label for="r${o.id}">מה לכתוב ללקוח</label><textarea id="r${o.id}" name="reason" rows="3" maxlength="500" required>לא מצאנו בחשבון תשלום עם הסכום והאסמכתא האלה. בדקו שההעברה יצאה ושהמספר נכון.</textarea><button class="small danger">דחייה ושליחה</button></form></details>`
    : o.status === "paid" ? html`<details><summary>קבלה והחזר</summary><form method="post" action="/admin/orders/${o.id}/receipt"><label for="n${o.id}">מספר קבלה</label><input id="n${o.id}" name="no" value="${o.receipt_no}"><button class="small alt">שמירה</button></form><form method="post" action="/admin/orders/${o.id}/refund"><p>קודם מחזירים את הכסף, ואז רושמים כאן. החבילה תיסגר ללקוח.</p><label for="f${o.id}">איך ומתי הוחזר</label><input id="f${o.id}" name="evidence" required><button class="small danger">רישום החזר</button></form></details>`
    : o.status === "refunded" ? null : html`<details><summary>הכסף נכנס בלי דיווח</summary>${approve(o)}</details>`;
  view(req, res, "תשלומים", html`<section class="card"><h2>התאמה מהירה מול החשבון</h2><p>העתיקו שורות מתנועות החשבון או מביט, והדביקו כאן. המערכת תציע לאיזו הזמנה שייך כל תשלום, ואתם תאשרו. השורות לא נשמרות, חוץ משורה שאישרתם.</p><form method="post" action="/admin/orders/match"><label for="rows">שורות מהחשבון</label><textarea id="rows" name="rows" rows="4" required></textarea><p></p><button class="alt">חיפוש התאמות</button></form></section>
${table("הזמנות", ["הזמנה", "לקוח", "סכום", "דיווח ומצב", "פעולה"], os.map((o) => html`<tr><td><bdi>${o.ref}</bdi><br><span class="soft">${productBySku(o.sku)?.name}${o.from_plan !== "free" ? ` (שדרוג מ${planName(o.from_plan)})` : ""}<br>${when(o.created_at)}</span></td><td>${o.name}<br><span class="ltr">${o.email}</span></td><td>${ils(o.agorot)}</td><td><span class="tag ${o.status === "paid" ? "good" : o.status === "claimed" ? "serious" : ""}">${ST[o.status]}</span>${o.claim ? html`<br>${MET[o.claim.method]} מ${o.claim.payer}<br>אסמכתא <bdi>${o.claim.reference}</bdi>, ${day(o.claim.day)}${o.mime ? html`<br><a href="/admin/orders/${o.id}/proof">צילום שצורף</a>` : null}${o.dup ? html`<br><strong class="warn">אותה אסמכתא דווחה גם בהזמנה אחרת</strong>` : null}` : null}${o.reject_reason ? html`<br><span class="soft">${o.reject_reason}</span>` : null}${o.paid_at ? html`<br><span class="soft">אושר ב־${when(o.paid_at)}, אסמכתא <bdi>${o.bank_ref}</bdi></span>${o.status === "paid" && !o.receipt_no ? html`<br>חסר מספר קבלה` : null}` : null}</td><td>${act(o)}</td></tr>`))}`);
});
admin.post("/admin/orders/match", async (req, res) => {
  const r = await matchRows(typeof req.body.rows === "string" ? req.body.rows.slice(0, 60_000) : "");
  view(req, res, "התאמות שנמצאו", html`<p><a href="/admin/orders">חזרה לתשלומים</a></p>${r.matches.length ? r.matches.map((m) => html`<section class="card"><h2><bdi>${m.order.ref}</bdi>, ${m.order.name}, ${ils(m.amount)}</h2><p><strong>${m.exact ? "התאמה חזקה" : "התאמה אפשרית"}:</strong> ${m.why}.</p><p class="prewrap soft">${m.row}</p>${approve(m.order, { amount: String(m.amount / 100), via: m.order.claim?.method ?? (/ביט|bit/i.test(m.row) ? "bit" : "bank"), reference: m.reference, row: m.row })}</section>`) : html`<p>לא מצאנו בשורות תשלום שמתאים להזמנה פתוחה.</p>`}${r.unmatched.length ? html`<section><h2>הסכום מוכר, אבל לא ברור של מי</h2><ul>${r.unmatched.map((u) => html`<li>${u}</li>`)}</ul></section>` : null}`);
});
admin.get("/admin/orders/:id/proof", async (req, res, next) => {
  const p = await one("SELECT * FROM proofs WHERE order_id = $1", [req.params.id]);
  if (!p) return next();
  // A stranger's file: shown without any ability to run code, and never as HTML.
  res.set({ "content-type": p.mime, "content-security-policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox", "content-disposition": p.mime === "application/pdf" ? "attachment; filename=proof.pdf" : "inline" }).send(Buffer.from(p.b64, "base64"));
});
admin.post("/admin/orders/:id/paid", async (req, res) => {
  const amount = Math.round(Number(str(req.body.amount).replace(/[₪,\s]/g, "")) * 100);
  if (req.body.seen !== "1" || !Number.isFinite(amount) || amount <= 0) return void res.redirect(303, `/admin/orders?${say("כתבו את הסכום שנכנס ואשרו שראיתם אותו בחשבון.")}`);
  try { await markPaid({ id: req.params.id }, { agorot: amount, via: req.body.via === "bit" ? "bit" : "bank", reference: str(req.body.reference, 40), by: req.user!.email, evidence: str(req.body.row, 200) || "נבדק ידנית בחשבון" }); res.redirect(303, "/admin/orders?m=paid"); } catch (e) { fail(res, "/admin/orders", e); }
});
admin.post("/admin/orders/:id/reject", async (req, res) => { try { await rejectClaim(req.params.id, str(req.body.reason, 500)); res.redirect(303, "/admin/orders?m=saved"); } catch (e) { fail(res, "/admin/orders", e); } });
admin.post("/admin/orders/:id/receipt", async (req, res) => { await q("UPDATE orders SET receipt_no = $2 WHERE id = $1", [req.params.id, str(req.body.no, 60) || null]); res.redirect(303, "/admin/orders?m=saved"); });
admin.post("/admin/orders/:id/refund", async (req, res) => { try { await markRefunded(req.params.id, str(req.body.evidence)); res.redirect(303, "/admin/orders?m=saved"); } catch (e) { fail(res, "/admin/orders", e); } });

const CS: Record<string, string> = { draft: "טיוטה", approved: "מאושר, מחכה למועד", publishing: "מתפרסם עכשיו", published: "פורסם", failed: "נכשל", skipped: "דולג" };
const local = (d: unknown) => new Date(d as string).toLocaleString("sv-SE", { timeZone: "Asia/Jerusalem" }).slice(0, 16).replace(" ", "T");
const parseLocal = (v: unknown) => { const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})$/.exec(str(v, 16)); if (!m) return null; const d = israelTime(m[1], Number(m[2]), Number(m[3])); return Number.isNaN(d.getTime()) ? null : d; };
admin.get("/admin/content", async (req, res) => {
  const cs = await q("SELECT c.*, (SELECT count(*)::int FROM events e WHERE e.src = c.code AND e.name = 'visit') AS visits, (SELECT count(*)::int FROM events e WHERE e.src = c.code AND e.name = 'check') AS checks, (SELECT coalesce(sum(agorot),0)::int FROM orders o WHERE o.src = c.code AND o.status = 'paid') AS revenue FROM content c WHERE status <> 'skipped' ORDER BY publish_at LIMIT 300"), up = cs.filter((c) => c.status !== "published"), done = cs.filter((c) => c.status === "published").reverse();
  view(req, res, "תוכן", html`<p>שלושה סרטונים בשבוע, בטיוטות מוכנות. שום דבר לא מתפרסם לפני אישור. ${CHANNELS.filter(connected).length ? `חיבור רשמי פעיל: ${CHANNELS.filter(connected).join(", ")}. שם הפרסום אוטומטי במועד.` : "עוד אין חיבור רשמי לרשת חברתית, ולכן אחרי אישור מעתיקים ומעלים ידנית."} בטיקטוק וביוטיוב מעלים תמיד ידנית.</p>
${up.some((c) => c.status === "draft") ? html`<form method="post" action="/admin/content/approve-week"><button class="small alt">אישור כל הטיוטות לשבוע הקרוב</button></form>` : null}
<section class="after"><h2>לוח התוכן</h2>${up.map((c) => html`<details class="issue"><summary><h3>${c.title}</h3><span class="tag">${c.channel}</span><span class="tag ${c.status === "failed" ? "serious" : c.status === "approved" ? "good" : ""}">${CS[c.status]}</span><span class="soft">${when(c.publish_at)}</span></summary><div class="in"><p></p>${c.error ? html`<p class="warn">${c.error}</p>` : null}${c.video ? html`<p><a href="${c.video}" download>הורדת הסרטון</a></p>` : html`<p class="soft">אין סרטון. יוצרים עם npm run video.</p>`}<form method="post" action="/admin/content/${c.id}"><div class="field"><label for="b${c.id}">טקסט</label><textarea id="b${c.id}" name="body" rows="8" maxlength="4000">${c.body}</textarea></div><div class="field"><label for="d${c.id}">מועד (שעון ישראל)</label><input class="auto" type="datetime-local" id="d${c.id}" name="at" value="${local(c.publish_at)}" required></div><div class="row"><button name="do" value="save" class="alt">שמירה</button>${["draft", "failed"].includes(c.status) ? html`<button name="do" value="approve">אישור</button>` : null}<button name="do" value="published" class="alt">פרסמתי ידנית</button><button name="do" value="skip" class="danger">דילוג</button></div></form><p></p><label class="vh" for="t${c.id}">טקסט להעתקה</label><textarea id="t${c.id}" rows="3" readonly>${fullText(c)}</textarea><button type="button" class="small alt" data-copy="t${c.id}">העתקת הטקסט עם קישור המעקב</button></div></details>`)}</section>
<section><h2>מה עבד</h2>${table("תוצאות", ["פוסט", "ערוץ", "צפיות", "כניסות", "בדיקות", "הכנסה"], done.map((c) => html`<tr><td>${c.title}<br><span class="soft">${day(c.published_at)}</span></td><td>${c.channel}</td><td><form method="post" action="/admin/content/${c.id}/views" class="row"><label class="vh" for="v${c.id}">צפיות ב${c.title}, ${c.channel}</label><input class="auto num-in" id="v${c.id}" name="views" inputmode="numeric" value="${c.views}"><button class="small alt">שמירה</button></form></td><td>${c.visits}</td><td>${c.checks}</td><td>${ils(c.revenue)}</td></tr>`))}<p class="soft">צפיות מזינים ידנית מהרשת. שאר המספרים נספרים לפי קישור המעקב של כל פוסט.</p></section>
<form method="post" action="/admin/content" class="card"><h2>פוסט חדש</h2><div class="two"><div class="field"><label for="ch">ערוץ</label><select id="ch" name="channel">${CHANNELS.map((c) => html`<option>${c}</option>`)}</select></div><div class="field"><label for="at">מועד</label><input id="at" name="at" type="datetime-local" required></div></div><div class="field"><label for="ti">כותרת פנימית</label><input id="ti" name="title" required></div><div class="field"><label for="bo">טקסט</label><textarea id="bo" name="body" rows="5" required></textarea></div><button>הוספה כטיוטה</button></form>`);
});
admin.post("/admin/content", async (req, res) => {
  const at = parseLocal(req.body.at), ch = CHANNELS.find((c) => c === req.body.channel), title = str(req.body.title), body = str(req.body.body, 4000);
  if (!at || !ch || !title || !body) return void res.redirect(303, "/admin/content?m=cant");
  await addContent(ch, title, body, at); res.redirect(303, "/admin/content?m=saved");
});
admin.post("/admin/content/approve-week", async (_req, res) => { await q("UPDATE content SET status = 'approved' WHERE status = 'draft' AND publish_at < now() + interval '7 days'"); res.redirect(303, "/admin/content?m=saved"); });
admin.post("/admin/content/:id", async (req, res) => {
  const at = parseLocal(req.body.at), to = ({ save: null, approve: "approved", published: "published", skip: "skipped" } as Record<string, string | null>)[req.body.do];
  if (to === undefined || !at) return void res.redirect(303, "/admin/content?m=cant");
  const r = await one("UPDATE content SET body = $2, publish_at = $3, status = coalesce($4, status), error = CASE WHEN $4::text IS NULL THEN error END, via = CASE WHEN $4 = 'published' THEN 'manual' ELSE via END, published_at = CASE WHEN $4 = 'published' THEN now() ELSE published_at END WHERE id = $1 AND status IN ('draft','approved','failed') RETURNING id", [req.params.id, str(req.body.body, 4000), at, to]);
  res.redirect(303, `/admin/content?m=${r ? "saved" : "cant"}`);
});
admin.post("/admin/content/:id/views", async (req, res) => { const n = Number(req.body.views); if (Number.isInteger(n) && n >= 0 && n < 1e9) await q("UPDATE content SET views = $2 WHERE id = $1", [req.params.id, n]); res.redirect(303, "/admin/content?m=saved"); });

admin.get("/admin/drafts", async (req, res) => {
  const as = await q("SELECT a.*, l.contact, l.channel FROM drafts a LEFT JOIN leads l ON l.id = a.lead_id WHERE a.status IN ('pending','approved') ORDER BY a.status = 'approved' DESC, a.created_at DESC");
  view(req, res, "טיוטות", html`<p>המערכת מכינה נוסח ולא שולחת דבר. אתם מאשרים, מעתיקים ושולחים.</p>${as.map((a) => html`<section class="card"><h2>${a.title}</h2>${a.contact ? html`<p>${a.channel}: <bdi>${a.contact}</bdi></p>` : null}<form method="post" action="/admin/drafts/${a.id}"><label for="b${a.id}">נוסח</label><textarea id="b${a.id}" name="body" rows="9" maxlength="5000"${a.status === "approved" ? html` readonly` : null}>${a.body}</textarea><p></p><div class="row">${a.status === "pending" ? html`<button name="do" value="approved">אישור הנוסח</button><button name="do" value="rejected" class="danger">דחייה</button>` : html`<button type="button" class="alt" data-copy="b${a.id}">העתקה</button><button name="do" value="done">שלחתי</button><button name="do" value="rejected" class="danger">ביטול</button>`}</div></form></section>`)}
<section class="card"><h2>תשובה לשאלה שמישהו שאל</h2><p>מצאתם שאלה בקבוצה או בפורום? הדביקו אותה וקבלו תשובה מועילה. ענו בשמכם, רק איפה שכללי הקבוצה מרשים, והשאירו את הגילוי הנאות.</p><form method="post" action="/admin/drafts/answer"><label for="question">השאלה</label><textarea id="question" name="question" rows="4" maxlength="1500" required></textarea><p></p><button>הכנת תשובה</button></form></section>
<section><h2>איפה שואלים</h2><p>חיפושים פתוחים מהחודש האחרון. הם נפתחים אצלכם בדפדפן, והמערכת לא אוספת פרטים של אנשים.</p><ul>${SEARCHES.map((s) => html`<li><a href="${s.u}" rel="noopener noreferrer" target="_blank">${s.t}</a></li>`)}</ul></section>`);
});
admin.post("/admin/drafts/answer", async (req, res) => { const t = str(req.body.question, 1500); if (t) await draftAnswer(t); res.redirect(303, "/admin/drafts?m=saved"); });
admin.post("/admin/drafts/:id", async (req, res) => {
  const to = req.body.do;
  if (!["approved", "rejected", "done"].includes(to)) return void res.redirect(303, "/admin/drafts?m=cant");
  const a = await one("UPDATE drafts SET status = $2, body = CASE WHEN status = 'pending' AND $3 <> '' THEN $3 ELSE body END, decided_at = now() WHERE id = $1 AND ((status = 'pending' AND $2 <> 'done') OR (status = 'approved' AND $2 <> 'approved')) RETURNING *", [req.params.id, to, str(req.body.body, 5000)]);
  if (a?.lead_id && to === "done") await q("UPDATE leads SET status = CASE WHEN status = 'drafted' THEN 'contacted' ELSE status END, last_touch = now() WHERE id = $1", [a.lead_id]);
  if (a?.lead_id && to === "rejected") await q("UPDATE leads SET status = 'new' WHERE id = $1 AND status = 'drafted'", [a.lead_id]);
  res.redirect(303, `/admin/drafts?m=${a ? "saved" : "cant"}`);
});
admin.post("/admin/meta-check", async (_req, res) => {
  try { const r = await metaCheck(); res.redirect(303, `/admin/settings?${say(`החיבור עובד. עמוד: ${r.page ?? "לא הוגדר"}. אינסטגרם: ${r.instagram ?? "לא הוגדר"}.`, true)}`); }
  catch (e) { res.redirect(303, `/admin/settings?${say(`החיבור לא עובד. ${(e as Error).message}`)}`); }
});

const LS: Record<string, string> = { new: "חדש", drafted: "יש טיוטה", contacted: "נשלחה פנייה", interested: "ענה, מעוניין", partner: "שותף", declined: "לא מעוניין" };
admin.get("/admin/partners", async (req, res) => {
  const ls = await q("SELECT * FROM leads ORDER BY array_position(ARRAY['interested','new','drafted','contacted','partner','declined'], status), created_at DESC LIMIT 300");
  const c = Object.fromEntries((await q("SELECT status, count(*)::int AS n FROM leads GROUP BY status")).map((r) => [r.status, r.n])), sent = (c.contacted ?? 0) + (c.interested ?? 0) + (c.partner ?? 0) + (await one("SELECT count(*)::int AS n FROM leads WHERE status = 'declined' AND last_touch IS NOT NULL"))!.n, yes = (c.interested ?? 0) + (c.partner ?? 0);
  view(req, res, "שותפים", html`<dl class="kpis"><div><dt>סך הכול</dt><dd>${ls.length}</dd></div><div><dt>נשלחה פנייה</dt><dd>${sent}</dd></div><div><dt>התעניינו</dt><dd>${yes} (${pct(yes, sent)})</dd></div><div><dt>שותפים</dt><dd>${c.partner ?? 0} (${pct(c.partner ?? 0, sent)})</dd></div></dl>
<p>בעלי מקצוע שהלקוחות שלהם עומדים לשפץ: מעצבים, מפקחי בנייה, מתווכים. מותר לשלוח לכל עסק הודעה ראשונה אחת, שמבקשת רשות. דוגמה נשלחת רק אחרי תשובה חיובית.</p>${table("שותפים", ["שם", "פרטי קשר", "מצב", "פעולות"], ls.map((l) => html`<tr><td>${l.name}${l.role ? html`, <span class="soft">${l.role}</span>` : null}<br>${l.website ? html`<a class="ltr" href="${l.website}" rel="noopener noreferrer">${l.website.replace(/^https?:\/\//, "")}</a>` : null}<br><span class="soft">${l.notes}</span></td><td>${l.channel}<br><bdi>${l.contact}</bdi>${l.source_url ? html`<br><a href="${l.source_url}" rel="noopener noreferrer">מקור</a>` : null}</td><td>${LS[l.status]}${l.last_touch ? html`<br><span class="soft">${day(l.last_touch)}</span>` : null}</td><td><form method="post" action="/admin/partners/${l.id}/status"><label class="vh" for="s${l.id}">מצב של ${l.name}</label><select id="s${l.id}" name="status">${Object.entries(LS).map(([k, t]) => html`<option value="${k}"${k === l.status ? html` selected` : null}>${t}</option>`)}</select><button class="small alt">עדכון</button></form>${["new", "interested"].includes(l.status) ? html`<form method="post" action="/admin/partners/${l.id}/draft"><button class="small">הכנת טיוטה</button></form>` : null}</td></tr>`))}<br>
<div class="two"><form method="post" action="/admin/partners" class="card"><h2>הוספת שותף אפשרי</h2>${[["name", "שם"], ["role", "תפקיד (מעצב, מפקח, מתווך)"], ["website", "אתר"], ["channel", "ערוץ (אימייל, טופס, לינקדאין)"], ["contact", "פרטי קשר"], ["source_url", "איפה הפרטים פורסמו"], ["notes", "הערות"]].map(([n, t]) => html`<div class="field"><label for="${n}">${t}</label><input id="${n}" name="${n}"${n === "name" ? html` required` : null}></div>`)}<button>הוספה</button></form><form method="post" action="/admin/partners/import" class="card"><h2>ייבוא מ־CSV</h2><label for="csv">הדביקו את תוכן הקובץ</label><p class="hint ltr" id="ch">name,role,website,channel,contact,source_url,notes</p><textarea id="csv" name="csv" rows="10" class="ltr" aria-describedby="ch" required></textarea><p></p><button>ייבוא</button></form></div>`);
});
admin.post("/admin/partners", async (req, res) => {
  const cell = (k: string) => `"${str(req.body[k], 1000).replaceAll('"', '""')}"`, cols = ["name", "role", "website", "channel", "contact", "source_url", "notes"];
  const r = await importLeads(`${cols.join(",")}\n${cols.map(cell).join(",")}`);
  res.redirect(303, r.added ? "/admin/partners?m=saved" : `/admin/partners?${say("הוא כבר קיים או שחסר שם.")}`);
});
admin.post("/admin/partners/import", async (req, res) => { const r = await importLeads(typeof req.body.csv === "string" ? req.body.csv : ""); res.redirect(303, r.added ? "/admin/partners?m=saved" : `/admin/partners?${say(`לא נוסף אף אחד (${r.skipped} כפולים או בלי שם).`)}`); });
admin.post("/admin/partners/:id/status", async (req, res) => { if (LS[req.body.status]) await q("UPDATE leads SET status = $2 WHERE id = $1", [req.params.id, req.body.status]); res.redirect(303, "/admin/partners?m=saved"); });
admin.post("/admin/partners/:id/draft", async (req, res) => { const m = await draftForLead(req.params.id); res.redirect(303, `/admin/partners?${say(m)}`); });

admin.get("/admin/support", async (req, res) => {
  const ts = await q("SELECT t.*, u.id AS uid FROM tickets t LEFT JOIN users u ON u.id = t.user_id ORDER BY t.status = 'open' DESC, t.created_at DESC LIMIT 60"), link = str(req.query.reset, 80);
  const ms = ts.length ? await q("SELECT * FROM ticket_messages WHERE ticket_id = ANY($1) ORDER BY created_at", [ts.map((t) => t.id)]) : [];
  view(req, res, "פניות", html`${link ? html`<div class="msg info"><label for="rl">קישור איפוס, פעיל לשעה. שלחו אותו רק לאימייל הרשום בחשבון.</label><input class="ltr" id="rl" readonly value="${config.appUrl}/reset/${link}"></div>` : null}${ts.length ? null : html`<p class="soft">אין פניות.</p>`}${ts.map((t) => html`<section class="card"><h2>${t.subject} <span class="tag ${t.status === "open" ? "serious" : ""}">${{ open: "פתוחה", answered: "נענתה", closed: "סגורה" }[t.status as "open"]}</span></h2><p><bdi>${t.email}</bdi>${t.uid ? "" : " (לא מחובר לחשבון)"}, ${when(t.created_at)}</p>${ms.filter((m) => m.ticket_id === t.id).map((m) => html`<div class="talk ${m.author}">${m.author === "auto" ? "(אוטומטי) " : ""}${m.body}</div>`)}<form method="post" action="/admin/support/${t.id}"><label for="m${t.id}">תשובה</label><textarea id="m${t.id}" name="body" rows="3" maxlength="4000"></textarea><p></p><div class="row"><button name="do" value="reply">שליחה</button><button name="do" value="close" class="alt">סגירה בלי תשובה</button></div></form></section>`)}
<form method="post" action="/admin/reset" class="card"><h2>קישור לאיפוס סיסמה</h2><p>השתמשו רק כשהפנייה הגיעה מהאימייל של החשבון.</p><label for="em">אימייל הלקוח</label><input class="ltr" id="em" name="email" type="email" required><p></p><button class="alt">יצירת קישור</button></form>`);
});
admin.post("/admin/support/:id", async (req, res) => {
  const t = await one("SELECT * FROM tickets WHERE id = $1", [req.params.id]), body = str(req.body.body, 4000);
  if (t && req.body.do === "close") await q("UPDATE tickets SET status = 'closed' WHERE id = $1", [t.id]);
  else if (t && body) {
    await q("INSERT INTO ticket_messages (id, ticket_id, author, body) VALUES ($1,$2,'admin',$3)", [id(), t.id, body]);
    await q("UPDATE tickets SET status = 'answered', auto_done = true WHERE id = $1", [t.id]);
    await queueMail(t.email, `תשובה לפנייה: ${t.subject}`, `${body}\n\nלהמשך השיחה: ${config.appUrl}/support/${t.token}`);
  }
  res.redirect(303, "/admin/support?m=sent");
});
admin.post("/admin/reset", async (req, res) => {
  const u = await one("SELECT id FROM users WHERE email = $1 AND NOT is_admin", [str(req.body.email).toLowerCase()]);
  if (!u) return void res.redirect(303, `/admin/support?${say("אין חשבון עם האימייל הזה.")}`);
  const t = token();
  await q("INSERT INTO resets VALUES ($1, $2, now() + interval '1 hour')", [sha(t), u.id]);
  res.redirect(303, `/admin/support?reset=${t}`);
});

admin.get("/admin/log", async (req, res) => {
  const er = await q("SELECT * FROM errors ORDER BY created_at DESC LIMIT 40"), ai = await q("SELECT * FROM ai_log ORDER BY created_at DESC LIMIT 40"), rp = await q("SELECT day, body FROM reports ORDER BY day DESC LIMIT 14"), fb = await q("SELECT * FROM feedback ORDER BY created_at DESC LIMIT 40"), ob = await q("SELECT * FROM outbox ORDER BY created_at DESC LIMIT 40"), bk = await one("SELECT created_at FROM events WHERE name = 'backup' ORDER BY created_at DESC LIMIT 1");
  const fs = await health(), beat = await getState("tick");
  view(req, res, "תקלות ויומן", html`<section><h2>מצב המערכת</h2>${fs.length ? html`<ul class="faults">${fs.map((f) => html`<li>${f.text}</li>`)}</ul>` : html`<p>לא זוהו תקלות.</p>`}<p class="soft">העבודה האוטומטית רצה לאחרונה: ${beat ? when(beat) : "עוד לא"}.</p></section><section><h2>גיבוי</h2><p>${bk ? `הגיבוי האחרון: ${when(bk.created_at)}` : "עוד לא נעשה גיבוי."}</p>${config.backupKey.length >= 16 ? html`<form method="post" action="/admin/backup"><button class="alt">הורדת גיבוי מוצפן</button></form>` : html`<p>כדי לגבות צריך להגדיר BACKUP_KEY של 16 תווים לפחות.</p>`}</section><section><h2>משוב</h2>${table("משוב", ["מתי", "דירוג", "מה כתבו"], fb.map((f) => html`<tr><td>${day(f.created_at)}</td><td>${f.rating}</td><td>${f.body}</td></tr>`))}</section><section><h2>פעולות AI</h2>${table("פעולות AI", ["מתי", "משימה", "תוצאה", "טוקנים"], ai.map((a) => html`<tr><td>${when(a.created_at)}</td><td>${a.task} (${a.provider})</td><td>${a.ok ? "הצליח" : `נכשל: ${a.detail}`}</td><td>${a.tokens_in + a.tokens_out}</td></tr>`))}</section><section><h2>שגיאות</h2>${table("שגיאות", ["מתי", "איפה", "מה"], er.map((e) => html`<tr><td>${when(e.created_at)}</td><td>${e.place}</td><td>${e.message}</td></tr>`))}</section><section><h2>אימיילים</h2>${table("אימיילים", ["מתי", "אל", "נושא", "מצב"], ob.map((o) => html`<tr><td>${when(o.created_at)}</td><td class="ltr">${o.recipient}</td><td>${o.subject}</td><td>${{ queued: "בתור", sending: "נשלח עכשיו", sent: "נשלח", failed: "נכשל", skipped: "לא נשלח (אימייל כבוי)" }[o.status as "sent"]}${o.error ? `: ${o.error}` : ""}</td></tr>`))}</section><section><h2>דוחות יומיים</h2>${rp.map((r) => html`<details class="q"><summary>${day(r.day)}</summary><div class="prewrap">${r.body}</div></details>`)}</section>`);
});
admin.post("/admin/backup", async (_req, res) => { const b = await makeBackup(config.backupKey); await event("backup", "", { bytes: b.length }); res.attachment(`lifnei-${isoDay()}.backup`).send(b); });

admin.get("/admin/settings", async (req, res) => {
  const s = await getSettings(), cs = await q("SELECT * FROM costs ORDER BY day DESC LIMIT 50");
  const f = (n: keyof Settings, t: string, h = "", area = false) => html`<div class="field"><label for="${n}">${t}</label>${h ? html`<p class="hint" id="${n}h">${h}</p>` : null}${area ? html`<textarea id="${n}" name="${n}" rows="4">${s[n]}</textarea>` : html`<input id="${n}" name="${n}" value="${s[n]}">`}</div>`;
  const conns: [string, boolean, string][] = [["AI", Boolean(aiProvider()), "קורא צילומים, עונה על שאלות וכותב טיוטות."], ["אימייל (Brevo)", mailOn(), "שולח אישורים, התראות ודוח יומי."], ["Facebook", connected("Facebook"), "מפרסם פוסטים שאישרתם."], ["Instagram", connected("Instagram"), "מפרסם סרטונים שאישרתם."], ["הפעלה חיצונית וגיבוי", Boolean(config.cronSecret && config.backupKey.length >= 16), "דורש CRON_SECRET ו־BACKUP_KEY."]];
  view(req, res, "הגדרות", html`<div class="two"><form method="post" class="card"><h2>המוכר והתשלום</h2><p>הפרטים כאן מופיעים ללקוחות. הם צריכים להיות של בעל התיק ברשות המסים ובעל חשבון הבנק. המכירה נפתחת כשיש שם, מספר, אימייל ולפחות אמצעי תשלום אחד.</p>${f("businessName", "שם העסק או בעל התיק")}${f("ownerId", "מספר עוסק")}${f("contactEmail", "אימייל ליצירת קשר")}${f("contactPhone", "טלפון")}${f("bank", "פרטי העברה בנקאית", "שם מלא, בנק, סניף וחשבון", true)}${f("bit", "ביט", "מספר הטלפון והשם שמופיע בביט. בדקו מול ביט שמותר לקבל בחשבון הזה תשלומים על מכירה.", true)}${f("taxNote", "הערות לעצמך")}<button>שמירה</button></form><div><section class="card"><h2>חיבורים</h2><ul>${conns.map(([t, on, why]) => html`<li><strong>${t}:</strong> ${on ? "מוגדר" : "לא מוגדר"}. ${why}</li>`)}</ul>${config.metaToken ? html`<form method="post" action="/admin/meta-check"><button class="small alt">בדיקת החיבור ל־Meta</button></form>` : null}</section><br><form method="post" action="/admin/costs" class="card"><h2>רישום עלות</h2><div class="field"><label for="day">תאריך</label><input id="day" name="day" type="date" value="${isoDay()}" required></div><div class="field"><label for="label">על מה</label><input id="label" name="label" required></div><div class="field"><label for="amount">סכום (₪)</label><input id="amount" name="amount" inputmode="decimal" required></div><button>הוספה</button></form><br>${table("עלויות", ["תאריך", "על מה", "סכום", ""], cs.map((c) => html`<tr><td>${day(c.day)}</td><td>${c.label}</td><td>${ils(c.agorot)}</td><td><form method="post" action="/admin/costs/${c.id}/delete"><button class="small danger">מחיקה<span class="vh"> של ${c.label}</span></button></form></td></tr>`))}</div></div>`);
});
admin.post("/admin/settings", async (req, res) => {
  const b = req.body;
  await saveSettings({ businessName: str(b.businessName, 100), ownerId: str(b.ownerId, 20), contactEmail: str(b.contactEmail, 120), contactPhone: str(b.contactPhone, 30), bank: str(b.bank, 500), bit: str(b.bit, 300), taxNote: str(b.taxNote, 500) });
  res.redirect(303, "/admin/settings?m=saved");
});
admin.post("/admin/costs", async (req, res) => {
  const n = Math.round(Number(str(req.body.amount).replace(/[₪,\s]/g, "")) * 100), d = str(req.body.day, 10);
  if (!(n >= 0 && n < 1e8) || !/^\d{4}-\d{2}-\d{2}$/.test(d) || Number.isNaN(Date.parse(d)) || !str(req.body.label)) return void res.redirect(303, `/admin/settings?${say("בדקו את התאריך, התיאור והסכום.")}`);
  await q("INSERT INTO costs VALUES ($1,$2,$3,$4)", [id(), d, str(req.body.label, 120), n]);
  res.redirect(303, "/admin/settings?m=saved");
});
admin.post("/admin/costs/:id/delete", async (req, res) => { await q("DELETE FROM costs WHERE id = $1", [req.params.id]); res.redirect(303, "/admin/settings?m=saved"); });
