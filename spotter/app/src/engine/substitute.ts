import { EXERCISES, getExercise } from '../content/exercises';
import { EQUIPMENT_LABEL, MUSCLE_LABEL, PATTERN_LABEL } from '../content/labels';
import { exerciseHistory } from './history';
import { isCompound, levelCap, NEAR, NOT_MAIN, prescribe, usable } from './plan';
import type { Equipment, Exercise, Muscle, Prescription, Profile, Workout } from './types';
import { formatLoad } from './util';

export interface SwapOption { exercise: Exercise; score: number; match: 'Closest match' | 'Strong match' | 'Partial match'; reasons: string[]; rx: Prescription }

export interface SwapContext {
  profile: Profile;
  equipment: Equipment[];
  workouts: Workout[];
  /** Exercises already in today's session. */
  inSession: string[];
  /** Equipment that is taken or broken right now. */
  blocked: Equipment[];
  /** Prefer things that don't need a contested station. */
  crowded?: boolean;
}

/** Stations people queue for at peak time. An editorial assumption, not measured data. */
export const CONTESTED: Equipment[] = ['rack', 'bench', 'smith', 'cable', 'lat_pulldown', 'leg_press', 'hack_squat', 'chest_press', 'pec_deck', 'leg_extension', 'leg_curl', 'row_machine'];
export const contention = (e: Exercise) => e.equipment.filter((x) => CONTESTED.includes(x)).length;

const overlap = (a: Muscle[], b: Muscle[]) => (a.length ? a.filter((m) => b.includes(m)).length / a.length : 0);
const list = (ms: Muscle[]) => ms.map((m) => MUSCLE_LABEL[m].toLowerCase()).join(' and ');

/** Which piece of kit is most likely the reason an exercise is unavailable. */
export const keyStation = (e: Exercise): Equipment | null =>
  [...e.equipment].sort((a, b) => Number(CONTESTED.includes(b)) - Number(CONTESTED.includes(a)))[0] ?? null;

export function substitutes(originalId: string, rx: Prescription, ctx: SwapContext, limit = 5): SwapOption[] {
  const o = getExercise(originalId);
  const available = ctx.equipment.filter((x) => !ctx.blocked.includes(x));
  const cap = levelCap(ctx.profile.level);
  const out: SwapOption[] = [];

  for (const c of EXERCISES) {
    if (c.id === o.id || ctx.inSession.includes(c.id) || ctx.profile.avoid.includes(c.id)) continue;
    if (!usable(c, available) || c.difficulty > Math.max(cap, o.difficulty)) continue;
    const muscles = overlap(o.primary, c.primary);
    const samePattern = c.pattern === o.pattern;
    const near = NEAR[o.pattern].includes(c.pattern);
    if (muscles === 0 || (!samePattern && !near && muscles < 1)) continue;

    const hist = exerciseHistory(ctx.workouts, c.id);
    let score = (samePattern ? 40 : near ? 20 : 5) + muscles * 30 + overlap(o.secondary, c.secondary) * 8;
    if (isCompound(c.pattern) === isCompound(o.pattern)) score += 8;
    if (c.loadType === o.loadType) score += 6;
    if (c.unilateral === o.unilateral) score += 3;
    if (o.loadType === 'external' && isCompound(o.pattern) && ctx.profile.level !== 'beginner') {
      // A push-up is not a stand-in for a heavy bench press once you're past the basics.
      if (c.loadType !== 'external') score -= 14;
      else if (o.rel && c.rel && samePattern && (c.rel * (c.perHand ? 2 : 1)) / (o.rel * (o.perHand ? 2 : 1)) < 0.5) score -= 10;
      if (NOT_MAIN.has(c.id) && !NOT_MAIN.has(o.id)) score -= 8;
    }
    if (ctx.profile.goal === 'strength' && isCompound(o.pattern) && c.loadType === 'external' && !c.perHand) score += 4;
    score -= Math.max(0, c.difficulty - o.difficulty) * 4;
    if (hist.length) score += 6;
    if (ctx.crowded) score -= contention(c) * 9;

    const reasons: string[] = [];
    reasons.push(samePattern ? `Same movement (${PATTERN_LABEL[o.pattern].toLowerCase()})` : `Different movement, same target`);
    if (muscles === 1) reasons.push(`Works your ${list(o.primary)}`);
    else reasons.push(`Works your ${list(o.primary.filter((m) => c.primary.includes(m)))}, less ${list(o.primary.filter((m) => !c.primary.includes(m)))}`);
    const lastSet = hist[0]?.sets.reduce((a, b) => ((b.kg ?? 0) > (a.kg ?? 0) ? b : a));
    if (lastSet) reasons.push(`You've done it: ${lastSet.kg ? `${formatLoad(lastSet.kg, ctx.profile.units)} × ` : ''}${lastSet.reps}${c.loadType === 'timed' ? 's' : ' reps'} last time`);
    else if (!c.equipment.length) reasons.push('Needs no equipment');
    else if (contention(c) === 0) reasons.push(`Only needs ${c.equipment.map((x) => EQUIPMENT_LABEL[x].toLowerCase()).join(' and ')}`);

    const role = isCompound(c.pattern) ? (rx.repMin <= 6 ? 'main' : 'second') : 'accessory';
    const base = prescribe(c, role, ctx.profile.goal, ctx.profile.level);
    // Keep the original intent (sets, rest, effort). Keep its rep range too when the load is comparable.
    const keepReps = c.loadType === 'external' && o.loadType === 'external' && isCompound(c.pattern) === isCompound(o.pattern);
    out.push({
      exercise: c, score, reasons,
      match: score >= 66 ? 'Strong match' : 'Partial match',
      rx: { ...base, sets: rx.sets, restSec: rx.restSec, rir: rx.rir, ...(keepReps ? { repMin: rx.repMin, repMax: rx.repMax } : {}) },
    });
  }
  out.sort((a, b) => b.score - a.score);
  if (out[0]?.match === 'Strong match') out[0].match = 'Closest match';
  return out.slice(0, limit);
}
