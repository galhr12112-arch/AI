import { getExercise } from '../content/exercises';
import { MUSCLE_LABEL } from '../content/labels';
import { completed, workSets } from './history';
import type { CheckIn, Muscle, Workout } from './types';
import { addDays, clamp, daysBetween, sum } from './util';

export const MUSCLES = Object.keys(MUSCLE_LABEL) as Muscle[];
export type Band = 'ready' | 'steady' | 'easier' | 'rest' | 'unknown';
export interface Factor { label: string; detail: string; effect: 'good' | 'neutral' | 'bad' }
export interface Recovery {
  band: Band; title: string; advice: string; factors: Factor[];
  /** 0 (just trained hard) … 1 (fresh). A model from logged sets and soreness, not a measurement. */
  muscles: Record<Muscle, number>;
  pain: boolean;
  checkedInToday: boolean;
}

/** Hard sets per muscle; secondary muscles count half. */
export function muscleSets(workouts: Workout[], from: string, to: string): Record<Muscle, number> {
  const out = Object.fromEntries(MUSCLES.map((m) => [m, 0])) as Record<Muscle, number>;
  for (const w of completed(workouts)) {
    if (w.date < from || w.date > to) continue;
    for (const x of w.exercises) {
      const n = workSets(x.sets).length;
      const e = getExercise(x.exerciseId);
      e.primary.forEach((m) => (out[m] += n));
      e.secondary.forEach((m) => (out[m] += n * 0.5));
    }
  }
  return out;
}
export const setsBetween = (ws: Workout[], from: string, to: string) =>
  sum(completed(ws).filter((w) => w.date >= from && w.date <= to).map((w) => sum(w.exercises.map((x) => workSets(x.sets).length))));

export function assessRecovery(workouts: Workout[], checkins: CheckIn[], today: string): Recovery {
  const check = checkins.find((c) => c.date === today) ?? null;
  const recent = check ?? checkins.find((c) => c.date === addDays(today, -1)) ?? null;

  const muscles = Object.fromEntries(MUSCLES.map((m) => [m, 1])) as Record<Muscle, number>;
  for (let d = 0; d <= 5; d++) {
    const day = addDays(today, -d);
    const sets = muscleSets(workouts, day, day);
    // Roughly two days for the effect of a session to halve; ten hard sets counts as a full session.
    for (const m of MUSCLES) muscles[m] -= (sets[m] / 10) * 0.7 * Math.pow(0.5, d / 1.5);
  }
  for (const m of MUSCLES) muscles[m] = clamp(muscles[m] - (recent?.sore[m] ?? 0) * 0.2, 0, 1);

  const factors: Factor[] = [];
  let strain = 0;
  if (check) {
    const e = check.energy;
    factors.push({ label: 'Energy', detail: ['Very low', 'Low', 'Okay', 'Good', 'Great'][e - 1]!, effect: e <= 2 ? 'bad' : e >= 4 ? 'good' : 'neutral' });
    strain += e === 1 ? 3 : e === 2 ? 1.5 : e >= 4 ? -0.5 : 0;
    if (check.sleepHours !== null) {
      const h = check.sleepHours;
      factors.push({ label: 'Sleep', detail: `${h} h`, effect: h < 6 ? 'bad' : h >= 7 ? 'good' : 'neutral' });
      strain += h < 5 ? 2 : h < 6 ? 1 : 0;
    }
    const sore = Object.entries(check.sore).filter(([, v]) => v && v >= 2).map(([k]) => MUSCLE_LABEL[k as Muscle].toLowerCase());
    if (sore.length) { factors.push({ label: 'Soreness', detail: sore.slice(0, 3).join(', '), effect: 'bad' }); strain += Math.min(1.5, sore.length * 0.5); }
    else factors.push({ label: 'Soreness', detail: 'Nothing significant', effect: 'good' });
  }

  const done = completed(workouts);
  const week = setsBetween(workouts, addDays(today, -6), today);
  const prior = setsBetween(workouts, addDays(today, -34), addDays(today, -7)) / 4;
  const spanOk = done.length > 0 && daysBetween(done[0]!.date, today) >= 28;
  if (spanOk && prior >= 10) {
    const r = week / prior;
    factors.push({ label: 'Training load', detail: r > 1.3 ? `${Math.round((r - 1) * 100)}% above your 4-week average` : r < 0.7 ? 'Lighter than usual' : 'In your normal range', effect: r > 1.5 ? 'bad' : 'neutral' });
    if (r > 1.5) strain += 1;
  }
  let streak = 0;
  while (done.some((w) => w.date === addDays(today, -1 - streak))) streak++;
  if (streak >= 3) { factors.push({ label: 'Rest days', detail: `${streak} training days in a row`, effect: 'bad' }); strain += streak >= 5 ? 2 : 1; }
  else if (done.length) {
    const gap = daysBetween(done[done.length - 1]!.date, today);
    factors.push({ label: 'Rest days', detail: gap === 0 ? 'Trained today' : gap === 1 ? 'Trained yesterday' : `${gap} days since your last session`, effect: gap >= 2 && gap <= 7 ? 'good' : 'neutral' });
  }

  const pain = !!check?.pain;
  if (pain) {
    return { band: 'rest', title: 'Look after it first', pain, muscles, factors, checkedInToday: true,
      advice: "You reported pain. Don't train the painful area. If it's sharp, getting worse or not settling, see a doctor or physio. SPOTTER can't assess injuries." };
  }
  if (!check && streak < 3) {
    return { band: 'unknown', title: 'How are you feeling?', pain, muscles, factors, checkedInToday: false, advice: 'A 10-second check-in makes this about you, not just your training log.' };
  }
  const [band, title, advice]: [Band, string, string] =
    strain >= 4 ? ['rest', 'Rest is the smart call', 'Several signs point the same way. A day off, a walk or some easy movement will do more for you than a hard session.']
      : strain >= 2 ? ['easier', 'Take it easier today', 'Train if you want to, with less weight and fewer sets. Spotter can lighten the session in one tap.']
        : strain >= 0.5 ? ['steady', 'Steady day', 'Follow the plan and leave a rep or two in reserve.']
          : ['ready', 'Good to go', 'Nothing here suggests holding back. Train as planned.'];
  return { band, title, advice, factors, muscles, pain, checkedInToday: !!check };
}
