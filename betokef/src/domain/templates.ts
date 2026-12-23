import type { Spec } from './rules.ts';
/** Starting points only. The customer is asked to align them with their own contract or insurance adviser. */
const base = { requireTax: true, requireHolder: true, throughEngagement: true, minNoticeDays: 30, otherDocs: [] };
export const TEMPLATES: Record<string, { name: string; hint: string; spec: Spec }> = {
  contractor: { name: 'קבלן מבצע', hint: 'בנייה, שיפוץ, תשתיות', spec: { ...base, policies: [
    { type: 'third_party', minLimit: 4_000_000, codes: ['302', '307', '309', '315', '318', '328'] },
    { type: 'employers', minLimit: 20_000_000, codes: ['309', '319', '328'] },
    { type: 'contract_works', minLimit: 0, codes: ['309', '313', '318', '328'] } ], otherDocs: [{ label: 'רישיון קבלן' }] } },
  services: { name: 'ספק שירותים באתר', hint: 'ניקיון, אבטחה, תחזוקה', spec: { ...base, policies: [
    { type: 'third_party', minLimit: 2_000_000, codes: ['302', '309', '315', '318', '322', '328'] },
    { type: 'employers', minLimit: 20_000_000, codes: ['309', '319', '328'] } ] } },
  professional: { name: 'יועץ או מתכנן', hint: 'אדריכלים, מהנדסים, יועצים', spec: { ...base, policies: [
    { type: 'professional', minLimit: 1_000_000, codes: ['301', '309', '328'] },
    { type: 'third_party', minLimit: 1_000_000, codes: ['302', '309', '328'] } ] } },
  goods: { name: 'ספק מוצרים', hint: 'אספקה, התקנה, יבוא', spec: { ...base, policies: [
    { type: 'product', minLimit: 2_000_000, codes: ['302', '309', '328'] },
    { type: 'third_party', minLimit: 1_000_000, codes: ['302', '309', '328'] } ] } },
  tax_only: { name: 'ספק משרדי', hint: 'אישור מס בלבד, בלי ביטוח', spec: { ...base, policies: [] } },
};
