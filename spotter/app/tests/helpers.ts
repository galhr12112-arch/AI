import { EQUIPMENT_PRESETS } from '../src/content/labels';
import { buildExercises } from '../src/engine/session';
import type { Gym, PlanDay, Prescription, Profile, SetLog, Workout, WorkoutExercise } from '../src/engine/types';
import { uid } from '../src/engine/util';

export const gym = (id = 'full'): Gym => ({ id, name: id, equipment: EQUIPMENT_PRESETS.find((p) => p.id === id)!.equipment });
export const profile = (o: Partial<Profile> = {}): Profile => ({
  id: 'me', name: 'T', goal: 'muscle', level: 'intermediate', units: 'kg', trainingDays: [0, 2, 4], sessionMinutes: 60, focus: [],
  activeGymId: 'full', avoid: [], createdAt: '2026-01-01T00:00:00Z', aiConsentAt: null, analyticsOptIn: false, ...o,
});
export const rx = (exerciseId: string, o: Partial<Prescription> = {}): Prescription => ({ exerciseId, sets: 3, repMin: 6, repMax: 10, restSec: 120, rir: 2, ...o });
export const set = (kg: number | null, reps: number, rir: number | null = 2): SetLog => ({ id: uid(), kind: 'work', targetKg: kg, targetReps: reps, kg, reps, rir, doneAt: '2026-01-01T10:00:00Z' });
export const done = (date: string, items: Record<string, SetLog[]>, o: Partial<Workout> = {}): Workout => ({
  id: uid(), date, movedFrom: null, planId: 'p', planDayId: null, name: 'W', status: 'done', startedAt: `${date}T10:00:00Z`, completedAt: `${date}T11:00:00Z`,
  adaptations: [], source: 'spotter',
  exercises: Object.entries(items).map(([exerciseId, sets]): WorkoutExercise => ({ id: uid(), exerciseId, rx: rx(exerciseId), sets, reason: '', evidence: [], swappedFrom: null })), ...o,
});
export const session = (day: PlanDay, workouts: Workout[] = [], today = '2026-03-02'): Workout => ({
  id: uid(), date: today, movedFrom: null, planId: 'p', planDayId: day.id, name: day.name, status: 'active', startedAt: `${today}T10:00:00Z`, completedAt: null,
  adaptations: [], source: 'spotter', exercises: buildExercises(day.items, { workouts, today, units: 'kg' }),
});
