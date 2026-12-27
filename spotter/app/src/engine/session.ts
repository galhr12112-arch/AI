import { getExercise } from '../content/exercises';
import { isCompound } from './plan';
import { nextTarget } from './progression';
import type { PlanDay, Prescription, SetLog, Units, Workout, WorkoutExercise } from './types';
import { floorLoad, uid } from './util';

const blank = (kind: SetLog['kind'], targetKg: number | null, targetReps: number): SetLog =>
  ({ id: uid(), kind, targetKg, targetReps, kg: null, reps: null, rir: null, doneAt: null });

export interface BuildCtx { workouts: Workout[]; today: string; units: Units }

export function buildExercise(rx: Prescription, ctx: BuildCtx, opts: { warmup?: boolean; swappedFrom?: string | null } = {}): WorkoutExercise {
  const e = getExercise(rx.exerciseId);
  const t = nextTarget(rx.exerciseId, rx, ctx.workouts, ctx.today, ctx.units);
  const sets: SetLog[] = [];
  if (opts.warmup && t.kg && t.kg >= 40 && e.loadType === 'external' && isCompound(e.pattern) && !e.perHand) {
    for (const [pct, reps] of t.kg >= 80 ? [[0.4, 8], [0.6, 5], [0.8, 3]] : [[0.5, 8], [0.75, 4]]) sets.push(blank('warmup', floorLoad(t.kg * pct!, e, ctx.units), reps!));
  }
  for (let i = 0; i < rx.sets; i++) sets.push(blank('work', t.kg, t.reps));
  return { id: uid(), exerciseId: rx.exerciseId, rx, sets, reason: t.reason, evidence: t.evidence, swappedFrom: opts.swappedFrom ?? null };
}

export function buildExercises(items: Prescription[], ctx: BuildCtx): WorkoutExercise[] {
  const warmed = new Set<string>();
  return items.map((rx) => {
    // Ramp-up sets only for the first heavy lift of each muscle group.
    const primary = getExercise(rx.exerciseId).primary;
    const warmup = !primary.some((m) => warmed.has(m));
    primary.forEach((m) => warmed.add(m));
    return buildExercise(rx, ctx, { warmup });
  });
}

export const plannedWorkout = (day: PlanDay, planId: string, date: string): Workout => ({
  id: uid(), date, movedFrom: null, planId, planDayId: day.id, name: day.name, status: 'planned',
  startedAt: null, completedAt: null, exercises: [], adaptations: [], source: 'spotter',
});
