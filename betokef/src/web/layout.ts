import { html, raw } from 'hono/html';
import { config, integrations } from '../config.ts';
import { isAdmin, type C } from './http.ts';
export { html, raw };
export type H = ReturnType<typeof html>;
export const logo = html`<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M5 3h22v18.5L19.5 29H5z" fill="currentColor"/><path d="m10.5 15 4 4 7.5-8.5" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
export const json = (o: unknown) => raw(JSON.stringify(o).replace(/</g, '\\u003c'));
export const signupOpen = () => !config.production || (integrations.mail && integrations.entity);

interface Page { title: string; desc?: string; path?: string; lang?: 'he' | 'en'; ld?: unknown; noindex?: boolean; chat?: boolean; refresh?: string }
export function shell(p: Page, body: H) {
  const lang = p.lang ?? 'he', url = config.appUrl + (p.path ?? '');
  return html`<!doctype html><html lang="${lang}" dir="${lang === 'he' ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${p.title}</title>
${p.refresh ? html`<meta http-equiv="refresh" content="0;url=${p.refresh}">` : ''}${p.desc ? html`<meta name="description" content="${p.desc}"><meta property="og:description" content="${p.desc}">` : ''}${p.noindex ? html`<meta name="robots" content="noindex">` : html`<link rel="canonical" href="${url}"><meta property="og:url" content="${url}">`}
<meta property="og:title" content="${p.title}"><meta property="og:type" content="website"><meta property="og:image" content="${config.appUrl}/og.png"><meta property="og:locale" content="${lang === 'he' ? 'he_IL' : 'en_US'}"><meta name="theme-color" content="#2b3fd1">
<link rel="icon" href="/icon.svg" type="image/svg+xml"><link rel="preload" href="/fonts/ibm-plex-sans-hebrew-hebrew-400-normal.woff2" as="font" type="font/woff2" crossorigin><link rel="stylesheet" href="/app.css?v=2"><script src="/app.js?v=1" defer></script>
${p.ld ? html`<script type="application/ld+json">${json(p.ld)}</script>` : ''}</head><body>${body}${p.chat === false ? '' : chat(lang)}</body></html>`;
}
const chat = (lang: string) => { const he = lang === 'he'; return html`<div class="help noprint"><button class="btn" id="chat-open" type="button">${he ? 'שאלה?' : 'Questions?'}</button></div>
<section class="chat noprint" id="chat" hidden aria-label="${he ? 'תמיכה' : 'Support'}"><header><b>${he ? 'תמיכה' : 'Support'}</b><button type="button" aria-label="${he ? 'סגירה' : 'Close'}">×</button></header>
<div class="log" aria-live="polite"><p class="it">${he ? (integrations.ai ? 'שלום, כאן העוזר האוטומטי של בתוקף. אפשר לשאול על השירות, על החשבון או על ספק.' : 'שלום. אפשר לשאול על השירות ואחפש תשובה במרכז העזרה.') : integrations.ai ? 'Hello, this is Betokef’s automated assistant. Ask about the service, your account or a supplier.' : 'Hello. Ask about the service and I will search the help centre.'}</p></div>
<form id="chat-form"><input aria-label="${he ? 'הודעה' : 'Message'}" maxlength="2000" autocomplete="off" placeholder="${he ? 'כתבו שאלה' : 'Type a question'}"><button class="btn sm">${he ? 'שליחה' : 'Send'}</button></form><p class="foot"><a href="/contact">${he ? 'פתיחת פנייה' : 'Open a ticket'}</a></p></section>`; };

const NAV: [string, string][] = [['/how', 'איך זה עובד'], ['/codes', 'מילון קודים'], ['/tools/check', 'בדיקת אישור'], ['/pricing', 'מחירים']];
export function site(c: C, p: Page, body: H) {
  const user = c.get('user'), nav = NAV.map(([h, t]) => html`<a href="${h}" ${c.req.path.startsWith(h) ? raw('aria-current="page"') : ''}>${t}</a>`), cta = user ? html`<a class="btn sm" href="/app">ללוח הספקים</a>` : html`<a class="btn sm" href="/signup">התחלת ניסיון</a>`;
  return c.html(shell({ path: c.req.path, ...p }, html`<a class="skip" href="#main">דילוג לתוכן</a><header class="top"><div class="wrap"><a class="logo" href="/">${logo}בתוקף</a><nav class="wide" aria-label="ראשי">${nav}</nav>${user ? '' : html`<a class="login" href="/login">כניסה</a>`}${cta}<details><summary>תפריט</summary><nav aria-label="ראשי">${nav}${user ? '' : html`<a href="/login">כניסה</a>`}</nav></details></div></header>
<main id="main">${body}</main>${footer()}`));
}
export const entityLine = () => integrations.entity ? html`${config.business.legalName}, ${config.business.taxId}${config.business.address ? `, ${config.business.address}` : ''}` : html`פרטי הישות המפעילה טרם הוגדרו.`;
const footer = () => html`<footer class="site"><div class="wrap cols"><div><a class="logo" href="/">${logo}בתוקף</a><p class="mute" style="margin-top:10px">בקרת אישורי ביטוח ומסמכי ספקים. השירות משווה מסמכים לדרישות שהלקוח קבע ואינו ייעוץ ביטוחי או משפטי.</p><p class="mute small">${entityLine()}</p></div>
<div><h2>השירות</h2><ul><li><a href="/how">איך זה עובד</a></li><li><a href="/pricing">מחירים</a></li><li><a href="/security">אבטחה</a></li><li><a href="/partners">שותפים</a></li><li><a href="/en" lang="en">English</a></li></ul></div>
<div><h2>כלים ומידע</h2><ul><li><a href="/tools/check">בדיקת אישור</a></li><li><a href="/codes">מילון קודים</a></li><li><a href="/tools/requirements">מחולל דרישות</a></li><li><a href="/guides">מדריכים</a></li></ul></div>
<div><h2>החברה</h2><ul><li><a href="/contact">יצירת קשר</a></li><li><a href="/terms">תנאי שימוש</a></li><li><a href="/privacy">פרטיות</a></li><li><a href="/accessibility">נגישות</a></li></ul></div></div></footer>`;

export function app(c: C, title: string, body: H, area: 'app' | 'admin' = 'app') {
  const u = c.get('user')!, o = u.org;
  const links: [string, string][] = area === 'admin' ? [['/admin', 'סקירה'], ['/admin/customers', 'לקוחות'], ['/admin/money', 'גבייה'], ['/admin/tickets', 'פניות'], ['/admin/system', 'מערכת'], ['/admin/launch', 'השקה'], ['/app', 'לאפליקציה']]
    : [['/app', 'ספקים'], ['/app/review', 'לאישור'], ['/app/requirements', 'דרישות'], ['/app/activity', 'יומן'], ['/app/billing', 'חיוב'], ['/app/settings', 'הגדרות'], ...(isAdmin(u) ? [['/admin', 'ניהול'] as [string, string]] : [])];
  const nav = links.map(([h, t]) => html`<a href="${h}" ${(h === '/app' || h === '/admin' ? c.req.path === h || (h === '/app' && c.req.path.startsWith('/app/suppliers')) : c.req.path.startsWith(h)) ? raw('aria-current="page"') : ''}>${t}</a>`);
  const exit = html`<form method="post" action="/logout"><button class="btn sm alt">יציאה</button></form>`;
  const banner = area === 'admin' ? '' : !u.verified_at ? html`<div class="msg warn"><p>כדי לשלוח בקשות לספקים צריך לאמת את הכתובת ${u.email}. <a href="/verify/resend">שליחת קישור חדש</a></p></div>`
    : o.status === 'suspended' ? html`<div class="msg bad"><p>המנוי אינו פעיל. הנתונים זמינים לצפייה ולייצוא, אבל בדיקות ותזכורות נעצרו. <a href="/app/billing">בחירת מסלול</a></p></div>`
    : o.status === 'past_due' ? html`<div class="msg warn"><p>יש תשלום פתוח. <a href="/app/billing">לתשלום</a></p></div>` : '';
  return c.html(shell({ title: `${title} | בתוקף`, noindex: true }, html`<a class="skip" href="#main">דילוג לתוכן</a><div class="app"><header class="top"><div class="wrap"><a class="logo" href="${area === 'admin' ? '/admin' : '/app'}">${logo}בתוקף</a><nav class="wide" aria-label="ראשי">${nav}</nav>${exit}<details><summary>תפריט</summary><nav aria-label="ראשי">${nav}</nav></details></div></header><main id="main"><div class="wrap">${banner}${body}</div></main></div>`));
}
export const flash = (c: C) => { const m = FLASH[c.req.query('m') ?? '']; return m ? html`<div class="msg ${m[1]}" role="status"><p>${m[0]}</p></div>` : ''; };
const FLASH: Record<string, [string, string]> = {
  saved: ['השינויים נשמרו.', 'ok'], sent: ['הבקשה נכנסה לתור השליחה.', 'ok'], notsent: ['הבקשה לא נשלחה: אין כתובת אימייל, לא חסר דבר, הספק ביקש להפסיק, או שכבר נשלחה בקשה היום.', 'warn'], verify: ['כדי לשלוח לספקים צריך קודם לאמת את כתובת האימייל שלכם.', 'warn'],
  uploaded: ['המסמך התקבל ונמצא בבדיקה.', 'ok'], dup: ['המסמך הזה כבר קיים אצל הספק.', 'warn'], limit: ['הגעתם למספר הספקים במסלול. אפשר לשדרג בעמוד החיוב.', 'warn'], inactive: ['המנוי אינו פעיל. אפשר לבחור מסלול בעמוד החיוב.', 'bad'],
  verified: ['כתובת האימייל אומתה.', 'ok'], resent: ['אם הכתובת דורשת אימות, נשלח אליה קישור.', 'ok'], paid: ['התשלום אומת והתקבל. תודה.', 'ok'], pending: ['חברת הסליקה עדיין לא אישרה את התשלום. נבדוק שוב ונעדכן במייל.', 'warn'], payerr: ['לא הצלחנו לפתוח את עמוד התשלום. אפשר לנסות שוב בעוד כמה דקות.', 'bad'],
  invited: ['ההזמנה נשלחה.', 'ok'], canceled: ['המנוי יסתיים בסוף התקופה ששולמה.', 'ok'], resumed: ['הביטול בוטל והמנוי ממשיך.', 'ok'], reset: ['הסיסמה הוחלפה. אפשר להיכנס.', 'ok'], archived: ['הספק הועבר לארכיון.', 'ok'], contact: ['הפנייה נקלטה. התשובה תישלח לכתובת שהזנתם.', 'ok'], badpw: ['הסיסמה אינה נכונה. החשבון לא נמחק.', 'bad'], badline: ['לא ניתן לאשר את ההתאמה. ייתכן שהדרישה כבר שולמה או בוטלה.', 'bad'], badfile: ['לא הצלחנו לקרוא את הקובץ.', 'bad'], link: ['הקישור הקודם בוטל ונוצר קישור חדש.', 'ok'],
};
