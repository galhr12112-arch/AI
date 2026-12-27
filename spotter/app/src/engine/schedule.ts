import { getExercise } from '../content/exercises';
import { DAY_LONG } from '../content/labels';
import { plannedWorkout } from './session';
import type { Muscle, Plan, Profile, Workout } from './types';
import { addDays, weekday, weekStart } from './util';

/** Planned sessions that should exist for the week containing `today` but don't yet. */
export function materializeWeek(plan: Plan, profile: Profile, workouts: Workout[], monday: string, notBefore: string): Workout[] {
  const inWeek = workouts.filter((w) => w.planId === plan.id && (w.movedFrom ?? w.date) >= monday && (w.movedFrom ?? w.date) <= addDays(monday, 6));
  const out: Workout[] = [];
  profile.trainingDays.slice(0, 6).forEach((d, i) => {
    const day = plan.days[i % plan.days.length]!;
    const date = addDays(monday, d);
    if (date < notBefore || inWeek.some((w) => w.planDayId === day.id)) return;
    out.push(plannedWorkout(day, plan.id, date));
  });
  return out;
}

export const missedThisWeek = (workouts: Workout[], today: string) =>
  workouts.filter((w) => w.status === 'planned' && w.date < today && w.date >= weekStart(today)).sort((a, b) => a.date.localeCompare(b.date));

export interface Reorg {
  moves: { id: string; name: string; from: string; to: string }[];
  dropped: { id: string; name: string }[];
  message: string;
}

const musclesOf = (w: Workout, plan: Plan | null): Set<Muscle> => {
  const items = w.exercises.length ? w.exercises.map((x) => x.exerciseId) : plan?.days.find((d) => d.id === w.planDayId)?.items.map((r) => r.exerciseId) ?? [];
  return new Set(items.flatMap((id) => getExercise(id).primary));
};
const shared = (a: Set<Muscle>, b: Set<Muscle>) => [...a].filter((m) => b.has(m)).length;

function* permutations<T>(arr: T[]): Generator<T[]> {
  if (arr.length <= 1) { yield arr; return; }
  for (let i = 0; i < arr.length; i++) for (const rest of permutations([...arr.slice(0, i), ...arr.slice(i + 1)])) yield [arr[i]!, ...rest];
}
function* combinations(days: string[], k: number, start = 0): Generator<string[]> {
  if (k === 0) { yield []; return; }
  for (let i = start; i <= days.length - k; i++) for (const rest of combinations(days, k - 1, i + 1)) yield [days[i]!, ...rest];
}

/**
 * Rearrange the rest of the week around missed sessions. Searches every placement
 * (a week is small) and prefers: few changes, usual training days, no long runs of
 * consecutive days, and no hammering the same muscles two days running.
 */
export function reorganizeWeek(workouts: Workout[], plan: Plan | null, trainingDays: number[], today: string): Reorg | null {
  const missed = missedThisWeek(workouts, today);
  if (!missed.length) return null;
  const sunday = addDays(weekStart(today), 6);
  const upcoming = workouts.filter((w) => w.status === 'planned' && w.date >= today && w.date <= sunday).sort((a, b) => a.date.localeCompare(b.date));
  const done = workouts.filter((w) => (w.status === 'done' || w.status === 'active') && w.date >= addDays(today, -4) && w.date <= today);
  const free: string[] = [];
  for (let d = today; d <= sunday; d = addDays(d, 1)) if (!done.some((w) => w.date === d)) free.push(d);

  const pool = [...missed, ...upcoming];
  const muscles = new Map(pool.concat(done).map((w) => [w.id, musclesOf(w, plan)]));
  let best: { cost: number; order: Workout[]; days: string[] } | null = null;

  const evaluate = (order: Workout[], days: string[]) => {
    let cost = 0;
    const timeline = [...done.map((w) => ({ d: w.date, w })), ...order.map((w, i) => ({ d: days[i]!, w }))].sort((a, b) => a.d.localeCompare(b.d));
    order.forEach((w, i) => {
      const isMissed = w.date < today;
      if (!isMissed && w.date !== days[i]) cost += 2;
      if (!trainingDays.includes(weekday(days[i]!))) cost += 1.5;
    });
    let run = 1;
    for (let i = 1; i < timeline.length; i++) {
      const consecutive = timeline[i]!.d === addDays(timeline[i - 1]!.d, 1);
      run = consecutive ? run + 1 : 1;
      if (consecutive) cost += shared(muscles.get(timeline[i]!.w.id)!, muscles.get(timeline[i - 1]!.w.id)!) * 1.2;
      if (run >= 3) cost += (run - 2) * 3;
    }
    return cost;
  };

  // Leave at least one rest day in a full remaining week, and drop sessions rather than cram them.
  const maxSessions = Math.min(pool.length, free.length >= 4 ? free.length - 1 : free.length);
  for (let k = maxSessions; k >= Math.max(0, maxSessions - 1); k--) {
    if (k === 0) break;
    for (const subset of combinations(pool.map((w) => w.id), k)) {
      const chosen = subset.map((id) => pool.find((w) => w.id === id)!);
      const covered = new Set(chosen.concat(done).flatMap((w) => [...muscles.get(w.id)!]));
      const lost = new Set(pool.flatMap((w) => [...muscles.get(w.id)!]).filter((m) => !covered.has(m))).size;
      const dropCost = (pool.length - k) * 5 + lost * 2;
      const orders = chosen.length <= 4 ? permutations(chosen) : [chosen, [...chosen].sort((a, b) => a.date.localeCompare(b.date))];
      for (const order of orders) for (const days of combinations(free, k)) {
        const cost = evaluate(order, days) + dropCost;
        if (!best || cost < best.cost - 1e-9) best = { cost, order, days };
      }
    }
  }
  const kept = best?.order ?? [];
  const moves = kept.map((w, i) => ({ id: w.id, name: w.name, from: w.date, to: best!.days[i]! })).filter((m) => m.from !== m.to);
  const dropped = pool.filter((w) => !kept.includes(w)).map((w) => ({ id: w.id, name: w.name }));
  const label = (d: string) => (d === today ? 'today' : d === addDays(today, 1) ? 'tomorrow' : DAY_LONG[weekday(d)]!);
  const parts = moves.map((m) => `${m.name} moves to ${label(m.to)}`);
  if (dropped.length) parts.push(`${dropped.map((d) => d.name).join(' and ')} ${dropped.length > 1 ? 'sit' : 'sits'} out this week`);
  return { moves, dropped, message: parts.length ? `${parts.join('. ')}.` : 'The rest of your week works as it is.' };
}

export function applyReorg(workouts: Workout[], r: Reorg): Workout[] {
  return workouts.flatMap((w): Workout[] => {
    const mv = r.moves.find((m) => m.id === w.id);
    if (mv) return [{ ...w, date: mv.to, movedFrom: w.movedFrom ?? mv.from }];
    if (r.dropped.some((d) => d.id === w.id)) return [{ ...w, status: 'skipped' }];
    return [];
  });
}
