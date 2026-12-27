import { getExercise } from '../content/exercises';
import { EQUIPMENT_LABEL } from '../content/labels';
import { remainingMinutes, remainingSeconds } from './duration';
import { isCompound } from './plan';
import { buildExercise, type BuildCtx } from './session';
import { contention, substitutes, type SwapContext } from './substitute';
import type { Equipment, Workout, WorkoutExercise } from './types';
import { roundLoad } from './util';

export interface Adaptation { workout: Workout; changes: string[]; summary: string }

const clone = (w: Workout): Workout => JSON.parse(JSON.stringify(w));
const started = (x: WorkoutExercise) => x.sets.some((s) => s.doneAt);
const openWork = (x: WorkoutExercise) => x.sets.filter((s) => s.kind === 'work' && !s.doneAt);
const name = (x: WorkoutExercise) => getExercise(x.exerciseId).name;

function dropOpenSet(x: WorkoutExercise) {
  const idx = x.sets.map((s) => s.kind === 'work' && !s.doneAt).lastIndexOf(true);
  if (idx >= 0) x.sets.splice(idx, 1);
}

/** Least valuable first: isolation before compound, already-covered muscles first, later in the session first. */
function cutOrder(w: Workout): WorkoutExercise[] {
  return w.exercises
    .map((x, i) => {
      const e = getExercise(x.exerciseId);
      const covered = w.exercises.some((y) => y !== x && [...getExercise(y.exerciseId).primary, ...getExercise(y.exerciseId).secondary].some((m) => e.primary.includes(m)));
      return { x, v: (isCompound(e.pattern) ? 100 : 0) + (covered ? 0 : 20) - i };
    })
    .filter(({ x }) => !started(x) && openWork(x).length > 0)
    .sort((a, b) => a.v - b.v)
    .map(({ x }) => x);
}

/** Fit what is left into `minutes`, protecting the main lifts for as long as possible. */
export function fitTime(input: Workout, minutes: number): Adaptation {
  const w = clone(input);
  const changes: string[] = [];
  const fits = () => remainingMinutes(w) <= minutes;
  const before = remainingMinutes(w);
  if (fits()) return { workout: w, changes, summary: `This already fits. About ${before} minutes to go.` };

  const iso = (x: WorkoutExercise) => !isCompound(getExercise(x.exerciseId).pattern);
  const small = w.exercises.filter((x) => iso(x) && openWork(x).length);
  for (const x of small) x.rx.restSec = Math.max(40, Math.round((x.rx.restSec * 0.75) / 5) * 5);
  for (const x of cutOrder(w)) { if (fits()) break; if (iso(x) && openWork(x).length > 2) dropOpenSet(x); }

  while (!fits()) {
    const order = cutOrder(w);
    if (order.length <= 1) break;
    const x = order[0]!;
    if (!iso(x)) {
      // Before losing a big lift entirely, take a set off the longest one.
      const longest = w.exercises.filter((y) => openWork(y).length > 2).sort((a, b) => openWork(b).length - openWork(a).length)[0];
      if (longest) { dropOpenSet(longest); continue; }
    }
    w.exercises = w.exercises.filter((y) => y !== x);
  }
  while (!fits()) {
    const x = w.exercises.find((y) => openWork(y).length > 1);
    if (!x) break;
    const warm = x.sets.findIndex((s) => s.kind === 'warmup' && !s.doneAt);
    if (warm >= 0) x.sets.splice(warm, 1); else dropOpenSet(x);
  }
  w.exercises = w.exercises.filter((x) => x.sets.length > 0);
  const after = remainingMinutes(w);
  // Describe the net result, not every step taken to get there.
  const find = (id: string) => w.exercises.find((y) => y.id === id);
  const removed = input.exercises.filter((x) => !find(x.id)).map(name);
  const fewer = input.exercises.filter((x) => { const y = find(x.id); return y && openWork(y).length < openWork(x).length; }).map(name);
  if (removed.length) changes.push(`Left out: ${removed.join(', ')}`);
  if (fewer.length) changes.push(`Fewer sets: ${fewer.join(', ')}`);
  if (small.some((x) => find(x.id))) changes.push('Shorter rests on the smaller exercises');
  const kept = w.exercises.filter((x) => openWork(x).length && isCompound(getExercise(x.exerciseId).pattern)).map(name);
  return {
    workout: w, changes,
    summary: `${before} down to about ${after} minutes.${kept.length ? ` Your main work stays: ${kept.slice(0, 3).join(', ')}.` : ''}`,
  };
}

function replace(w: Workout, i: number, ctx: SwapContext, build: BuildCtx): string | null {
  const x = w.exercises[i]!;
  const rx = { ...x.rx, sets: openWork(x).length || x.rx.sets };
  const best = substitutes(x.exerciseId, rx, { ...ctx, inSession: w.exercises.map((y) => y.exerciseId) }, 1)[0];
  if (!best) return null;
  w.exercises[i] = buildExercise(best.rx, build, { swappedFrom: x.exerciseId });
  return `${name(x)} → ${best.exercise.name}`;
}

/** Replace every unstarted exercise that needs a piece of kit that's out of action. */
export function withoutEquipment(input: Workout, blocked: Equipment[], ctx: SwapContext, build: BuildCtx): Adaptation {
  const w = clone(input);
  const changes: string[] = [];
  const stuck: string[] = [];
  w.exercises.forEach((x, i) => {
    if (started(x) || !getExercise(x.exerciseId).equipment.some((q) => blocked.includes(q))) return;
    const c = replace(w, i, { ...ctx, blocked: [...ctx.blocked, ...blocked] }, build);
    if (c) changes.push(c); else stuck.push(name(x));
  });
  const kit = blocked.map((b) => EQUIPMENT_LABEL[b].toLowerCase()).join(' or ');
  if (stuck.length) changes.push(`No good replacement for ${stuck.join(', ')}. Come back to it later or skip it.`);
  return { workout: w, changes, summary: changes.length ? `Nothing left that needs the ${kit}.` : `Nothing left in this session uses the ${kit}.` };
}

/** Move away from contested stations and group what's left by equipment, so you can stay in one spot. */
export function forCrowdedGym(input: Workout, ctx: SwapContext, build: BuildCtx): Adaptation {
  const w = clone(input);
  const changes: string[] = [];
  w.exercises.forEach((x, i) => {
    const e = getExercise(x.exerciseId);
    if (started(x) || contention(e) === 0) return;
    const best = substitutes(x.exerciseId, x.rx, { ...ctx, crowded: true, inSession: w.exercises.map((y) => y.exerciseId) }, 1)[0];
    if (!best || contention(best.exercise) >= contention(e) || best.match === 'Partial match') return;
    w.exercises[i] = buildExercise({ ...best.rx, sets: openWork(x).length }, build, { swappedFrom: x.exerciseId });
    changes.push(`${e.name} → ${best.exercise.name}`);
  });
  const open = w.exercises.filter((x) => !started(x));
  const kit = (x: WorkoutExercise) => [...getExercise(x.exerciseId).equipment].filter((q) => q !== 'bench').sort().join('+');
  const mains = open.filter((x) => isCompound(getExercise(x.exerciseId).pattern));
  const rest = open.filter((x) => !mains.includes(x));
  const ordered = [...w.exercises.filter(started), ...mains, ...[...rest].sort((a, b) => kit(a).localeCompare(kit(b)))];
  if (ordered.some((x, i) => x !== w.exercises[i])) changes.push('Exercises sharing equipment now sit next to each other');
  w.exercises = ordered;
  return { workout: w, changes, summary: changes.length ? 'Fewer busy stations and less walking around.' : 'This session already avoids the usual queues.' };
}

/** A lighter day: same movements, less volume and load, further from failure. */
export function easier(input: Workout, build: BuildCtx): Adaptation {
  const w = clone(input);
  let touched = false;
  for (const x of w.exercises) {
    const e = getExercise(x.exerciseId);
    if (openWork(x).length > 2) dropOpenSet(x);
    if (openWork(x).length) { x.rx = { ...x.rx, rir: Math.min(4, x.rx.rir + 1) }; touched = true; }
    for (const s of x.sets) {
      if (s.doneAt) continue;
      if (e.loadType === 'external' && s.targetKg) s.targetKg = roundLoad(s.targetKg * 0.9, e, build.units);
      else if (e.loadType !== 'external') s.targetReps = Math.max(1, Math.round(s.targetReps * 0.8));
    }
  }
  return {
    workout: w,
    changes: touched ? ['About 10% less weight', 'One set fewer on longer exercises', 'Stop each set with one more rep in reserve'] : [],
    summary: touched ? 'Same movements, less strain. A lighter session still counts.' : 'Nothing left to lighten.',
  };
}
export { remainingSeconds };
