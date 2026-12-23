import { Hono } from 'hono';
import { config } from '../config.ts';
import { audit, one, run, tx } from '../db.ts';
import { PLANS, TRIAL_DAYS } from '../domain/plans.ts';
import { TEMPLATES } from '../domain/templates.ts';
import { queueMail } from '../services/mail.ts';
import { addDays, hashPassword, isEmail, isIsraeliId, randomToken, rateLimit, sha256, today, verifyPassword } from '../util.ts';
import { form, ip, login, logout, track, val, type C, type Env } from './http.ts';
import { flash, html, signupOpen, site, type H } from './layout.ts';

export const auth = new Hono<Env>();
const page = (c: C, title: string, body: H) => site(c, { title: `${title} | בתוקף`, noindex: true }, html`<div class="auth"><h1 style="font-size:2rem">${title}</h1>${flash(c)}${body}</div>`);
const err = (m: string | undefined) => (m ? html`<div class="msg bad" role="alert"><p>${m}</p></div>` : '');
const pwOk = (p: string) => p.length >= 10 && p.length <= 200;
const PW_HINT = 'לפחות 10 תווים.';

async function issue(kind: 'verify' | 'reset' | 'invite', o: { userId?: string; orgId?: string; email?: string }, hours: number) {
  const t = randomToken();
  await run(`insert into tokens(hash,user_id,org_id,email,kind,expires_at) values($1,$2,$3,$4,$5,now()+make_interval(hours=>$6))`, [sha256(t), o.userId ?? null, o.orgId ?? null, o.email ?? null, kind, hours]);
  return t;
}
const peek = (t: string, kind: string) => one(`select * from tokens where hash=$1 and kind=$2 and used_at is null and expires_at>now()`, [sha256(t), kind]);
export async function sendVerify(userId: string, email: string, orgId: string) {
  const t = await issue('verify', { userId }, 48);
  await queueMail({ kind: 'verify', orgId, to: email, subject: 'אימות כתובת האימייל בבתוקף', heading: 'אימות כתובת האימייל', lines: ['לחיצה על הכפתור תאמת את הכתובת ותאפשר לשלוח בקשות לספקים. הקישור בתוקף ל-48 שעות.'], cta: { label: 'אימות הכתובת', url: `${config.appUrl}/verify/${t}` }, footer: 'לא נרשמתם לבתוקף? אפשר להתעלם מההודעה.' });
}
export async function sendInvite(orgId: string, orgName: string, email: string) {
  const t = await issue('invite', { orgId, email }, 168);
  await queueMail({ kind: 'invite', orgId, to: email, subject: `הזמנה לחשבון של ${orgName} בבתוקף`, heading: `הוזמנתם לחשבון של ${orgName}`, lines: ['בתוקף היא מערכת לבקרת מסמכי ספקים. ההזמנה בתוקף ל-7 ימים.'], cta: { label: 'קבלת ההזמנה', url: `${config.appUrl}/invite/${t}` } });
}

const createAccount = (v: { company: string; tax_id: string; name: string; email: string; plan: string; ref: string }, hash: string, news = false) => tx(async (q) => {
  const o = (await one<{ id: string }>('insert into orgs(name,tax_id,billing_email,holder_names,plan,trial_ends,source) values($1,$2,$3,$4,$5,$6,$7) returning id', [v.company, v.tax_id || null, v.email, [v.company], v.plan, addDays(today(), TRIAL_DAYS), v.ref || null], q))!;
  const user = (await one<{ id: string }>(`insert into users(org_id,email,name,pw_hash,marketing_consent_at) values($1,$2,$3,$4,case when $5 then now() end) returning id`, [o.id, v.email, v.name, hash, news], q))!;
  for (const [k, t] of Object.entries(TEMPLATES)) await run('insert into profiles(org_id,name,spec,is_default) values($1,$2,$3,$4)', [o.id, t.name, JSON.stringify(t.spec), k === 'services'], q);
  return { id: user.id, org: o.id };
});
/** The operator's own account, so /admin works before public signup or e-mail is open. Whoever sets the server's environment already controls the server, so the address counts as verified. Never touches an existing account. */
export async function ensureAdmin() {
  const email = config.adminEmail, pw = config.adminPassword;
  if (!email || !pw || (await one('select 1 from users where email=$1', [email]))) return;
  if (!isEmail(email) || !pwOk(pw)) { console.error('ADMIN_EMAIL or ADMIN_PASSWORD (at least 10 characters) is not valid; no admin account was created'); return; }
  const u = await createAccount({ company: config.business.legalName || 'בתוקף', tax_id: '', name: 'מנהל המערכת', email, plan: 'pro', ref: 'operator' }, await hashPassword(pw));
  await run('update users set verified_at=now() where id=$1', [u.id]); await audit(u.org, 'system', 'admin_created');
}

const signupForm = (c: C, v: Record<string, string> = {}, e?: string) => page(c, `${TRIAL_DAYS} ימי ניסיון`, html`${err(e)}<p>בלי פרטי תשלום. בסוף הניסיון אין חיוב אוטומטי.</p><form method="post" action="/signup"><input type="hidden" name="plan" value="${v.plan ?? c.req.query('plan') ?? 'business'}"><input type="hidden" name="ref" value="${v.ref ?? c.req.query('ref') ?? ''}">
<div class="field"><label for="company">שם החברה</label><input id="company" name="company" required maxlength="120" autocomplete="organization" value="${v.company ?? ''}"><p class="hint">כפי שהוא צריך להופיע כמבקש האישור באישורי הביטוח.</p></div>
<div class="field"><label for="tax_id">מספר חברה או עוסק (לא חובה)</label><input class="ltr" id="tax_id" name="tax_id" inputmode="numeric" maxlength="9" value="${v.tax_id ?? ''}"></div>
<div class="field"><label for="name">השם שלכם</label><input id="name" name="name" required maxlength="80" autocomplete="name" value="${v.name ?? ''}"></div>
<div class="field"><label for="email">אימייל בעבודה</label><input class="ltr" type="email" id="email" name="email" required autocomplete="email" value="${v.email ?? ''}"></div>
<div class="field"><label for="password">סיסמה</label><input class="ltr" type="password" id="password" name="password" required minlength="10" autocomplete="new-password"><p class="hint">${PW_HINT}</p></div>
<label class="check field"><input type="checkbox" name="terms" value="1" required><span>קראתי ואני מאשר/ת את <a href="/terms">תנאי השימוש</a> ואת <a href="/privacy">מדיניות הפרטיות</a></span></label>
<label class="check field"><input type="checkbox" name="news" value="1"><span>אפשר לשלוח לי עדכונים ומדריכים במייל (לא חובה)</span></label>
<button class="btn">פתיחת חשבון</button></form><p style="margin-top:22px">יש לכם חשבון? <a href="/login">כניסה</a></p>`);
auth.get('/signup', async (c) => {
  if (c.get('user')) return c.redirect('/app');
  await track(c, 'signup_view');
  if (!signupOpen()) return page(c, 'ההרשמה עוד לא נפתחה', c.req.query('ok') ? html`<div class="msg ok"><p>נרשם. נשלח הודעה כשההרשמה תיפתח.</p></div>` : html`<p>השירות נמצא בהקמה. השאירו כתובת ונודיע כשאפשר להתחיל. לא נשלח שום דבר אחר.</p><form method="post" action="/waitlist"><div class="field"><label for="email">אימייל</label><input class="ltr" type="email" id="email" name="email" required></div><button class="btn">עדכנו אותי</button></form>`);
  return signupForm(c);
});
auth.post('/signup', async (c) => {
  if (!signupOpen()) return c.redirect('/signup');
  const f = await form(c), v = { company: val(f, 'company', 120), tax_id: val(f, 'tax_id', 9).replace(/\D/g, ''), name: val(f, 'name', 80), email: val(f, 'email', 254).toLowerCase(), plan: PLANS.some((p) => p.id === val(f, 'plan')) ? val(f, 'plan') : 'business', ref: val(f, 'ref', 60) };
  const pw = typeof f.password === 'string' ? f.password : '';
  if (!rateLimit(`signup:${ip(c)}`, 8, 36e5)) return signupForm(c, v, 'יותר מדי ניסיונות. אפשר לנסות שוב בעוד שעה.');
  if (!v.company || !v.name) return signupForm(c, v, 'חסרים שם החברה או השם שלכם.');
  if (!isEmail(v.email)) return signupForm(c, v, 'כתובת האימייל אינה תקינה.');
  if (v.tax_id && !isIsraeliId(v.tax_id)) return signupForm(c, v, 'מספר החברה אינו תקין. אפשר לתקן או להשאיר ריק.');
  if (!pwOk(pw)) return signupForm(c, v, `הסיסמה קצרה מדי. ${PW_HINT}`);
  if (!val(f, 'terms')) return signupForm(c, v, 'צריך לאשר את תנאי השימוש.');
  if (await one('select 1 from users where email=$1', [v.email])) return signupForm(c, v, 'הכתובת כבר רשומה. אפשר להיכנס או לאפס סיסמה.');
  const hash = await hashPassword(pw);
  const u = await createAccount(v, hash, Boolean(val(f, 'news')));
  await sendVerify(u.id, v.email, u.org); await audit(u.org, 'user', 'signup', undefined, undefined, u.id); await login(c, u.id); await track(c, 'signup', { plan: v.plan });
  return c.redirect('/app');
});

const loginForm = (c: C, email = '', e?: string) => page(c, 'כניסה', html`${err(e)}<form method="post" action="/login"><div class="field"><label for="email">אימייל</label><input class="ltr" type="email" id="email" name="email" required autocomplete="username" value="${email}"></div><div class="field"><label for="password">סיסמה</label><input class="ltr" type="password" id="password" name="password" required autocomplete="current-password"></div><button class="btn">כניסה</button></form><p style="margin-top:22px"><a href="/forgot">שכחתי סיסמה</a></p><p>אין לכם חשבון? <a href="/signup">התחלת ניסיון</a></p>`);
auth.get('/login', (c) => (c.get('user') ? c.redirect('/app') : loginForm(c)));
const DUMMY = await hashPassword('timing-equaliser');
auth.post('/login', async (c) => {
  const f = await form(c), email = val(f, 'email', 254).toLowerCase(), pw = typeof f.password === 'string' ? f.password : '';
  if (!rateLimit(`login:${ip(c)}`, 30, 9e5) || !rateLimit(`login:${email}`, 8, 9e5)) return loginForm(c, email, 'יותר מדי ניסיונות. אפשר לנסות שוב בעוד רבע שעה או לאפס סיסמה.');
  const u = await one('select id,pw_hash from users where email=$1', [email]);
  if (!(await verifyPassword(pw.slice(0, 200), u?.pw_hash ?? DUMMY)) || !u) return loginForm(c, email, 'האימייל או הסיסמה אינם נכונים.');
  await login(c, u.id); return c.redirect('/app');
});
auth.post('/logout', async (c) => { await logout(c); return c.redirect('/'); });

auth.get('/verify/resend', async (c) => { const u = c.get('user'); if (u && !u.verified_at && rateLimit(`verify:${u.id}`, 4, 36e5)) await sendVerify(u.id, u.email, u.org_id); return c.redirect('/app?m=resent'); });
auth.get('/verify/:t', async (c) => {
  const t = await peek(c.req.param('t'), 'verify');
  if (!t) return page(c, 'הקישור אינו בתוקף', html`<p>ייתכן שכבר השתמשתם בו או שעבר הזמן. אפשר להיכנס לחשבון ולבקש קישור חדש.</p><a class="btn" href="/login">כניסה</a>`);
  await run('update users set verified_at=coalesce(verified_at,now()) where id=$1', [t.user_id]); await run('update tokens set used_at=now() where hash=$1', [t.hash]); await track(c, 'verified');
  return c.redirect(c.get('user') ? '/app?m=verified' : '/login?m=verified');
});
auth.get('/forgot', (c) => page(c, 'איפוס סיסמה', c.req.query('ok') ? html`<div class="msg ok"><p>אם הכתובת רשומה, נשלח אליה קישור לאיפוס. הוא בתוקף לשעה.</p></div>` : html`<form method="post" action="/forgot"><div class="field"><label for="email">אימייל</label><input class="ltr" type="email" id="email" name="email" required></div><button class="btn">שליחת קישור</button></form>`));
auth.post('/forgot', async (c) => {
  const email = val(await form(c), 'email', 254).toLowerCase(), u = await one('select id,org_id from users where email=$1', [email]);
  if (u && rateLimit(`forgot:${email}`, 3, 36e5) && rateLimit(`forgot:${ip(c)}`, 10, 36e5)) await queueMail({ kind: 'reset', orgId: u.org_id, to: email, subject: 'איפוס סיסמה בבתוקף', heading: 'איפוס סיסמה', lines: ['הקישור בתוקף לשעה אחת.'], cta: { label: 'בחירת סיסמה חדשה', url: `${config.appUrl}/reset/${await issue('reset', { userId: u.id }, 1)}` }, footer: 'לא ביקשתם? אפשר להתעלם. הסיסמה לא השתנתה.' });
  return c.redirect('/forgot?ok=1');
});
const resetForm = (c: C, e?: string) => page(c, 'סיסמה חדשה', html`${err(e)}<form method="post"><div class="field"><label for="password">סיסמה חדשה</label><input class="ltr" type="password" id="password" name="password" required minlength="10" autocomplete="new-password"><p class="hint">${PW_HINT}</p></div><button class="btn">שמירה</button></form>`);
auth.get('/reset/:t', async (c) => ((await peek(c.req.param('t'), 'reset')) ? resetForm(c) : page(c, 'הקישור אינו בתוקף', html`<a class="btn" href="/forgot">בקשת קישור חדש</a>`)));
auth.post('/reset/:t', async (c) => {
  const f = await form(c), pw = typeof f.password === 'string' ? f.password : '', t = await peek(c.req.param('t'), 'reset');
  if (!t) return c.redirect('/forgot'); if (!pwOk(pw)) return resetForm(c, `הסיסמה קצרה מדי. ${PW_HINT}`);
  await run('update users set pw_hash=$2, verified_at=coalesce(verified_at,now()) where id=$1', [t.user_id, await hashPassword(pw)]); await run('update tokens set used_at=now() where user_id=$1 and used_at is null', [t.user_id]); await run('delete from sessions where user_id=$1', [t.user_id]);
  return c.redirect('/login?m=reset');
});
const inviteForm = (c: C, email: string, e?: string) => page(c, 'הצטרפות לחשבון', html`${err(e)}<p>האימייל לכניסה: <span class="ltr">${email}</span></p><form method="post"><div class="field"><label for="name">השם שלכם</label><input id="name" name="name" required maxlength="80"></div><div class="field"><label for="password">סיסמה</label><input class="ltr" type="password" id="password" name="password" required minlength="10" autocomplete="new-password"><p class="hint">${PW_HINT}</p></div><label class="check field"><input type="checkbox" name="terms" value="1" required><span>אני מאשר/ת את <a href="/terms">תנאי השימוש</a> ואת <a href="/privacy">מדיניות הפרטיות</a></span></label><button class="btn">הצטרפות</button></form>`);
auth.get('/invite/:t', async (c) => { const t = await peek(c.req.param('t'), 'invite'); return t ? inviteForm(c, t.email) : page(c, 'ההזמנה אינה בתוקף', html`<p>בקשו ממי שהזמין אתכם לשלוח הזמנה חדשה.</p>`); });
auth.post('/invite/:t', async (c) => {
  const f = await form(c), pw = typeof f.password === 'string' ? f.password : '', t = await peek(c.req.param('t'), 'invite');
  if (!t) return c.redirect('/login'); if (!val(f, 'name') || !pwOk(pw) || !val(f, 'terms')) return inviteForm(c, t.email, `חסר פרט. ${PW_HINT}`);
  if (await one('select 1 from users where email=$1', [t.email])) return inviteForm(c, t.email, 'הכתובת כבר רשומה בחשבון אחר.');
  const u = (await one<{ id: string }>(`insert into users(org_id,email,name,pw_hash,role,verified_at) values($1,$2,$3,$4,'member',now()) returning id`, [t.org_id, t.email, val(f, 'name', 80), await hashPassword(pw)]))!;
  await run('update tokens set used_at=now() where hash=$1', [t.hash]); await audit(t.org_id, 'user', 'user.joined', t.email, undefined, u.id); await login(c, u.id); return c.redirect('/app');
});
