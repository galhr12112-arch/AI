import { EXERCISES, getExercise } from '../content/exercises';
import { DAY_LONG, GOAL_LABEL, MUSCLE_LABEL } from '../content/labels';
import { planMinutes } from './duration';
import type { Equipment, Exercise, Goal, Gym, Level, Muscle, Pattern, Plan, PlanDay, Prescription, Profile } from './types';
import { uid } from './util';

type Role = 'main' | 'second' | 'accessory';
type Slot = [Pattern, Role];

export const COMPOUND: Pattern[] = ['squat', 'hinge', 'lunge', 'h_push', 'incline_push', 'v_push', 'h_pull', 'v_pull'];
export const isCompound = (p: Pattern) => COMPOUND.includes(p);

/** Where to look when the equipment on hand can't cover a pattern. */
export const NEAR: Record<Pattern, Pattern[]> = {
  squat: ['lunge', 'quad_iso'], lunge: ['squat', 'glute_iso'], hinge: ['glute_iso', 'ham_iso'],
  h_push: ['incline_push', 'chest_iso'], incline_push: ['h_push', 'v_push'], v_push: ['incline_push', 'side_delt'],
  h_pull: ['v_pull', 'rear_delt'], v_pull: ['h_pull'], chest_iso: ['h_push', 'incline_push'],
  side_delt: ['v_push'], rear_delt: ['h_pull'], biceps: ['v_pull'], triceps: ['h_push'],
  quad_iso: ['squat', 'lunge'], ham_iso: ['hinge', 'glute_iso'], glute_iso: ['hinge', 'lunge'],
  adductor: ['lunge', 'squat'], calf: [], traps: ['h_pull', 'carry'],
  core_flex: ['core_brace'], core_brace: ['core_flex', 'core_rotate'], core_rotate: ['core_brace'], carry: ['traps', 'core_brace'],
};

const D = {
  fullA: ['Full Body A', [['squat', 'main'], ['h_push', 'main'], ['h_pull', 'second'], ['ham_iso', 'accessory'], ['side_delt', 'accessory'], ['core_brace', 'accessory'], ['biceps', 'accessory']]],
  fullB: ['Full Body B', [['hinge', 'main'], ['v_push', 'main'], ['v_pull', 'second'], ['lunge', 'second'], ['triceps', 'accessory'], ['core_flex', 'accessory'], ['calf', 'accessory']]],
  fullC: ['Full Body C', [['squat', 'main'], ['incline_push', 'main'], ['h_pull', 'second'], ['glute_iso', 'accessory'], ['rear_delt', 'accessory'], ['core_rotate', 'accessory'], ['biceps', 'accessory']]],
  upperA: ['Upper A', [['h_push', 'main'], ['h_pull', 'main'], ['v_push', 'second'], ['v_pull', 'second'], ['side_delt', 'accessory'], ['triceps', 'accessory'], ['biceps', 'accessory']]],
  lowerA: ['Lower A', [['squat', 'main'], ['hinge', 'second'], ['quad_iso', 'accessory'], ['ham_iso', 'accessory'], ['calf', 'accessory'], ['core_brace', 'accessory']]],
  upperB: ['Upper B', [['v_pull', 'main'], ['incline_push', 'main'], ['h_pull', 'second'], ['chest_iso', 'accessory'], ['rear_delt', 'accessory'], ['biceps', 'accessory'], ['triceps', 'accessory']]],
  lowerB: ['Lower B', [['hinge', 'main'], ['lunge', 'second'], ['glute_iso', 'accessory'], ['quad_iso', 'accessory'], ['calf', 'accessory'], ['core_flex', 'accessory']]],
  push: ['Push', [['h_push', 'main'], ['v_push', 'main'], ['incline_push', 'second'], ['side_delt', 'accessory'], ['triceps', 'accessory'], ['chest_iso', 'accessory']]],
  pull: ['Pull', [['v_pull', 'main'], ['h_pull', 'main'], ['h_pull', 'second'], ['rear_delt', 'accessory'], ['biceps', 'accessory'], ['traps', 'accessory']]],
  legs: ['Legs', [['squat', 'main'], ['hinge', 'main'], ['lunge', 'second'], ['ham_iso', 'accessory'], ['calf', 'accessory'], ['core_brace', 'accessory']]],
} satisfies Record<string, [string, Slot[]]>;

const SPLITS: Record<number, { name: string; days: (keyof typeof D)[]; why: string }> = {
  1: { name: 'Full Body', days: ['fullA'], why: 'With one day a week, a full-body session gives every major muscle some work.' },
  2: { name: 'Full Body ×2', days: ['fullA', 'fullB'], why: 'Two full-body days train everything twice a week, with different lifts each time.' },
  3: { name: 'Full Body ×3', days: ['fullA', 'fullB', 'fullC'], why: 'Three full-body days practise the big lifts often and forgive a missed session.' },
  4: { name: 'Upper / Lower', days: ['upperA', 'lowerA', 'upperB', 'lowerB'], why: 'Upper/lower trains each muscle twice a week and leaves room to recover.' },
  5: { name: 'Upper / Lower + PPL', days: ['upperA', 'lowerA', 'push', 'pull', 'legs'], why: 'Five days spreads the work out so sessions stay focused.' },
  6: { name: 'Push / Pull / Legs ×2', days: ['push', 'pull', 'legs', 'push', 'pull', 'legs'], why: 'Six days suits push/pull/legs, with two passes over every muscle.' },
};

const FOCUS_PATTERN: Partial<Record<Muscle, Pattern>> = {
  chest: 'chest_iso', side_delts: 'side_delt', rear_delts: 'rear_delt', biceps: 'biceps', triceps: 'triceps', lats: 'v_pull', upper_back: 'h_pull',
  glutes: 'glute_iso', quads: 'quad_iso', hamstrings: 'ham_iso', calves: 'calf', abs: 'core_flex',
};

/** Proven, easy-to-load choices that should anchor a program when available. */
const STAPLES = new Set(['back_squat', 'leg_press', 'hack_squat', 'goblet_squat', 'deadlift', 'rdl', 'db_rdl', 'trap_bar_deadlift', 'bench_press', 'db_bench', 'chest_press_machine',
  'incline_bench', 'incline_db', 'ohp', 'db_shoulder_press', 'machine_shoulder_press', 'barbell_row', 'cable_row', 'db_row', 'chest_supported_row', 'machine_row', 'lat_pulldown', 'pull_up', 'chin_up', 'assisted_pull_up',
  'bulgarian_split_squat', 'reverse_lunge', 'leg_extension', 'leg_curl', 'hip_thrust', 'db_hip_thrust', 'calf_raise_machine', 'lateral_raise', 'cable_lateral', 'face_pull', 'reverse_pec_deck', 'cable_fly', 'pec_deck',
  'db_curl', 'ez_curl', 'triceps_pushdown', 'overhead_cable_ext', 'plank', 'cable_crunch', 'hanging_leg_raise', 'pallof_press']);
/** Good assistance work, but not something to build a day around. */
export const NOT_MAIN = new Set(['good_morning', 'db_pullover', 'straight_arm_pulldown', 'kb_swing', 'single_leg_rdl', 'back_extension', 'landmine_squat', 'landmine_press', 'cable_press', 'band_pulldown', 'cable_pulldown_kneeling', 'kb_goblet_squat']);

export const usable = (e: Exercise, equipment: Equipment[]) => e.equipment.every((x) => equipment.includes(x));
export const levelCap = (l: Level) => (l === 'beginner' ? 2 : 3);

export function prescribe(e: Exercise, role: Role, goal: Goal, level: Level): Prescription {
  const beginner = level === 'beginner';
  let [sets, repMin, repMax, restSec, rir]: [number, number, number, number, number] =
    role === 'main'
      ? goal === 'strength' ? (beginner ? [3, 5, 8, 150, 3] : [4, 4, 6, 180, 2])
        : goal === 'muscle' ? [beginner ? 3 : 4, 6, 10, 135, 2]
        : goal === 'fat_loss' ? [3, 8, 12, 90, 2] : [3, 8, 12, 105, 3]
      : role === 'second'
        ? goal === 'strength' ? [3, 6, 10, 120, 2] : [3, 8, 12, 90, 2]
        : goal === 'general' ? [2, 10, 15, 60, 2] : [beginner ? 2 : 3, 10, 15, goal === 'fat_loss' ? 45 : 60, 1];
  if (e.loadType === 'timed') [repMin, repMax] = [20, 60];
  else if (e.loadType === 'bodyweight') { [repMin, repMax] = e.difficulty === 3 ? [3, 8] : [8, 20]; restSec = Math.min(restSec, 120); }
  // Isolation lifts are poor choices for very low reps, whatever the role.
  else if (!isCompound(e.pattern)) { repMin = Math.max(repMin, 8); repMax = Math.max(repMax, 12); }
  return { exerciseId: e.id, sets, repMin, repMax, restSec, rir };
}

function pick(pattern: Pattern, role: Role, p: Profile, gym: Gym, dayUsed: Set<string>, weekUsed: Map<string, number>): Exercise | null {
  const cap = levelCap(p.level);
  for (const pat of [pattern, ...NEAR[pattern]]) {
    const all = EXERCISES.filter((e) => e.pattern === pat && usable(e, gym.equipment) && e.difficulty <= cap && !dayUsed.has(e.id) && !p.avoid.includes(e.id));
    const fit = role === 'main' ? all.filter((e) => !NOT_MAIN.has(e.id)) : all;
    const pool = fit.length ? fit : pat === pattern || !NEAR[pattern].length ? [] : all;
    if (!pool.length) continue;
    const score = (e: Exercise) => {
      let s = 0;
      if (e.loadType === 'external') s += 10; // measurable progress
      if (STAPLES.has(e.id)) s += 12;
      if (e.difficulty === 3 && e.loadType !== 'external' && p.level !== 'advanced') s -= 15;
      if (e.id === 'deadlift' && role !== 'main') s -= 40; // too fatiguing as high-rep second work
      if (role === 'main') {
        if (e.equipment.includes('barbell') && !e.equipment.includes('landmine')) s += p.goal === 'strength' ? 14 : p.level === 'beginner' ? 0 : 6;
        if (e.unilateral) s -= 6;
      } else if (e.equipment.length === 1) s += 2;
      if (p.level === 'beginner') s += (3 - e.difficulty) * 4;
      if (p.level !== 'beginner' && role === 'main') s += e.difficulty * 2;
      s -= (weekUsed.get(e.id) ?? 0) * 9; // variety across the week
      return s;
    };
    return pool.map((e, i) => ({ e, s: score(e) - i * 0.01 })).sort((a, b) => b.s - a.s)[0]!.e;
  }
  // Nothing suitable as a main lift: assistance work is still better than a hole in the week.
  return role === 'main' ? pick(pattern, 'accessory', p, gym, dayUsed, weekUsed) : null;
}

export function dayFocus(items: Prescription[]): Muscle[] {
  const tally = new Map<Muscle, number>();
  for (const r of items) for (const m of getExercise(r.exerciseId).primary) tally.set(m, (tally.get(m) ?? 0) + r.sets);
  return [...tally].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([m]) => m);
}

export function generatePlan(p: Profile, gym: Gym, now = new Date()): Plan {
  const n = Math.min(6, Math.max(1, p.trainingDays.length));
  const split = SPLITS[n]!;
  const weekUsed = new Map<string, number>();
  const rationale = [split.why];
  let trimmed = false;

  const days: PlanDay[] = split.days.map((key, i) => {
    const [name, base] = D[key] as [string, Slot[]];
    const slots: Slot[] = [...base];
    for (const m of p.focus.slice(0, 2)) {
      const pat = FOCUS_PATTERN[m];
      const related = pat && slots.some(([q]) => q === pat || NEAR[pat].includes(q));
      if (pat && related) slots.splice(Math.min(4, slots.length), 0, [pat, 'accessory']);
    }
    const dayUsed = new Set<string>();
    const items: Prescription[] = [];
    for (const [pattern, role] of slots) {
      const e = pick(pattern, role, p, gym, dayUsed, weekUsed);
      if (!e) continue;
      const rx = prescribe(e, role === 'main' && NOT_MAIN.has(e.id) ? 'second' : role, p.goal, p.level);
      const trial = [...items, rx];
      if (items.length >= 2 && planMinutes(trial) > p.sessionMinutes + 3) { trimmed = true; continue; }
      items.push(rx);
      dayUsed.add(e.id);
      weekUsed.set(e.id, (weekUsed.get(e.id) ?? 0) + 1);
    }
    const repeat = split.days.indexOf(key) !== i;
    return { id: uid(), name: repeat ? `${name} 2` : name, focus: dayFocus(items), items };
  });

  const goalWhy: Record<Goal, string> = {
    strength: p.level === 'beginner' ? 'Main lifts use 5–8 reps: heavy enough to build strength, light enough to learn the movement.' : 'Main lifts use 4–6 reps with long rests, because heavy practice is what builds strength.',
    muscle: 'Most sets land between 6 and 15 reps, taken close to failure.',
    fat_loss: 'Lifting with shorter rests helps you hold on to muscle while you lose fat. Your food intake drives the fat loss itself.',
    general: 'Moderate reps and manageable effort build strength you can use, without wrecking the next day.',
  };
  rationale.push(goalWhy[p.goal]);
  if (p.focus.length) rationale.push(`Extra work for ${p.focus.slice(0, 2).map((m) => MUSCLE_LABEL[m].toLowerCase()).join(' and ')}, as you asked.`);
  if (trimmed) rationale.push(`Lower-priority exercises were left out to fit your ${p.sessionMinutes}-minute limit.`);
  rationale.push(`Scheduled for ${p.trainingDays.slice(0, n).map((d) => DAY_LONG[d]).join(', ')}.`);
  return { id: uid(), name: split.name, createdAt: now.toISOString(), goal: p.goal, days, rationale };
}
export const planSubtitle = (p: Plan) => `${p.name} · ${GOAL_LABEL[p.goal]}`;
