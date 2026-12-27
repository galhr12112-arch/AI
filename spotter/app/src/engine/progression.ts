import { EXERCISES, getExercise } from '../content/exercises';
import { exerciseHistory, type ExerciseSession } from './history';
import type { Exercise, Pattern, Prescription, Units, Workout } from './types';
import { daysBetween, floorLoad, formatLoad, increment, loadFor, mean, roundLoad } from './util';

export type ProgressAction = 'calibrate' | 'estimate' | 'increase' | 'add_reps' | 'hold' | 'reduce' | 'return';
export interface Target { kg: number | null; reps: number; action: ProgressAction; reason: string; evidence: string[] }

const describe = (e: Exercise, s: ExerciseSession, u: Units) =>
  `${s.date}: ` + s.sets.map((x) => (e.loadType === 'timed' ? `${x.reps}s` : x.kg ? `${formatLoad(x.kg, u, false)}×${x.reps}` : `${x.reps}`)).join(', ') + (s.sets.some((x) => x.kg) ? ` ${u}` : '');

/** Cross-pattern transfer is limited to lifts that genuinely track one another. */
const RELATED_LOAD: Partial<Record<Pattern, [Pattern, number][]>> = {
  incline_push: [['h_push', 0.8]],
  h_push: [['incline_push', 1.2]],
};

/** Estimate a conservative starting load from related lifts the user has actually logged. */
export function estimateFromRelated(e: Exercise, rx: Prescription, workouts: Workout[], today: string, u: Units) {
  if (e.rel === null || e.loadType !== 'external') return null;
  const sources: [Pattern, number][] = [[e.pattern, 1], ...(RELATED_LOAD[e.pattern] ?? [])];
  for (const [pattern, factor] of sources) {
    let best: { from: Exercise; s: ExerciseSession } | null = null;
    for (const other of EXERCISES) {
      if (other.id === e.id || other.pattern !== pattern || other.rel === null) continue;
      const s = exerciseHistory(workouts, other.id).find((h) => h.best1rm !== null && daysBetween(h.date, today) <= 120);
      if (s && (!best || s.date > best.s.date)) best = { from: other, s };
    }
    if (best) {
      const oneRm = (best.s.best1rm! / best.from.rel!) * e.rel * factor;
      // 12% haircut: skill on an unfamiliar lift lags behind strength.
      const kg = floorLoad(loadFor(oneRm, rx.repMax, rx.rir) * 0.88, e, u);
      return { kg, from: best.from, session: best.s };
    }
  }
  return null;
}

/**
 * Double progression: earn the top of the rep range, then add weight.
 * Every branch explains itself using sets the user really performed.
 */
export function nextTarget(exerciseId: string, rx: Prescription, workouts: Workout[], today: string, u: Units): Target {
  const e = getExercise(exerciseId);
  const hist = exerciseHistory(workouts, exerciseId);
  const last = hist[0];
  const timed = e.loadType === 'timed';
  const repWord = timed ? 'seconds' : 'reps';

  if (!last) {
    const est = estimateFromRelated(e, rx, workouts, today, u);
    if (est) {
      return {
        kg: est.kg, reps: rx.repMin, action: 'estimate',
        reason: `First time logging this. ${formatLoad(est.kg, u)} is a cautious estimate from your ${est.from.name}. Adjust it if the first set feels wrong.`,
        evidence: [`${est.from.name}, ${describe(est.from, est.session, u)}`],
      };
    }
    return {
      kg: null, reps: rx.repMin, action: 'calibrate',
      reason: e.loadType === 'external' ? `No history yet. Start light and stop with ${rx.rir + 1} or more reps left. Your next target builds on what you log.`
        : e.loadType === 'assisted' ? 'No history yet. Choose enough assistance to finish every rep with control.'
        : `No history yet. Aim for ${rx.repMin} clean ${repWord}.`,
      evidence: [],
    };
  }

  const evidence = hist.slice(0, 3).map((s) => describe(e, s, u));
  const gap = daysBetween(last.date, today);
  const sets = last.sets;
  const minReps = Math.min(...sets.map((s) => s.reps!));
  const rirs = sets.map((s) => s.rir).filter((x): x is number => x !== null);
  const avgRir = rirs.length ? mean(rirs) : null;

  // ── Loads that aren't a weight on a bar
  if (e.loadType === 'timed' || (e.loadType === 'bodyweight' && last.topKg === null)) {
    const step = timed ? 5 : 1;
    if (gap > 21) return { kg: null, reps: Math.max(rx.repMin, Math.round(minReps * 0.85)), action: 'return', reason: `It has been ${gap} days, so this eases you back in.`, evidence };
    if (minReps >= rx.repMax) {
      return { kg: null, reps: rx.repMax, action: 'hold', reason: `You own ${rx.repMax} ${repWord} on every set. Slow the lowering phase or try a harder variation: ${e.variations[0] ?? 'add a pause'}.`, evidence };
    }
    const reps = Math.min(rx.repMax, Math.max(rx.repMin, minReps + step));
    return { kg: null, reps, action: 'add_reps', reason: `Your lowest set last time was ${minReps} ${repWord}. Aim for ${reps} across all sets.`, evidence };
  }

  const assisted = e.loadType === 'assisted';
  const kg = last.topKg ?? 0;
  const top = sets.filter((s) => (s.kg ?? 0) >= kg - 0.01);
  const topMin = Math.min(...top.map((s) => s.reps!));
  const step = increment(e, u);

  if (kg === 0) return { kg: null, reps: rx.repMin, action: 'calibrate', reason: 'Log the weight you use this time and your next target builds on it.', evidence };

  if (gap > 21) {
    const cut = gap > 56 ? 0.8 : gap > 35 ? 0.85 : 0.9;
    const next = assisted ? kg + 2 * step : roundLoad(kg * cut, e, u);
    return { kg: next, reps: rx.repMin, action: 'return', reason: `It has been ${gap} days. Starting ${assisted ? 'with more assistance' : `about ${Math.round((1 - cut) * 100)}% lighter`} lets you rebuild without a setback.`, evidence };
  }

  if (topMin >= rx.repMax && top.length >= Math.min(rx.sets, sets.length)) {
    if (avgRir !== null && avgRir < 0.5) {
      return { kg, reps: rx.repMax, action: 'hold', reason: `You hit ${rx.repMax} reps, but with nothing left in the tank. Repeat it with a rep to spare before adding weight.`, evidence };
    }
    const lower = ['squat', 'hinge', 'glute_iso'].includes(e.pattern);
    const jump = lower && avgRir !== null && avgRir >= 3 && kg >= 40 ? 2 * step : step;
    if (assisted) {
      const next = Math.max(0, kg - step);
      return { kg: next, reps: rx.repMin, action: 'increase', reason: `Every set reached ${rx.repMax} reps. Take off ${formatLoad(step, u)} of assistance.`, evidence };
    }
    return { kg: kg + jump, reps: rx.repMin, action: 'increase', reason: `Every set reached ${rx.repMax} reps at ${formatLoad(kg, u)}. Add ${formatLoad(jump, u)} and build back up from ${rx.repMin}.`, evidence };
  }

  if (topMin >= rx.repMin) {
    const reps = Math.min(rx.repMax, topMin + 1);
    return { kg, reps, action: 'add_reps', reason: `Your lowest set last time was ${topMin} reps at ${formatLoad(kg, u)}. Keep the weight and aim for ${reps}.`, evidence };
  }

  const prev = hist[1];
  const prevKg = prev?.topKg ?? null;
  const missedTwice = !!prev && prevKg !== null && Math.abs(prevKg - kg) < 0.01 &&
    Math.min(...prev.sets.filter((s) => (s.kg ?? 0) >= kg - 0.01).map((s) => s.reps!)) < rx.repMin;
  if (missedTwice) {
    const next = assisted ? kg + step : Math.min(kg - step, roundLoad(kg * 0.9, e, u));
    return { kg: Math.max(step, next), reps: rx.repMin + Math.floor((rx.repMax - rx.repMin) / 2), action: 'reduce', reason: `Two sessions below ${rx.repMin} reps at ${formatLoad(kg, u)}. A small step back now usually gets things moving again.`, evidence };
  }
  return { kg, reps: rx.repMin, action: 'hold', reason: `Last time dipped to ${topMin} reps. One tough day isn't a trend, so repeat ${formatLoad(kg, u)} and aim for ${rx.repMin}.`, evidence };
}
