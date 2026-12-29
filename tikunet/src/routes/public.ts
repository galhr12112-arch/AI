import { readFileSync } from "node:fs";
import { Router } from "express";
import * as auth from "../auth.ts";
import { ils, MAX_PAGES, PRODUCTS, PROJECT_DAYS, RESCANS } from "../catalog.ts";
import { config } from "../config.ts";
import { allow, event, getSettings, id, one, q, token, type Row } from "../db.ts";
import { FAQ } from "../faq.ts";
import { GUIDES } from "../guides.ts";
import { html, when, type Html } from "../html.ts";
import { mailOn, queueMail, tellAdmin } from "../mail.ts";
import { queueScan } from "../orders.ts";
import { linesFrom, money, totals } from "../quote.ts";
import { normalizeUrl, ScanError } from "../scan/scanner.ts";
import { IMPACT_HE, type ScanResult } from "../scan/types.ts";
import { err, notice, page } from "../views/layout.ts";
import { issueCard, limits, notesBlock, scoreHead } from "../views/report.ts";
import { runQueue } from "../worker.ts";

export const pub = Router();
const SAMPLE: { score: number; result: ScanResult } = JSON.parse(readFileSync(new URL("../sample.json", import.meta.url), "utf8"));
const FREE_FULL = 3;
const str = (v: unknown, max = 200) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const isEmail = (s: string) => /^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"'.]{2,}$/.test(s) && s.length <= 200;
const kick = () => void runQueue().catch((e) => console.error(e));

const scanForm = (value = "", label = "כתובת האתר של הלקוח") => html`<form method="post" action="/scan"><label for="url">${label}</label><div class="scanform"><input class="ltr" id="url" name="url" type="text" inputmode="url" autocomplete="url" placeholder="example.co.il" value="${value}" required><button>סריקה חינם</button></div></form>`;
const prices = (buy: (sku: string) => Html, h = "h3") => html`<div class="grid">${PRODUCTS.map((p) => html`<div class="card">${h === "h2" ? html`<h2>${p.name}</h2>` : html`<h3>${p.name}</h3>`}<p class="price">${ils(p.agorot)}</p><p class="soft">${p.note}. תשלום חד־פעמי.</p>${buy(p.sku)}</div>`)}</div>`;
const included = html`<ul><li>סריקה של עד ${MAX_PAGES} עמודים, עם הסבר ותיקון לכל ליקוי</li><li>דוח ללקוח עם הלוגו, השם והצבע שלכם</li><li>הצעת מחיר מפורטת שהלקוח מאשר בקישור</li><li>טיוטת הצהרת נגישות</li><li>${RESCANS} סריקות חוזרות במשך ${PROJECT_DAYS} יום, עם השוואת לפני ואחרי</li></ul>`;

pub.get("/", async (req, res) => {
  if (!/bot|crawl|spider|preview|monitor|curl|node/i.test(req.headers["user-agent"] ?? "bot")) await event("visit", { ref: str(req.query.ref, 40) });
  res.send(page({ title: "תיקונט: מכתובת אתר להצעת מחיר על תיקוני נגישות", desc: "כלי לבוני אתרים: סורקים אתר של לקוח, מקבלים רשימת ליקויי נגישות בעברית והצעת מחיר ממותגת שהלקוח מאשר בקישור. תשלום חד־פעמי.", user: req.user, path: "/", body: html`<div class="wrap">${notice(req)}
<div class="hero"><div><h1>מכתובת של אתר להצעת מחיר על תיקוני נגישות</h1><p class="lead">לפרילנסרים ולסטודיו שבונים אתרים. סורקים את האתר של הלקוח, מקבלים רשימת ליקויים בעברית, ושולחים לו הצעת מחיר במיתוג שלכם.</p>${scanForm()}<p class="soft">בלי הרשמה. התוצאה מוכנה בתוך כדקה. <a href="/sample">לראות דוגמה מלאה</a></p></div>
<div class="demo" aria-hidden="true"><div class="site"><div class="bar"><i></i><i></i><i></i></div><div class="mark"><b>1</b><div class="ph"></div></div><div class="mark"><b>2</b>שעות פתיחה: כל יום 7 עד 19</div></div><div class="bill"><div><span>1. תיאור לתמונות</span><span>₪100</span></div><div><span>2. תיקון ניגודיות</span><span>₪150</span></div><div><span>בדיקה ידנית</span><span>₪350</span></div><div><span>סה״כ</span><span>₪600</span></div></div></div></div>
<section><h2>איך זה עובד</h2><ol class="steps"><li><h3>סורקים</h3><p>דפדפן אמיתי פותח עד ${MAX_PAGES} עמודים, בודק את הקוד ועובר עליהם במקלדת.</p></li><li><h3>מתמחרים</h3><p>כל ליקוי הופך לשורה עם הערכת שעות לפי התעריף שלכם. משנים מה שרוצים.</p></li><li><h3>שולחים</h3><p>הלקוח פותח קישור, קורא דוח בשפה פשוטה ומאשר את ההצעה. אחרי התיקון סורקים שוב ומראים לו מה השתנה.</p></li></ol></section>
<section><h2>מחיר לפי פרויקט, בלי מנוי</h2>${prices(() => html`<a class="btn alt" href="/app/buy">לרכישה</a>`)}<h3 id="inc">כל פרויקט כולל</h3>${included}</section>
<section><h2>שאלות</h2>${FAQ.map((f) => html`<details class="q"><summary>${f.q}</summary><p>${f.a}</p></details>`)}</section></div>` }));
});

pub.post("/scan", async (req, res) => {
  const back = (m: string) => res.status(400).send(page({ title: "סריקה | תיקונט", noindex: true, user: req.user, body: html`<div class="wrap narrow">${err(m)}<h1>סריקת אתר</h1>${scanForm(str(req.body.url))}</div>` }));
  let url: string;
  try { url = normalizeUrl(req.body.url); } catch (e) { if (e instanceof ScanError) return void back(e.message); throw e; }
  if (!(await allow(`scan:${auth.ipKey(req)}`, config.freeScansPerDay, 86400))) return void back(`הגעתם למגבלה של ${config.freeScansPerDay} סריקות חינם ביום. אפשר לנסות שוב מחר, או לפתוח פרויקט.`);
  if ((await one<{ n: number }>("SELECT count(*)::int AS n FROM scans WHERE status = 'queued' AND project_id IS NULL"))!.n >= 25) return void back("יש עכשיו הרבה סריקות בתור. נסו שוב בעוד כמה דקות.");
  const s = await queueScan(q, { url, pages: 1, userId: req.user?.id });
  await event("free-scan");
  kick();
  res.redirect(303, `/s/${s.token}`);
});
export const waitingBlock = (s: Row) => html`<div data-poll="/s/${s.token}/status"><h1>סורקים את האתר</h1><p class="wait" id="pollsay" role="status">${s.progress ?? "ממתינים בתור"}</p><p class="soft">עמוד אחד לוקח בדרך כלל עד דקה. העמוד מתעדכן לבד.</p><noscript><p><a href="">רענון</a></p></noscript></div>`;
pub.get("/s/:token/status", async (req, res) => {
  const s = await one("SELECT status, progress FROM scans WHERE token = $1", [req.params.token]);
  if (!s) return void res.status(404).json({ status: "failed" });
  res.set("cache-control", "no-store").json({ status: s.status, text: s.progress ?? "ממתינים בתור" });
});
pub.get("/s/:token", async (req, res, next) => {
  const s = await one("SELECT * FROM scans WHERE token = $1 AND project_id IS NULL", [req.params.token]);
  if (!s) return next();
  const host = new URL(s.url).hostname;
  let body: Html;
  if (s.status === "failed") body = html`${err(s.error)}<h1>לא הצלחנו לסרוק את <bdi>${host}</bdi></h1>${scanForm(s.url, "נסו כתובת אחרת")}`;
  else if (s.status !== "done") body = waitingBlock(s);
  else {
    const r = s.result as ScanResult, rest = r.issues.slice(FREE_FULL);
    const shot = await one("SELECT 1 FROM shots WHERE scan_id = $1", [s.id]);
    body = html`<h1>תוצאות הסריקה של <bdi>${host}</bdi></h1><div class="two"><div>${scoreHead(s.score, r)}${limits}</div>${shot ? html`<img class="shot" src="/shot/${s.token}.jpg" width="1280" height="900" alt="צילום מסך של דף הבית של ${host} בזמן הסריקה">` : null}</div>
<section>${r.issues.length ? html`<h2>הליקויים</h2>${r.issues.slice(0, FREE_FULL).map((i, n) => issueCard(i, n + 1, r.pages, n === 0))}` : html`<p>לא נמצאו ליקויים בעמוד הזה. עמודים פנימיים, ובמיוחד טפסים, כדאי לבדוק בנפרד.</p>`}
${rest.length ? html`<div class="locked"><h3>עוד ${rest.length} סוגי ליקויים בעמוד הזה</h3><ul>${rest.map((i) => html`<li>${i.title} <span class="tag ${i.impact}">${IMPACT_HE[i.impact]}</span></li>`)}</ul></div>` : null}</section>
<section class="card"><h2>להפוך את זה להצעת מחיר</h2><p>פרויקט סורק עד ${MAX_PAGES} עמודים, מסביר כל ליקוי ומכין דוח והצעת מחיר במיתוג שלכם. ${ils(PRODUCTS[0].agorot)}, תשלום חד־פעמי.</p><p class="row"><a class="btn" href="/app/new?url=${encodeURIComponent(s.url)}">פתיחת פרויקט לאתר הזה</a><a class="btn alt" href="/sample">לראות דוגמה</a></p></section>${notesBlock(r)}<section class="noprint">${scanForm("", "סריקה של אתר אחר")}</section>`;
  }
  res.send(page({ title: `סריקת ${host} | תיקונט`, noindex: true, user: req.user, body: html`<div class="wrap">${body}</div>` }));
});
pub.get("/shot/:file", async (req, res, next) => {
  const r = await one("SELECT jpeg_b64 FROM shots JOIN scans ON scans.id = scan_id WHERE token = $1", [req.params.file.replace(/\.jpg$/, "")]);
  if (!r) return next();
  res.type("jpeg").set("cache-control", "private, max-age=86400").send(Buffer.from(r.jpeg_b64, "base64"));
});

pub.get("/sample", (req, res) => {
  const r = SAMPLE.result, lines = linesFrom(r, 200), t = totals(lines, 0);
  res.send(page({ title: "דוגמה לדוח ולהצעת מחיר | תיקונט", desc: "כך נראים הדוח והצעת המחיר שהלקוח שלכם מקבל.", user: req.user, path: "/sample", body: html`<div class="wrap"><div class="msg info">זו סריקה אמיתית של אתר הדגמה שבנינו עם ליקויים בכוונה. זה לא אתר של לקוח.</div><h1>דוח נגישות: מאפיית הדגמה</h1>${scoreHead(SAMPLE.score, r)}${limits}<section><h2>הליקויים</h2>${r.issues.map((i, n) => issueCard(i, n + 1, r.pages, n === 0))}</section>
<section><h2>הצעת המחיר שנוצרה ממנו</h2><p>לפי תעריף לדוגמה של ₪200 לשעה. את השעות והמחירים אתם קובעים.</p><table><thead><tr><th>עבודה</th><th class="num">מחיר</th></tr></thead><tbody>${lines.map((l) => html`<tr><td>${l.title}</td><td class="num">${money(l.price)}</td></tr>`)}</tbody><tfoot><tr><td>סה״כ</td><td class="num">${money(t.total)}</td></tr></tfoot></table></section><section class="card"><h2>נסו על אתר אמיתי</h2>${scanForm()}</section></div>` }));
});
pub.get("/pricing", (req, res) => void res.send(page({ title: "מחירים | תיקונט", desc: "תשלום חד־פעמי לפי פרויקט, בלי מנוי.", user: req.user, path: "/pricing", body: html`<div class="wrap"><h1>מחיר לפי פרויקט, בלי מנוי</h1><p>פרויקט אחד הוא אתר אחד של לקוח.</p><section>${prices(() => html`<a class="btn" href="/app/buy">לרכישה</a>`, "h2")}</section><section><h2>כל פרויקט כולל</h2>${included}<p>פרויקטים שקניתם ועוד לא פתחתם לא פגים.</p></section></div>` })));
pub.get("/guides", (req, res) => void res.send(page({ title: "מדריכי נגישות לבוני אתרים | תיקונט", desc: "מדריכים קצרים על תמחור, תיקון ובדיקה של נגישות.", user: req.user, path: "/guides", body: html`<div class="wrap narrow"><h1>מדריכים לבוני אתרים</h1>${GUIDES.map((g) => html`<section><h2><a href="/guides/${g.slug}">${g.title}</a></h2><p>${g.desc}</p></section>`)}</div>` })));
pub.get("/guides/:slug", (req, res, next) => {
  const g = GUIDES.find((x) => x.slug === req.params.slug);
  if (!g) return next();
  res.send(page({ title: `${g.title} | תיקונט`, desc: g.desc, user: req.user, path: "/guides", body: html`<div class="wrap narrow"><article><h1>${g.title}</h1>${g.body}</article><section class="card"><h2>בדקו אתר של לקוח</h2>${scanForm()}</section></div>` }));
});

/* accounts */
const authPage = (req: any, title: string, body: Html, code = 200) => [code, page({ title: `${title} | תיקונט`, noindex: true, user: req.user, body: html`<div class="wrap narrow"><h1>${title}</h1>${notice(req)}${body}</div>` })] as const;
const loginForm = (e: string | null, next: string, email = "") => html`${err(e)}<form method="post" action="/login" class="card"><input type="hidden" name="next" value="${next}"><div class="field"><label for="email">אימייל</label><input class="ltr" id="email" name="email" type="email" autocomplete="email" value="${email}" required></div><div class="field"><label for="password">סיסמה</label><input class="ltr" id="password" name="password" type="password" autocomplete="current-password" required></div><button>כניסה</button></form><p><a href="/signup?next=${encodeURIComponent(next)}">פתיחת חשבון חדש</a> · <a href="/forgot">שכחתי סיסמה</a></p>`;
const signupForm = (e: string | null, next: string, v: Row = {}) => html`${err(e)}<form method="post" action="/signup" class="card"><input type="hidden" name="next" value="${next}"><div class="field"><label for="name">שם או שם הסטודיו</label><input id="name" name="name" autocomplete="organization" value="${v.name}" maxlength="80" required></div><div class="field"><label for="email">אימייל</label><input class="ltr" id="email" name="email" type="email" autocomplete="email" value="${v.email}" required></div><div class="field"><label for="password">סיסמה</label><p class="hint" id="ph">לפחות 10 תווים</p><input class="ltr" id="password" name="password" type="password" autocomplete="new-password" minlength="10" maxlength="200" aria-describedby="ph" required></div><div class="field"><label class="check"><input type="checkbox" name="terms" value="1" required><span>קראתי ואני מסכים או מסכימה ל<a href="/terms">תנאי השימוש</a> ול<a href="/privacy">מדיניות הפרטיות</a></span></label></div><div class="field"><label class="check"><input type="checkbox" name="marketing" value="1"><span>אפשר לשלוח לי עדכונים וטיפים באימייל (לא חובה)</span></label></div><button>פתיחת חשבון</button></form><p>כבר יש חשבון? <a href="/login?next=${encodeURIComponent(next)}">כניסה</a></p>`;
const out = (res: any, [code, body]: readonly [number, string]) => void res.status(code).send(body);

pub.get("/login", (req, res) => (req.user ? res.redirect("/app") : out(res, authPage(req, "כניסה", loginForm(null, auth.safeNext(req.query.next))))));
pub.post("/login", async (req, res) => {
  const email = str(req.body.email).toLowerCase(), next = auth.safeNext(req.body.next);
  if (!(await allow(`login:${auth.ipKey(req)}`, 20, 900)) || !(await allow(`login:${auth.sha(email)}`, 10, 900))) return out(res, authPage(req, "כניסה", loginForm("יותר מדי ניסיונות. נסו שוב בעוד רבע שעה.", next, email), 429));
  const u = await auth.login(email, typeof req.body.password === "string" ? req.body.password.slice(0, 200) : "");
  if (!u) return out(res, authPage(req, "כניסה", loginForm("האימייל או הסיסמה לא נכונים.", next, email), 401));
  await auth.startSession(res, u.id);
  res.redirect(303, next);
});
pub.get("/signup", (req, res) => (req.user ? res.redirect("/app") : out(res, authPage(req, "פתיחת חשבון", signupForm(null, auth.safeNext(req.query.next))))));
pub.post("/signup", async (req, res) => {
  const v = { name: str(req.body.name, 80), email: str(req.body.email).toLowerCase() }, pass = req.body.password, next = auth.safeNext(req.body.next);
  const bad = (m: string, c = 400) => out(res, authPage(req, "פתיחת חשבון", signupForm(m, next, v), c));
  if (!v.name || !isEmail(v.email)) return bad("בדקו את השם ואת האימייל.");
  if (typeof pass !== "string" || pass.length < 10 || pass.length > 200) return bad("הסיסמה צריכה להיות באורך 10 תווים לפחות.");
  if (req.body.terms !== "1") return bad("כדי לפתוח חשבון צריך לאשר את תנאי השימוש.");
  if (v.email === config.adminEmail) return bad("אי אפשר לפתוח חשבון עם האימייל הזה.");
  if (!(await allow(`signup:${auth.ipKey(req)}`, 5, 3600))) return bad("נפתחו יותר מדי חשבונות מהחיבור הזה. נסו שוב בעוד שעה.", 429);
  const u = await auth.createUser(v.email, v.name, pass, req.body.marketing === "1");
  if (!u) return bad("כבר יש חשבון עם האימייל הזה. אפשר להיכנס או לאפס סיסמה.");
  await event("signup");
  await auth.startSession(res, u.id);
  res.redirect(303, next);
});
pub.post("/logout", async (req, res) => { await auth.endSession(req, res); res.redirect(303, "/"); });
pub.get("/forgot", (req, res) => out(res, authPage(req, "איפוס סיסמה", html`<form method="post" class="card"><div class="field"><label for="email">האימייל של החשבון</label><input class="ltr" id="email" name="email" type="email" autocomplete="email" required></div><button>שליחה</button></form>`)));
pub.post("/forgot", async (req, res) => {
  const email = str(req.body.email).toLowerCase();
  if (await allow(`forgot:${auth.ipKey(req)}`, 5, 3600)) {
    const u = await one("SELECT id, is_admin FROM users WHERE email = $1", [email]);
    if (u && mailOn()) {
      const t = token();
      await q("INSERT INTO resets VALUES ($1, $2, now() + interval '1 hour')", [auth.sha(t), u.id]);
      await queueMail(email, "איפוס סיסמה בתיקונט", `לבחירת סיסמה חדשה (הקישור פעיל לשעה):\n${config.appUrl}/reset/${t}\n\nאם לא ביקשתם איפוס, אפשר להתעלם.`);
    } else if (u && !u.is_admin) await tellAdmin("בקשה לאיפוס סיסמה", `אפשר ליצור קישור איפוס ב־${config.appUrl}/admin/support`);
  }
  out(res, authPage(req, "איפוס סיסמה", html`<p>${mailOn() ? "אם יש חשבון עם האימייל הזה, שלחנו אליו קישור. בדקו גם בתיקיית הספאם." : html`שליחת אימייל עוד לא פעילה באתר. <a href="/support">כתבו לנו</a> מהאימייל של החשבון ונשלח קישור לאיפוס.`}</p>`));
});
const resetUser = (t: string) => one("SELECT user_id FROM resets WHERE token_hash = $1 AND expires_at > now()", [auth.sha(t)]);
const resetForm = (e: string | null) => html`${err(e)}<form method="post" class="card"><div class="field"><label for="password">סיסמה חדשה</label><p class="hint" id="ph">לפחות 10 תווים</p><input class="ltr" id="password" name="password" type="password" autocomplete="new-password" minlength="10" maxlength="200" aria-describedby="ph" required></div><button>שמירה</button></form>`;
pub.get("/reset/:t", async (req, res) => out(res, authPage(req, "סיסמה חדשה", (await resetUser(req.params.t)) ? resetForm(null) : html`<p>הקישור פג. <a href="/forgot">בקשת קישור חדש</a></p>`)));
pub.post("/reset/:t", async (req, res) => {
  const r = await resetUser(req.params.t), p = req.body.password;
  if (!r) return void res.redirect(303, "/forgot");
  if (typeof p !== "string" || p.length < 10 || p.length > 200) return out(res, authPage(req, "סיסמה חדשה", resetForm("הסיסמה צריכה להיות באורך 10 תווים לפחות."), 400));
  await q("UPDATE users SET pass_hash = $2 WHERE id = $1", [r.user_id, await auth.hashPassword(p)]);
  await q("DELETE FROM sessions WHERE user_id = $1", [r.user_id]); // sign out everywhere
  await q("DELETE FROM resets WHERE user_id = $1", [r.user_id]);
  await auth.startSession(res, r.user_id);
  res.redirect(303, "/app?m=saved");
});

/* support */
pub.get("/support", async (req, res) => {
  const s = await getSettings();
  res.send(page({ title: "עזרה ויצירת קשר | תיקונט", desc: "תשובות לשאלות ויצירת קשר.", user: req.user, path: "/support", body: html`<div class="wrap narrow">${notice(req)}<h1>עזרה ויצירת קשר</h1><section>${FAQ.map((f) => html`<details class="q"><summary>${f.q}</summary><p>${f.a}</p></details>`)}</section><section><h2>לא מצאתם תשובה?</h2><form method="post" class="card"><div class="field"><label for="email">האימייל שלכם</label><input class="ltr" id="email" name="email" type="email" autocomplete="email" value="${req.user?.email}" required></div><div class="field"><label for="subject">נושא</label><input id="subject" name="subject" maxlength="120" required></div><div class="field"><label for="body">מה קרה?</label><textarea id="body" name="body" rows="6" maxlength="4000" required></textarea></div><button>שליחה</button></form>${s.contactEmail || s.contactPhone ? html`<p>אפשר גם ישירות: <bdi>${s.contactEmail}</bdi> <bdi>${s.contactPhone}</bdi></p>` : null}</section></div>` }));
});
pub.post("/support", async (req, res) => {
  const email = str(req.body.email).toLowerCase(), subject = str(req.body.subject, 120), body = str(req.body.body, 4000);
  if (!isEmail(email) || !subject || !body) return void res.redirect(303, `/support?e=${encodeURIComponent("מלאו אימייל תקין, נושא והודעה.")}`);
  if (!(await allow(`ticket:${auth.ipKey(req)}`, 6, 3600))) return void res.redirect(303, `/support?e=${encodeURIComponent("נשלחו יותר מדי פניות. נסו שוב בעוד שעה.")}`);
  const t = token(), tid = id();
  await q("INSERT INTO tickets (id, token, user_id, email, subject) VALUES ($1,$2,$3,$4,$5)", [tid, t, req.user?.id ?? null, email, subject]);
  await q("INSERT INTO ticket_messages (id, ticket_id, author, body) VALUES ($1,$2,'customer',$3)", [id(), tid, body]);
  res.redirect(303, `/support/${t}?m=sent`);
});
const WHO: Record<string, string> = { customer: "אתם", auto: "תשובה אוטומטית", admin: "הצוות" };
pub.get("/support/:t", async (req, res, next) => {
  const t = await one("SELECT * FROM tickets WHERE token = $1", [req.params.t]);
  if (!t) return next();
  const m = await q("SELECT * FROM ticket_messages WHERE ticket_id = $1 ORDER BY created_at", [t.id]);
  res.send(page({ title: "הפנייה שלכם | תיקונט", noindex: true, user: req.user, body: html`<div class="wrap narrow">${notice(req)}<h1>${t.subject}</h1><p class="soft">שמרו את הקישור לעמוד הזה. התשובה תופיע כאן${mailOn() ? " וגם תישלח באימייל" : ""}.</p>${m.map((x) => html`<h2 class="vh">הודעה</h2><p class="nomargin"><strong>${WHO[x.author]}</strong> <span class="soft">${when(x.created_at)}</span></p><div class="talk ${x.author}">${x.body}</div>`)}<form method="post" class="card"><div class="field"><label for="body">הודעה נוספת</label><textarea id="body" name="body" rows="4" maxlength="4000" required></textarea></div><button>שליחה</button></form></div>` }));
});
pub.post("/support/:t", async (req, res, next) => {
  const t = await one("SELECT * FROM tickets WHERE token = $1", [req.params.t]), body = str(req.body.body, 4000);
  if (!t) return next();
  if (body && (await allow(`ticket:${auth.ipKey(req)}`, 10, 3600))) {
    await q("INSERT INTO ticket_messages (id, ticket_id, author, body) VALUES ($1,$2,'customer',$3)", [id(), t.id, body]);
    await q("UPDATE tickets SET status = 'open', auto_done = true WHERE id = $1", [t.id]); // a second message always goes to a person
    await tellAdmin(`תגובה בפנייה: ${t.subject}`, `${body}\n\n${config.appUrl}/admin/support`);
  }
  res.redirect(303, `/support/${t.token}?m=sent`);
});

/* legal */
const legal = (path: string, title: string, body: (s: Awaited<ReturnType<typeof getSettings>>) => Html) => pub.get(path, async (req, res) => void res.send(page({ title: `${title} | תיקונט`, user: req.user, path, body: html`<div class="wrap narrow"><h1>${title}</h1>${body(await getSettings())}</div>` })));
const seller = (s: any) => html`<p>${s.businessName ? html`מפעיל האתר: ${s.businessName}${s.ownerId ? `, מספר עוסק או ת״ז ${s.ownerId}` : ""}. ` : "האתר עוד לא פתוח למכירה, ולכן פרטי המוכר יתפרסמו כאן לפני המכירה הראשונה. "}ליצירת קשר: <bdi>${s.contactEmail}</bdi> <bdi>${s.contactPhone}</bdi> או <a href="/support">בטופס הפנייה</a>.</p>`;
legal("/terms", "תנאי שימוש", (s) => html`<p class="soft">עודכן ב־29.12.2026</p>${seller(s)}
<h2>מה השירות עושה</h2><p>תיקונט סורק עמודי אינטרנט פתוחים, מציג ליקויי נגישות שנמצאו בבדיקה אוטומטית, ועוזר להכין דוח והצעת מחיר. הבדיקה מוצאת רק חלק מהליקויים. התוצאות אינן אישור נגישות, חוות דעת של מורשה נגישות או ייעוץ משפטי.</p>
<h2>מה מותר לסרוק</h2><p>סרקו רק אתרים שלכם, של לקוחות שלכם או של מי שאתם מכינים לו הצעה, ורק עמודים פתוחים לציבור. אסור להשתמש בשירות כדי להעמיס על אתרים או כדי לאיים על בעליהם.</p>
<h2>תשלום</h2><p>המחיר חד־פעמי ומופיע לפני ההזמנה. אין מנוי ואין חיוב חוזר. הפרויקטים נפתחים אחרי שווידאנו שהתשלום התקבל.</p>
<h2>ביטול והחזר</h2><p>אפשר לבטל רכישה ולקבל החזר מלא בתוך 14 יום, כל עוד לא נפתח אף פרויקט מהחבילה. אחרי שנפתחו חלק מהפרויקטים, כתבו לנו ונחזיר את החלק היחסי של אלה שלא נפתחו. אם הסריקה הראשונה של פרויקט נכשלה, הקרדיט חוזר. אין באמור כאן כדי לגרוע מזכויות שהחוק נותן לכם.</p>
<h2>הצעות המחיר שלכם</h2><p>הערכות השעות הן נקודת התחלה. האחריות על המחיר, על העבודה ועל ההתחייבות ללקוח היא שלכם. אישור הצעה בקישור מתעד שם, תאריך ותוכן. הוא לא חתימה אלקטרונית מאושרת.</p>
<h2>שמירת המידע</h2><p>פרויקט פתוח לסריקות חוזרות ${PROJECT_DAYS} יום. הדוח וההצעה נשארים זמינים אחר כך כל עוד החשבון קיים. שמרו עותק PDF של מה שחשוב לכם.</p>`);
legal("/privacy", "מדיניות פרטיות", (s) => html`<p class="soft">עודכן ב־29.12.2026</p>${seller(s)}
<h2>מה אנחנו שומרים</h2><ul><li>חשבון: שם, אימייל, סיסמה מוצפנת בגיבוב, ופרטי המיתוג שהזנתם.</li><li>הזמנות: מה נקנה, הסכום, ומה שכתבתם בדיווח על התשלום. אנחנו לא מקבלים ולא שומרים פרטי כרטיס אשראי.</li><li>סריקות: כתובת האתר, קטעי קוד קצרים מהעמודים וצילום מסך של דף הבית.</li><li>פניות לתמיכה ומשוב.</li><li>ספירה של כניסות לדף הבית, בלי מזהה של הגולש.</li></ul>
<h2>עוגיות</h2><p>יש עוגייה אחת, שמחזיקה את ההתחברות לחשבון. אין באתר עוגיות פרסום או מעקב.</p>
<h2>למה, ומי עוד רואה</h2><p>המידע משמש להפעלת השירות, לתמיכה ולניהול חשבונות כנדרש בחוק. הוא נשמר אצל ספקי האירוח ומסד הנתונים שלנו, שעשויים להיות מחוץ לישראל. אם שליחת אימייל פעילה, ההודעות עוברות דרך Brevo. אם עוזר ה־AI פעיל, קטעי קוד מהסריקה ותוכן של פניות עוברים לעיבוד אצל Anthropic או Google. אנחנו לא מוכרים מידע.</p>
<h2>כמה זמן</h2><p>סריקות חינם נמחקות אחרי 30 יום. מידע בחשבון נשמר עד שמוחקים אותו. רישומי תשלום נשמרים כל עוד החוק דורש.</p>
<h2>הזכויות שלכם</h2><p>אפשר לבקש לעיין במידע, לתקן אותו או למחוק אותו <a href="/support">בטופס הפנייה</a>. הדיוור השיווקי נשלח רק למי שביקש, ואפשר להפסיק אותו בעמוד המיתוג.</p>`);
legal("/accessibility", "הצהרת נגישות", (s) => html`<p class="soft">עודכן ב־29.12.2026</p><p>אנחנו רוצים שכל אחד יוכל להשתמש בתיקונט, ובנינו אותו לפי WCAG 2.1 ברמה AA.</p>
<h2>מה עשינו</h2><ul><li>אפשר להפעיל את כל האתר במקלדת, ורואים תמיד איפה נמצאים.</li><li>יש קישור דילוג לתוכן, כותרות מסודרות ותוויות לכל שדה.</li><li>הטקסט עומד ביחס ניגודיות של 4.5:1 לפחות.</li><li>האתר עובד בהגדלה ובמסכים צרים, ומכבד בקשה להפחתת תנועה.</li></ul>
<h2>מה עוד לא נבדק</h2><p>האתר נבדק בכלי אוטומטי ובמקלדת. הוא עוד לא נבדק עם משתמשי קורא מסך או על ידי מורשה נגישות.</p>
<h2>נתקלתם בבעיה?</h2><p>ספרו לנו <a href="/support">בטופס הפנייה</a>${s.contactEmail ? html` או ב־<bdi>${s.contactEmail}</bdi>` : null}${s.contactPhone ? html`, או בטלפון <bdi>${s.contactPhone}</bdi>` : null}. כתבו באיזה עמוד הייתם ומה ניסיתם לעשות.</p>`);

const PATHS = ["/", "/sample", "/pricing", "/guides", ...GUIDES.map((g) => `/guides/${g.slug}`), "/support", "/terms", "/privacy", "/accessibility"];
pub.get("/sitemap.xml", (_q, res) => void res.type("xml").send(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${PATHS.map((p) => `<url><loc>${config.appUrl}${p}</loc></url>`).join("")}</urlset>`));
pub.get("/robots.txt", (_q, res) => void res.type("text").send(`User-agent: *\nDisallow: /app\nDisallow: /admin\nDisallow: /s/\nDisallow: /r/\nDisallow: /q/\nSitemap: ${config.appUrl}/sitemap.xml\n`));
pub.get("/brand/:c", (req, res, next) => { const m = /^([0-9a-f]{6})\.css$/i.exec(req.params.c); if (!m) return next(); res.type("css").set("cache-control", "public, max-age=604800").send(`:root{--brand:#${m[1]}}`); });
