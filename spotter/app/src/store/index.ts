import { AppState } from 'react-native';
import { create } from 'zustand';
import { DEV_TOOLS, DOWNLOAD, cloudEnabled, FREE_SMART_ACTIONS_PER_WEEK } from '@/config';
import type { Adaptation } from '@/engine/adapt';
import { generatePlan } from '@/engine/plan';
import { applyReorg, materializeWeek, type Reorg } from '@/engine/schedule';
import { buildExercises, plannedWorkout } from '@/engine/session';
import type { CheckIn, Gym, Plan, PlanDay, Profile, Workout } from '@/engine/types';
import { addDays, dateKey, uid, weekStart } from '@/engine/util';
import { setAnalytics } from '@/services/analytics';
import { report } from '@/services/monitoring';
import { purchases } from '@/services/purchases';
import { remote, supabase } from '@/services/supabase';
import type { Collection, Doc } from './docs';
import { loadSound, saveSound } from '@/services/sound';
import { storage } from './storage';
import { syncOnce } from './sync';

export type SyncState = 'local' | 'idle' | 'syncing' | 'error';
interface Usage { id: string; smart: number }

interface State {
  ready: boolean;
  loadError: boolean;
  today: string;
  profile: Profile | null;
  gyms: Gym[];
  plan: Plan | null;
  workouts: Workout[];
  checkins: CheckIn[];
  usage: Usage[];
  pro: boolean;
  devPro: boolean;
  user: { id: string; email: string | null } | null;
  sync: SyncState;
  lastSynced: number | null;
  undo: { workoutId: string; before: Workout; label: string } | null;
}

export const useStore = create<State>(() => ({
  ready: false, loadError: false, today: dateKey(new Date()), profile: null, gyms: [], plan: null, workouts: [], checkins: [], usage: [],
  pro: false, devPro: false, user: null, sync: cloudEnabled ? 'idle' : 'local', lastSynced: null, undo: null,
}));
const { getState: get, setState: set } = useStore;

// ── Documents: every change updates memory first, then disk, then the cloud when there is one.
let docs = new Map<string, Doc>();
const k = (c: Collection, id: string) => `${c}/${id}`;
const list = <T,>(c: Collection) => [...docs.values()].filter((d) => d.collection === c && !d.deleted).map((d) => d.data as T);

function project() {
  set({
    profile: list<Profile>('profile')[0] ?? null,
    gyms: list<Gym>('gym'),
    plan: list<Plan & { docId?: string }>('plan')[0] ?? null,
    workouts: list<Workout>('workout'),
    checkins: list<CheckIn>('checkin'),
    usage: list<Usage>('usage'),
  });
}
let writes: Promise<unknown> = Promise.resolve();
const persist = (changed: Doc[]) => { writes = writes.then(() => storage.put(changed)).catch((e) => report(e, 'storage.put')); return writes; };

type Change = { c: Collection; id: string; data: unknown } | { c: Collection; id: string; remove: true };
function write(changes: Change[]) {
  if (!changes.length) return;
  const changed = changes.map((ch): Doc => {
    // Always moves forward, even if the phone's clock steps back.
    const updatedAt = Math.max(Date.now(), (docs.get(k(ch.c, ch.id))?.updatedAt ?? 0) + 1);
    return { collection: ch.c, id: ch.id, data: 'remove' in ch ? {} : ch.data, updatedAt, deleted: 'remove' in ch, dirty: true };
  });
  docs = new Map(docs);
  for (const d of changed) docs.set(k(d.collection, d.id), d);
  project();
  void persist(changed);
  scheduleSync();
}
export const flush = () => writes;

// ── Sync
let syncTimer: ReturnType<typeof setTimeout> | null = null;
let syncing: Promise<void> | null = null;
function scheduleSync() {
  if (!get().user) return;
  if (syncTimer) clearTimeout(syncTimer);
  syncTimer = setTimeout(() => void syncNow(), 2500);
}
export function syncNow(): Promise<void> {
  const user = get().user;
  if (!supabase || !user) return Promise.resolve();
  return (syncing ??= (async () => {
    set({ sync: 'syncing' });
    try {
      await writes;
      const { changed } = await syncOnce(storage, remote, user.id, () => [...docs.values()]);
      const keep: Doc[] = [];
      docs = new Map(docs);
      for (const d of changed) {
        const live = docs.get(k(d.collection, d.id));
        if (live && live.dirty && live.updatedAt > d.updatedAt && !(d.collection === 'profile' || d.collection === 'plan')) keep.push(live);
        else docs.set(k(d.collection, d.id), d);
      }
      if (keep.length) await persist(keep);
      if (changed.length) { project(); ensureWeek(); }
      set({ sync: 'idle', lastSynced: Date.now() });
    } catch (e) {
      set({ sync: 'error' }); // stays queued on the phone and is retried on the next change or app open
      report(e, 'sync');
    } finally { syncing = null; }
  })());
}

// ── Startup
export async function boot() {
  try {
    await storage.init();
    docs = new Map((await storage.all()).map((d) => [k(d.collection, d.id), d]));
    project();
    set({ devPro: DEV_TOOLS && (await storage.getMeta('devPro')) === '1' });
    await loadSound();
    setAnalytics(!!get().profile?.analyticsOptIn);
    ensureWeek();
    set({ ready: true });
  } catch (e) { report(e, 'boot'); set({ ready: true, loadError: true }); return; }

  AppState.addEventListener('change', (s) => { if (s === 'active') { refreshToday(); void syncNow(); } });
  setInterval(refreshToday, 60_000);

  purchases.init((pro) => set({ pro })).catch((e) => report(e, 'purchases.init'));
  if (supabase) {
    supabase.auth.onAuthStateChange((_event, session) => {
      const u = session?.user ? { id: session.user.id, email: session.user.email ?? null } : null;
      if (u?.id === get().user?.id) return;
      // Supabase advises against awaiting other client calls inside this callback.
      setTimeout(() => {
        set({ user: u });
        purchases.identify(u?.id ?? null).catch((e) => report(e, 'purchases.identify'));
        if (u) void syncNow();
      }, 0);
    });
  }
}
function refreshToday() {
  const today = dateKey(new Date());
  if (today !== get().today) { set({ today }); ensureWeek(); }
}

/** Keeps this week and next week on the calendar, and quietly closes out past weeks. */
function ensureWeek() {
  const { plan, profile, workouts, today } = get();
  if (!plan || !profile) return;
  const monday = weekStart(today);
  const stale = workouts.filter((w) => w.status === 'planned' && w.date < monday).map((w): Change => ({ c: 'workout', id: w.id, data: { ...w, status: 'skipped' } }));
  const planDate = dateKey(new Date(plan.createdAt));
  const fresh = [monday, addDays(monday, 7)].flatMap((m) => materializeWeek(plan, profile, workouts, m, planDate > m ? planDate : m))
    // A new plan made after today's training shouldn't ask for a second session today.
    .filter((f) => !workouts.some((w) => w.date === f.date && (w.status === 'done' || w.status === 'active') && w.planId !== plan.id));
  write([...stale, ...fresh.map((w): Change => ({ c: 'workout', id: w.id, data: w }))]);
}

// ── Actions
export const buildCtx = () => ({ workouts: get().workouts, today: get().today, units: get().profile!.units });
export const activeGym = (s: Pick<State, 'gyms' | 'profile'> = get()) => s.gyms.find((g) => g.id === s.profile?.activeGymId) ?? s.gyms[0] ?? null;

export function completeOnboarding(profile: Profile, gym: Gym, plan: Plan) {
  write([{ c: 'profile', id: 'me', data: profile }, { c: 'gym', id: gym.id, data: gym }, { c: 'plan', id: 'active', data: plan }]);
  ensureWeek();
}
export function updateProfile(patch: Partial<Profile>) {
  const p = get().profile; if (!p) return;
  write([{ c: 'profile', id: 'me', data: { ...p, ...patch } }]);
  if ('analyticsOptIn' in patch) setAnalytics(!!patch.analyticsOptIn);
}
export const saveGym = (g: Gym) => write([{ c: 'gym', id: g.id, data: g }]);
export const removeGym = (id: string) => write([{ c: 'gym', id, remove: true }]);

function replacePlan(plan: Plan) {
  const { today, workouts } = get();
  // Untouched future sessions belong to the old plan. Anything started or finished is history and stays.
  const drop = workouts.filter((w) => w.status === 'planned' && w.date >= weekStart(today)).map((w): Change => ({ c: 'workout', id: w.id, remove: true }));
  write([...drop, { c: 'plan', id: 'active', data: plan }]);
  ensureWeek();
}
export function regeneratePlan(patch: Partial<Profile> = {}) {
  if (Object.keys(patch).length) updateProfile(patch);
  const p = get().profile!, g = activeGym()!;
  replacePlan(generatePlan(p, g));
}
export function savePlanDay(day: PlanDay) {
  const plan = get().plan; if (!plan) return;
  const touched = get().workouts.filter((w) => w.planDayId === day.id && w.status === 'planned').map((w): Change => ({ c: 'workout', id: w.id, data: { ...w, name: day.name, exercises: [], adaptations: [] } }));
  write([{ c: 'plan', id: 'active', data: { ...plan, days: plan.days.map((d) => (d.id === day.id ? day : d)) } }, ...touched]);
}

export const saveWorkout = (w: Workout) => write([{ c: 'workout', id: w.id, data: w }]);
export const deleteWorkout = (id: string) => write([{ c: 'workout', id, remove: true }]);
export const moveWorkout = (w: Workout, date: string) => saveWorkout({ ...w, date, movedFrom: w.movedFrom ?? w.date });

/** A planned session with targets worked out from the latest history. */
export function hydrate(w: Workout): Workout {
  if (w.exercises.length || w.status !== 'planned') return w;
  const day = get().plan?.days.find((d) => d.id === w.planDayId);
  return day ? { ...w, exercises: buildExercises(day.items, buildCtx()) } : w;
}
export function startWorkout(w: Workout): Workout {
  const full = hydrate(w);
  const { today } = get();
  const started: Workout = { ...full, status: 'active', startedAt: full.startedAt ?? new Date().toISOString(), date: today, movedFrom: full.movedFrom ?? (full.date !== today ? full.date : null) };
  saveWorkout(started);
  return started;
}
export function startPlanDay(day: PlanDay): Workout {
  const { plan, today, workouts } = get();
  const existing = workouts.find((w) => w.planDayId === day.id && w.status === 'planned' && w.date >= weekStart(today) && w.date <= addDays(weekStart(today), 6));
  return startWorkout(existing ?? plannedWorkout(day, plan!.id, today));
}
export function startEmpty(): Workout {
  const w: Workout = { id: uid(), date: get().today, movedFrom: null, planId: null, planDayId: null, name: 'Open session', status: 'active', startedAt: new Date().toISOString(), completedAt: null, exercises: [], adaptations: [], source: 'spotter' };
  saveWorkout(w);
  return w;
}
export function finishWorkout(w: Workout): Workout {
  const exercises = w.exercises.map((x) => ({ ...x, sets: x.sets.filter((s) => s.doneAt) })).filter((x) => x.sets.length);
  const done: Workout = { ...w, exercises, status: 'done', completedAt: new Date().toISOString() };
  saveWorkout(done);
  if (get().undo?.workoutId === w.id) set({ undo: null });
  return done;
}
/** Stop without saving. A planned session goes back on the calendar, and nothing is lost by changing your mind. */
export function discardWorkout(w: Workout) {
  if (w.planDayId) saveWorkout({ ...w, status: 'planned', startedAt: null, exercises: [], adaptations: [] });
  else deleteWorkout(w.id);
}
export function applyAdaptation(before: Workout, a: Adaptation, label: string) {
  set({ undo: { workoutId: before.id, before, label } });
  saveWorkout({ ...a.workout, adaptations: [...before.adaptations, label] });
}
export function undoAdaptation() {
  const u = get().undo; if (!u) return;
  const cur = get().workouts.find((w) => w.id === u.workoutId);
  // Keep anything logged since the change.
  const logged = cur?.exercises.filter((x) => x.sets.some((s) => s.doneAt) && !u.before.exercises.some((y) => y.exerciseId === x.exerciseId)) ?? [];
  const exercises = u.before.exercises.map((x) => cur?.exercises.find((y) => y.id === x.id && y.sets.some((s) => s.doneAt)) ?? x);
  saveWorkout({ ...u.before, exercises: [...logged, ...exercises] });
  set({ undo: null });
}
export const dismissUndo = () => set({ undo: null });
export const reorganize = (r: Reorg) => write(applyReorg(get().workouts, r).map((w): Change => ({ c: 'workout', id: w.id, data: w })));
export const skipWorkouts = (ids: string[]) => write(get().workouts.filter((w) => ids.includes(w.id)).map((w): Change => ({ c: 'workout', id: w.id, data: { ...w, status: 'skipped' } })));
/** Replaces everything with a backup made by "Export everything". Throws before changing anything if the file isn't one. */
export async function restoreBackup(text: string): Promise<number> {
  const bad = () => new Error('That isn’t a backup from this app.');
  let b: any;
  try { b = JSON.parse(text); } catch { throw bad(); }
  const rows = (x: unknown): { id: string }[] => { if (!Array.isArray(x) || x.some((v) => typeof v?.id !== 'string')) throw bad(); return x; };
  if (!b || typeof b.profile?.goal !== 'string' || !Array.isArray(b.profile.trainingDays) || (b.plan && !Array.isArray(b.plan.days))) throw bad();
  const gyms = rows(b.gyms), workouts = rows(b.workouts), checkins = rows(b.checkins);
  if (workouts.some((w: any) => !Array.isArray(w.exercises) || typeof w.date !== 'string')) throw bad();
  const next: Change[] = [
    { c: 'profile', id: 'me', data: b.profile }, ...(b.plan ? [{ c: 'plan' as const, id: 'active', data: b.plan }] : []),
    ...gyms.map((d) => ({ c: 'gym' as const, id: d.id, data: d })), ...workouts.map((d) => ({ c: 'workout' as const, id: d.id, data: d })), ...checkins.map((d) => ({ c: 'checkin' as const, id: d.id, data: d })),
  ];
  const keep = new Set(next.map((n) => k(n.c, n.id)));
  const gone = [...docs.values()].filter((d) => !d.deleted && d.collection !== 'usage' && !keep.has(k(d.collection, d.id))).map((d): Change => ({ c: d.collection, id: d.id, remove: true }));
  write([...gone, ...next]);
  ensureWeek();
  await flush();
  return (workouts as Workout[]).filter((w) => w.status === 'done').length;
}
export const saveCheckIn = (c: CheckIn) => write([{ c: 'checkin', id: c.id, data: c }]);
export const importWorkouts = (ws: Workout[]) => {
  write(ws.map((w): Change => ({ c: 'workout', id: w.id, data: w })));
  // Imported history changes every target, so sessions that haven't started are recalculated on open.
  write(get().workouts.filter((w) => w.status === 'planned' && w.exercises.length && !w.adaptations.length).map((w): Change => ({ c: 'workout', id: w.id, data: { ...w, exercises: [] } })));
};

// ── Pro
export const isPro = (s: State) => DOWNLOAD || s.pro || s.devPro;
export const smartLeft = (s: State) => isPro(s) ? Infinity : Math.max(0, FREE_SMART_ACTIONS_PER_WEEK - (s.usage.find((u) => u.id === weekStart(s.today))?.smart ?? 0));
export function consumeSmart(): boolean {
  const s = get();
  if (isPro(s)) return true;
  if (smartLeft(s) <= 0) return false;
  const id = weekStart(s.today);
  write([{ c: 'usage', id, data: { id, smart: (s.usage.find((u) => u.id === id)?.smart ?? 0) + 1 } }]);
  return true;
}
/** Development and browser preview only. Kept out of store builds by the DEV_TOOLS check in boot and here. */
export async function setDevPro(on: boolean) { if (!DEV_TOOLS) return; await storage.setMeta('devPro', on ? '1' : null); set({ devPro: on }); }

// ── Account and data
export async function resetLocal() {
  await writes;
  await storage.clear();
  await saveSound(); // whether this phone is muted isn't training data
  docs = new Map();
  project();
  set({ undo: null, devPro: false, lastSynced: null });
}
export const unsyncedCount = () => [...docs.values()].filter((d) => d.dirty).length;
export async function signOut() {
  await supabase?.auth.signOut().catch((e) => report(e, 'signOut'));
  set({ user: null });
  await resetLocal();
}
/** `appleCode` lets the server revoke Sign in with Apple. */
export async function deleteAccount(appleCode?: string) {
  if (!supabase) return;
  const { error } = await supabase.functions.invoke('delete-account', { method: 'POST', body: { appleCode } });
  if (error) throw error;
  await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
  set({ user: null });
  await resetLocal();
}
