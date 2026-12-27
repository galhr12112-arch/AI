import { getExercise } from '../content/exercises';
import { MUSCLE_LABEL } from '../content/labels';
import { completed, exerciseHistory, workSets, type ExerciseSession } from './history';
import { muscleSets, setsBetween } from './recovery';
import type { Goal, Muscle, Profile, Units, Workout } from './types';
import { addDays, daysBetween, e1rm, formatLoad, sum, weekStart } from './util';

/** Weight moved. Per-hand weights count both hands. Bodyweight and timed work are excluded rather than guessed. */
export const workoutVolume = (w: Workout) =>
  sum(w.exercises.map((x) => {
    const e = getExercise(x.exerciseId);
    if (e.loadType !== 'external') return 0;
    return sum(workSets(x.sets).map((s) => (s.kg ?? 0) * s.reps! * (e.perHand && !e.unilateral ? 2 : e.unilateral ? 2 : 1)));
  }));

export interface PR { exerciseId: string; date: string; workoutId: string; type: 'weight' | 'e1rm' | 'reps'; value: number; previous: number; kg: number | null; reps: number }

/** Records are only awarded once there is a previous session to beat. At most one per exercise per session. */
export function personalRecords(workouts: Workout[]): PR[] {
  const out: PR[] = [];
  const ids = new Set(completed(workouts).flatMap((w) => w.exercises.map((x) => x.exerciseId)));
  for (const id of ids) {
    const e = getExercise(id);
    if (e.loadType === 'assisted') continue;
    let bestKg = 0, bestRm = 0, bestReps = 0, seen = false;
    for (const s of exerciseHistory(workouts, id).reverse()) {
      const topKg = s.topKg ?? 0;
      const heavy = s.sets.filter((x) => (x.kg ?? 0) === topKg).sort((a, b) => b.reps! - a.reps!)[0]!;
      const reps = Math.max(...s.sets.map((x) => x.reps!));
      const pr = (type: PR['type'], value: number, previous: number, set = heavy) => out.push({ exerciseId: id, date: s.date, workoutId: s.workoutId, type, value, previous, kg: set.kg, reps: set.reps! });
      if (seen) {
        if (topKg > bestKg + 0.01 && bestKg > 0) pr('weight', topKg, bestKg);
        else if (s.best1rm && s.best1rm > bestRm * 1.005 && bestRm > 0) pr('e1rm', s.best1rm, bestRm, s.sets.find((x) => x.kg && e1rm(x.kg, x.reps!, x.rir ?? 0) === s.best1rm) ?? heavy);
        else if (topKg === 0 && bestKg === 0 && reps > bestReps) pr('reps', reps, bestReps, s.sets.find((x) => x.reps === reps)!);
      }
      bestKg = Math.max(bestKg, topKg); bestRm = Math.max(bestRm, s.best1rm ?? 0); bestReps = Math.max(bestReps, reps); seen = true;
    }
  }
  return out.sort((a, b) => b.date.localeCompare(a.date));
}

export interface Trend { sessions: number; spanDays: number; first: number; last: number; pctPerMonth: number; status: 'up' | 'flat' | 'down' | 'early' }
/** Least-squares slope through estimated 1RM. Says "early" instead of guessing from too little data. */
export function strengthTrend(hist: ExerciseSession[]): Trend | null {
  const pts = hist.filter((h) => h.best1rm !== null).slice(0, 12).reverse();
  if (pts.length < 2) return null;
  const x = pts.map((p) => daysBetween(pts[0]!.date, p.date));
  const y = pts.map((p) => p.best1rm!);
  const mx = sum(x) / x.length, my = sum(y) / y.length;
  const den = sum(x.map((v) => (v - mx) ** 2));
  const slope = den ? sum(x.map((v, i) => (v - mx) * (y[i]! - my))) / den : 0;
  const pct = ((slope * 30) / my) * 100;
  const spanDays = x[x.length - 1]!;
  const status = pts.length < 4 || spanDays < 14 ? 'early' : pct > 1 ? 'up' : pct < -1.5 ? 'down' : 'flat';
  return { sessions: pts.length, spanDays, first: y[0]!, last: y[y.length - 1]!, pctPerMonth: pct, status };
}

export interface Week { start: string; done: number; planned: number; volume: number; sets: number }
export function weeklySeries(workouts: Workout[], today: string, target: number, weeks = 8): Week[] {
  const cur = weekStart(today);
  return Array.from({ length: weeks }, (_, i) => {
    const start = addDays(cur, -7 * (weeks - 1 - i));
    const end = addDays(start, 6);
    const ws = completed(workouts).filter((w) => w.date >= start && w.date <= end);
    return { start, done: ws.length, planned: target, volume: sum(ws.map(workoutVolume)), sets: setsBetween(workouts, start, end) };
  });
}

/** Consecutive weeks with at least two thirds of planned sessions. The current week can only help. */
export function weekStreak(workouts: Workout[], today: string, target: number): number {
  const need = Math.max(1, Math.ceil(target * (2 / 3)));
  const count = (start: string) => completed(workouts).filter((w) => w.date >= start && w.date <= addDays(start, 6)).length;
  const cur = weekStart(today);
  let streak = count(cur) >= need ? 1 : 0;
  for (let s = addDays(cur, -7); count(s) >= need; s = addDays(s, -7)) streak++;
  return streak;
}

/** Broad weekly set guides, used as orientation and never as a pass/fail grade. */
export const SET_GUIDE: Record<Goal, [number, number]> = { muscle: [10, 20], strength: [6, 15], fat_loss: [6, 15], general: [4, 12] };
const TRACKED: Muscle[] = ['chest', 'lats', 'upper_back', 'quads', 'hamstrings', 'glutes', 'side_delts', 'biceps', 'triceps'];

export interface Insight { id: string; title: string; body: string; next: string; evidence: string[]; tone: 'win' | 'watch' | 'info'; exerciseId?: string }

export function insights(workouts: Workout[], profile: Profile, today: string): Insight[] {
  const out: Insight[] = [];
  const u: Units = profile.units;
  const done = completed(workouts);
  if (done.length < 2) return out;
  const ids = [...new Set(done.filter((w) => daysBetween(w.date, today) <= 42).flatMap((w) => w.exercises.map((x) => x.exerciseId)))];
  const trends = ids.map((id) => ({ id, hist: exerciseHistory(workouts, id) })).map((t) => ({ ...t, trend: strengthTrend(t.hist) })).filter((t) => t.trend && t.trend.status !== 'early');

  const up = trends.filter((t) => t.trend!.status === 'up').sort((a, b) => b.trend!.pctPerMonth - a.trend!.pctPerMonth)[0];
  if (up) {
    const t = up.trend!, n = getExercise(up.id).name;
    out.push({ id: `up:${up.id}`, tone: 'win', exerciseId: up.id, title: `${n} is moving`, body: `Your estimated max went from ${formatLoad(Math.round(t.first), u)} to ${formatLoad(Math.round(t.last), u)} in ${t.spanDays} days.`, next: 'Keep the current plan. It is working.', evidence: up.hist.slice(0, 4).map((h) => `${h.date}: est. max ${formatLoad(Math.round(h.best1rm ?? 0), u)}`) });
  }
  const flat = trends.filter((t) => t.trend!.status !== 'up' && t.trend!.spanDays >= 21).sort((a, b) => a.trend!.pctPerMonth - b.trend!.pctPerMonth)[0];
  if (flat) {
    const e = getExercise(flat.id);
    out.push({ id: `flat:${flat.id}`, tone: 'watch', exerciseId: flat.id, title: `${e.name} has levelled off`, body: `Your estimated max has ${flat.trend!.status === 'down' ? 'slipped slightly' : 'stayed about the same'} across ${flat.trend!.sessions} sessions. That's normal, and usually temporary.`, next: `Try one of these for three weeks: ${e.variations[0] ? `switch to ${e.variations[0].toLowerCase()}, ` : ''}add one set, or rest a minute longer between sets.`, evidence: flat.hist.slice(0, 4).map((h) => `${h.date}: est. max ${formatLoad(Math.round(h.best1rm ?? 0), u)}`) });
  }

  // Look at whole weeks only, so Monday never looks like a collapse.
  const lastStart = addDays(weekStart(today), -14);
  const span = daysBetween(done[0]!.date, today);
  if (span >= 14) {
    const sets = muscleSets(workouts, lastStart, addDays(lastStart, 13));
    const [lo] = SET_GUIDE[profile.goal];
    const total = sum(TRACKED.map((m) => sets[m]));
    if (total > 0) {
      const low = TRACKED.map((m) => ({ m, n: sets[m] / 2 })).filter((x) => x.n < lo * 0.5).sort((a, b) => a.n - b.n)[0];
      if (low) out.push({ id: `low:${low.m}`, tone: 'watch', title: `${MUSCLE_LABEL[low.m]} ${low.m.endsWith('s') || low.m === 'biceps' ? 'are' : 'is'} getting less work`, body: `About ${Math.round(low.n * 10) / 10} hard sets a week over the last two full weeks. A common starting point for your goal is around ${lo}.`, next: `Add one ${MUSCLE_LABEL[low.m].toLowerCase()} exercise to one of your days.`, evidence: [`${lastStart} to ${addDays(lastStart, 13)}: ${sets[low.m]} sets in total`, 'Secondary muscles count as half a set'] });
      const push = sets.chest + sets.front_delts, pull = sets.lats + sets.upper_back;
      if (push >= 8 && pull < push * 0.6) out.push({ id: 'balance', tone: 'watch', title: 'More pushing than pulling', body: `${Math.round(push)} pushing sets against ${Math.round(pull)} pulling sets in two weeks.`, next: 'Swap one press for a row to even things out.', evidence: ['Chest and front delts against lats and upper back'] });
    }
  }
  const series = weeklySeries(workouts, today, profile.trainingDays.length, 5);
  const full = series.slice(0, 4);
  if (span >= 28) {
    const hit = sum(full.map((w) => w.done));
    const plan = profile.trainingDays.length * 4;
    if (hit >= plan * 0.85) out.push({ id: 'consistent', tone: 'win', title: 'You keep showing up', body: `${hit} of ${plan} planned sessions in the last four full weeks. Consistency drives results more than any single workout.`, next: 'Nothing to change.', evidence: full.map((w) => `Week of ${w.start}: ${w.done} sessions`) });
    else if (hit > 0 && hit <= plan * 0.6) out.push({ id: 'fewer', tone: 'info', title: 'A smaller week might fit better', body: `You've averaged ${Math.round((hit / 4) * 10) / 10} sessions against a plan of ${profile.trainingDays.length}.`, next: `A ${Math.max(1, Math.round(hit / 4))}-day plan would put your most important lifts in the sessions you do make.`, evidence: full.map((w) => `Week of ${w.start}: ${w.done} sessions`) });
  }
  return out;
}
