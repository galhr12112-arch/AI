import { Router } from "express";
import { aiProvider } from "../ai.ts";
import { ils, PRODUCTS } from "../catalog.ts";
import { config } from "../config.ts";
import { event, getSettings } from "../db.ts";
import { analyse, message } from "../engine.ts";
import { FAQ } from "../faq.ts";
import { html, type Html } from "../html.ts";
import { parseText } from "../quote.ts";
import { isBot, srcOf } from "../req.ts";
import { A, B } from "../samples.ts";
import { KINDS, REFS, topicsFor, type Kind } from "../topics.ts";
import { notice, page } from "../views/layout.ts";
import { card, headline, matrix, packs, sheet } from "../views/report.ts";
import { checkForm } from "./cases.ts";

export const pub = Router();
const QA = parseText(A), QB = parseText(B), RA = analyse(QA, "bath");
const visit = (req: any) => { if (!isBot(req) && !req.user?.is_admin) void event("visit", srcOf(req), { path: req.path }).catch(() => {}); };

pub.get("/", (req, res) => {
  visit(req);
  const top = ["pay-advance", "vat-unknown", "miss-waterproof"].map((k) => RA.findings.find((f) => f.id === k)!);
  res.send(page({ title: "לפני שחותמים: בדיקת הצעת מחיר לשיפוץ", desc: "מדביקים הצעת מחיר של קבלן ורואים מה לא כתוב בה, מה לא ברור ומה לשאול לפני שחותמים. הבדיקה הראשונה חינם.", user: req.user, path: "/", body: html`<div class="wrap">${notice(req)}
<section class="hero"><div><h1>קיבלתם הצעה לשיפוץ? בדקו מה לא כתוב בה.</h1><p class="lead">מדביקים את ההצעה של הקבלן, ורואים אם המחיר סופי, מה חסר ומה לשאול לפני שחותמים.</p>${checkForm()}<p class="soft small-t">חינם ובלי הרשמה.</p></div>
<figure class="hero-sheet">${sheet(QA, RA)}<figcaption>הצעה שהמצאנו לדוגמה. <a href="/sample">לבדיקה המלאה שלה</a></figcaption></figure></section>
<section><h2>שלוש שאלות שעלו מההצעה הזאת</h2><ol class="finds three">${top.map((f, i) => card(f, i))}</ol></section>
<section class="split"><div><h2>יש כמה הצעות? הזולה היא לא תמיד הזולה</h2><p>אחת כוללת מע"מ ואחת לא. באחת יש איטום ובשנייה הוא חסר. אנחנו מעמידים את ההצעות זו מול זו, על אותו בסיס, ומראים מה כל קבלן התחייב לעשות.</p><p><a class="btn alt" href="/sample#compare">לדוגמת ההשוואה</a></p></div><ul class="plain"><li><strong>החשבון נעשה בקוד.</strong> סכומים, מע"מ ואחוזים לא מנוחשים.</li><li><strong>מחיר רק עם מקור.</strong> כשאין לנו טווח שפורסם, אנחנו כותבים שאין.</li><li><strong>אף קבלן לא משלם לנו.</strong> אנחנו לא ממליצים על קבלנים ולא מעבירים פרטים.</li></ul></section>
<section><h2>כמה זה עולה</h2>${packs(() => null)}<p class="soft">הבדיקה הראשונה חינם. משלמים רק אם רוצים את הדוח המלא.</p></section>
<section class="narrow-in"><h2>שאלות</h2>${FAQ.slice(1, 6).map((f) => html`<details class="q"><summary>${f.q}</summary><p>${f.a}</p></details>`)}</section></div>` }));
});
pub.get("/sample", (req, res) => {
  visit(req);
  res.send(page({ title: "דוגמה לבדיקה והשוואה | לפני שחותמים", desc: "שתי הצעות לשיפוץ אותה אמבטיה, ומה עלה מהן.", user: req.user, path: "/sample", body: html`<div class="wrap"><h1>כך נראית בדיקה מלאה</h1><p class="lead">שתי ההצעות והקבלנים הומצאו לצורך הדוגמה. הממצאים יצאו מאותה בדיקה שתקבלו אתם.</p><div class="report"><div><h2>${QA.contractor}</h2>${headline(RA)}<ol class="finds">${RA.findings.map((f, i) => card(f, i))}</ol></div><aside>${sheet(QA, RA)}</aside></div>
<section id="compare"><h2>שתי הצעות, זו מול זו</h2>${matrix([{ label: QA.contractor, q: QA }, { label: QB.contractor, q: QB }], "bath")}</section><section class="card"><h2>ההודעה שמוכנה לשליחה</h2><p class="prewrap">${message(QA, RA)}</p></section><p><a class="btn go" href="/">בדיקת ההצעה שלי</a></p></div>` }));
});
pub.get("/pricing", (req, res) => { visit(req); res.send(page({ title: "חבילות ומחירים | לפני שחותמים", desc: `בדיקה מלאה ${PRODUCTS.map((p) => ils(p.agorot)).join(", ")}. תשלום אחד, בלי מנוי.`, user: req.user, path: "/pricing", body: html`<div class="wrap"><h1>משלמים פעם אחת</h1><p class="lead">מתחילים בבדיקה חינם. אחריה בוחרים אם לפתוח את הדוח המלא.</p>${packs(() => null, "h2")}<p>שדרוג מחבילה לחבילה עולה רק את ההפרש. משלמים בביט או בהעברה בנקאית.${aiProvider() ? html` בכל חבילה אפשר גם לשאול שאלות על ההצעה: ${PRODUCTS.map((p) => p.questions).join(", ")} לפי הסדר.` : null}</p><p><a class="btn go" href="/">לבדיקה חינם</a></p></div>` })); });

const listKinds = Object.keys(KINDS).filter((k) => k !== "other") as Kind[];
pub.get("/check", (req, res) => { visit(req); res.send(page({ title: "מה חייב להיות בהצעת מחיר לשיפוץ? | לפני שחותמים", desc: "רשימות בדיקה חינמיות להצעות מחיר: אמבטיה, מטבח, דירה, צביעה, ריצוף וחשמל.", user: req.user, path: "/check", body: html`<div class="wrap narrow"><h1>מה צריך להיות כתוב בהצעה</h1><p class="lead">רשימות להדפסה, לפי סוג העבודה. חינם.</p><ul class="caselist">${listKinds.map((k) => html`<li><a href="/check/${k}"><strong>${KINDS[k]}</strong><span>${topicsFor(k).filter((t) => t.level !== "low").length} דברים לוודא</span></a></li>`)}</ul></div>` })); });
pub.get("/check/:kind", (req, res, next) => {
  const k = req.params.kind as Kind;
  if (!listKinds.includes(k)) return next();
  visit(req);
  const ts = topicsFor(k).filter((t) => t.level !== "low").sort((a, b) => Number(b.level === "high") - Number(a.level === "high"));
  res.send(page({ title: `הצעת מחיר ל${KINDS[k]}: מה לוודא לפני שחותמים`, desc: `${ts.length} דברים שצריכים להיות כתובים בהצעת מחיר ל${KINDS[k]}, ומה לשאול את הקבלן.`, user: req.user, path: "/check", body: html`<div class="wrap narrow"><article><h1>הצעת מחיר ל${KINDS[k]}: מה לוודא</h1><p class="lead">${ts.length} דברים, מהחשוב ביותר. בקשו שהתשובות ייכתבו בהצעה עצמה.</p><ol class="checks">${ts.map((t) => html`<li><h2>${t.name}</h2><p>${t.why}</p><p class="ask">${t.ask}</p></li>`)}</ol><p>וגם: שיהיה כתוב אם המחיר כולל מע"מ, ושלוח התשלומים יהיה לפי שלבים שהסתיימו.</p><button type="button" class="alt noprint" data-print>הדפסה או PDF</button></article><section class="card noprint after"><h2>יש כבר הצעה ביד?</h2>${checkForm({ kind: k })}</section></div>` }));
});
pub.get("/prices", (req, res) => { visit(req); res.send(page({ title: "כמה עולה שיפוץ? טווחים שפורסמו, עם מקור | לפני שחותמים", desc: "טווחי מחיר שפורסמו לריצוף, חיפוי, חשמל וצביעה, עם קישור למקור.", user: req.user, path: "/prices", body: html`<div class="wrap"><h1>מחירים שפורסמו, עם המקור</h1><p class="lead">אספנו אותם בדצמבר 2026 ממחירונים פתוחים. הם נקודת ייחוס, ולא מחיר מחייב.</p><div class="scroll" tabindex="0" role="region" aria-label="טבלת מחירים"><table><thead><tr><th>עבודה</th><th>טווח</th><th>מע"מ</th><th>מקור</th></tr></thead><tbody>${REFS.map((r) => html`<tr><td>${r.name}</td><td><bdi>₪${r.min.toLocaleString("en-US")}–₪${r.max.toLocaleString("en-US")}</bdi> ${r.per}</td><td>${{ in: "כולל", out: "לא כולל", "?": "לא צוין" }[r.vat]}</td><td><a href="${r.url}" rel="noopener noreferrer">${r.by}<span class="vh">, ${r.name}</span></a></td></tr>`)}</tbody></table></div><p></p><p>עבודה שלא מופיעה כאן היא עבודה שלא מצאנו לה מקור שאפשר לצטט.</p><p><a class="btn go" href="/">בדיקת ההצעה שלי</a></p></div>` })); });

/* legal */
const UPDATED = "30.12.2026";
const legal = (path: string, title: string, body: (s: Awaited<ReturnType<typeof getSettings>>) => Html) => pub.get(path, async (req, res) => void res.send(page({ title: `${title} | לפני שחותמים`, user: req.user, path, body: html`<div class="wrap narrow"><h1>${title}</h1><p class="soft">עודכן ב־${UPDATED}</p>${body(await getSettings())}</div>` })));
const seller = (s: any) => html`<p>${s.businessName ? html`מפעיל האתר: ${s.businessName}${s.ownerId ? `, מספר עוסק או ת״ז ${s.ownerId}` : ""}. ` : "האתר עוד לא פתוח למכירה, ולכן פרטי המוכר יתפרסמו כאן לפני המכירה הראשונה. "}ליצירת קשר: <bdi>${s.contactEmail}</bdi> <bdi>${s.contactPhone}</bdi> או <a href="/support">בטופס הפנייה</a>.</p>`;
legal("/terms", "תנאי שימוש", (s) => html`${seller(s)}
<h2>מה השירות עושה</h2><p>האתר קורא הצעת מחיר שהכנסתם, בודק את החשבון, ומשווה את הכתוב לרשימת נושאים לפי סוג העבודה. הוא לא רואה את הדירה, לא מכיר את הקבלן ולא יודע אם העבודה תבוצע טוב. התוצאות הן עזר להחלטה. הן לא חוות דעת הנדסית, שמאות או ייעוץ משפטי, ונספח העבודה הוא טיוטה.</p>
<h2>דיוק</h2><p>קריאה אוטומטית יכולה לטעות. לפני הבדיקה מוצגת טבלה של מה שנקרא, ובאחריותכם לתקן אותה. טווחי מחיר לקוחים ממקורות שפורסמו ומופיע לידם קישור.</p>
<h2>מה מותר להעלות</h2><p>העלו רק הצעות שקיבלתם או שמותר לכם להשתמש בהן. אפשר למחוק פרטים אישיים לפני ההעלאה.</p>
<h2>תשלום</h2><p>המחיר חד־פעמי, סופי ומופיע לפני ההזמנה. אין מנוי ואין חיוב חוזר. משלמים בביט או בהעברה בנקאית, והחבילה נפתחת אחרי שאדם וידא שהכסף התקבל. צילום מסך לבדו לא נחשב הוכחת תשלום.</p>
<h2>ביטול והחזר</h2><p>אפשר לבטל בתוך 14 יום מהרכישה ולקבל החזר מלא, גם אם הדוח כבר נפתח. כתבו לנו <a href="/support">בטופס הפנייה</a>. אחרי ההחזר החבילה נסגרת. אין באמור כאן כדי לגרוע מזכויות שהחוק נותן לכם.</p>`);
legal("/privacy", "מדיניות פרטיות", (s) => html`${seller(s)}
<h2>מה אנחנו שומרים</h2><ul><li>בדיקות: הסעיפים, המחירים, התנאים ושם הקבלן שבהצעה. הקובץ עצמו נקרא ולא נשמר.</li><li>חשבון: שם, אימייל וסיסמה מגובבת.</li><li>הזמנות: מה נקנה, הסכום ומה שכתבתם בדיווח על התשלום, כולל צילום אם צירפתם. הצילום נמחק עד 60 יום אחרי שההזמנה נסגרה. אנחנו לא מקבלים פרטי כרטיס אשראי.</li><li>פניות, שאלות ומשוב.</li><li>ספירת כניסות, בלי מזהה של הגולש.</li></ul>
<h2>עוגיות</h2><p>יש שתי עוגיות. אחת מחזיקה את ההתחברות לחשבון. השנייה זוכרת 30 יום מאיזה קישור הגעתם, כדי שנדע איזה פרסום עובד. אין עוגיות של חברות פרסום.</p>
<h2>מי עוד רואה</h2><p>המידע נשמר אצל ספקי האירוח ומסד הנתונים שלנו, שעשויים להיות מחוץ לישראל. ${aiProvider() ? `את הקובץ או הטקסט קורא שירות AI של ${aiProvider() === "claude" ? "Anthropic" : "Google"}. קובץ מועבר אליו כמו שהוא, כולל פרטים אישיים שמופיעים בו.` : "קריאת AI לא פעילה כרגע. אם תופעל, קבצים וטקסט יעברו לעיבוד אצל Anthropic או Google, והדבר ייכתב כאן."} אם שליחת אימייל פעילה, ההודעות עוברות דרך Brevo. אנחנו לא מוכרים מידע ולא מעבירים אותו לקבלנים.</p>
<h2>כמה זמן</h2><p>בדיקה בלי חשבון נמחקת אחרי 30 יום. בדיקה בחשבון נשמרת עד שמוחקים אותה, ואפשר למחוק בכל רגע. עותקי גיבוי נמחקים בתוך 30 יום. רישומי תשלום נשמרים כל עוד החוק דורש.</p>
<h2>הזכויות שלכם</h2><p>אפשר לבקש לעיין במידע, לתקן אותו או למחוק אותו <a href="/support">בטופס הפנייה</a>. דיוור נשלח רק למי שביקש, ומפסיקים אותו בעמוד ״הבדיקות שלי״.</p>`);
legal("/accessibility", "הצהרת נגישות", (s) => html`<p>אנחנו רוצים שכל אחד יוכל להשתמש באתר, ובנינו אותו לפי WCAG 2.1 ברמה AA.</p>
<h2>מה עשינו</h2><ul><li>אפשר להפעיל את כל האתר במקלדת, ורואים תמיד איפה נמצאים.</li><li>יש קישור דילוג לתוכן, כותרות מסודרות ותוויות לכל שדה.</li><li>הטקסט עומד ביחס ניגודיות של 4.5:1 לפחות.</li><li>האתר עובד במסכים צרים ומכבד בקשה להפחתת תנועה.</li></ul>
<h2>מה עוד לא נבדק</h2><p>האתר נבדק בכלי אוטומטי. הוא עוד לא נבדק עם משתמשי קורא מסך או על ידי מורשה נגישות.</p>
<h2>נתקלתם בבעיה?</h2><p>ספרו לנו <a href="/support">בטופס הפנייה</a>${s.contactEmail ? html` או ב־<bdi>${s.contactEmail}</bdi>` : null}${s.contactPhone ? html`, או בטלפון <bdi>${s.contactPhone}</bdi>` : null}.</p>`);

const PATHS = ["/", "/sample", "/pricing", "/prices", "/check", ...listKinds.map((k) => `/check/${k}`), "/support", "/terms", "/privacy", "/accessibility"];
pub.get("/sitemap.xml", (_q, res) => void res.type("xml").send(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${PATHS.map((p) => `<url><loc>${config.appUrl}${p}</loc></url>`).join("")}</urlset>`));
pub.get("/robots.txt", (_q, res) => void res.type("text").send(`User-agent: *\nDisallow: /app\nDisallow: /admin\nDisallow: /c/\nDisallow: /orders/\nSitemap: ${config.appUrl}/sitemap.xml\n`));
