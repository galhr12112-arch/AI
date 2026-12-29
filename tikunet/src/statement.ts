import type { ScanResult } from "./scan/types.ts";
export interface StatementForm { org: string; contact: string; phone: string; email: string; place: string }
/** States only what is known: open faults are listed, and full conformance is never claimed. */
export function statementText(f: StatementForm, url: string, r: ScanResult, isoDate: string): string {
  const [y, m, d] = isoDate.split("-"), date = `${Number(d)}.${Number(m)}.${y}`;
  const open = r.issues.filter((i) => i.rule !== "tk-statement");
  return [
    `הצהרת נגישות: ${f.org}`,
    `${f.org} רואה חשיבות במתן שירות שוויוני לאנשים עם מוגבלות, ופועל כדי שהאתר ${url} יהיה נגיש.`,
    `התקן שלפיו נבדק האתר\nהאתר נבדק מול ת״י 5568, המבוסס על הנחיות WCAG 2.0 ברמה AA. הבדיקה האוטומטית האחרונה נערכה ב־${date}. [השלימו: אם נערכה גם בדיקה ידנית, מי ערך אותה ומתי]`,
    `התאמות שבוצעו באתר\n[פרטו רק התאמות שבוצעו בפועל, למשל: תיאורים לתמונות, הפעלה במקלדת, ניגודיות]`,
    open.length ? `חלקים שעדיין אינם נגישים\nאנחנו יודעים על הליקויים האלה ופועלים לתקן אותם:\n${open.map((i) => `- ${i.title}`).join("\n")}\nמי שנתקל בהם יכול לקבל את המידע או את השירות דרך פרטי הקשר שלמטה.` : `חלקים שעדיין אינם נגישים\nבבדיקה האוטומטית האחרונה לא נמצאו ליקויים. בדיקה כזו אינה מוצאת הכול, ואם נתקלתם בבעיה נשמח לדעת.`,
    ...(f.place ? [`הסדרי נגישות במקום\n${f.place}`] : []),
    `פנייה בנושא נגישות\n${[f.contact && `איש קשר: ${f.contact}`, f.phone && `טלפון: ${f.phone}`, f.email && `אימייל: ${f.email}`].filter(Boolean).join("\n") || "[חובה להשלים פרטי קשר]"}\nכדי שנוכל לעזור, כתבו באיזה עמוד הייתם, מה ניסיתם לעשות ובאיזה דפדפן או טכנולוגיה מסייעת השתמשתם.`,
    `ההצהרה עודכנה ב־${date}.`,
  ].join("\n\n");
}
