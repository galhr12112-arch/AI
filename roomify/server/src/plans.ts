import type { Tier } from "../../shared/catalog.ts";

export interface Plan { id: Tier; name: string; price: string | null; dailyDesigns: number; projects: number; dailyMessages: number; highQuality: boolean; watermark: boolean; priority: number; perks: string[] }

export const PLANS: Record<Tier, Plan> = {
  free: { id: "free", name: "Free", price: null, dailyDesigns: 5, projects: 10, dailyMessages: 30, highQuality: false, watermark: true, priority: 0,
    perks: ["5 redesigns a day", "5 styles", "10 saved rooms", "3D rooms and photo depth view"] },
  pro: { id: "pro", name: "Pro", price: "$9.99", dailyDesigns: 40, projects: 200, dailyMessages: 200, highQuality: true, watermark: false, priority: 1,
    perks: ["40 redesigns a day", "All 10 styles", "200 saved rooms", "Higher resolution", "No Roomify mark on exports"] },
  premium: { id: "premium", name: "Premium", price: "$19.99", dailyDesigns: 120, projects: 2000, dailyMessages: 1000, highQuality: true, watermark: false, priority: 2,
    perks: ["120 redesigns a day", "Everything in Pro", "2,000 saved rooms", "First in the queue"] },
};
const RANK: Record<Tier, number> = { free: 0, pro: 1, premium: 2 };
export const allows = (plan: Tier, needed: Tier) => RANK[plan] >= RANK[needed];
export const effectivePlan = (u: { plan?: string; plan_until?: Date | string | null }): Tier =>
  u.plan && u.plan in PLANS && (!u.plan_until || new Date(u.plan_until) > new Date()) ? (u.plan as Tier) : "free";
