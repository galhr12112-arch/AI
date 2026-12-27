import { create } from 'zustand';
import { cancelRestAlert, scheduleRestAlert } from '@/services/restTimer';

interface Rest { workoutId: string | null; setId: string | null; endsAt: number; total: number; next: string }
/** Wall-clock based, so it stays right after the phone sleeps or you leave the screen. */
export const useRest = create<Rest>(() => ({ workoutId: null, setId: null, endsAt: 0, total: 0, next: '' }));
export function startRest(workoutId: string, setId: string, seconds: number, next: string) {
  useRest.setState({ workoutId, setId, endsAt: Date.now() + seconds * 1000, total: seconds, next });
  void scheduleRestAlert(seconds, next).catch(() => {});
}
export function extendRest(s: number) {
  const r = useRest.getState();
  const endsAt = Math.max(Date.now(), r.endsAt) + s * 1000;
  useRest.setState({ endsAt, total: r.total + s });
  void scheduleRestAlert((endsAt - Date.now()) / 1000, r.next).catch(() => {});
}
export function stopRest() { useRest.setState({ workoutId: null, setId: null }); void cancelRestAlert(); }
