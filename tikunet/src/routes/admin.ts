import { Router } from "express";
import { needAdmin, sha } from "../auth.ts";
import { aiProvider } from "../ai.ts";
import { makeBackup } from "../backup.ts";
import { ils, productBySku } from "../catalog.ts";
import { config } from "../config.ts";
import { canSell, event, getSettings, id, one, q, saveSettings, token, type Row, type Settings } from "../db.ts";
import { day, html, isoDay, when, type Html } from "../html.ts";
import { draftForLead, importLeads } from "../leads.ts";
import { mailOn, queueMail } from "../mail.ts";
import { stats, waiting } from "../operator.ts";
import { markPaid, markRefunded, PaymentError } from "../orders.ts";
import { notice, page } from "../views/layout.ts";

export const admin = Router();
admin.use("/admin", needAdmin);
const str = (v: unknown, max = 300) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const NAV = [["/admin", "סיכום"], ["/admin/orders", "תשלומים"], ["/admin/approvals", "אישורים"], ["/admin/leads", "לידים"], ["/admin/support", "פניות"], ["/admin/log", "יומן"], ["/admin/settings", "הגדרות"]];
const view = (req: any, res: any, title: string, body: Html) => void res.send(page({ title: `${title} | ניהול`, noindex: true, user: req.user, path: "/admin", body: html`<div class="wrap"><nav class="subnav" aria-label="ניהול">${NAV.map(([h, t]) => (h === req.path || h === `${req.baseUrl}${req.path}` ? html`<a href="${h}" aria-current="page">${t}</a>` : html`<a href="${h}">${t}</a>`))}</nav>${notice(req)}<h1>${title}</h1>${body}</div>` }));
const table = (label: string, head: string[], rows: Html[]) => (rows.length ? html`<div class="scroll" tabindex="0" role="region" aria-label="${label}"><table><thead><tr>${head.map((h) => html`<th>${h}</th>`)}</tr></thead><tbody>${rows}</tbody></table></div>` : html`<p class="soft">אין כאן כלום עדיין.</p>`);
const fail = (res: any, to: string, e: unknown) => { if (!(e instanceof PaymentError)) throw e; res.redirect(303, `${to}?e=${encodeURIComponent(e.message)}`); };
const pct = (a: number, b: number) => (b ? `${((a / b) * 100).toFixed(1)}%` : "–");

admin.get("/admin", async (req, res) => {
  const all = await stats(new Date(0)), m = await stats(new Date(Date.now() - 30 * 864e5)), w = await waiting(), s = await getSettings();
  const ai = (await one("SELECT count(*)::int AS n, count(*) FILTER (WHERE ok)::int AS good FROM ai_log WHERE created_at > now() - interval '30 days'"))!;
  const auto = (await one("SELECT count(*)::int AS n FROM events WHERE name = 'auto-answer' AND created_at > now() - interval '30 days'"))!.n;
  const customers = (await one("SELECT count(DISTINCT user_id)::int AS n FROM orders WHERE status = 'paid'"))!.n;
  const rep = await one("SELECT day::text AS day, body FROM reports ORDER BY day DESC LIMIT 1");
  const setup = [!canSell(s) && html`<a href="/admin/settings">השלמת פרטי המוכר ואמצעי התשלום</a>. עד אז אי אפשר לקנות באתר.`, !mailOn() && html`שליחת אימייל לא מופעלת. התשובות וההתראות מופיעות רק באתר.`, !aiProvider() && html`AI לא מופעל. התשובות והטיוטות נכתבות מתבניות.`, !config.cronSecret && html`אין CRON_SECRET, ולכן אין הפעלה חיצונית וגיבוי אוטומטי.`].filter(Boolean) as Html[];
  view(req, res, "סיכום", html`${w.claimed + w.tickets + w.approvals ? html`<section class="card"><h2>מחכה לך</h2><ul>${w.claimed ? html`<li><a href="/admin/orders">${w.claimed} תשלומים לבדיקה</a></li>` : null}${w.approvals ? html`<li><a href="/admin/approvals">${w.approvals} טיוטות לאישור</a></li>` : null}${w.tickets ? html`<li><a href="/admin/support">${w.tickets} פניות פתוחות</a></li>` : null}</ul></section>` : html`<p>אין משימות שמחכות לך.</p>`}
${setup.length ? html`<section class="card"><h2>עוד לא מוגדר</h2><ul>${setup.map((x) => html`<li>${x}</li>`)}</ul></section>` : null}
<h2>מההתחלה</h2><dl class="kpis"><div><dt>הכנסות מאושרות</dt><dd>${ils(all.revenue)}</dd></div><div><dt>יעד ₪5,000</dt><dd>${Math.floor(all.revenue / 5000)}%</dd></div><div><dt>עלויות</dt><dd>${ils(all.costs)}</dd></div><div><dt>רווח משוער</dt><dd>${ils(all.revenue - all.costs)}</dd></div><div><dt>תשלומים מאושרים</dt><dd>${all.paid}</dd></div><div><dt>הזמנות שממתינות</dt><dd>${w.pending + w.claimed}</dd></div><div><dt>לקוחות משלמים</dt><dd>${customers}</dd></div><div><dt>חשבונות</dt><dd>${all.signups}</dd></div></dl>
<h2>30 הימים האחרונים</h2>${table("משפך המכירה", ["שלב", "כמות", "מהשלב הקודם"], ([["כניסות לדף הבית", m.visits, null], ["סריקות חינם", m.scans, m.visits], ["הרשמות", m.signups, m.scans], ["הזמנות", m.orders, m.signups], ["תשלומים מאושרים", m.paid, m.orders]] as [string, number, number | null][]).map(([t, n, p]) => html`<tr><td>${t}</td><td>${n}</td><td>${p === null ? "" : pct(n, p)}</td></tr>`))}<br><dl class="kpis"><div><dt>הכנסות</dt><dd>${ils(m.revenue)}</dd></div><div><dt>לידים חדשים</dt><dd>${m.leads}</dd></div><div><dt>המרה מכניסה לתשלום</dt><dd>${pct(m.paid, m.visits)}</dd></div><div><dt>פעולות AI (הצליחו)</dt><dd>${ai.n} (${ai.good})</dd></div><div><dt>פניות שנענו לבד</dt><dd>${auto}</dd></div><div><dt>סריקות שנכשלו</dt><dd>${m.failed_scans}</dd></div><div><dt>שגיאות</dt><dd>${m.errors}</dd></div></dl>
${rep ? html`<section class="card"><h2>הדוח היומי, ${day(rep.day)}</h2><div class="prewrap">${rep.body}</div></section>` : null}`);
});

const ST: Record<string, string> = { pending: "מחכה לתשלום", claimed: "דווח, לבדיקה", paid: "שולם", cancelled: "נסגר", refunded: "הוחזר" }, MET: Record<string, string> = { bank: "העברה", bit: "ביט", link: "מקוון" };
admin.get("/admin/orders", async (req, res) => {
  const os = await q("SELECT o.*, u.email, u.name FROM orders o JOIN users u ON u.id = o.user_id ORDER BY o.status = 'claimed' DESC, o.created_at DESC LIMIT 200");
  const act = (o: Row) => (o.status === "claimed" || o.status === "pending" || o.status === "cancelled" ? html`<details><summary>אישור תשלום</summary><form method="post" action="/admin/orders/${o.id}/paid"><p>אשרו רק אחרי שראיתם את הכסף בחשבון.</p><label for="a${o.id}">הסכום שנכנס (₪)</label><input id="a${o.id}" name="amount" inputmode="decimal" required><label for="v${o.id}">איך</label><select id="v${o.id}" name="via"><option value="bank">העברה</option><option value="bit">ביט</option><option value="link">מקוון</option></select><label for="e${o.id}">תאריך ואסמכתא</label><input id="e${o.id}" name="evidence" required><label class="check"><input type="checkbox" name="seen" value="1" required><span>ראיתי את הסכום בחשבון</span></label><button class="small">אישור</button></form>${o.status === "claimed" ? html`<form method="post" action="/admin/orders/${o.id}/reject"><button class="small danger">הכסף לא נכנס</button></form>` : null}</details>` : o.status === "paid" ? html`<details><summary>קבלה והחזר</summary><form method="post" action="/admin/orders/${o.id}/receipt"><label for="r${o.id}">מספר קבלה</label><input id="r${o.id}" name="no" value="${o.receipt_no}"><button class="small alt">שמירה</button></form>${o.refunded_agorot ? null : html`<form method="post" action="/admin/orders/${o.id}/refund"><p>קודם החזירו את הכסף, ורק אז רשמו כאן. הקרדיטים שלא נוצלו יבוטלו.</p><label for="f${o.id}">איך ומתי הוחזר</label><input id="f${o.id}" name="evidence" required><button class="small danger">רישום החזר</button></form>`}</details>` : null);
  view(req, res, "תשלומים", table("הזמנות", ["הזמנה", "לקוח", "סכום", "מצב", "פעולה"], os.map((o) => html`<tr><td><bdi>${o.ref}</bdi><br><span class="soft">${productBySku(o.sku)?.name}<br>${when(o.created_at)}</span></td><td>${o.name}<br><span class="ltr">${o.email}</span></td><td>${ils(o.agorot)}${o.refunded_agorot ? html`<br>הוחזרו ${ils(o.refunded_agorot)}` : null}</td><td><span class="tag ${o.status === "paid" ? "good" : o.status === "claimed" ? "serious" : ""}">${ST[o.status]}</span>${o.claim ? html`<br>${MET[o.claim.method]}, ${o.claim.payer} ${o.claim.note}` : null}${o.paid_at ? html`<br>${day(o.paid_at)}, ${o.evidence}${o.receipt_no ? "" : html`<br><strong>חסרה קבלה</strong>`}` : null}</td><td>${act(o)}</td></tr>`)));
});
admin.post("/admin/orders/:id/paid", async (req, res) => {
  const amount = Math.round(Number(str(req.body.amount).replace(/[₪,\s]/g, "")) * 100);
  if (req.body.seen !== "1" || !Number.isFinite(amount) || amount <= 0) return void res.redirect(303, `/admin/orders?e=${encodeURIComponent("כתבו את הסכום שנכנס ואשרו שראיתם אותו בחשבון.")}`);
  try { await markPaid({ id: req.params.id }, { agorot: amount, via: ["bank", "bit", "link"].includes(req.body.via) ? req.body.via : "bank", by: req.user!.email, evidence: str(req.body.evidence) }); res.redirect(303, "/admin/orders?m=paid"); } catch (e) { fail(res, "/admin/orders", e); }
});
admin.post("/admin/orders/:id/reject", async (req, res) => {
  const o = await one("UPDATE orders o SET status = 'pending', reminded = true FROM users u WHERE u.id = o.user_id AND o.id = $1 AND o.status = 'claimed' RETURNING o.ref, o.id, u.email", [req.params.id]);
  if (o) await queueMail(o.email, `לא מצאנו את התשלום על הזמנה ${o.ref}`, `בדקנו ועוד לא ראינו את התשלום בחשבון. בדקו שההעברה יצאה ושהסכום נכון, ודווחו שוב:\n${config.appUrl}/app/orders/${o.id}`);
  res.redirect(303, "/admin/orders?m=saved");
});
admin.post("/admin/orders/:id/receipt", async (req, res) => { await q("UPDATE orders SET receipt_no = $2 WHERE id = $1", [req.params.id, str(req.body.no, 60) || null]); res.redirect(303, "/admin/orders?m=saved"); });
admin.post("/admin/orders/:id/refund", async (req, res) => { try { await markRefunded(req.params.id, str(req.body.evidence)); res.redirect(303, "/admin/orders?m=saved"); } catch (e) { fail(res, "/admin/orders", e); } });

admin.get("/admin/approvals", async (req, res) => {
  const as = await q("SELECT a.*, l.contact, l.channel, l.website FROM approvals a LEFT JOIN leads l ON l.id = a.lead_id WHERE a.status IN ('pending','approved') ORDER BY a.status = 'approved' DESC, a.created_at DESC");
  view(req, res, "אישורים", html`<p>המערכת מכינה טיוטות ולא שולחת דבר. אחרי אישור, העתיקו ושלחו בעצמכם, ואז סמנו שנשלח.</p>${as.length ? as.map((a) => html`<section class="card"><h2>${a.title}</h2>${a.contact ? html`<p>${a.channel}: <bdi>${a.contact}</bdi></p>` : null}<form method="post" action="/admin/approvals/${a.id}"><label for="b${a.id}">נוסח</label><textarea id="b${a.id}" name="body" rows="9" maxlength="5000"${a.status === "approved" ? html` readonly` : null}>${a.body}</textarea><p></p><div class="row">${a.status === "pending" ? html`<button name="do" value="approved">אישור הנוסח</button><button name="do" value="rejected" class="danger">דחייה</button>` : html`<button type="button" class="alt" data-copy="b${a.id}">העתקה</button><button name="do" value="done">${a.type === "outreach" ? "שלחתי" : "פרסמתי"}</button><button name="do" value="rejected" class="danger">ביטול</button>`}</div></form></section>`) : html`<p class="soft">אין טיוטות שמחכות.</p>`}`);
});
admin.post("/admin/approvals/:id", async (req, res) => {
  const to = req.body.do;
  if (!["approved", "rejected", "done"].includes(to)) return void res.redirect(303, "/admin/approvals?m=cant");
  const a = await one("UPDATE approvals SET status = $2, body = CASE WHEN status = 'pending' AND $3 <> '' THEN $3 ELSE body END, decided_at = now() WHERE id = $1 AND ((status = 'pending' AND $2 <> 'done') OR (status = 'approved' AND $2 <> 'approved')) RETURNING *", [req.params.id, to, str(req.body.body, 5000)]);
  if (a?.lead_id && to === "done") await q("UPDATE leads SET status = CASE WHEN status = 'drafted' THEN 'contacted' ELSE status END, last_touch = now() WHERE id = $1", [a.lead_id]);
  if (a?.lead_id && to === "rejected") await q("UPDATE leads SET status = 'new' WHERE id = $1 AND status = 'drafted'", [a.lead_id]);
  if (a) await event(`approval-${to}`, { type: a.type });
  res.redirect(303, `/admin/approvals?m=${a ? "saved" : "cant"}`);
});

const LS: Record<string, string> = { new: "חדש", drafted: "יש טיוטה", contacted: "נשלחה פנייה", interested: "ענה, מעוניין", customer: "לקוח", declined: "לא מעוניין" };
admin.get("/admin/leads", async (req, res) => {
  const ls = await q("SELECT * FROM leads ORDER BY array_position(ARRAY['interested','new','drafted','contacted','customer','declined'], status), created_at DESC LIMIT 300");
  const c = Object.fromEntries((await q("SELECT status, count(*)::int AS n FROM leads GROUP BY status")).map((r) => [r.status, r.n])), sent = (c.contacted ?? 0) + (c.interested ?? 0) + (c.customer ?? 0) + (await one("SELECT count(*)::int AS n FROM leads WHERE status = 'declined' AND last_touch IS NOT NULL"))!.n, yes = (c.interested ?? 0) + (c.customer ?? 0);
  view(req, res, "לידים", html`<dl class="kpis"><div><dt>סך הכול</dt><dd>${ls.length}</dd></div><div><dt>נשלחה פנייה</dt><dd>${sent}</dd></div><div><dt>התעניינו</dt><dd>${yes} (${pct(yes, sent)})</dd></div><div><dt>קנו</dt><dd>${c.customer ?? 0} (${pct(c.customer ?? 0, sent)})</dd></div></dl>
<p>לכל עסק מותר לשלוח הודעה ראשונה אחת, שמבקשת רשות. דוגמה נשלחת רק אחרי תשובה חיובית.</p>${table("לידים", ["שם", "פרטי קשר", "מצב", "פעולות"], ls.map((l) => html`<tr><td>${l.name}<br>${l.website ? html`<a class="ltr" href="${l.website}" rel="noopener noreferrer">${l.website.replace(/^https?:\/\//, "")}</a>` : null}<br><span class="soft">${l.notes}</span></td><td>${l.channel}<br><bdi>${l.contact}</bdi>${l.source_url ? html`<br><a href="${l.source_url}" rel="noopener noreferrer">מקור</a>` : null}</td><td>${LS[l.status]}${l.last_touch ? html`<br><span class="soft">${day(l.last_touch)}</span>` : null}</td><td><form method="post" action="/admin/leads/${l.id}/status"><label class="vh" for="s${l.id}">מצב של ${l.name}</label><select id="s${l.id}" name="status">${Object.entries(LS).map(([k, t]) => html`<option value="${k}"${k === l.status ? html` selected` : null}>${t}</option>`)}</select><button class="small alt">עדכון</button></form>${["new", "interested"].includes(l.status) ? html`<form method="post" action="/admin/leads/${l.id}/draft"><button class="small">הכנת טיוטה</button></form>` : null}</td></tr>`))}<br>
<div class="two"><form method="post" action="/admin/leads" class="card"><h2>הוספת ליד</h2>${[["name", "שם"], ["website", "אתר"], ["channel", "ערוץ (אימייל, טופס, לינקדאין)"], ["contact", "פרטי קשר"], ["source_url", "איפה הפרטים פורסמו"], ["notes", "הערות"]].map(([n, t]) => html`<div class="field"><label for="${n}">${t}</label><input id="${n}" name="${n}"${n === "name" ? html` required` : null}></div>`)}<button>הוספה</button></form><form method="post" action="/admin/leads/import" class="card"><h2>ייבוא מ־CSV</h2><label for="csv">הדביקו את תוכן הקובץ</label><p class="hint ltr" id="ch">name,website,channel,contact,source_url,notes</p><textarea id="csv" name="csv" rows="10" class="ltr" aria-describedby="ch" required></textarea><p></p><button>ייבוא</button></form></div>`);
});
admin.post("/admin/leads", async (req, res) => {
  const cell = (k: string) => `"${str(req.body[k], 1000).replaceAll('"', '""')}"`, cols = ["name", "website", "channel", "contact", "source_url", "notes"];
  const r = await importLeads(`${cols.join(",")}\n${cols.map(cell).join(",")}`);
  res.redirect(303, r.added ? "/admin/leads?m=saved" : `/admin/leads?e=${encodeURIComponent("הליד כבר קיים או שחסר שם.")}`);
});
admin.post("/admin/leads/import", async (req, res) => { const r = await importLeads(typeof req.body.csv === "string" ? req.body.csv : ""); res.redirect(303, r.added ? "/admin/leads?m=saved" : `/admin/leads?e=${encodeURIComponent(`לא נוסף אף ליד (${r.skipped} כפולים או בלי שם).`)}`); });
admin.post("/admin/leads/:id/status", async (req, res) => { if (LS[req.body.status]) await q("UPDATE leads SET status = $2 WHERE id = $1", [req.params.id, req.body.status]); res.redirect(303, "/admin/leads?m=saved"); });
admin.post("/admin/leads/:id/draft", async (req, res) => { const m = await draftForLead(req.params.id); void import("../worker.ts").then((w) => w.runQueue()).catch(console.error); res.redirect(303, `/admin/leads?e=${encodeURIComponent(m)}`); });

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
  if (!u) return void res.redirect(303, `/admin/support?e=${encodeURIComponent("אין חשבון עם האימייל הזה.")}`);
  const t = token();
  await q("INSERT INTO resets VALUES ($1, $2, now() + interval '1 hour')", [sha(t), u.id]);
  res.redirect(303, `/admin/support?reset=${t}`);
});

admin.get("/admin/log", async (req, res) => {
  const er = await q("SELECT * FROM errors ORDER BY created_at DESC LIMIT 40"), ai = await q("SELECT * FROM ai_log ORDER BY created_at DESC LIMIT 40"), rp = await q("SELECT day, body FROM reports ORDER BY day DESC LIMIT 14"), fb = await q("SELECT * FROM feedback ORDER BY created_at DESC LIMIT 40"), ob = await q("SELECT * FROM outbox ORDER BY created_at DESC LIMIT 40"), bk = await one("SELECT created_at FROM events WHERE name = 'backup' ORDER BY created_at DESC LIMIT 1");
  view(req, res, "יומן", html`<section><h2>גיבוי</h2><p>${bk ? `הגיבוי האחרון: ${when(bk.created_at)}` : "עוד לא נעשה גיבוי."}</p>${config.backupKey.length >= 16 ? html`<form method="post" action="/admin/backup"><button class="alt">הורדת גיבוי מוצפן</button></form>` : html`<p>כדי לגבות צריך להגדיר BACKUP_KEY של 16 תווים לפחות.</p>`}</section><section><h2>משוב</h2>${table("משוב", ["מתי", "דירוג", "מה כתבו"], fb.map((f) => html`<tr><td>${day(f.created_at)}</td><td>${f.rating}</td><td>${f.body}</td></tr>`))}</section><section><h2>פעולות AI</h2>${table("פעולות AI", ["מתי", "משימה", "תוצאה", "טוקנים"], ai.map((a) => html`<tr><td>${when(a.created_at)}</td><td>${a.task} (${a.provider})</td><td>${a.ok ? "הצליח" : `נכשל: ${a.detail}`}</td><td>${a.tokens_in + a.tokens_out}</td></tr>`))}</section><section><h2>שגיאות</h2>${table("שגיאות", ["מתי", "איפה", "מה"], er.map((e) => html`<tr><td>${when(e.created_at)}</td><td>${e.place}</td><td>${e.message}</td></tr>`))}</section><section><h2>אימיילים</h2>${table("אימיילים", ["מתי", "אל", "נושא", "מצב"], ob.map((o) => html`<tr><td>${when(o.created_at)}</td><td class="ltr">${o.recipient}</td><td>${o.subject}</td><td>${{ queued: "בתור", sending: "נשלח עכשיו", sent: "נשלח", failed: "נכשל", skipped: "לא נשלח (אימייל כבוי)" }[o.status as "sent"]}${o.error ? `: ${o.error}` : ""}</td></tr>`))}</section><section><h2>דוחות יומיים</h2>${rp.map((r) => html`<details class="q"><summary>${day(r.day)}</summary><div class="prewrap">${r.body}</div></details>`)}</section>`);
});
admin.post("/admin/backup", async (_req, res) => { const b = await makeBackup(config.backupKey); await event("backup", { bytes: b.length }); res.attachment(`tikunet-${isoDay()}.tkb`).send(b); });

admin.get("/admin/settings", async (req, res) => {
  const s = await getSettings(), cs = await q("SELECT * FROM costs ORDER BY day DESC LIMIT 50");
  const f = (n: keyof Settings, t: string, h = "", area = false) => html`<div class="field"><label for="${n}">${t}</label>${h ? html`<p class="hint" id="${n}h">${h}</p>` : null}${area ? html`<textarea id="${n}" name="${n}" rows="4">${s[n]}</textarea>` : html`<input id="${n}" name="${n}" value="${s[n]}">`}</div>`;
  view(req, res, "הגדרות", html`<div class="two"><form method="post" class="card"><h2>המוכר והתשלום</h2><p>הפרטים כאן מופיעים ללקוחות. הם צריכים להיות של בעל התיק ברשות המסים ובעל חשבון הבנק. המכירה נפתחת כשיש שם, מספר, אימייל ולפחות אמצעי תשלום אחד.</p>${f("businessName", "שם העסק או בעל התיק")}${f("ownerId", "מספר עוסק")}${f("contactEmail", "אימייל ליצירת קשר")}${f("contactPhone", "טלפון")}${f("bank", "פרטי העברה בנקאית", "שם מלא, בנק, סניף וחשבון", true)}${f("bit", "ביט לעסקים", "רק חשבון שמותר לקבל בו תשלומים עסקיים", true)}${f("paymentLink", "קישור לעמוד סליקה", "כתובת שמתחילה ב־https")}${f("taxNote", "הערות לעצמך")}<button>שמירה</button></form><div><form method="post" action="/admin/costs" class="card"><h2>רישום עלות</h2><div class="field"><label for="day">תאריך</label><input id="day" name="day" type="date" value="${isoDay()}" required></div><div class="field"><label for="label">על מה</label><input id="label" name="label" required></div><div class="field"><label for="amount">סכום (₪)</label><input id="amount" name="amount" inputmode="decimal" required></div><button>הוספה</button></form><br>${table("עלויות", ["תאריך", "על מה", "סכום", ""], cs.map((c) => html`<tr><td>${day(c.day)}</td><td>${c.label}</td><td>${ils(c.agorot)}</td><td><form method="post" action="/admin/costs/${c.id}/delete"><button class="small danger">מחיקה<span class="vh"> של ${c.label}</span></button></form></td></tr>`))}</div></div>`);
});
admin.post("/admin/settings", async (req, res) => {
  const b = req.body, link = str(b.paymentLink, 500);
  await saveSettings({ businessName: str(b.businessName, 100), ownerId: str(b.ownerId, 20), contactEmail: str(b.contactEmail, 120), contactPhone: str(b.contactPhone, 30), bank: str(b.bank, 500), bit: str(b.bit, 300), paymentLink: /^https:\/\//.test(link) ? link : "", taxNote: str(b.taxNote, 500) });
  res.redirect(303, "/admin/settings?m=saved");
});
admin.post("/admin/costs", async (req, res) => {
  const n = Math.round(Number(str(req.body.amount).replace(/[₪,\s]/g, "")) * 100), d = str(req.body.day, 10);
  if (!(n >= 0 && n < 1e8) || !/^\d{4}-\d{2}-\d{2}$/.test(d) || Number.isNaN(Date.parse(d)) || !str(req.body.label)) return void res.redirect(303, `/admin/settings?e=${encodeURIComponent("בדקו את התאריך, התיאור והסכום.")}`);
  await q("INSERT INTO costs VALUES ($1,$2,$3,$4)", [id(), d, str(req.body.label, 120), n]);
  res.redirect(303, "/admin/settings?m=saved");
});
admin.post("/admin/costs/:id/delete", async (req, res) => { await q("DELETE FROM costs WHERE id = $1", [req.params.id]); res.redirect(303, "/admin/settings?m=saved"); });
