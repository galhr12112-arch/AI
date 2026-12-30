import { Router } from "express";
import * as auth from "../auth.ts";
import { config } from "../config.ts";
import { allow, event, getSettings, id, one, q, token, type Row } from "../db.ts";
import { FAQ } from "../faq.ts";
import { html, when, type Html } from "../html.ts";
import { mailOn, queueMail, tellAdmin } from "../mail.ts";
import { isEmail, srcOf, str } from "../req.ts";
import { err, notice, page, say } from "../views/layout.ts";
export const account = Router();

/* accounts */
const authPage = (req: any, title: string, body: Html, code = 200) => [code, page({ title: `${title} | לפני שחותמים`, noindex: true, user: req.user, body: html`<div class="wrap narrow"><h1>${title}</h1>${notice(req)}${body}</div>` })] as const;
const loginForm = (e: string | null, next: string, email = "") => html`${err(e)}<form method="post" action="/login" class="card"><input type="hidden" name="next" value="${next}"><div class="field"><label for="email">אימייל</label><input class="ltr" id="email" name="email" type="email" autocomplete="email" value="${email}" required></div><div class="field"><label for="password">סיסמה</label><input class="ltr" id="password" name="password" type="password" autocomplete="current-password" required></div><button>כניסה</button></form><p><a href="/signup?next=${encodeURIComponent(next)}">פתיחת חשבון חדש</a> · <a href="/forgot">שכחתי סיסמה</a></p>`;
const signupForm = (e: string | null, next: string, v: Row = {}) => html`${err(e)}<form method="post" action="/signup" class="card"><input type="hidden" name="next" value="${next}"><div class="field"><label for="name">שם</label><input id="name" name="name" autocomplete="name" value="${v.name}" maxlength="80" required></div><div class="field"><label for="email">אימייל</label><input class="ltr" id="email" name="email" type="email" autocomplete="email" value="${v.email}" required></div><div class="field"><label for="password">סיסמה</label><p class="hint" id="ph">לפחות 10 תווים</p><input class="ltr" id="password" name="password" type="password" autocomplete="new-password" minlength="10" maxlength="200" aria-describedby="ph" required></div><div class="field"><label class="check"><input type="checkbox" name="terms" value="1" required><span>קראתי ואני מסכים או מסכימה ל<a href="/terms">תנאי השימוש</a> ול<a href="/privacy">מדיניות הפרטיות</a></span></label></div><div class="field"><label class="check"><input type="checkbox" name="marketing" value="1"><span>אפשר לשלוח לי עדכונים וטיפים באימייל (לא חובה)</span></label></div><button>פתיחת חשבון</button></form><p>כבר יש חשבון? <a href="/login?next=${encodeURIComponent(next)}">כניסה</a></p>`;
const out = (res: any, [code, body]: readonly [number, string]) => void res.status(code).send(body);

account.get("/login", (req, res) => (req.user ? res.redirect("/app") : out(res, authPage(req, "כניסה", loginForm(null, auth.safeNext(req.query.next))))));
account.post("/login", async (req, res) => {
  const email = str(req.body.email).toLowerCase(), next = auth.safeNext(req.body.next);
  if (!(await allow(`login:${auth.ipKey(req)}`, 20, 900)) || !(await allow(`login:${auth.sha(email)}`, 10, 900))) return out(res, authPage(req, "כניסה", loginForm("יותר מדי ניסיונות. נסו שוב בעוד רבע שעה.", next, email), 429));
  const u = await auth.login(email, typeof req.body.password === "string" ? req.body.password.slice(0, 200) : "");
  if (!u) return out(res, authPage(req, "כניסה", loginForm("האימייל או הסיסמה לא נכונים.", next, email), 401));
  await auth.startSession(res, u.id);
  res.redirect(303, next);
});
account.get("/signup", (req, res) => (req.user ? res.redirect("/app") : out(res, authPage(req, "פתיחת חשבון", signupForm(null, auth.safeNext(req.query.next))))));
account.post("/signup", async (req, res) => {
  const v = { name: str(req.body.name, 80), email: str(req.body.email).toLowerCase() }, pass = req.body.password, next = auth.safeNext(req.body.next);
  const bad = (m: string, c = 400) => out(res, authPage(req, "פתיחת חשבון", signupForm(m, next, v), c));
  if (!v.name || !isEmail(v.email)) return bad("בדקו את השם ואת האימייל.");
  if (typeof pass !== "string" || pass.length < 10 || pass.length > 200) return bad("הסיסמה צריכה להיות באורך 10 תווים לפחות.");
  if (req.body.terms !== "1") return bad("כדי לפתוח חשבון צריך לאשר את תנאי השימוש.");
  if (v.email === config.adminEmail) return bad("אי אפשר לפתוח חשבון עם האימייל הזה.");
  if (!(await allow(`signup:${auth.ipKey(req)}`, 5, 3600))) return bad("נפתחו יותר מדי חשבונות מהחיבור הזה. נסו שוב בעוד שעה.", 429);
  const u = await auth.createUser(v.email, v.name, pass, req.body.marketing === "1", false, srcOf(req));
  if (!u) return bad("כבר יש חשבון עם האימייל הזה. אפשר להיכנס או לאפס סיסמה.");
  await event("signup", srcOf(req));
  await auth.startSession(res, u.id);
  res.redirect(303, next);
});
account.post("/logout", async (req, res) => { await auth.endSession(req, res); res.redirect(303, "/"); });
account.get("/forgot", (req, res) => out(res, authPage(req, "איפוס סיסמה", html`<form method="post" class="card"><div class="field"><label for="email">האימייל של החשבון</label><input class="ltr" id="email" name="email" type="email" autocomplete="email" required></div><button>שליחה</button></form>`)));
account.post("/forgot", async (req, res) => {
  const email = str(req.body.email).toLowerCase();
  if (await allow(`forgot:${auth.ipKey(req)}`, 5, 3600)) {
    const u = await one("SELECT id, is_admin FROM users WHERE email = $1", [email]);
    if (u && mailOn()) {
      const t = token();
      await q("INSERT INTO resets VALUES ($1, $2, now() + interval '1 hour')", [auth.sha(t), u.id]);
      await queueMail(email, "איפוס סיסמה בלפני שחותמים", `לבחירת סיסמה חדשה (הקישור פעיל לשעה):\n${config.appUrl}/reset/${t}\n\nאם לא ביקשתם איפוס, אפשר להתעלם.`);
    } else if (u && !u.is_admin) await tellAdmin("בקשה לאיפוס סיסמה", `אפשר ליצור קישור איפוס ב־${config.appUrl}/admin/support`);
  }
  out(res, authPage(req, "איפוס סיסמה", html`<p>${mailOn() ? "אם יש חשבון עם האימייל הזה, שלחנו אליו קישור. בדקו גם בתיקיית הספאם." : html`שליחת אימייל עוד לא פעילה באתר. <a href="/support">כתבו לנו</a> מהאימייל של החשבון ונשלח קישור לאיפוס.`}</p>`));
});
const resetUser = (t: string) => one("SELECT user_id FROM resets WHERE token_hash = $1 AND expires_at > now()", [auth.sha(t)]);
const resetForm = (e: string | null) => html`${err(e)}<form method="post" class="card"><div class="field"><label for="password">סיסמה חדשה</label><p class="hint" id="ph">לפחות 10 תווים</p><input class="ltr" id="password" name="password" type="password" autocomplete="new-password" minlength="10" maxlength="200" aria-describedby="ph" required></div><button>שמירה</button></form>`;
account.get("/reset/:t", async (req, res) => out(res, authPage(req, "סיסמה חדשה", (await resetUser(req.params.t)) ? resetForm(null) : html`<p>הקישור פג. <a href="/forgot">בקשת קישור חדש</a></p>`)));
account.post("/reset/:t", async (req, res) => {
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
account.get("/support", async (req, res) => {
  const s = await getSettings();
  res.send(page({ title: "עזרה ויצירת קשר | לפני שחותמים", desc: "תשובות לשאלות ויצירת קשר.", user: req.user, path: "/support", body: html`<div class="wrap narrow">${notice(req)}<h1>עזרה ויצירת קשר</h1><section>${FAQ.map((f) => html`<details class="q"><summary>${f.q}</summary><p>${f.a}</p></details>`)}</section><section><h2>לא מצאתם תשובה?</h2><form method="post" class="card"><div class="field"><label for="email">האימייל שלכם</label><input class="ltr" id="email" name="email" type="email" autocomplete="email" value="${req.user?.email}" required></div><div class="field"><label for="subject">נושא</label><input id="subject" name="subject" maxlength="120" required></div><div class="field"><label for="body">מה קרה?</label><textarea id="body" name="body" rows="6" maxlength="4000" required></textarea></div><button>שליחה</button></form>${s.contactEmail || s.contactPhone ? html`<p>אפשר גם ישירות: <bdi>${s.contactEmail}</bdi> <bdi>${s.contactPhone}</bdi></p>` : null}</section></div>` }));
});
account.post("/support", async (req, res) => {
  const email = str(req.body.email).toLowerCase(), subject = str(req.body.subject, 120), body = str(req.body.body, 4000);
  if (!isEmail(email) || !subject || !body) return void res.redirect(303, `/support?${say("מלאו אימייל תקין, נושא והודעה.")}`);
  if (!(await allow(`ticket:${auth.ipKey(req)}`, 6, 3600))) return void res.redirect(303, `/support?${say("נשלחו יותר מדי פניות. נסו שוב בעוד שעה.")}`);
  const t = token(), tid = id();
  await q("INSERT INTO tickets (id, token, user_id, email, subject) VALUES ($1,$2,$3,$4,$5)", [tid, t, req.user?.id ?? null, email, subject]);
  await q("INSERT INTO ticket_messages (id, ticket_id, author, body) VALUES ($1,$2,'customer',$3)", [id(), tid, body]);
  res.redirect(303, `/support/${t}?m=sent`);
});
const WHO: Record<string, string> = { customer: "אתם", auto: "תשובה אוטומטית", admin: "הצוות" };
account.get("/support/:t", async (req, res, next) => {
  const t = await one("SELECT * FROM tickets WHERE token = $1", [req.params.t]);
  if (!t) return next();
  const m = await q("SELECT * FROM ticket_messages WHERE ticket_id = $1 ORDER BY created_at", [t.id]);
  res.send(page({ title: "הפנייה שלכם | לפני שחותמים", noindex: true, user: req.user, body: html`<div class="wrap narrow">${notice(req)}<h1>${t.subject}</h1><p class="soft">שמרו את הקישור לעמוד הזה. התשובה תופיע כאן${mailOn() ? " וגם תישלח באימייל" : ""}.</p>${m.map((x) => html`<h2 class="vh">הודעה</h2><p class="nomargin"><strong>${WHO[x.author]}</strong> <span class="soft">${when(x.created_at)}</span></p><div class="talk ${x.author}">${x.body}</div>`)}<form method="post" class="card"><div class="field"><label for="body">הודעה נוספת</label><textarea id="body" name="body" rows="4" maxlength="4000" required></textarea></div><button>שליחה</button></form></div>` }));
});
account.post("/support/:t", async (req, res, next) => {
  const t = await one("SELECT * FROM tickets WHERE token = $1", [req.params.t]), body = str(req.body.body, 4000);
  if (!t) return next();
  if (body && (await allow(`ticket:${auth.ipKey(req)}`, 10, 3600))) {
    await q("INSERT INTO ticket_messages (id, ticket_id, author, body) VALUES ($1,$2,'customer',$3)", [id(), t.id, body]);
    await q("UPDATE tickets SET status = 'open', auto_done = true WHERE id = $1", [t.id]); // a second message always goes to a person
    await tellAdmin(`תגובה בפנייה: ${t.subject}`, `${body}\n\n${config.appUrl}/admin/support`);
  }
  res.redirect(303, `/support/${t.token}?m=sent`);
});
