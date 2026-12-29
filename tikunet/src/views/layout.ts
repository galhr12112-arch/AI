import type { Request } from "express";
import type { User } from "../auth.ts";
import { html, raw, type Html } from "../html.ts";

export interface PageOpts { title: string; desc?: string; user?: User; body: Html; noindex?: boolean; path?: string; bare?: boolean; brandColor?: string }
const NOTICE: Record<string, [string, string]> = {
  saved: ["ok", "נשמר."], sent: ["ok", "נשלח."], paid: ["ok", "התשלום אושר והקרדיטים נוספו."], claimed: ["ok", "קיבלנו את הדיווח. נבדוק שהתשלום נכנס לחשבון, ואז הפרויקטים ייפתחו."],
  returned: ["ok", "הפרויקט בוטל והקרדיט חזר לחשבון."], thanks: ["ok", "תודה על המשוב."], nocredit: ["err", "אין פרויקטים פנויים בחשבון. אפשר לקנות בעמוד הרכישה."], cant: ["err", "אי אפשר לבצע את הפעולה הזו כרגע."],
};
export const notice = (req: Request): Html | null => {
  const n = NOTICE[String(req.query.m)];
  const free = typeof req.query.e === "string" ? req.query.e.slice(0, 200) : "";
  return n ? html`<div class="msg ${n[0]}" role="status">${n[1]}</div>` : free ? html`<div class="msg err" role="alert">${free}</div>` : null;
};
export const err = (t?: string | null) => (t ? html`<div class="msg err" role="alert">${t}</div>` : null);

export function page(o: PageOpts): string {
  const link = (href: string, text: string) => html`<a href="${href}"${o.path && (o.path === href || (href !== "/app" && o.path.startsWith(href + "/"))) ? raw(' aria-current="page"') : null}>${text}</a>`;
  return "<!doctype html>\n" + html`<html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${o.title}</title>${o.desc ? html`<meta name="description" content="${o.desc}"><meta property="og:title" content="${o.title}"><meta property="og:description" content="${o.desc}">` : null}${o.noindex ? raw('<meta name="robots" content="noindex">') : null}
${o.bare ? null : raw('<link rel="icon" href="/icon.svg" type="image/svg+xml">')}<link rel="stylesheet" href="/style.css">${o.brandColor ? raw(`<link rel="stylesheet" href="/brand/${o.brandColor.slice(1)}.css">`) : null}<script src="/app.js" defer></script></head>
<body><a class="skip" href="#main">דלג לתוכן</a>
${o.bare ? null : html`<header class="top"><div class="wrap"><a class="logo" href="/"><img src="/icon.svg" alt="">תיקונט</a><nav aria-label="ראשי">${o.user ? [link("/app", "הפרויקטים שלי"), link("/app/buy", "רכישה"), link("/app/brand", "מיתוג"), o.user.is_admin ? link("/admin", "ניהול") : null, link("/support", "עזרה")] : [link("/sample", "דוגמה"), link("/pricing", "מחירים"), link("/guides", "מדריכים"), link("/login", "כניסה")]}${o.user ? html`<form method="post" action="/logout"><button class="small alt">יציאה</button></form>` : null}</nav></div></header>`}
<main id="main">${o.body}</main>
${o.bare ? null : html`<footer class="bottom"><div class="wrap"><ul><li><a href="/support">עזרה ויצירת קשר</a></li><li><a href="/guides">מדריכים</a></li><li><a href="/terms">תנאי שימוש</a></li><li><a href="/privacy">פרטיות</a></li><li><a href="/accessibility">הצהרת נגישות</a></li></ul><p class="nomargin">בדיקה אוטומטית מוצאת רק חלק מהליקויים. הדוחות אינם אישור נגישות ואינם ייעוץ משפטי.</p></div></footer>`}
</body></html>`.s;
}
