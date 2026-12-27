import { describe, expect, it } from 'vitest';
import { EXERCISE_BY_ID } from '../src/content/exercises';
import { angle, newCounter, RULES, step, type Landmark } from '../src/pose/reps';

/** Synthetic side-on squat: knee angle swings between straight and bent. */
const frame = (deg: number, visibility = 1): Landmark[] => {
  const lm: Landmark[] = Array.from({ length: 33 }, () => ({ x: 0, y: 0, visibility: 0 }));
  const r = (deg * Math.PI) / 180;
  lm[25] = { x: 0.5, y: 0.6, visibility }; lm[27] = { x: 0.5, y: 0.8, visibility }; lm[23] = { x: 0.5 + 0.2 * Math.sin(r), y: 0.6 + 0.2 * Math.cos(r), visibility };
  return lm;
};
const run = (degs: (number | null)[], fps = 30) => { let s: ReturnType<typeof newCounter> = newCounter(); degs.forEach((d, i) => { s = step(s, RULES.back_squat!, d === null ? null : frame(d), (i * 1000) / fps); }); return s; };
const reps = (n: number, lo: number, hi = 172, frames = 60, noise = 0) => Array.from({ length: n * frames + 20 }, (_, i) => (i < 10 ? hi : (hi + lo) / 2 + ((hi - lo) / 2) * Math.cos(((i - 10) / frames) * 2 * Math.PI) + noise * Math.sin(i * 2.7)));

describe('experimental rep counter (synthetic motion only)', () => {
  it('measures joint angles', () => expect(angle(...(([23, 25, 27].map((i) => frame(90)[i]!)) as [Landmark, Landmark, Landmark]))).toBeCloseTo(90, 4));
  it('counts full reps, with noise', () => { expect(run(reps(8, 80)).count).toBe(8); expect(run(reps(6, 85, 170, 50, 5)).count).toBe(6); });
  it('ignores shallow dips and standing still', () => { expect(run(reps(5, 130)).count).toBe(0); expect(run(Array(200).fill(170)).count).toBe(0); });
  it('does not count a rep it could not see', () => { const s = reps(1, 80); expect(run([...s.slice(0, 42), ...Array(20).fill(null), ...Array(20).fill(171)]).count).toBe(0); });
  it('does not count impossible speeds twice', () => expect(run(reps(6, 60, 175, 8)).count).toBeLessThan(4));
  it('only supports real exercises', () => { for (const id of Object.keys(RULES)) expect(EXERCISE_BY_ID[id], id).toBeTruthy(); });
});
