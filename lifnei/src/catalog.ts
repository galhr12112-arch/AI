import type { Row } from "./db.ts";
export type Plan = "free" | "basic" | "pro" | "premium";
export interface Product { sku: Exclude<Plan, "free">; name: string; agorot: number; quotes: number; edits: number; questions: number; moment: string; gets: string[] }
export const RANK: Record<Plan, number> = { free: 0, basic: 1, pro: 2, premium: 3 };
export const FREE = { quotes: 1, edits: 5, questions: 0, shown: 2 };
export const PRODUCTS: Product[] = [
  { sku: "basic", name: "בדיקה", agorot: 4900, quotes: 1, edits: 3, questions: 5, moment: "יש לי הצעה אחת", gets: ["כל הממצאים, עם הסבר ומה לבקש", "השוואה לטווחי מחיר שפורסמו, עם מקור", "הודעה מוכנה לקבלן עם כל השאלות", "3 בדיקות חוזרות של הצעה מתוקנת"] },
  { sku: "pro", name: "השוואה", agorot: 9900, quotes: 4, edits: 12, questions: 15, moment: "אני בוחר בין הצעות", gets: ["כל מה שיש בבדיקה, לעד 4 הצעות", "השוואה סעיף מול סעיף: מה כתוב, מה לא ומה הוחרג", "אותו בסיס לכל המחירים, כולל מע\"מ", "הודעה נפרדת לכל קבלן, 12 בדיקות חוזרות"] },
  { sku: "premium", name: "עד החתימה", agorot: 17900, quotes: 4, edits: 30, questions: 30, moment: "אני עומד לחתום", gets: ["כל מה שיש בהשוואה", "נספח עבודה להדפסה: מה כלול, מועדים ואחריות", "לוח תשלומים לפי שלבים שהסתיימו", "יומן תוספות ושינויים לאורך השיפוץ, 30 בדיקות חוזרות"] },
];
export const productBySku = (s: unknown) => PRODUCTS.find((p) => p.sku === s);
export const limits = (plan: Plan) => (plan === "free" ? FREE : productBySku(plan)!);
export const planName = (p: Plan) => (p === "free" ? "חינם" : productBySku(p)!.name);
export const has = (c: Row, p: Plan) => RANK[c.plan as Plan] >= RANK[p];
/** Upgrades cost only the difference. */
export const priceFrom = (from: Plan, p: Product) => p.agorot - (from === "free" ? 0 : productBySku(from)!.agorot);
export const ils = (agorot: number) => `₪${(agorot / 100).toLocaleString("en-US", { minimumFractionDigits: agorot % 100 ? 2 : 0 })}`;
