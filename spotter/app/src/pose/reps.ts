/**
 * Counts reps from one joint angle. Pure and deterministic, so it can be tested on synthetic motion.
 * It has NOT been validated on real people, which is why the feature is labelled experimental.
 */
export type Side = 'left' | 'right';
export interface Landmark { x: number; y: number; visibility: number }
interface Rule { joints: [number, number, number]; /** Angle when the working joint is extended / flexed enough. */ open: number; closed: number; cue: string }

// BlazePose landmark indices for the left side; the right side is +1.
const KNEE: [number, number, number] = [23, 25, 27], HIP: [number, number, number] = [11, 23, 25], ELBOW: [number, number, number] = [11, 13, 15];
export const RULES: Record<string, Rule> = {
  bw_squat: { joints: KNEE, open: 155, closed: 105, cue: 'Stand side-on with your whole body in frame' },
  goblet_squat: { joints: KNEE, open: 155, closed: 105, cue: 'Stand side-on with your whole body in frame' },
  back_squat: { joints: KNEE, open: 155, closed: 105, cue: 'Place the phone side-on, at hip height' },
  front_squat: { joints: KNEE, open: 155, closed: 105, cue: 'Place the phone side-on, at hip height' },
  push_up: { joints: ELBOW, open: 150, closed: 100, cue: 'Place the phone side-on, near the floor' },
  db_curl: { joints: ELBOW, open: 145, closed: 65, cue: 'Stand side-on, working arm towards the camera' },
  rdl: { joints: HIP, open: 160, closed: 115, cue: 'Stand side-on with your whole body in frame' },
};
export function angle(a: Landmark, b: Landmark, c: Landmark) {
  const v = Math.atan2(c.y - b.y, c.x - b.x) - Math.atan2(a.y - b.y, a.x - b.x);
  const d = Math.abs((v * 180) / Math.PI);
  return d > 180 ? 360 - d : d;
}
export interface CounterState { count: number; phase: 'start' | 'open' | 'closed'; smooth: number | null; closedAt: number; lastRepAt: number; lost: number }
export const newCounter = (): CounterState => ({ count: 0, phase: 'start', smooth: null, closedAt: 0, lastRepAt: -1e9, lost: 0 });
const MIN_REP_MS = 500, VISIBLE = 0.6, LOST_FRAMES = 15;

export function step(s: CounterState, rule: Rule, lm: Landmark[] | null, t: number): CounterState & { tracking: boolean } {
  const quality = (off: number) => (lm ? Math.min(...rule.joints.map((j) => lm[j + off]?.visibility ?? 0)) : 0);
  const off = quality(0) >= quality(1) ? 0 : 1;
  if (!lm || quality(off) < VISIBLE) {
    const lost = s.lost + 1;
    // After a real gap we can't know what happened, so start the current rep again instead of guessing.
    return { ...s, lost, ...(lost >= LOST_FRAMES ? { phase: 'start' as const, smooth: null } : null), tracking: false };
  }
  const [a, b, c] = rule.joints.map((j) => lm[j + off]!) as [Landmark, Landmark, Landmark];
  const raw = angle(a, b, c);
  const smooth = s.smooth === null ? raw : s.smooth + (raw - s.smooth) * 0.45;
  const n = { ...s, smooth, lost: 0, tracking: true };
  if (smooth >= rule.open) {
    if (s.phase === 'closed' && t - s.closedAt >= 120 && t - s.lastRepAt >= MIN_REP_MS) return { ...n, phase: 'open', count: s.count + 1, lastRepAt: t };
    return { ...n, phase: 'open' };
  }
  if (smooth <= rule.closed && s.phase === 'open') return { ...n, phase: 'closed', closedAt: t };
  return n;
}
