import { describe, expect, it } from 'vitest';
import { EXERCISES, getExercise } from '../src/content/exercises';
import { EQUIPMENT_PRESETS } from '../src/content/labels';
import { easier, fitTime, forCrowdedGym, withoutEquipment } from '../src/engine/adapt';
import { insights, personalRecords, strengthTrend, weekStreak, workoutVolume } from '../src/engine/analytics';
import { planMinutes, remainingMinutes } from '../src/engine/duration';
import { exerciseHistory } from '../src/engine/history';
import { generatePlan, isCompound, usable } from '../src/engine/plan';
import { nextTarget } from '../src/engine/progression';
import { assessRecovery } from '../src/engine/recovery';
import { applyReorg, materializeWeek, reorganizeWeek } from '../src/engine/schedule';
import { contention, substitutes, type SwapContext } from '../src/engine/substitute';
import type { CheckIn, Goal, Level } from '../src/engine/types';
import { addDays, e1rm, platesPerSide, weekday, weekStart, LB } from '../src/engine/util';
import { done, gym, profile, rx, session, set } from './helpers';

const GOALS: Goal[] = ['strength', 'muscle', 'fat_loss', 'general'];
const LEVELS: Level[] = ['beginner', 'intermediate', 'advanced'];
const swapCtx = (o: Partial<SwapContext> = {}): SwapContext => ({ profile: profile(), equipment: gym().equipment, workouts: [], inSession: [], blocked: [], ...o });

describe('library', () => {
  it('has unique ids and complete content', () => {
    expect(new Set(EXERCISES.map((e) => e.id)).size).toBe(EXERCISES.length);
    expect(new Set(EXERCISES.map((e) => e.name)).size).toBe(EXERCISES.length);
    for (const e of EXERCISES) {
      expect(e.instructions.length, e.id).toBeGreaterThanOrEqual(2);
      expect(e.mistakes.length, e.id).toBeGreaterThanOrEqual(1);
      expect(e.variations.length, e.id).toBeGreaterThanOrEqual(1);
      expect(e.primary.length, e.id).toBeGreaterThanOrEqual(1);
      expect([...e.primary, ...e.secondary].every(Boolean), e.id).toBe(true);
      expect(e.primary.some((m) => e.secondary.includes(m)), e.id).toBe(false);
    }
  });
  it('every exercise has at least one alternative in a full gym', () => {
    const none = EXERCISES.filter((e) => !substitutes(e.id, rx(e.id), swapCtx({ profile: profile({ level: 'advanced' }) })).length).map((e) => e.id);
    expect(none).toEqual([]);
  });
});

describe('dates and loads', () => {
  it('handles week maths across DST and year ends', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-28', 2)).toBe('2026-03-30');
    expect(weekday('2026-03-02')).toBe(0);
    expect(weekStart('2026-03-08')).toBe('2026-03-02');
  });
  it('refuses 1RM estimates at high reps', () => { expect(e1rm(50, 20)).toBeNull(); expect(e1rm(100, 1)).toBe(100); expect(e1rm(100, 10)).toBeCloseTo(133.3, 0); });
  it('does plate maths', () => {
    expect(platesPerSide(100, 'kg').plates).toEqual([25, 15]);
    expect(platesPerSide(225 * LB, 'lb').plates).toEqual([45, 45]);
    expect(platesPerSide(20, 'kg').plates).toEqual([]);
  });
});

describe('plan generator', () => {
  it('produces a valid plan for every goal × level × equipment × day count', () => {
    for (const goal of GOALS) for (const level of LEVELS) for (const p of EQUIPMENT_PRESETS) for (let n = 1; n <= 6; n++) for (const mins of [30, 60, 90]) {
      const g = gym(p.id);
      const plan = generatePlan(profile({ goal, level, trainingDays: Array.from({ length: n }, (_, i) => i), sessionMinutes: mins, focus: ['chest', 'glutes'] }), g);
      const tag = `${goal}/${level}/${p.id}/${n}/${mins}`;
      expect(plan.days.length, tag).toBe(n);
      expect(new Set(plan.days.map((d) => d.name)).size, tag).toBe(n);
      for (const d of plan.days) {
        expect(d.items.length, tag).toBeGreaterThanOrEqual(2);
        expect(new Set(d.items.map((i) => i.exerciseId)).size, tag).toBe(d.items.length);
        expect(d.items.every((i) => usable(getExercise(i.exerciseId), g.equipment)), tag).toBe(true);
        if (level === 'beginner') expect(d.items.every((i) => getExercise(i.exerciseId).difficulty <= 2), tag).toBe(true);
        if (d.items.length > 2) expect(planMinutes(d.items), tag).toBeLessThanOrEqual(mins + 3);
      }
    }
  });
  it('programs like a coach, not a random picker', () => {
    const banned = ['good_morning', 'db_pullover', 'kb_swing', 'straight_arm_pulldown'];
    for (const goal of GOALS) for (const level of LEVELS) for (const id of ['full', 'barbell']) for (let n = 1; n <= 6; n++) {
      for (const d of generatePlan(profile({ goal, level, trainingDays: Array.from({ length: n }, (_, i) => i) }), gym(id)).days) {
        expect(banned).not.toContain(d.items[0]!.exerciseId);
        expect(isCompound(getExercise(d.items[0]!.exerciseId).pattern)).toBe(true);
        const dl = d.items.find((i) => i.exerciseId === 'deadlift'); if (dl) expect(dl.repMin).toBeLessThanOrEqual(8);
        const nc = d.items.find((i) => getExercise(i.exerciseId).difficulty === 3 && getExercise(i.exerciseId).loadType === 'bodyweight'); if (nc) expect(nc.repMax).toBeLessThanOrEqual(8);
      }
    }
  });
  it('honours exercises the user avoids', () => {
    const base = generatePlan(profile(), gym());
    const ban = base.days[0]!.items[0]!.exerciseId;
    expect(generatePlan(profile({ avoid: [ban] }), gym()).days.flatMap((d) => d.items).some((i) => i.exerciseId === ban)).toBe(false);
  });
});

describe('progression', () => {
  const R = rx('bench_press');
  const t = (ws: ReturnType<typeof done>[], today = '2026-03-04') => nextTarget('bench_press', R, ws, today, 'kg');
  it('never invents a load without data', () => { const r = t([]); expect(r.kg).toBeNull(); expect(r.action).toBe('calibrate'); });
  it('adds weight after every set tops out', () => { const r = t([done('2026-03-02', { bench_press: [set(80, 10), set(80, 10), set(80, 10)] })]); expect(r).toMatchObject({ kg: 82.5, reps: 6, action: 'increase' }); });
  it('holds when top reps were a grind', () => expect(t([done('2026-03-02', { bench_press: [set(80, 10, 0), set(80, 10, 0), set(80, 10, 0)] })])).toMatchObject({ kg: 80, action: 'hold' }));
  it('adds reps mid-range', () => expect(t([done('2026-03-02', { bench_press: [set(80, 9), set(80, 8), set(80, 7)] })])).toMatchObject({ kg: 80, reps: 8, action: 'add_reps' }));
  it('does not overreact to one bad day but backs off after two', () => {
    const bad = (d: string) => done(d, { bench_press: [set(80, 5), set(80, 4), set(80, 4)] });
    expect(t([bad('2026-03-02')]).action).toBe('hold');
    const r = t([bad('2026-02-27'), bad('2026-03-02')]); expect(r.action).toBe('reduce'); expect(r.kg!).toBeLessThan(80);
  });
  it('eases back in after a break', () => { const r = t([done('2026-01-10', { bench_press: [set(100, 10), set(100, 10), set(100, 10)] })]); expect(r.action).toBe('return'); expect(r.kg).toBe(80 + 5); });
  it('estimates cautiously from a related lift and says so', () => {
    const r = nextTarget('db_bench', rx('db_bench'), [done('2026-03-02', { bench_press: [set(80, 8)] })], '2026-03-04', 'kg');
    expect(r.action).toBe('estimate'); expect(r.kg!).toBeGreaterThan(18); expect(r.kg!).toBeLessThan(34); expect(r.reason).toContain('estimate');
  });
  it('reduces assistance as you get stronger', () => expect(nextTarget('assisted_pull_up', rx('assisted_pull_up'), [done('2026-03-02', { assisted_pull_up: [set(30, 10), set(30, 10), set(30, 10)] })], '2026-03-04', 'kg').kg).toBe(27.5));
  it('ignores the unfinished and warm-up sets', () => {
    const w = done('2026-03-02', { bench_press: [{ ...set(40, 10), kind: 'warmup' }, set(80, 8), { ...set(90, 10), doneAt: null }] });
    expect(exerciseHistory([w], 'bench_press')[0]!.sets.length).toBe(1);
  });
  it('is deterministic about pounds', () => { const r = nextTarget('bench_press', R, [done('2026-03-02', { bench_press: [set(185 * LB, 10), set(185 * LB, 10), set(185 * LB, 10)] })], '2026-03-04', 'lb'); expect(r.kg! / LB).toBeCloseTo(190, 5); });
});

describe('smart gym mode', () => {
  it('never proposes blocked, missing, avoided or duplicate exercises', () => {
    for (const e of EXERCISES) for (const blocked of e.equipment.length ? [e.equipment[0]!] : []) {
      for (const o of substitutes(e.id, rx(e.id), swapCtx({ blocked: [blocked], inSession: ['db_bench'], profile: profile({ avoid: ['push_up'] }) }))) {
        expect(o.exercise.equipment.includes(blocked)).toBe(false);
        expect(['db_bench', 'push_up', e.id]).not.toContain(o.exercise.id);
        expect(o.exercise.primary.some((m) => e.primary.includes(m))).toBe(true);
      }
    }
  });
  it('keeps the purpose of the movement', () => {
    const top = (id: string, b: any) => substitutes(id, rx(id), swapCtx({ blocked: [b] }))[0]!.exercise;
    expect(top('bench_press', 'rack').pattern).toBe('h_push');
    expect(top('lat_pulldown', 'lat_pulldown').pattern).toBe('v_pull');
    expect(top('leg_press', 'leg_press').pattern).toBe('squat');
    expect(top('leg_curl', 'leg_curl').primary).toContain('hamstrings');
  });
  it('prefers familiar lifts when all else is close', () => {
    const ws = [done('2026-03-01', { smith_bench: [set(60, 8)] })];
    const o = substitutes('bench_press', rx('bench_press'), swapCtx({ blocked: ['rack'], workouts: ws }));
    expect(o.find((x) => x.exercise.id === 'smith_bench')!.reasons.join()).toContain('60 kg × 8');
  });
  it('does not swap a heavy press for push-ups when a loaded option exists', () => {
    const o = substitutes('bench_press', rx('bench_press'), swapCtx({ blocked: ['rack'] }));
    expect(o[0]!.exercise.loadType).toBe('external');
    expect(o.filter((x) => x.match === 'Closest match').length).toBeLessThanOrEqual(1);
  });
  it('protects beginners from advanced movements', () => {
    const p = profile({ level: 'beginner' });
    for (const e of EXERCISES.filter((x) => x.difficulty < 3)) expect(substitutes(e.id, rx(e.id), swapCtx({ profile: p })).every((o) => o.exercise.difficulty < 3)).toBe(true);
  });
});

describe('adaptation', () => {
  const plan = generatePlan(profile({ sessionMinutes: 75 }), gym());
  const build = { workouts: [], today: '2026-03-02', units: 'kg' as const };
  it('fits every session into the time available and keeps a main lift', () => {
    for (const day of plan.days) for (const mins of [15, 20, 25, 40, 55]) {
      const w = session(day); const a = fitTime(w, mins);
      expect(remainingMinutes(a.workout), `${day.name}@${mins}`).toBeLessThanOrEqual(mins + 1);
      expect(a.workout.exercises.some((x) => isCompound(getExercise(x.exerciseId).pattern))).toBe(true);
      expect(w.exercises.length).toBe(day.items.length); // input untouched
    }
  });
  it('describes the net change without contradicting itself', () => {
    const a = fitTime(session(plan.days[0]!), 25); const names = (p: string) => (a.changes.find((c) => c.startsWith(p)) ?? '').replace(p, '').split(', ').map((x) => x.trim()).filter(Boolean);
    expect(names('Left out:').some((n) => names('Fewer sets:').includes(n))).toBe(false);
  });
  it('never deletes logged sets', () => {
    const w = session(plan.days[0]!); const x = w.exercises[2]!; x.sets[0]!.doneAt = 'x'; x.sets[0]!.reps = 8;
    for (const a of [fitTime(w, 10), easier(w, build), forCrowdedGym(w, swapCtx(), build), withoutEquipment(w, ['cable', 'rack', 'bench', 'dumbbell'], swapCtx(), build)]) {
      expect(a.workout.exercises.flatMap((y) => y.sets).some((s) => s.id === x.sets[0]!.id)).toBe(true);
    }
  });
  it('crowded mode reduces contested stations', () => {
    const w = session(plan.days[0]!); const c = (v: typeof w) => v.exercises.reduce((n, x) => n + contention(getExercise(x.exerciseId)), 0);
    const a = forCrowdedGym(w, swapCtx(), build);
    expect(c(a.workout)).toBeLessThan(c(w)); expect(new Set(a.workout.exercises.map((x) => x.exerciseId)).size).toBe(a.workout.exercises.length);
  });
  it('removes blocked equipment', () => {
    const a = withoutEquipment(session(plan.days[0]!), ['cable'], swapCtx(), build);
    expect(a.workout.exercises.some((x) => getExercise(x.exerciseId).equipment.includes('cable'))).toBe(false);
  });
  it('easier lowers load and volume', () => {
    const hist = [done('2026-02-28', { [plan.days[0]!.items[0]!.exerciseId]: [set(100, 8)] })];
    const w = session(plan.days[0]!, hist); const a = easier(w, build);
    const tgt = (v: typeof w) => v.exercises[0]!.sets.at(-1)!.targetKg!;
    expect(tgt(a.workout)).toBeLessThan(tgt(w));
  });
});

describe('recovery', () => {
  const ci = (o: Partial<CheckIn>): CheckIn => ({ id: '2026-03-04', date: '2026-03-04', sleepHours: 8, energy: 4, sore: {}, pain: false, ...o });
  it('admits when it does not know', () => expect(assessRecovery([], [], '2026-03-04').band).toBe('unknown'));
  it('scales with reports', () => {
    expect(assessRecovery([], [ci({})], '2026-03-04').band).toBe('ready');
    expect(assessRecovery([], [ci({ energy: 2, sleepHours: 5.5 })], '2026-03-04').band).toBe('easier');
    expect(assessRecovery([], [ci({ energy: 1, sleepHours: 4 })], '2026-03-04').band).toBe('rest');
  });
  it('pain always overrides, whatever else is reported', () => { const r = assessRecovery([], [ci({ energy: 5, pain: true })], '2026-03-04'); expect(r.band).toBe('rest'); expect(r.advice).toMatch(/doctor/); });
  it('muscles recover over time', () => {
    const w = done('2026-03-02', { bench_press: Array.from({ length: 10 }, () => set(80, 8)) });
    const m = (d: string) => assessRecovery([w], [], d).muscles.chest;
    expect(m('2026-03-02')).toBeLessThan(0.5); expect(m('2026-03-04')).toBeGreaterThan(m('2026-03-03')); expect(m('2026-03-09')).toBe(1);
  });
});

describe('never miss a workout', () => {
  const p = profile({ trainingDays: [0, 2, 4] }); const plan = generatePlan(p, gym()); const mon = '2026-03-02';
  it('materialises once', () => { const w = materializeWeek(plan, p, [], mon, mon); expect(w.length).toBe(3); expect(materializeWeek(plan, p, w, mon, mon).length).toBe(0); });
  it('saves a missed Monday without cramming', () => {
    const ws = materializeWeek(plan, p, [], mon, mon); const r = reorganizeWeek(ws, plan, p.trainingDays, '2026-03-03')!;
    const after = ws.map((w) => applyReorg(ws, r).find((x) => x.id === w.id) ?? w);
    const dates = after.filter((w) => w.status === 'planned').map((w) => w.date);
    expect(new Set(dates).size).toBe(3); expect(dates.every((d) => d >= '2026-03-03' && d <= '2026-03-08')).toBe(true); expect(r.dropped.length).toBe(0);
    expect(materializeWeek(plan, p, after, mon, mon).length).toBe(0);
  });
  it('lets go of sessions when there is no room', () => {
    const ws = materializeWeek(plan, p, [], mon, mon); const r = reorganizeWeek(ws, plan, p.trainingDays, '2026-03-08')!;
    expect(r.dropped.length).toBe(2); expect(r.message).not.toMatch(/fail|miss|should have/i);
  });
  it('returns nothing when on track and copes with 6 days fast', () => {
    const ws = materializeWeek(plan, p, [], mon, mon); expect(reorganizeWeek(ws, plan, p.trainingDays, mon)).toBeNull();
    const p6 = profile({ trainingDays: [0, 1, 2, 3, 4, 5] }); const plan6 = generatePlan(p6, gym()); const t = Date.now();
    for (let i = 1; i < 7; i++) reorganizeWeek(materializeWeek(plan6, p6, [], mon, mon), plan6, p6.trainingDays, addDays(mon, i));
    expect(Date.now() - t).toBeLessThan(600);
  });
});

describe('analytics', () => {
  const ws = [0, 7, 14, 21, 28].map((d, i) => done(addDays('2026-02-02', d), { bench_press: [set(80 + i * 2.5, 8), set(80 + i * 2.5, 8)] }));
  it('counts both dumbbells', () => expect(workoutVolume(done('2026-03-01', { db_bench: [set(30, 10)] }))).toBe(600));
  it('awards PRs only against a real baseline', () => { const p = personalRecords(ws); expect(p.length).toBe(4); expect(p[0]).toMatchObject({ value: 90, previous: 87.5 }); expect(personalRecords(ws.slice(0, 1))).toEqual([]); });
  it('says "early" with thin data', () => { expect(strengthTrend(exerciseHistory(ws.slice(0, 2), 'bench_press'))!.status).toBe('early'); expect(strengthTrend(exerciseHistory(ws, 'bench_press'))!.status).toBe('up'); });
  it('every insight carries evidence', () => { const i = insights(ws, profile({ trainingDays: [0] }), '2026-03-04'); expect(i.length).toBeGreaterThan(0); expect(i.every((x) => x.evidence.length && x.next)).toBe(true); });
  it('streak survives an unfinished current week', () => expect(weekStreak(ws.slice(0, 4), '2026-03-02', 1)).toBe(4));
});
