import { describe, expect, it } from 'vitest';
import { answerLocally, coachSnapshot, findExercise, type CoachContext } from '../src/engine/localCoach';
import { exportCsv, importCsv, matchName, parseCsv } from '../src/engine/importer';
import { generatePlan } from '../src/engine/plan';
import { LB } from '../src/engine/util';
import { done, gym, profile, session, set } from './helpers';

const p = profile({ name: 'Sam Private' }); const plan = generatePlan(p, gym());
const ws = [done('2026-02-20', { bench_press: [set(80, 8)] }), done('2026-02-27', { bench_press: [set(82.5, 8)] })];
const ctx: CoachContext = { profile: p, plan, workouts: ws, checkins: [], today: '2026-03-02', session: session(plan.days[0]!, ws) };
const ask = (q: string, c = ctx) => answerLocally(q, c);

describe('on-device coach', () => {
  it('puts pain ahead of every other intent', () => { for (const q of ['my shoulder hurts, I only have 20 min', 'chest pain when I bench', 'knee injury, swap squat?']) { const r = ask(q); expect(r.text).toMatch(/doctor/); expect(r.action).toBeUndefined(); } });
  it('maps everyday sentences to actions', () => {
    expect(ask('I only have 25 minutes').action).toEqual({ type: 'fit_time', minutes: 25 });
    expect(ask('My gym is crowded').action).toEqual({ type: 'crowded' });
    expect(ask('I feel more tired than usual').action).toEqual({ type: 'easier' });
    expect(ask('the bench press is taken').action).toEqual({ type: 'swap', exerciseId: 'bench_press' });
    expect(ask('I cannot use this machine').action).toBeUndefined();
  });
  it('answers with logged numbers', () => { const r = ask('How is my bench press going?'); expect(r.text).toContain('82.5×8'); expect(r.evidence!.length).toBe(2); });
  it('says when it has no data', () => { expect(ask('how is my leg press?').text).toMatch(/haven't logged/); expect(ask('any PRs?', { ...ctx, workouts: [] }).text).toMatch(/No records yet/); });
  it('finds lifts by nickname', () => { expect(findExercise('how are my squats')?.id).toBe('back_squat'); expect(findExercise('hello there')).toBeNull(); });
  it('snapshot leaves out identity and stays small', () => { const s = JSON.stringify(coachSnapshot(ctx)); expect(s).not.toContain('Sam'); expect(s.length).toBeLessThan(40000); });
});

describe('import and export', () => {
  const strong = 'Date,Workout Name,Duration,Exercise Name,Set Order,Weight,Reps,Distance,Seconds,Notes,Workout Notes,RPE\n2024-01-31 18:05:12,"Push, heavy",1h,Bench Press (Barbell),W,95,10,0,0,,,\n2024-01-31 18:05:12,"Push, heavy",1h,Bench Press (Barbell),1,185,8,0,0,"said ""ok""",,8\n2024-01-31 18:05:12,"Push, heavy",1h,Mystery Lift,1,50,8,0,0,,,\n';
  it('reads Strong with units, warm-ups and quotes', () => {
    const r = importCsv(strong, 'lb'); const s = r.workouts[0]!.exercises[0]!.sets;
    expect(r.source).toBe('Strong'); expect(r.workouts[0]!.name).toBe('Push, heavy'); expect(s[0]!.kind).toBe('warmup'); expect(s[1]!.kg! / LB).toBeCloseTo(185); expect(s[1]!.rir).toBe(2); expect(r.unmatched).toEqual([{ name: 'Mystery Lift', sets: 1 }]);
  });
  it('reads Hevy', () => {
    const r = importCsv('"title","start_time","end_time","description","exercise_title","superset_id","exercise_notes","set_index","set_type","weight_kg","reps","distance_km","duration_seconds","rpe"\n"Legs","3 Feb 2025, 07:15","3 Feb 2025, 08:15","","Squat (Barbell)","","",0,"normal",100,5,"","",""\r\n', 'kg');
    expect(r.workouts[0]).toMatchObject({ date: '2025-02-03', source: 'import' }); expect(r.workouts[0]!.exercises[0]!.sets[0]).toMatchObject({ kg: 100, reps: 5 });
  });
  it('is idempotent and rejects other files', () => { expect(importCsv(strong, 'lb').workouts[0]!.id).toBe(importCsv(strong, 'lb').workouts[0]!.id); expect(() => importCsv('a,b\n1,2', 'kg')).toThrow(/Strong or Hevy/); expect(() => importCsv('', 'kg')).toThrow(); });
  it('round-trips an export', () => { const rows = parseCsv(exportCsv(ws, 'kg')); expect(rows.length).toBe(3); expect(rows[1]).toEqual(['2026-02-20', 'W', 'Barbell Bench Press', '1', 'work', '80', '8', '2']); });

  it('matches a name with an equipment suffix only when the equipment agrees', () => {
    expect(matchName('Triceps Pushdown (Cable)')).toBe('triceps_pushdown');
    expect(matchName('Triceps Pushdown (Kettlebell)')).toBeNull();
  });
});
