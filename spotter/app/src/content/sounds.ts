/** Original sound effects, written as notes. The web build plays these directly; scripts/sounds.mjs renders them to files for phones. */
export interface Note { hz: number; at: number; len: number; vol: number }
const n = (hz: number, at: number, len: number, vol = 0.5): Note => ({ hz, at, len, vol });
export const SOUNDS = {
  /** Two rising notes: the clock is running. */
  start: [n(523, 0, 0.16, 0.8), n(784, 0.11, 0.34, 0.8)],
  tick: [n(880, 0, 0.12, 0.95)],
  /** A bright bell you can hear over a busy gym. */
  done: [n(1047, 0, 0.55, 0.6), n(1568, 0.02, 0.4, 0.3), n(1047, 0.24, 0.8, 0.6), n(2093, 0.26, 0.5, 0.2)],
  /** A short, low confirmation that a set was saved. */
  log: [n(392, 0, 0.07, 0.7), n(587, 0.06, 0.14, 0.7)],
  finish: [n(523, 0, 0.3), n(659, 0.13, 0.3), n(784, 0.26, 0.3), n(1047, 0.39, 0.9, 0.6), n(1319, 0.41, 0.7, 0.25)],
} satisfies Record<string, Note[]>;
export type SoundName = keyof typeof SOUNDS;
