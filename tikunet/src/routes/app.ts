import { Router } from "express";
import type { Brand } from "../auth.ts";
import { needUser } from "../auth.ts";
import { ils, productBySku, PRODUCTS } from "../catalog.ts";
import { config } from "../config.ts";
import { canSell, event, getSettings, id, one, q, token, tx, type Row, type Settings } from "../db.ts";
import { day, html, isoDay, when, type Html } from "../html.ts";
import { queueMail, tellAdmin } from "../mail.ts";
import { createOrder, credits, openProject, returnProject, startRescan } from "../orders.ts";
import { DEFAULT_RATE, linesFrom, money, parseLines, totals, type Line } from "../quote.ts";
import { normalizeUrl, ScanError } from "../scan/scanner.ts";
import type { ScanResult } from "../scan/types.ts";
import { statementText, type StatementForm } from "../statement.ts";
import { err, notice, page } from "../views/layout.ts";
import { compare, issueCard, limits, notesBlock, pagesBlock, scoreHead } from "../views/report.ts";
import { runQueue } from "../worker.ts";
import { waitingBlock } from "./public.ts";

export const app = Router();
app.use("/app", needUser);
const str = (v: unknown, max = 200) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const kick = () => void runQueue().catch((e) => console.error(e));
const view = (req: any, res: any, title: string, body: Html, code = 200) => void res.status(code).send(page({ title: `${title} | תיקונט`, noindex: true, user: req.user, path: req.path === "/" ? "/app" : req.path, body: html`<div class="wrap">${notice(req)}${body}</div>` }));

app.get("/app", async (req, res) => {
  const u = req.user!, n = await credits(u.id);
  const ps = await q("SELECT p.*, s.status, s.score, qt.status AS quote FROM projects p LEFT JOIN LATERAL (SELECT status, score FROM scans WHERE project_id = p.id ORDER BY created_at DESC LIMIT 1) s ON true LEFT JOIN quotes qt ON qt.project_id = p.id WHERE p.user_id = $1 ORDER BY p.created_at DESC", [u.id]);
  const os = await q("SELECT * FROM orders WHERE user_id = $1 AND status IN ('pending','claimed') ORDER BY created_at DESC", [u.id]);
  const st: Record<string, string> = { queued: "ממתין לסריקה", running: "נסרק עכשיו", failed: "הסריקה נכשלה" }, qs: Record<string, string> = { draft: "טיוטה", sent: "נשלחה", approved: "אושרה" };
  view(req, res, "הפרויקטים שלי", html`<div class="row"><h1 class="nomargin">הפרויקטים שלי</h1><span class="push">${n === 1 ? "פרויקט אחד פנוי" : `${n} פרויקטים פנויים`}</span><a class="btn" href="${n ? "/app/new" : "/app/buy"}">${n ? "פרויקט חדש" : "רכישת פרויקט"}</a></div><br>
${os.map((o) => html`<div class="msg info">הזמנה <bdi>${o.ref}</bdi> בסך ${ils(o.agorot)}: ${o.status === "claimed" ? "התשלום בבדיקה" : "מחכה לתשלום"}. <a href="/app/orders/${o.id}">פרטים</a></div>`)}
${ps.length ? html`<div class="scroll" tabindex="0" role="region" aria-label="רשימת הפרויקטים"><table><thead><tr><th>לקוח</th><th>ציון</th><th>הצעת מחיר</th><th>נפתח</th></tr></thead><tbody>${ps.map((p) => html`<tr><td><a href="/app/p/${p.id}">${p.name}</a><br><span class="soft ltr">${new URL(p.url).hostname}</span></td><td>${p.status === "done" ? p.score : st[p.status]}</td><td>${p.quote ? html`<span class="tag ${p.quote === "approved" ? "good" : ""}">${qs[p.quote]}</span>` : "עוד לא"}</td><td>${day(p.created_at)}</td></tr>`)}</tbody></table></div>` : html`<div class="card"><h2>עוד אין פרויקטים</h2><p>פרויקט הוא אתר אחד של לקוח: סריקה מלאה, דוח והצעת מחיר. אפשר להתחיל <a href="/">בסריקה חינם של דף הבית</a>.</p></div>`}`);
});

/* buying */
const payWays = (s: Settings, ref: string, amount: string) => html`<ul>${s.bank ? html`<li><strong>העברה בנקאית</strong><div class="prewrap">${s.bank}</div></li>` : null}${s.bit ? html`<li><strong>ביט</strong><div class="prewrap">${s.bit}</div></li>` : null}${s.paymentLink ? html`<li><strong>תשלום מקוון</strong><br><a href="${s.paymentLink}" rel="noopener">מעבר לעמוד התשלום</a></li>` : null}</ul><p>סכום מדויק: <strong>${amount}</strong>. כתבו בהערות להעברה: <strong class="ltr">${ref}</strong></p>`;
app.get("/app/buy", async (req, res) => {
  const open = canSell(await getSettings());
  view(req, res, "רכישה", html`<h1>רכישת פרויקטים</h1>${open ? html`<p>תשלום חד־פעמי. אחרי ההזמנה יופיעו פרטי התשלום.</p>` : html`<div class="msg info">התשלום באתר עוד לא נפתח. <a href="/support">כתבו לנו</a> ונעדכן אתכם כשאפשר יהיה לקנות.</div>`}<div class="grid">${PRODUCTS.map((p) => html`<div class="card"><h2>${p.name}</h2><p class="price">${ils(p.agorot)}</p><p class="soft">${p.note}</p>${open ? html`<form method="post" action="/app/buy"><input type="hidden" name="sku" value="${p.sku}"><button>הזמנה<span class="vh"> של ${p.name}</span></button></form>` : null}</div>`)}</div><p class="soft"><br>אפשר לבטל ולקבל החזר בתוך 14 יום כל עוד לא נפתח פרויקט. <a href="/terms">התנאים המלאים</a></p>`);
});
app.post("/app/buy", async (req, res) => {
  const p = productBySku(req.body.sku);
  if (!p || !canSell(await getSettings())) return void res.redirect(303, "/app/buy?m=cant");
  res.redirect(303, `/app/orders/${(await createOrder(req.user!.id, p)).id}`);
});
const myOrder = (req: any) => one("SELECT * FROM orders WHERE id = $1 AND user_id = $2", [req.params.id, req.user.id]);
app.get("/app/orders/:id", async (req, res, next) => {
  const o = await myOrder(req), s = await getSettings();
  if (!o) return next();
  const p = productBySku(o.sku);
  const st: Record<string, Html> = {
    pending: html`<section class="card"><h2>1. משלמים</h2>${payWays(s, o.ref, ils(o.agorot))}</section><section class="card"><h2>2. מדווחים</h2><p>כך נדע איזה תשלום לחפש. הפרויקטים ייפתחו אחרי שנראה את הכסף בחשבון, בדרך כלל בתוך יום עסקים.</p><form method="post" action="/app/orders/${o.id}/claim"><div class="field"><label for="method">איך שילמתם?</label><select id="method" name="method"><option value="bank">העברה בנקאית</option><option value="bit">ביט</option><option value="link">תשלום מקוון</option></select></div><div class="field"><label for="payer">על שם מי התשלום?</label><input id="payer" name="payer" maxlength="100" autocomplete="name" required></div><div class="field"><label for="note">מספר אסמכתא (אם יש)</label><input id="note" name="note" maxlength="200"></div><button>שילמתי</button></form></section>`,
    claimed: html`<div class="msg info">קיבלנו את הדיווח ואנחנו בודקים שהתשלום נכנס. אין צורך לשלם שוב.</div>`,
    paid: html`<div class="msg ok">התשלום אושר ב־${o.paid_at && day(o.paid_at)}. <a href="/app">לפרויקטים</a></div>${o.receipt_no ? html`<p>מספר קבלה: <bdi>${o.receipt_no}</bdi></p>` : null}`,
    cancelled: html`<div class="msg info">ההזמנה נסגרה. אם כבר שילמתם, <a href="/support">כתבו לנו</a> עם מספר ההזמנה.</div>`,
    refunded: html`<div class="msg info">ההזמנה בוטלה והכסף הוחזר.</div>`,
  };
  view(req, res, `הזמנה ${o.ref}`, html`<div class="narrow"><h1>הזמנה <bdi>${o.ref}</bdi></h1><p>${p?.name ?? o.sku}, ${ils(o.agorot)}</p>${st[o.status]}</div>`);
});
app.post("/app/orders/:id/claim", async (req, res) => {
  const claim = { method: ["bank", "bit", "link"].includes(req.body.method) ? req.body.method : "bank", payer: str(req.body.payer, 100), note: str(req.body.note) };
  const o = await one("UPDATE orders SET status = 'claimed', claim = $3 WHERE id = $1 AND user_id = $2 AND status = 'pending' RETURNING *", [req.params.id, req.user!.id, JSON.stringify(claim)]);
  if (o) await tellAdmin(`תשלום לבדיקה: ${o.ref}, ${ils(o.agorot)}`, `דווח על תשלום על שם ${claim.payer}.\nבדקו בחשבון שהכסף נכנס, ואז אשרו:\n${config.appUrl}/admin/orders`);
  res.redirect(303, `/app/orders/${req.params.id}${o ? "?m=claimed" : ""}`);
});

/* projects */
const newForm = (e: string | null, url: string, name = "") => html`<div class="narrow">${err(e)}<h1>פרויקט חדש</h1><form method="post" action="/app/new" class="card"><div class="field"><label for="name">שם הלקוח</label><input id="name" name="name" value="${name}" maxlength="80" required></div><div class="field"><label for="url">כתובת האתר</label><input class="ltr" id="url" name="url" value="${url}" inputmode="url" placeholder="example.co.il" required></div><div class="field"><label class="check"><input type="checkbox" name="ok" value="1" required><span>יש לי סיבה לגיטימית לבדוק את האתר: הוא שלי, של לקוח שלי או של מי שאני מכין או מכינה לו הצעה</span></label></div><p class="soft">הפתיחה מנצלת פרויקט אחד מהחשבון.</p><button>פתיחה וסריקה</button></form></div>`;
app.get("/app/new", async (req, res) => ((await credits(req.user!.id)) < 1 ? res.redirect("/app/buy?m=nocredit") : view(req, res, "פרויקט חדש", newForm(null, str(req.query.url, 500)))));
app.post("/app/new", async (req, res) => {
  const name = str(req.body.name, 80);
  let url: string;
  try { url = normalizeUrl(req.body.url); } catch (e) { if (e instanceof ScanError) return view(req, res, "פרויקט חדש", newForm(e.message, str(req.body.url), name), 400); throw e; }
  if (!name || req.body.ok !== "1") return view(req, res, "פרויקט חדש", newForm("מלאו את שם הלקוח ואשרו את התיבה.", url, name), 400);
  const p = await openProject(req.user!.id, name, url);
  if (!p) return void res.redirect(303, "/app/buy?m=nocredit");
  kick();
  res.redirect(303, `/app/p/${p}`);
});
const mine = (req: any) => one("SELECT * FROM projects WHERE id = $1 AND user_id = $2", [req.params.id, req.user.id]);
const doneScans = (pid: string) => q("SELECT * FROM scans WHERE project_id = $1 AND status = 'done' ORDER BY created_at", [pid]);
const tabs = (p: Row, here: string) => html`<h1>${p.name}</h1><p class="soft ltr">${p.url}</p><nav class="subnav" aria-label="הפרויקט">${[["", "ליקויים"], ["/quote", "הצעת מחיר"], ["/statement", "הצהרת נגישות"]].map(([h, t]) => (h === here ? html`<a href="/app/p/${p.id}${h}" aria-current="page">${t}</a>` : html`<a href="/app/p/${p.id}${h}">${t}</a>`))}</nav>`;
export const changes = (a: Row, b: Row) => { const c = compare(a.result, b.result); return html`<section class="card"><h2>מה השתנה מאז הסריקה הראשונה</h2><p><strong>הציון עבר מ־${a.score} ל־${b.score}</strong> (${day(a.finished_at)} עד ${day(b.finished_at)})</p>${c.gone.length ? html`<p>תוקנו: ${c.gone.map((i) => i.title).join(", ")}</p>` : null}${c.less.length ? html`<p>השתפרו: ${c.less.map((i) => `${i.title} (מ־${i.places} ל־${i.now})`).join(", ")}</p>` : null}${c.fresh.length ? html`<p>חדשים: ${c.fresh.map((i) => i.title).join(", ")}</p>` : null}${!c.gone.length && !c.less.length && !c.fresh.length ? html`<p>לא נמצא שינוי.</p>` : null}</section>`; };
app.get("/app/p/:id", async (req, res, next) => {
  const p = await mine(req);
  if (!p) return next();
  const last = (await one("SELECT * FROM scans WHERE project_id = $1 ORDER BY created_at DESC LIMIT 1", [p.id]))!, done = await doneScans(p.id), now = done.at(-1);
  if (!now && last.status !== "failed") return view(req, res, p.name, waitingBlock(last));
  if (!now) return view(req, res, p.name, html`${tabs(p, "")}${err(last.error)}<div class="row"><form method="post" action="/app/p/${p.id}/rescan"><button>ניסיון נוסף</button></form><form method="post" action="/app/p/${p.id}/return"><button class="alt">ביטול הפרויקט והחזרת הקרדיט</button></form></div>`);
  const r = now.result as ScanResult, busy = last.status === "queued" || last.status === "running", active = new Date(p.expires_at) > new Date();
  view(req, res, p.name, html`${tabs(p, "")}${busy ? html`<div class="msg info" data-poll="/s/${last.token}/status"><span id="pollsay">סורקים שוב</span>. התוצאות הקודמות מוצגות בינתיים.</div>` : last.status === "failed" ? err(`הסריקה החוזרת נכשלה ולא נספרה: ${last.error}`) : null}
<div class="two"><div>${scoreHead(now.score, r)}${limits}<p class="row"><a class="btn" href="/app/p/${p.id}/quote">הכנת הצעת מחיר</a>${!busy && active && p.rescans_left > 0 ? html`<form method="post" action="/app/p/${p.id}/rescan"><button class="alt">סריקה חוזרת (נשארו ${p.rescans_left})</button></form>` : null}</p><p class="soft">נסרק ${when(now.finished_at)}. סריקות חוזרות פתוחות עד ${day(p.expires_at)}.</p></div>
<div class="card"><h2>דוח ללקוח</h2><p>קישור לדוח במיתוג שלכם. כל מי שיש לו את הקישור יכול לראות אותו.</p><label for="share">קישור</label><input class="ltr" id="share" readonly value="${config.appUrl}/r/${p.share_token}"><p></p><div class="row"><button data-copy="share">העתקה</button><a class="btn alt" href="/r/${p.share_token}">פתיחה</a></div></div></div><br>
${done.length > 1 ? changes(done[0], now) : null}<section><h2>הליקויים</h2>${r.issues.map((i, n) => issueCard(i, n + 1, r.pages, n === 0))}${r.issues.length ? null : html`<p>הבדיקה האוטומטית לא מצאה ליקויים.</p>`}</section>${notesBlock(r)}${pagesBlock(r)}
<section class="card"><h2>איך היה?</h2><form method="post" action="/app/p/${p.id}/feedback"><div class="field"><label for="rating">כמה הפרויקט הזה עזר לכם?</label><select id="rating" name="rating"><option value="5">5 – מאוד</option><option value="4">4</option><option value="3">3</option><option value="2">2</option><option value="1">1 – בכלל לא</option></select></div><div class="field"><label for="fb">מה היה חסר?</label><textarea id="fb" name="body" rows="2" maxlength="1000"></textarea></div><button class="small alt">שליחת משוב</button></form></section>`);
});
app.post("/app/p/:id/rescan", async (req, res) => { const ok = await startRescan(req.user!.id, req.params.id); if (ok) kick(); res.redirect(303, `/app/p/${encodeURIComponent(req.params.id)}${ok ? "" : "?m=cant"}`); });
app.post("/app/p/:id/return", async (req, res) => { const ok = await returnProject(req.user!.id, req.params.id); res.redirect(303, ok ? "/app?m=returned" : "/app?m=cant"); });
app.post("/app/p/:id/feedback", async (req, res, next) => {
  const p = await mine(req), n = Number(req.body.rating);
  if (!p || ![1, 2, 3, 4, 5].includes(n)) return next();
  await q("INSERT INTO feedback (id, user_id, project_id, rating, body) VALUES ($1,$2,$3,$4,$5)", [id(), req.user!.id, p.id, n, str(req.body.body, 1000)]);
  res.redirect(303, `/app/p/${p.id}?m=thanks`);
});

/* quote */
const rateOf = (b: Brand) => b.rate || DEFAULT_RATE;
async function quoteOf(p: Row, brand: Brand): Promise<Row | null> {
  const has = await one("SELECT *, valid_until::text AS valid FROM quotes WHERE project_id = $1", [p.id]);
  if (has) return has;
  const s = (await doneScans(p.id)).at(-1);
  if (!s) return null;
  await q("INSERT INTO quotes (id, project_id, token, intro, items, vat_percent, valid_until) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING", [id(), p.id, token(), `שלום,\nבדקנו את הנגישות של האתר ומצאנו ${s.result.issues.length} סוגי ליקויים. כאן מפורט מה נתקן וכמה זה עולה.`, JSON.stringify(linesFrom(s.result, rateOf(brand))), brand.vat ?? 0, isoDay(new Date(Date.now() + 30 * 864e5))]);
  return (await one("SELECT *, valid_until::text AS valid FROM quotes WHERE project_id = $1", [p.id]))!;
}
app.get("/app/p/:id/quote", async (req, res, next) => {
  const p = await mine(req);
  if (!p) return next();
  const u = req.user!, qt = await quoteOf(p, u.brand);
  if (!qt) return void res.redirect(`/app/p/${p.id}`);
  const lines = qt.items as Line[], t = totals(lines, Number(qt.vat_percent)), done = qt.status === "approved";
  const link = html`<section class="card"><h2>קישור ללקוח</h2>${qt.status === "draft" ? html`<p>הקישור ייפתח אחרי שתפרסמו את ההצעה.</p><form method="post" action="/app/p/${p.id}/quote/send"><button>פרסום ההצעה</button></form>` : html`<label for="ql">שלחו את הקישור הזה ללקוח</label><input class="ltr" id="ql" readonly value="${config.appUrl}/q/${qt.token}"><p></p><div class="row"><button data-copy="ql">העתקה</button><a class="btn alt" href="/q/${qt.token}">פתיחה</a></div>`}</section>`;
  view(req, res, `הצעת מחיר: ${p.name}`, html`${tabs(p, "/quote")}${u.brand.studio ? null : html`<div class="msg info">עוד לא הגדרתם שם ולוגו. <a href="/app/brand">הגדרת מיתוג</a></div>`}
${done ? html`<div class="msg ok">${qt.approved_name} אישר או אישרה את ההצעה ב־${when(qt.approved_at)}, על סך ${money(t.total)}. ההצעה נעולה לעריכה.</div>${link}` : html`<form method="post"><table class="lines"><caption class="vh">שורות ההצעה</caption><thead><tr><th>עבודה</th><th>שעות</th><th>מחיר (₪)</th></tr></thead><tbody>${lines.map((l) => html`<tr><td><input name="title" aria-label="תיאור העבודה" value="${l.title}" maxlength="200"></td><td class="h"><input name="hours" aria-label="שעות" type="number" min="0" step="0.25" value="${l.hours}"></td><td class="p"><input name="price" aria-label="מחיר בשקלים" type="number" min="0" step="1" value="${l.price}"></td></tr>`)}</tbody></table><p class="soft">השעות נראות רק לכם. מחקו תיאור כדי להסיר שורה. השאירו מחיר ריק כדי לחשב אותו לפי ₪${rateOf(u.brand)} לשעה.</p><p><button type="button" class="small alt" data-addline>הוספת שורה</button></p>
<p class="price">${money(t.total)}</p><p class="soft">${t.vat ? `כולל מע״מ ${money(t.vat)}` : "ללא תוספת מע״מ"}</p>
<div class="two"><div class="field"><label for="intro">פתיח ללקוח</label><textarea id="intro" name="intro" rows="5" maxlength="2000">${qt.intro}</textarea></div><div><div class="field"><label for="vat">מע״מ</label><select id="vat" name="vat"><option value="0"${Number(qt.vat_percent) ? null : html` selected`}>לא מוסיפים מע״מ</option><option value="18"${Number(qt.vat_percent) ? html` selected` : null}>מוסיפים 18%</option></select></div><div class="field"><label for="valid">בתוקף עד</label><input id="valid" name="valid" type="date" value="${qt.valid}" required></div></div></div><button>שמירה</button></form><br>${link}`}`);
});
app.post("/app/p/:id/quote", async (req, res, next) => {
  const p = await mine(req);
  if (!p) return next();
  const lines = parseLines(req.body, rateOf(req.user!.brand)), valid = /^\d{4}-\d{2}-\d{2}$/.test(req.body.valid) && !Number.isNaN(Date.parse(req.body.valid)) ? req.body.valid : null;
  if (!lines.length || !valid) return void res.redirect(303, `/app/p/${p.id}/quote?e=${encodeURIComponent("צריך לפחות שורה אחת ותאריך תוקף.")}`);
  const ok = await one("UPDATE quotes SET items = $2, intro = $3, vat_percent = $4, valid_until = $5, updated_at = now() WHERE project_id = $1 AND status <> 'approved' RETURNING id", [p.id, JSON.stringify(lines), str(req.body.intro, 2000), req.body.vat === "18" ? 18 : 0, valid]);
  res.redirect(303, `/app/p/${p.id}/quote?m=${ok ? "saved" : "cant"}`);
});
app.post("/app/p/:id/quote/send", async (req, res, next) => {
  const p = await mine(req);
  if (!p) return next();
  if (await one("UPDATE quotes SET status = 'sent' WHERE project_id = $1 AND status = 'draft' RETURNING id", [p.id])) await event("quote-sent");
  res.redirect(303, `/app/p/${p.id}/quote`);
});

/* statement */
app.get("/app/p/:id/statement", async (req, res, next) => {
  const p = await mine(req);
  if (!p) return next();
  const f = (p.statement ?? {}) as Partial<StatementForm>, s = (await doneScans(p.id)).at(-1);
  const field = (n: keyof StatementForm, label: string, hint = "") => html`<div class="field"><label for="${n}">${label}</label>${hint ? html`<p class="hint" id="${n}h">${hint}</p>` : null}<input id="${n}" name="${n}" value="${f[n] as string}" maxlength="300"${hint ? html` aria-describedby="${n}h"` : null}></div>`;
  view(req, res, `הצהרת נגישות: ${p.name}`, html`${tabs(p, "/statement")}<p>הטיוטה מתארת את מה שהסריקה האחרונה מצאה. עברו עליה עם הלקוח ותקנו כל דבר שלא מדויק. היא אינה ייעוץ משפטי.</p><div class="two"><form method="post" class="card">${field("org", "שם העסק")}${field("contact", "איש קשר לנושאי נגישות")}${field("phone", "טלפון")}${field("email", "אימייל")}${field("place", "נגישות פיזית", "אם יש קבלת קהל: חניה, כניסה, מעלית, שירותים")}<button>יצירת הטיוטה</button></form>${f.org && s ? html`<div><label for="st">הטיוטה</label><textarea id="st" rows="24" readonly>${statementText(f as StatementForm, p.url, s.result, isoDay(s.finished_at))}</textarea><p></p><button data-copy="st">העתקה</button></div>` : null}</div>`);
});
app.post("/app/p/:id/statement", async (req, res, next) => {
  const p = await mine(req);
  if (!p) return next();
  await q("UPDATE projects SET statement = $2 WHERE id = $1", [p.id, JSON.stringify(Object.fromEntries(["org", "contact", "phone", "email", "place"].map((k) => [k, str(req.body[k], 300)])))]);
  res.redirect(303, `/app/p/${p.id}/statement`);
});

/* brand */
app.get("/app/brand", (req, res) => {
  const u = req.user!, b = u.brand;
  const f = (n: string, label: string, v: unknown, attrs: Html | null = null) => html`<div class="field"><label for="${n}">${label}</label><input id="${n}" name="${n}" value="${v as string}" maxlength="120"${attrs}></div>`;
  view(req, res, "מיתוג", html`<div class="narrow"><h1>המיתוג שלכם</h1><p>כך יופיעו הדוחות והצעות המחיר ללקוחות. השם תיקונט לא מופיע בהם.</p><form method="post" class="card">${f("studio", "שם הסטודיו", b.studio ?? u.name)}${f("phone", "טלפון", b.phone, html` class="ltr" type="tel"`)}${f("email", "אימייל ללקוחות", b.email ?? u.email, html` class="ltr" type="email"`)}<div class="field"><label for="logofile">לוגו</label><p class="hint" id="lh">PNG או JPG, עד 150KB</p>${b.logo ? html`<p><img src="${b.logo}" alt="הלוגו הנוכחי" height="48"></p><label class="check"><input type="checkbox" name="nologo" value="1">הסרת הלוגו</label>` : null}<input id="logofile" type="file" accept="image/png,image/jpeg" aria-describedby="lh"><input type="hidden" id="logodata" name="logo"><p id="logosay" role="status"></p></div><div class="field"><label for="color">צבע</label><input id="color" name="color" type="color" value="${b.color ?? "#14213a"}"></div>${f("rate", "תעריף לשעה (₪)", rateOf(b), html` type="number" min="30" max="2000"`)}<div class="field"><label for="vat">ברירת מחדל למע״מ</label><select id="vat" name="vat"><option value="0"${b.vat ? null : html` selected`}>עוסק פטור, בלי מע״מ</option><option value="18"${b.vat ? html` selected` : null}>מוסיפים 18%</option></select></div><div class="field"><label for="terms">תנאים שיופיעו בהצעה</label><textarea id="terms" name="terms" rows="4" maxlength="1500">${b.terms ?? "ההצעה כוללת את העבודות המפורטות בלבד. כתוביות לסרטונים, הנגשת מסמכים ותוכן חדש שיועלה לאתר לא כלולים."}</textarea></div><div class="field"><label class="check"><input type="checkbox" name="marketing" value="1"${u.marketing_ok ? html` checked` : null}><span>אפשר לשלוח לי עדכונים וטיפים באימייל</span></label></div><button>שמירה</button></form></div>`);
});
app.post("/app/brand", async (req, res) => {
  const b = req.body, old = req.user!.brand, logo = typeof b.logo === "string" ? b.logo : "";
  const m = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/]+=*)$/.exec(logo);
  if (logo) {
    const head = m && Buffer.from(m[2].slice(0, 16), "base64").toString("hex");
    if (!m || logo.length > 210_000 || !(m[1] === "png" ? head!.startsWith("89504e47") : head!.startsWith("ffd8ff"))) return void res.redirect(303, `/app/brand?e=${encodeURIComponent("הלוגו לא נשמר. צריך קובץ PNG או JPG עד 150KB.")}`);
  }
  const brand: Brand = { studio: str(b.studio, 80), phone: str(b.phone, 30), email: str(b.email, 120), color: /^#[0-9a-f]{6}$/i.test(b.color) ? b.color.toLowerCase() : "#14213a", rate: Math.min(2000, Math.max(30, Math.round(Number(b.rate)) || DEFAULT_RATE)), vat: b.vat === "18" ? 18 : 0, terms: str(b.terms, 1500), logo: b.nologo === "1" ? undefined : logo || old.logo };
  await q("UPDATE users SET brand = $2, marketing_ok = $3 WHERE id = $1", [req.user!.id, JSON.stringify(brand), b.marketing === "1"]);
  res.redirect(303, "/app/brand?m=saved");
});

/* pages the freelancer's client sees: no Tikunet branding, no login */
export const client = Router();
const brandBar = (b: Brand, name: string) => html`<header class="brandbar"><div class="wrap">${b.logo ? html`<img src="${b.logo}" alt="${b.studio || name}">` : html`<strong>${b.studio || name}</strong>`}<span class="push"><bdi>${b.phone}</bdi> <bdi>${b.email}</bdi></span></div></header>`;
const shell = (res: any, u: Row, title: string, body: Html, code = 200) => void res.status(code).send(page({ title, bare: true, noindex: true, brandColor: u.brand.color ?? "#14213a", body: html`${brandBar(u.brand, u.name)}<div class="wrap"><br>${body}</div>` }));
client.get("/r/:t", async (req, res, next) => {
  const p = await one("SELECT * FROM projects WHERE share_token = $1", [req.params.t]);
  const done = p ? await doneScans(p.id) : [], now = done.at(-1);
  if (!p || !now) return next();
  const u = (await one("SELECT name, brand FROM users WHERE id = $1", [p.user_id]))!, r = now.result as ScanResult;
  const shot = await one("SELECT 1 FROM shots WHERE scan_id = $1", [now.id]);
  shell(res, u, `דוח נגישות: ${p.name}`, html`<h1>דוח נגישות: ${p.name}</h1><p class="soft"><span class="ltr">${p.url}</span>, נבדק ב־${day(now.finished_at)}</p><div class="two"><div>${scoreHead(now.score, r)}${limits}<p class="noprint"><button data-print>הדפסה או שמירה כ־PDF</button></p></div>${shot ? html`<img class="shot" src="/shot/${now.token}.jpg" width="1280" height="900" alt="צילום מסך של דף הבית ביום הבדיקה">` : null}</div><br>${done.length > 1 ? changes(done[0], now) : null}<section><h2>מה נמצא</h2>${r.issues.map((i, n) => issueCard(i, n + 1, r.pages, false))}${r.issues.length ? null : html`<p>הבדיקה האוטומטית לא מצאה ליקויים.</p>`}</section>${notesBlock(r)}${pagesBlock(r)}`);
});
const quotePage = async (t: string) => {
  const qt = await one("SELECT qt.*, qt.valid_until::text AS valid, p.name AS client, p.url, p.share_token, u.name, u.brand, u.id AS uid, u.email AS uemail FROM quotes qt JOIN projects p ON p.id = qt.project_id JOIN users u ON u.id = p.user_id WHERE qt.token = $1 AND qt.status <> 'draft'", [t]);
  return qt;
};
const version = (qt: Row) => new Date(qt.updated_at).getTime();
const showQuote = (res: any, qt: Row, e: string | null = null, code = 200) => {
  const snap = qt.status === "approved" ? qt.approved_snapshot : { items: qt.items, vat: Number(qt.vat_percent), terms: qt.brand.terms };
  const t = totals(snap.items, snap.vat), late = qt.valid < isoDay();
  shell(res, qt, `הצעת מחיר: ${qt.client}`, html`${err(e)}${qt.status === "approved" ? html`<div class="msg ok">ההצעה אושרה על ידי ${qt.approved_name} ב־${when(qt.approved_at)}.</div>` : null}<h1>הצעת מחיר: תיקוני נגישות באתר</h1><p>עבור ${qt.client}, <span class="ltr">${qt.url}</span></p><p class="prewrap">${qt.intro}</p><p><a href="/r/${qt.share_token}">לדוח המלא</a></p>
<section><table><thead><tr><th>עבודה</th><th class="num">מחיר</th></tr></thead><tbody>${snap.items.map((l: Line) => html`<tr><td>${l.title}</td><td class="num">${money(l.price)}</td></tr>`)}${t.vat ? html`<tr><td>סכום ביניים</td><td class="num">${money(t.sub)}</td></tr><tr><td>מע״מ ${snap.vat}%</td><td class="num">${money(t.vat)}</td></tr>` : null}</tbody><tfoot><tr><td>סה״כ לתשלום</td><td class="num">${money(t.total)}</td></tr></tfoot></table></section>${snap.terms ? html`<section><h2>תנאים</h2><p class="prewrap">${snap.terms}</p></section>` : null}<p>ההצעה בתוקף עד ${day(qt.valid)}.</p><p class="noprint"><button class="alt" data-print>הדפסה או שמירה כ־PDF</button></p>
${qt.status === "sent" ? (late ? html`<div class="msg info">תוקף ההצעה עבר. בקשו הצעה מעודכנת.</div>` : html`<section class="card noprint"><h2>אישור ההצעה</h2><form method="post"><input type="hidden" name="v" value="${version(qt)}"><div class="field"><label for="name">שם מלא</label><input id="name" name="name" autocomplete="name" maxlength="100" required></div><div class="field"><label class="check"><input type="checkbox" name="ok" value="1" required><span>קראתי את ההצעה ומאשר או מאשרת אותה על סך ${money(t.total)}</span></label></div><button>אישור ההצעה</button></form></section>`) : null}`, code);
};
client.get("/q/:t", async (req, res, next) => { const qt = await quotePage(req.params.t); qt ? showQuote(res, qt) : next(); });
client.post("/q/:t", async (req, res, next) => {
  const qt = await quotePage(req.params.t), name = str(req.body.name, 100);
  if (!qt) return next();
  if (qt.status === "approved") return void res.redirect(303, `/q/${qt.token}`);
  if (!name || req.body.ok !== "1") return showQuote(res, qt, "כתבו שם מלא וסמנו את תיבת האישור.", 400);
  if (qt.valid < isoDay()) return showQuote(res, qt, "תוקף ההצעה עבר.", 400);
  const ok = await tx(async (t) => {
    const cur = (await t("SELECT * FROM quotes WHERE id = $1 FOR UPDATE", [qt.id]))[0];
    if (cur.status !== "sent" || String(version(cur)) !== req.body.v) return false; // edited after the client opened it
    await t("UPDATE quotes SET status = 'approved', approved_name = $2, approved_at = now(), approved_snapshot = $3 WHERE id = $1", [qt.id, name, JSON.stringify({ items: cur.items, vat: Number(cur.vat_percent), intro: cur.intro, terms: qt.brand.terms ?? "" })]);
    return true;
  });
  if (!ok) return showQuote(res, (await quotePage(req.params.t))!, "ההצעה עודכנה אחרי שפתחתם אותה. בדקו את הסכום ואשרו שוב.", 409);
  await event("quote-approved");
  await queueMail(qt.uemail, `ההצעה ל${qt.client} אושרה`, `${name} אישר או אישרה את ההצעה.\n${config.appUrl}/app/p/${qt.project_id}/quote`);
  res.redirect(303, `/q/${qt.token}`);
});
