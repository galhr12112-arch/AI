export interface Product { sku: string; name: string; credits: number; agorot: number; note: string }
export const PRODUCTS: Product[] = [
  { sku: "one", name: "פרויקט אחד", credits: 1, agorot: 11900, note: "לניסיון על לקוח אמיתי" },
  { sku: "five", name: "5 פרויקטים", credits: 5, agorot: 44900, note: "כ־₪90 לפרויקט" },
  { sku: "fifteen", name: "15 פרויקטים", credits: 15, agorot: 99000, note: "₪66 לפרויקט" },
];
export const productBySku = (sku: unknown) => PRODUCTS.find((p) => p.sku === sku);
export const RESCANS = 5;
export const PROJECT_DAYS = 90;
export const MAX_PAGES = 10;
export const ils = (agorot: number) =>
  "₪" + (agorot / 100).toLocaleString("en-US", { minimumFractionDigits: agorot % 100 ? 2 : 0, maximumFractionDigits: 2 });
