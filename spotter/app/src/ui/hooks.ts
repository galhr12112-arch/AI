import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { getExercise } from '@/content/exercises';
import { DAY_LONG } from '@/content/labels';
import type { Exercise, SetLog, Units, Workout } from '@/engine/types';
import { daysBetween, formatLoad, parseKey, weekday } from '@/engine/util';
import { consumeSmart, useStore } from '@/store';

export function useNow(ms = 1000, on = true) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { if (!on) return; setNow(Date.now()); const t = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(t); }, [ms, on]);
  return now;
}
export const useUnits = (): Units => useStore((s) => s.profile?.units ?? 'kg');
/** Goes back, or home when a screen was opened directly. */
export const back = () => (router.canGoBack() ? router.back() : router.replace('/today'));
/** Runs a Pro-tier action if there's an allowance left, otherwise explains what Pro is. */
export const smart = (run: () => void) => { if (consumeSmart()) run(); else router.push('/paywall?from=limit'); };

export const clock = (s: number) => { const t = Math.max(0, Math.round(s)); const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), x = String(t % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`; };
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const longDate = (k: string) => { const d = parseKey(k); return `${DAY_LONG[weekday(k)]}, ${MONTHS[d.getMonth()]} ${d.getDate()}`; };
export const mediumDate = (k: string) => { const d = parseKey(k); return `${MONTHS[d.getMonth()]!.slice(0, 3)} ${d.getDate()}, ${d.getFullYear()}`; };
export const relDay = (k: string, today: string) => { const n = daysBetween(today, k); return n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : n === -1 ? 'Yesterday' : Math.abs(n) < 7 ? DAY_LONG[weekday(k)]! : mediumDate(k); };
export const greeting = (d = new Date()) => (d.getHours() < 5 ? 'Good evening' : d.getHours() < 12 ? 'Good morning' : d.getHours() < 18 ? 'Good afternoon' : 'Good evening');
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function setText(s: Pick<SetLog, 'kg' | 'reps'>, e: Exercise, u: Units) {
  const r = e.loadType === 'timed' ? `${s.reps} s` : `${s.reps}`;
  if (e.loadType === 'timed') return s.kg ? `${formatLoad(s.kg, u)} for ${r}` : r;
  if (!s.kg) return `${r} reps`;
  return e.loadType === 'assisted' ? `${formatLoad(s.kg, u)} assist × ${r}` : e.loadType === 'bodyweight' ? `+${formatLoad(s.kg, u)} × ${r}` : `${formatLoad(s.kg, u)} × ${r}`;
}
export const repRange = (rx: { repMin: number; repMax: number; exerciseId: string }) => { const t = getExercise(rx.exerciseId).loadType === 'timed'; return `${rx.repMin === rx.repMax ? rx.repMin : `${rx.repMin}–${rx.repMax}`}${t ? ' s' : ''}`; };
export const sessionMinutes = (w: Workout) => (w.startedAt && w.completedAt && w.source !== 'import' ? Math.round((Date.parse(w.completedAt) - Date.parse(w.startedAt)) / 60000) : null);
/** Engine text uses ISO dates; people don't. */
export const humanDates = (s: string) => s.replace(/\b(\d{4}-\d{2}-\d{2})\b/g, (d) => mediumDate(d).replace(`, ${new Date().getFullYear()}`, ''));
/** Keeps the screen on while mounted. The library hook throws if a screen closes before the lock is granted. */
export function useAwake(tag: string) {
  useEffect(() => { const p = activateKeepAwakeAsync(tag).catch(() => {}); return () => void p.then(() => deactivateKeepAwake(tag)).catch(() => {}); }, [tag]);
}
