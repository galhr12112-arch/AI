import { getExercise } from '../content/exercises';
import type { SetLog, Workout } from './types';
import { e1rm } from './util';

export interface ExerciseSession { workoutId: string; date: string; sets: SetLog[]; best1rm: number | null; topKg: number | null }

export const isLogged = (s: SetLog) => s.doneAt !== null && s.reps !== null && s.reps > 0;
export const workSets = (sets: SetLog[]) => sets.filter((s) => s.kind === 'work' && isLogged(s));

export const completed = (ws: Workout[]) =>
  ws.filter((w) => w.status === 'done').sort((a, b) => (a.date === b.date ? (a.completedAt ?? '').localeCompare(b.completedAt ?? '') : a.date.localeCompare(b.date)));

/** Sessions containing this exercise, newest first. */
export function exerciseHistory(workouts: Workout[], exerciseId: string): ExerciseSession[] {
  const out: ExerciseSession[] = [];
  for (const w of completed(workouts)) {
    const sets = w.exercises.filter((x) => x.exerciseId === exerciseId).flatMap((x) => workSets(x.sets));
    if (!sets.length) continue;
    const external = getExercise(exerciseId).loadType === 'external';
    const rms = external ? sets.map((s) => (s.kg ? e1rm(s.kg, s.reps!, s.rir ?? 0) : null)).filter((x): x is number => x !== null) : [];
    const kgs = sets.map((s) => s.kg).filter((x): x is number => x !== null && x > 0);
    out.push({ workoutId: w.id, date: w.date, sets, best1rm: rms.length ? Math.max(...rms) : null, topKg: kgs.length ? Math.max(...kgs) : null });
  }
  return out.reverse();
}
