import { create } from 'zustand';
import { cancelRestAlert, scheduleRestAlert } from '@/services/restTimer';
import { hush, play, say, spokenTime } from '@/services/sound';

interface Rest { workoutId: string | null; setId: string | null; endsAt: number; total: number; next: string }
/** Wall-clock based, so it stays right after the phone sleeps or you leave the screen. */
export const useRest = create<Rest>(() => ({ workoutId: null, setId: null, endsAt: 0, total: 0, next: '' }));

let cues: ReturnType<typeof setTimeout>[] = [];
const clearCues = () => { cues.forEach(clearTimeout); cues = []; };
function planCues(endsAt: number, next: string) {
  clearCues();
  const at = (left: number, f: () => void) => {
    const due = endsAt - left * 1000, wait = due - Date.now();
    // Timers can fire late after the phone sleeps. A late countdown is worse than none.
    if (wait > 0) cues.push(setTimeout(() => { if (Date.now() - due < 900) f(); }, wait));
  };
  if (endsAt - Date.now() > 20_000) at(10, () => say('10 seconds'));
  for (const s of [3, 2, 1]) at(s, () => play('tick'));
  at(0, () => { play('done'); say(`Rest over. ${next}`); });
}
export function startRest(workoutId: string, setId: string, seconds: number, next: string) {
  const endsAt = Date.now() + seconds * 1000;
  useRest.setState({ workoutId, setId, endsAt, total: seconds, next });
  play('start'); say(`Rest. ${spokenTime(seconds)}.`);
  planCues(endsAt, next);
  void scheduleRestAlert(seconds, next).catch(() => {});
}
export function extendRest(s: number) {
  const r = useRest.getState();
  const endsAt = Math.max(Date.now(), r.endsAt) + s * 1000;
  useRest.setState({ endsAt, total: r.total + s });
  play('start'); say(`${spokenTime(s)} more`);
  planCues(endsAt, r.next);
  void scheduleRestAlert((endsAt - Date.now()) / 1000, r.next).catch(() => {});
}
export function stopRest() { clearCues(); hush(); useRest.setState({ workoutId: null, setId: null }); void cancelRestAlert(); }
