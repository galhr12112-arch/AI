import { config } from '../config.ts';
export interface Plan { id: string; name: string; monthly: number; suppliers: number; users: number; blurb: string }
/** Net prices in agorot. Annual = ten months' price. Rationale: docs/BUSINESS_PLAN.md */
export const PLANS: Plan[] = [
  { id: 'starter', name: 'צוות', monthly: 390_00, suppliers: 40, users: 2, blurb: 'לחברה שמנהלת עשרות ספקים' },
  { id: 'business', name: 'עסק', monthly: 890_00, suppliers: 150, users: 6, blurb: 'לקבלנים, חברות ניהול ורשתות' },
  { id: 'pro', name: 'ארגון', monthly: 1_890_00, suppliers: 500, users: 20, blurb: 'לארגון עם כמה אתרים או חברות' },
];
export const planOf = (id: string) => PLANS.find((p) => p.id === id) ?? PLANS[1]!;
export function price(id: string, cycle: string) {
  const net = planOf(id).monthly * (cycle === 'annual' ? 10 : 1), vat = Math.round(net * config.business.vatRate);
  return { net, vat, total: net + vat };
}
export const TRIAL_DAYS = 14;
