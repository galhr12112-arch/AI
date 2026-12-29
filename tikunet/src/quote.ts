import { hoursFor } from "./scan/rules.ts";
import type { ScanResult } from "./scan/types.ts";
export interface Line { title: string; hours: number; price: number }
export const DEFAULT_RATE = 200;
const price = (h: number, rate: number) => Math.round((h * rate) / 10) * 10;
export function linesFrom(r: ScanResult, rate: number): Line[] {
  const l = (title: string, hours: number) => ({ title, hours, price: price(hours, rate) });
  const pages = r.pages.filter((p) => !p.error).length;
  return [
    ...r.issues.map((i) => l(`תיקון: ${i.title}${i.places > 1 ? ` (${i.places} מקומות)` : ""}`, hoursFor(i.rule, i.places))),
    l("בדיקה ידנית במקלדת ובקורא מסך", Math.min(4, 1 + pages * 0.25)),
    l("סריקה חוזרת ודוח לפני ואחרי", 0.5),
  ];
}
export function totals(lines: Line[], vatPercent: number) {
  const sub = lines.reduce((s, l) => s + l.price, 0);
  const vat = Math.round(sub * vatPercent) / 100;
  return { sub, vat, total: sub + vat };
}
/** Reads the edited rows of the quote form. */
export function parseLines(b: Record<string, unknown>, rate: number): Line[] {
  const arr = (v: unknown) => (Array.isArray(v) ? v : v === undefined ? [] : [v]).map(String);
  const t = arr(b.title), h = arr(b.hours), p = arr(b.price);
  return t.slice(0, 60).map((title, i) => {
    const hours = Math.min(500, Math.max(0, Number(h[i]) || 0));
    return { title: title.trim().slice(0, 200), hours, price: p[i]?.trim() ? Math.min(1_000_000, Math.max(0, Math.round(Number(p[i]) || 0))) : price(hours, rate) };
  }).filter((l) => l.title);
}
export const money = (n: number) => "₪" + n.toLocaleString("en-US", { maximumFractionDigits: 2 });
