import { EXERCISES, getExercise } from '../content/exercises';
import { GOAL_LABEL, MUSCLE_LABEL } from '../content/labels';
import { insights, personalRecords, strengthTrend, weeklySeries } from './analytics';
import { remainingMinutes } from './duration';
import { completed, exerciseHistory } from './history';
import { assessRecovery, muscleSets, MUSCLES } from './recovery';
import { missedThisWeek } from './schedule';
import type { CheckIn, Exercise, Muscle, Plan, Profile, Workout } from './types';
import { addDays, formatLoad, weekStart } from './util';

export type CoachAction = { type: 'fit_time'; minutes: number } | { type: 'crowded' } | { type: 'easier' } | { type: 'reorganize' } | { type: 'swap'; exerciseId: string };
export interface CoachReply { text: string; action?: CoachAction; evidence?: string[] }
export interface CoachContext { profile: Profile; plan: Plan | null; workouts: Workout[]; checkins: CheckIn[]; today: string; session: Workout | null }

export const ACTION_LABEL = (a: CoachAction): string =>
  a.type === 'fit_time' ? `Fit it into ${a.minutes} minutes` : a.type === 'crowded' ? 'Avoid the busy stations' : a.type === 'easier' ? 'Lighten this session'
    : a.type === 'reorganize' ? 'Rearrange my week' : `Swap ${getExercise(a.exerciseId).name}`;

const words = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(Boolean);
const ALIAS: Record<string, string> = { bench: 'bench_press', squat: 'back_squat', squats: 'back_squat', deadlift: 'deadlift', deadlifts: 'deadlift', ohp: 'ohp', rdl: 'rdl', pullups: 'pull_up', chinups: 'chin_up', pushups: 'push_up', curls: 'db_curl', rows: 'barbell_row' };

export function findExercise(text: string, prefer: string[] = []): Exercise | null {
  const w = words(text);
  let best: { e: Exercise; s: number } | null = null;
  for (const e of EXERCISES) {
    const n = words(e.name);
    const hit = n.filter((x) => w.includes(x) || w.includes(`${x}s`) || w.includes(x.replace(/s$/, ''))).length;
    if (!hit) continue;
    const s = hit / n.length + hit * 0.35 + (prefer.includes(e.id) ? 0.5 : 0);
    if ((hit >= 2 || hit === n.length || prefer.includes(e.id)) && (!best || s > best.s)) best = { e, s };
  }
  if (best) return best.e;
  const alias = w.map((x) => ALIAS[x]).find(Boolean);
  return alias ? getExercise(alias) : null;
}

/** Deterministic answers from the person's own log. No network, no generated text, clearly labelled in the UI. */
export function answerLocally(q: string, c: CoachContext): CoachReply {
  const t = q.toLowerCase();
  const has = (...r: RegExp[]) => r.some((x) => x.test(t));
  const u = c.profile.units;
  const ids = c.session?.exercises.map((x) => x.exerciseId) ?? [];
  const ex = findExercise(q, ids);

  if (has(/\bpain|hurts?\b|injur|dizz|chest (?:pain|tight)|numb|faint/))
    return { text: "Stop the exercise that causes it, and don't train through pain. I can't assess injuries. If it's sharp, getting worse or not settling, see a doctor or physio. Chest pain, fainting or trouble breathing needs emergency care now." };

  const mins = t.match(/(\d{1,3})\s*(?:-|\s)?(?:min|m\b)/);
  if (mins || has(/short on time|not much time|in a (?:rush|hurry)|half an hour/)) {
    const minutes = Math.min(180, Math.max(10, mins ? Number(mins[1]) : 30));
    if (!c.session) return { text: 'There is no session today to shorten. Start one from the Plan tab and I can fit it to your time.' };
    return { text: `Today's session has about ${remainingMinutes(c.session)} minutes left. I can fit it into ${minutes} by keeping the main lifts and trimming the smaller work first.`, action: { type: 'fit_time', minutes } };
  }
  if (has(/crowd|busy|packed|queue|full gym/)) return c.session ? { text: "I can move you away from the stations people usually queue for and keep exercises that share equipment together.", action: { type: 'crowded' } } : { text: "There's no session today to adjust." };
  if (has(/taken|occupied|broken|swap|replace|alternative|instead of|can'?t use/)) {
    const target = ex && ids.includes(ex.id) ? ex : null;
    if (target) return { text: `I can find a replacement for ${target.name} that keeps the same purpose.`, action: { type: 'swap', exerciseId: target.id } };
    return { text: ids.length ? `Which exercise? Today you have ${ids.map((i) => getExercise(i).name).join(', ')}.` : 'Open an exercise in the Library to see its alternatives, or start a session and tap Swap.' };
  }
  if (has(/tired|exhaust|sleep|slept|sore|recover|fatigue|rest day/)) {
    const r = assessRecovery(c.workouts, c.checkins, c.today);
    const f = r.factors.map((x) => `${x.label}: ${x.detail}`);
    if (has(/tired|exhaust|sore|slept bad|no sleep/) && c.session && !r.pain) return { text: `${r.checkedInToday ? `${r.title}. ${r.advice}` : 'A lighter session still counts.'} I can take about 10% off the weights and drop a set from the longer exercises.`, action: { type: 'easier' }, evidence: f };
    return { text: `${r.title}. ${r.advice}`, evidence: f };
  }
  if (has(/missed|skipp|behind|reorgani|rearrange|move my|fell off/)) {
    const m = missedThisWeek(c.workouts, c.today);
    return m.length ? { text: `${m.map((w) => w.name).join(' and ')} can still fit. I'll look for the best days left this week.`, action: { type: 'reorganize' } } : { text: 'Nothing to catch up on this week. Your schedule is on track.' };
  }
  if (has(/\bprs?\b|record|best lift|strongest/)) {
    const p = personalRecords(c.workouts).slice(0, 4);
    return p.length ? { text: `Your most recent records: ${p.map((x) => `${getExercise(x.exerciseId).name} ${x.kg ? `${formatLoad(x.kg, u)} × ` : ''}${x.reps}`).join(', ')}.`, evidence: p.map((x) => `${x.date}: ${getExercise(x.exerciseId).name}`) } : { text: 'No records yet. The first time you do a lift sets the baseline. Beat it once and it shows up here.' };
  }
  if (has(/why/) && ex) {
    const x = c.session?.exercises.find((y) => y.exerciseId === ex.id);
    if (x) return { text: x.reason, evidence: x.evidence };
  }
  if (has(/plateau|stuck|stall|not (?:improving|progressing|getting)/) && !ex) {
    const i = insights(c.workouts, c.profile, c.today).find((x) => x.id.startsWith('flat:'));
    return i ? { text: `${i.title}. ${i.body} ${i.next}`, evidence: i.evidence } : { text: 'Nothing in your log looks stuck. I need at least four sessions of a lift over three weeks before I call it a plateau.' };
  }
  if (ex && !has(/how (?:do|to)|form|technique/)) {
    const h = exerciseHistory(c.workouts, ex.id);
    if (!h.length) return { text: `You haven't logged ${ex.name} yet, so I can't say how it's going.` };
    const tr = strengthTrend(h);
    const last = h[0]!.sets.map((s) => (s.kg ? `${formatLoad(s.kg, u, false)}×${s.reps}` : `${s.reps}`)).join(', ');
    const verdict = !tr || tr.status === 'early' ? `That's ${h.length} session${h.length > 1 ? 's' : ''} so far, too few to call a trend.`
      : `Your estimated max is ${tr.status === 'up' ? 'rising' : tr.status === 'down' ? 'slipping' : 'holding steady'}: ${formatLoad(Math.round(tr.first), u)} to ${formatLoad(Math.round(tr.last), u)} over ${tr.spanDays} days.`;
    return { text: `Last time on ${ex.name} (${h[0]!.date}): ${last}${h[0]!.topKg ? ` ${u}` : ''}. ${verdict}`, evidence: h.slice(0, 4).map((s) => `${s.date}: ${s.best1rm ? `est. max ${formatLoad(Math.round(s.best1rm), u)}` : `${s.sets.length} sets`}`) };
  }
  if (ex) return { text: `${ex.name}: ${ex.instructions.join(' ')} Watch out for: ${ex.mistakes.join('; ').toLowerCase()}.` };
  const muscle = MUSCLES.find((m) => t.includes(MUSCLE_LABEL[m].toLowerCase()) || t.includes(m.replace('_', ' ')));
  if (muscle || has(/volume|sets|balance/)) {
    const from = addDays(weekStart(c.today), -7), to = addDays(from, 6);
    const s = muscleSets(c.workouts, from, to);
    const show = muscle ? [muscle] : (['chest', 'upper_back', 'lats', 'quads', 'hamstrings', 'glutes'] as Muscle[]);
    return { text: `Last week: ${show.map((m) => `${MUSCLE_LABEL[m].toLowerCase()} ${s[m]} hard sets`).join(', ')}. Secondary muscles count as half a set.` };
  }
  if (has(/today|workout|session|what should i|train/)) {
    if (!c.session) return { text: 'Today is a rest day in your plan. You can start any session from the Plan tab if you feel like training.' };
    return { text: `${c.session.name}, about ${remainingMinutes(c.session)} minutes: ${c.session.exercises.map((x) => { const s = x.sets.find((y) => y.kind === 'work'); return `${getExercise(x.exerciseId).name}${s?.targetKg ? ` at ${formatLoad(s.targetKg, u)}` : ''}`; }).join(', ')}.` };
  }
  if (has(/progress|doing|how am i|week/)) {
    const i = insights(c.workouts, c.profile, c.today)[0];
    const w = weeklySeries(c.workouts, c.today, c.profile.trainingDays.length, 2);
    return { text: `${w[1]!.done} of ${w[1]!.planned} sessions this week, ${w[0]!.done} last week. ${i ? `${i.title}. ${i.next}` : completed(c.workouts).length < 2 ? 'Log a couple of sessions and I can start spotting trends.' : 'Steady so far, with nothing to flag.'}`, evidence: i?.evidence };
  }
  if (has(/goal|plan/)) return { text: `Your goal is to ${GOAL_LABEL[c.profile.goal].toLowerCase()}. ${c.plan?.rationale.join(' ') ?? ''}` };
  return { text: "I can answer that kind of question with the full AI coach. On your phone I can already tell you about today's session, any lift, your records, recovery and weekly sets, or adjust today's workout." };
}

/** Compact snapshot for the cloud coach. Everything is already in display units, and no name or email is included. */
export function coachSnapshot(c: CoachContext) {
  const u = c.profile.units;
  const kg = (v: number | null) => (v === null ? null : Number(formatLoad(v, u, false)));
  const name = (id: string) => getExercise(id).name;
  const recent = completed(c.workouts).slice(-8).reverse();
  const ids = [...new Set(recent.flatMap((w) => w.exercises.map((x) => x.exerciseId)))];
  const r = assessRecovery(c.workouts, c.checkins, c.today);
  return {
    today: c.today, units: u,
    profile: { goal: c.profile.goal, level: c.profile.level, daysPerWeek: c.profile.trainingDays.length, sessionMinutes: c.profile.sessionMinutes, focus: c.profile.focus },
    plan: c.plan && { name: c.plan.name, days: c.plan.days.map((d) => ({ name: d.name, exercises: d.items.map((i) => `${name(i.exerciseId)} ${i.sets}x${i.repMin}-${i.repMax}`) })) },
    todaySession: c.session && { name: c.session.name, status: c.session.status, minutesLeft: remainingMinutes(c.session), exercises: c.session.exercises.map((x) => ({ id: x.exerciseId, name: name(x.exerciseId), sets: x.sets.filter((s) => s.kind === 'work').map((s) => ({ targetLoad: kg(s.targetKg), targetReps: s.targetReps, load: kg(s.kg), reps: s.reps })), why: x.reason })) },
    recentSessions: recent.map((w) => ({ date: w.date, name: w.name, exercises: w.exercises.map((x) => `${name(x.exerciseId)}: ${x.sets.filter((s) => s.kind === 'work' && s.doneAt).map((s) => `${s.kg ? `${kg(s.kg)}x` : ''}${s.reps}${s.rir !== null ? `@${s.rir}RIR` : ''}`).join(', ')}`) })),
    trends: ids.map((id) => ({ id, t: strengthTrend(exerciseHistory(c.workouts, id)) })).filter((x) => x.t).slice(0, 14).map(({ id, t }) => ({ lift: name(id), status: t!.status, sessions: t!.sessions, days: t!.spanDays, estMaxFirst: kg(Math.round(t!.first)), estMaxLast: kg(Math.round(t!.last)) })),
    records: personalRecords(c.workouts).slice(0, 6).map((p) => ({ date: p.date, lift: name(p.exerciseId), load: kg(p.kg), reps: p.reps })),
    weeklySets: Object.fromEntries(Object.entries(muscleSets(c.workouts, addDays(c.today, -6), c.today)).filter(([, v]) => v > 0)),
    weeks: weeklySeries(c.workouts, c.today, c.profile.trainingDays.length, 5).map((w) => ({ start: w.start, done: w.done, planned: w.planned })),
    missedThisWeek: missedThisWeek(c.workouts, c.today).map((w) => w.name),
    recovery: { status: r.band, factors: r.factors.map((f) => `${f.label}: ${f.detail}`) },
  };
}
