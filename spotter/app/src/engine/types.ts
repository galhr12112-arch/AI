/** Domain types. Weights are always stored in kilograms; units are a display concern. */
export type Muscle =
  | 'chest' | 'front_delts' | 'side_delts' | 'rear_delts' | 'triceps' | 'biceps' | 'forearms'
  | 'lats' | 'upper_back' | 'traps' | 'lower_back' | 'abs' | 'obliques'
  | 'glutes' | 'quads' | 'hamstrings' | 'adductors' | 'calves';

export type Equipment =
  | 'barbell' | 'rack' | 'bench' | 'dumbbell' | 'kettlebell' | 'ez_bar' | 'trap_bar' | 'smith'
  | 'cable' | 'lat_pulldown' | 'row_machine' | 'chest_press' | 'pec_deck' | 'shoulder_press'
  | 'leg_press' | 'hack_squat' | 'leg_extension' | 'leg_curl' | 'calf_machine' | 'hip_machine'
  | 'assisted_pullup' | 'pullup_bar' | 'dip_bars' | 'back_extension' | 'band' | 'ab_wheel' | 'box' | 'landmine';

export type Pattern =
  | 'squat' | 'hinge' | 'lunge' | 'h_push' | 'incline_push' | 'v_push' | 'h_pull' | 'v_pull'
  | 'chest_iso' | 'side_delt' | 'rear_delt' | 'biceps' | 'triceps' | 'quad_iso' | 'ham_iso'
  | 'glute_iso' | 'adductor' | 'calf' | 'traps' | 'core_flex' | 'core_brace' | 'core_rotate' | 'carry';

export type Goal = 'strength' | 'muscle' | 'fat_loss' | 'general';
export type Level = 'beginner' | 'intermediate' | 'advanced';
export type Units = 'kg' | 'lb';
/** external: weight on the bar/stack. bodyweight: added weight optional. assisted: weight REDUCES load. timed: seconds. */
export type LoadType = 'external' | 'bodyweight' | 'assisted' | 'timed';

export interface Exercise {
  id: string;
  name: string;
  pattern: Pattern;
  primary: Muscle[];
  secondary: Muscle[];
  /** Every item is required. Empty means bodyweight only. */
  equipment: Equipment[];
  difficulty: 1 | 2 | 3;
  loadType: LoadType;
  perHand: boolean;
  unilateral: boolean;
  /** Typical load relative to the anchor lift of the same pattern (=1). Null when loads don't transfer. */
  rel: number | null;
  instructions: string[];
  mistakes: string[];
  variations: string[];
}

export interface Gym { id: string; name: string; equipment: Equipment[] }

export interface Profile {
  id: 'me';
  name: string;
  goal: Goal;
  level: Level;
  units: Units;
  /** 0=Mon … 6=Sun */
  trainingDays: number[];
  sessionMinutes: number;
  focus: Muscle[];
  activeGymId: string;
  avoid: string[];
  createdAt: string;
  aiConsentAt: string | null;
  analyticsOptIn: boolean;
}

export interface Prescription {
  exerciseId: string;
  sets: number;
  repMin: number;
  repMax: number;
  restSec: number;
  /** Reps in reserve to aim for. */
  rir: number;
}

export interface PlanDay { id: string; name: string; focus: Muscle[]; items: Prescription[] }

export interface Plan {
  id: string;
  name: string;
  createdAt: string;
  goal: Goal;
  days: PlanDay[];
  rationale: string[];
}

export interface SetLog {
  id: string;
  kind: 'warmup' | 'work';
  targetKg: number | null;
  targetReps: number;
  kg: number | null;
  /** Reps, or seconds for timed exercises. */
  reps: number | null;
  rir: number | null;
  doneAt: string | null;
}

export interface WorkoutExercise {
  id: string;
  exerciseId: string;
  rx: Prescription;
  sets: SetLog[];
  reason: string;
  evidence: string[];
  swappedFrom: string | null;
}

export type WorkoutStatus = 'planned' | 'active' | 'done' | 'skipped';

export interface Workout {
  id: string;
  /** Local calendar date, YYYY-MM-DD */
  date: string;
  /** Where it was originally scheduled, if it has been moved. */
  movedFrom: string | null;
  planId: string | null;
  planDayId: string | null;
  name: string;
  status: WorkoutStatus;
  startedAt: string | null;
  completedAt: string | null;
  exercises: WorkoutExercise[];
  adaptations: string[];
  source: 'spotter' | 'import';
}

export interface CheckIn {
  id: string; // = date
  date: string;
  sleepHours: number | null;
  energy: 1 | 2 | 3 | 4 | 5;
  sore: Partial<Record<Muscle, 1 | 2 | 3>>;
  pain: boolean;
}
