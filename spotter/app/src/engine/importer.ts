import { EXERCISES } from '../content/exercises';
import type { Equipment, SetLog, Units, Workout, WorkoutExercise } from './types';
import { fromUnits, LB } from './util';

export function parseCsv(text: string): string[][] {
  const first = text.slice(0, text.indexOf('\n') + 1 || undefined);
  const sep = (first.match(/;/g)?.length ?? 0) > (first.match(/,/g)?.length ?? 0) ? ';' : ',';
  const rows: string[][] = [];
  let row: string[] = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) { if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false; } else cell += ch; }
    else if (ch === '"') quoted = true;
    else if (ch === sep) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); cell = ''; if (row.some((c) => c !== '')) rows.push(row); row = []; }
    else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c !== '')) rows.push(row);
  return rows;
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
/** Common names from other apps. Anything unknown is reported, never silently forced onto a wrong lift. */
const NAMES: Record<string, string> = {
  'bench press barbell': 'bench_press', 'squat barbell': 'back_squat', 'deadlift barbell': 'deadlift', 'overhead press barbell': 'ohp', 'strict military press barbell': 'ohp',
  'bent over row barbell': 'barbell_row', 'incline bench press barbell': 'incline_bench', 'bench press dumbbell': 'db_bench', 'incline bench press dumbbell': 'incline_db',
  'shoulder press dumbbell': 'db_shoulder_press', 'overhead press dumbbell': 'db_shoulder_press', 'lat pulldown cable': 'lat_pulldown', 'pull up': 'pull_up', 'chin up': 'chin_up',
  'seated row cable': 'cable_row', 'seated cable row v grip cable': 'cable_row', 'seated cable row bar grip': 'cable_row', 'romanian deadlift barbell': 'rdl', 'romanian deadlift dumbbell': 'db_rdl', 'leg press': 'leg_press', 'leg press machine': 'leg_press',
  'leg extension machine': 'leg_extension', 'lying leg curl machine': 'leg_curl', 'seated leg curl machine': 'leg_curl', 'hip thrust barbell': 'hip_thrust', 'front squat barbell': 'front_squat', 'front squat': 'front_squat',
  'lateral raise dumbbell': 'lateral_raise', 'lateral raise cable': 'cable_lateral', 'face pull cable': 'face_pull', 'face pull': 'face_pull', 'bicep curl barbell': 'barbell_curl', 'bicep curl dumbbell': 'db_curl', 'ez bar biceps curl': 'ez_curl', 'bicep curl cable': 'cable_curl',
  'hammer curl dumbbell': 'hammer_curl', 'triceps pushdown cable straight bar': 'triceps_pushdown', 'triceps pushdown': 'triceps_pushdown', 'triceps rope pushdown': 'triceps_pushdown', 'skullcrusher barbell': 'skullcrusher', 'triceps extension cable': 'overhead_cable_ext', 'triceps extension dumbbell': 'db_overhead_ext',
  'chest dip': 'dip', 'triceps dip': 'dip', 'push up': 'push_up', 'bulgarian split squat': 'bulgarian_split_squat', 'bulgarian split squat dumbbell': 'bulgarian_split_squat', 'lunge dumbbell': 'walking_lunge', 'goblet squat kettlebell': 'kb_goblet_squat', 'goblet squat': 'goblet_squat',
  'cable crossover': 'cable_fly', 'cable fly crossovers': 'cable_fly', 'chest fly dumbbell': 'db_fly', 'chest fly machine': 'pec_deck', 'butterfly pec deck': 'pec_deck', 'reverse fly machine': 'reverse_pec_deck', 'rear delt reverse fly machine': 'reverse_pec_deck', 'rear delt reverse fly dumbbell': 'db_rear_fly',
  'bent over one arm row dumbbell': 'db_row', 'dumbbell row': 'db_row', 'hack squat': 'hack_squat', 'hack squat machine': 'hack_squat', 'chest press machine': 'chest_press_machine', 'shoulder press machine plates': 'machine_shoulder_press', 'seated shoulder press machine': 'machine_shoulder_press',
  'standing calf raise machine': 'calf_raise_machine', 'seated calf raise machine': 'calf_raise_machine', 'plank': 'plank', 'hanging leg raise': 'hanging_leg_raise', 'cable crunch': 'cable_crunch', 't bar row': 't_bar_row', 'trap bar deadlift': 'trap_bar_deadlift', 'deadlift trap bar': 'trap_bar_deadlift', 'shrug dumbbell': 'shrug',
};
for (const e of EXERCISES) NAMES[norm(e.name)] ??= e.id;
const SUFFIX: Record<string, Equipment[]> = { barbell: ['barbell'], dumbbell: ['dumbbell'], cable: ['cable'], kettlebell: ['kettlebell'], machine: [], bodyweight: [] };
export function matchName(n: string): string | null {
  const key = norm(n), hit = NAMES[key];
  if (hit) return hit;
  // "Triceps Pushdown (Cable)" is our "Triceps Pushdown", as long as the equipment agrees.
  const last = key.split(' ').at(-1)!, kit = SUFFIX[last];
  const base = kit ? NAMES[key.slice(0, -last.length).trim()] : undefined;
  return base && kit!.every((k) => EXERCISES.find((e) => e.id === base)!.equipment.includes(k)) ? base : null;
}

function parseDate(s: string): Date | null {
  // Strong: 2024-01-31 18:05:12 · Hevy: 31 Jan 2024, 18:05
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?/);
  if (iso) return new Date(+iso[1]!, +iso[2]! - 1, +iso[3]!, +(iso[4] ?? 12), +(iso[5] ?? 0));
  const h = s.match(/^(\d{1,2}) (\w{3})\w* (\d{4})(?:, (\d{1,2}):(\d{2}))?/);
  const mon = h ? ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].indexOf(h[2]!.toLowerCase()) : -1;
  return h && mon >= 0 ? new Date(+h[3]!, mon, +h[1]!, +(h[4] ?? 12), +(h[5] ?? 0)) : null;
}

export interface ImportResult { workouts: Workout[]; sets: number; unmatched: { name: string; sets: number }[]; source: 'Strong' | 'Hevy' }

export function importCsv(text: string, strongUnits: Units): ImportResult {
  const rows = parseCsv(text.replace(/^\uFEFF/, ''));
  const head = (rows[0] ?? []).map((h) => h.trim().toLowerCase());
  const col = (...names: string[]) => head.findIndex((h) => names.includes(h));
  const hevy = col('exercise_title') >= 0;
  const c = hevy
    ? { date: col('start_time'), title: col('title'), ex: col('exercise_title'), kg: col('weight_kg'), lb: col('weight_lbs'), reps: col('reps'), sec: col('duration_seconds'), rpe: col('rpe'), type: col('set_type') }
    : { date: col('date'), title: col('workout name'), ex: col('exercise name'), kg: col('weight (kg)', 'weight'), lb: col('weight (lbs)', 'weight (lb)'), reps: col('reps'), sec: col('seconds'), rpe: col('rpe'), type: col('set order') };
  if (c.date < 0 || c.ex < 0 || c.reps < 0) throw new Error("This doesn't look like a Strong or Hevy export. Choose the CSV file from that app's export screen.");
  const plainWeight = !hevy && head[c.kg] === 'weight';

  const map = new Map<string, Workout>();
  const missing = new Map<string, number>();
  let sets = 0;
  for (const r of rows.slice(1)) {
    const when = parseDate((r[c.date] ?? '').trim());
    const name = (r[c.ex] ?? '').trim();
    const num = (i: number) => (i < 0 || !r[i]?.trim() ? null : Number(r[i]!.replace(',', '.')));
    if (!when || !name || Number.isNaN(when.getTime())) continue;
    const type = (r[c.type] ?? '').toLowerCase();
    if (/rest|note/.test(type)) continue;
    const id = matchName(name);
    if (!id) { missing.set(name, (missing.get(name) ?? 0) + 1); continue; }
    const timed = EXERCISES.find((e) => e.id === id)!.loadType === 'timed';
    const reps = timed ? num(c.sec) ?? num(c.reps) : num(c.reps);
    if (!reps || !Number.isFinite(reps) || reps <= 0 || reps > 3600) continue;
    let kg = num(c.kg);
    if (kg !== null && plainWeight) kg = fromUnits(kg, strongUnits);
    if (kg === null) { const lb = num(c.lb); kg = lb === null ? null : lb * LB; }
    if (kg !== null && (!Number.isFinite(kg) || kg < 0 || kg > 700)) continue;
    const rpe = num(c.rpe);

    const stamp = when.toISOString();
    // Stable ids make importing the same file twice harmless.
    const wid = `imp-${when.getTime().toString(36)}`;
    let w = map.get(wid);
    if (!w) {
      const p = (n: number) => String(n).padStart(2, '0');
      w = { id: wid, date: `${when.getFullYear()}-${p(when.getMonth() + 1)}-${p(when.getDate())}`, movedFrom: null, planId: null, planDayId: null, name: (r[c.title] ?? '').trim() || 'Workout', status: 'done', startedAt: stamp, completedAt: stamp, exercises: [], adaptations: [], source: 'import' };
      map.set(wid, w);
    }
    let x: WorkoutExercise | undefined = w.exercises.find((y) => y.exerciseId === id);
    if (!x) { x = { id: `${wid}-${w.exercises.length}`, exerciseId: id, rx: { exerciseId: id, sets: 0, repMin: 6, repMax: 12, restSec: 120, rir: 2 }, sets: [], reason: '', evidence: [], swappedFrom: null }; w.exercises.push(x); }
    const warm = /^w|warm/.test(type);
    const s: SetLog = { id: `${x.id}-${x.sets.length}`, kind: warm ? 'warmup' : 'work', targetKg: kg || null, targetReps: Math.round(reps), kg: kg || null, reps: Math.round(reps), rir: rpe !== null && rpe >= 5 && rpe <= 10 ? 10 - rpe : null, doneAt: stamp };
    x.sets.push(s);
    if (!warm) x.rx.sets++;
    sets++;
  }
  return { workouts: [...map.values()], sets, unmatched: [...missing].map(([name, n]) => ({ name, sets: n })).sort((a, b) => b.sets - a.sets), source: hevy ? 'Hevy' : 'Strong' };
}

/** Everything in one flat file. Leaving should be as easy as joining. */
export function exportCsv(workouts: Workout[], units: Units): string {
  const q = (s: string | number | null) => (s === null ? '' : /[",\n]/.test(String(s)) ? `"${String(s).replace(/"/g, '""')}"` : String(s));
  const name = new Map(EXERCISES.map((e) => [e.id, e.name]));
  const rows = [['date', 'workout', 'exercise', 'set', 'type', `weight_${units}`, 'reps_or_seconds', 'reps_in_reserve']];
  for (const w of workouts.filter((x) => x.status === 'done').sort((a, b) => a.date.localeCompare(b.date)))
    for (const x of w.exercises) x.sets.filter((s) => s.doneAt).forEach((s, i) => rows.push([w.date, w.name, name.get(x.exerciseId)!, String(i + 1), s.kind, s.kg === null ? '' : String(Math.round((units === 'lb' ? s.kg / LB : s.kg) * 100) / 100), String(s.reps ?? ''), s.rir === null ? '' : String(s.rir)]));
  return rows.map((r) => r.map(q).join(',')).join('\n');
}
