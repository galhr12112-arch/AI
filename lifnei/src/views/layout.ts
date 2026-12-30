import { createHmac, randomBytes } from "node:crypto";
import type { Request } from "express";
import type { User } from "../auth.ts";
import { html, raw, type Html } from "../html.ts";

export interface PageOpts { title: string; desc?: string; user?: User; body: Html; noindex?: boolean; path?: string; bare?: boolean; refresh?: number }
const NOTICE: Record<string, [string, string]> = {
  saved: ["ok", "נשמר."], sent: ["ok", "נשלח."], paid: ["ok", "התשלום אושר והחבילה נפתחה ללקוח."], claimed: ["ok", "קיבלנו את הדיווח. נבדוק שהתשלום נכנס לחשבון, ואז החבילה תיפתח לבד."],
  thanks: ["ok", "תודה על המשוב."], deleted: ["ok", "הבדיקה נמחקה."], cant: ["err", "אי אפשר לבצע את הפעולה הזו כרגע."],
};
// Messages travel in the address, so they are signed: a crafted link must not be able to put words, such as another bank account, on our pages.
const KEY = randomBytes(32);
const sign = (t: string) => createHmac("sha256", KEY).update(t).digest("base64url").slice(0, 16);
export const say = (t: string, good = false) => { const x = `${good ? "+" : "-"}${t.slice(0, 300)}`; return `e=${encodeURIComponent(x)}&s=${sign(x)}`; };
export const notice = (req: Request): Html | null => {
  const n = NOTICE[String(req.query.m)], e = typeof req.query.e === "string" ? req.query.e : "";
  if (n) return html`<div class="msg ${n[0]}" role="status">${n[1]}</div>`;
  return e && req.query.s === sign(e) ? html`<div class="msg ${e[0] === "+" ? "ok" : "err"}" role="alert">${e.slice(1)}</div>` : null;
};
export const err = (t?: string | null) => (t ? html`<div class="msg err" role="alert">${t}</div>` : null);

export function page(o: PageOpts): string {
  const link = (href: string, text: string) => html`<a href="${href}"${o.path && (o.path === href || (href !== "/app" && o.path.startsWith(href + "/"))) ? raw(' aria-current="page"') : null}>${text}</a>`;
  return "<!doctype html>\n" + html`<html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${o.title}</title>${o.desc ? html`<meta name="description" content="${o.desc}"><meta property="og:title" content="${o.title}"><meta property="og:description" content="${o.desc}">` : null}${o.noindex ? raw('<meta name="robots" content="noindex">') : null}${o.refresh ? html`<noscript><meta http-equiv="refresh" content="${o.refresh}"></noscript>` : null}
${o.bare ? null : raw('<link rel="icon" href="/icon.svg" type="image/svg+xml">')}<link rel="stylesheet" href="/style.css"><script src="/app.js" defer></script></head>
<body><a class="skip" href="#main">דלג לתוכן</a>
${o.bare ? null : html`<header class="top"><div class="wrap"><a class="logo" href="/"><img src="/icon.svg" alt="">לפני שחותמים</a><nav aria-label="ראשי">${link("/sample", "דוגמה")}${link("/check", "רשימות בדיקה")}${link("/prices", "מחירים בשוק")}${link("/pricing", "חבילות")}${o.user ? [link("/app", "הבדיקות שלי"), o.user.is_admin ? link("/admin", "ניהול") : null] : link("/login", "כניסה")}${o.user ? html`<form method="post" action="/logout"><button class="small alt">יציאה</button></form>` : null}</nav></div></header>`}
<main id="main">${o.body}</main>
${o.bare ? null : html`<footer class="bottom"><div class="wrap"><ul><li><a href="/support">עזרה ויצירת קשר</a></li><li><a href="/check">רשימות בדיקה</a></li><li><a href="/terms">תנאי שימוש</a></li><li><a href="/privacy">פרטיות</a></li><li><a href="/accessibility">הצהרת נגישות</a></li></ul><p class="nomargin">אנחנו קוראים את המסמך ולא רואים את הדירה. זו לא חוות דעת הנדסית ולא ייעוץ משפטי.</p></div></footer>`}
</body></html>`.s;
}
