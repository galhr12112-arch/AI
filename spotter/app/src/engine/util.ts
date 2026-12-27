import type { Equipment, Exercise, Units } from './types';

export const LB = 0.45359237;
export const toUnits = (kg: number, u: Units) => (u === 'lb' ? kg / LB : kg);
export const fromUnits = (v: number, u: Units) => (u === 'lb' ? v * LB : v);
export const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
export const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
export const mean = (a: number[]) => (a.length ? sum(a) / a.length : 0);

let counter = 0;
/** Sortable, collision-resistant id. Not used for anything security sensitive. */
export const uid = () =>
  `${Date.now().toString(36)}${(counter = (counter + 1) % 1296).toString(36).padStart(2, '0')}${Math.random().toString(36).slice(2, 10)}`;

// ── Calendar dates are plain local YYYY-MM-DD strings, so nobody loses a day crossing a time zone.
const pad = (n: number) => String(n).padStart(2, '0');
export const dateKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const parseKey = (k: string) => {
  const [y, m, d] = k.split('-').map(Number);
  return new Date(y!, m! - 1, d!, 12);
};
export const addDays = (k: string, n: number) => {
  const d = parseKey(k);
  d.setDate(d.getDate() + n);
  return dateKey(d);
};
export const daysBetween = (a: string, b: string) => Math.round((parseKey(b).getTime() - parseKey(a).getTime()) / 86400000);
/** 0 = Monday … 6 = Sunday */
export const weekday = (k: string) => (parseKey(k).getDay() + 6) % 7;
export const weekStart = (k: string) => addDays(k, -weekday(k));

/** The smallest jump a real gym allows for this exercise, in kg. */
export function increment(e: Exercise, u: Units): number {
  const has = (x: Equipment) => e.equipment.includes(x);
  if (u === 'lb') return (has('dumbbell') || has('barbell') || has('smith') || has('ez_bar') ? 5 : 5) * LB;
  if (has('dumbbell')) return 2;
  if (has('kettlebell')) return 4;
  return 2.5;
}
export const roundLoad = (kg: number, e: Exercise, u: Units) => {
  const step = increment(e, u);
  return Math.max(step, Math.round(kg / step) * step);
};
export const floorLoad = (kg: number, e: Exercise, u: Units) => {
  const step = increment(e, u);
  return Math.max(step, Math.floor(kg / step + 1e-6) * step);
};

export function formatLoad(kg: number | null, u: Units, withUnit = true): string {
  if (kg === null) return '–';
  const v = Math.round(toUnits(kg, u) * 10) / 10;
  return withUnit ? `${v} ${u}` : `${v}`;
}

/** Epley estimate. Unreliable at high reps, so callers get null above 15 effective reps. */
export function e1rm(kg: number, reps: number, rir = 0): number | null {
  const eff = reps + Math.min(rir, 4);
  if (reps < 1 || kg <= 0 || eff > 15) return null;
  return eff === 1 ? kg : kg * (1 + eff / 30);
}
export const loadFor = (oneRm: number, reps: number, rir: number) => oneRm / (1 + (reps + rir) / 30);

/** Plates per side for a barbell, largest first. */
export function platesPerSide(kg: number, u: Units): { bar: number; plates: number[]; leftover: number } {
  const bar = u === 'lb' ? 45 : 20;
  const sizes = u === 'lb' ? [45, 35, 25, 10, 5, 2.5] : [25, 20, 15, 10, 5, 2.5, 1.25];
  let side = (toUnits(kg, u) - bar) / 2;
  const plates: number[] = [];
  for (const s of sizes) while (side >= s - 1e-6) { plates.push(s); side -= s; }
  return { bar, plates, leftover: Math.max(0, Math.round(side * 2 * 100) / 100) };
}
