import { getExercise } from '../content/exercises';
import type { Prescription, Workout, WorkoutExercise } from './types';

const SETUP = 60;
const setSeconds = (rx: Prescription) => {
  const e = getExercise(rx.exerciseId);
  const work = e.loadType === 'timed' ? rx.repMax : ((rx.repMin + rx.repMax) / 2) * 4;
  return e.unilateral ? work * 2 : work;
};
export const rxSeconds = (rx: Prescription, sets = rx.sets) => (sets <= 0 ? 0 : SETUP + sets * setSeconds(rx) + (sets - 0.5) * rx.restSec);
/** Includes a 5-minute general warm-up. */
export const planMinutes = (items: Prescription[]) => Math.round((300 + items.reduce((a, r) => a + rxSeconds(r), 0)) / 60);

export const remainingSeconds = (x: WorkoutExercise) => {
  const work = x.sets.filter((s) => !s.doneAt && s.kind === 'work').length;
  const warm = x.sets.filter((s) => !s.doneAt && s.kind === 'warmup').length;
  return rxSeconds(x.rx, work) + warm * 60;
};
export const remainingMinutes = (w: Workout) =>
  Math.round(((w.status === 'planned' ? 300 : 0) + w.exercises.reduce((a, x) => a + remainingSeconds(x), 0)) / 60);
