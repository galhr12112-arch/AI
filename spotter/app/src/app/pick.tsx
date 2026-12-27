import { useLocalSearchParams } from 'expo-router';
import { Platform, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getExercise } from '@/content/exercises';
import { dayFocus, isCompound, prescribe } from '@/engine/plan';
import { buildExercise } from '@/engine/session';
import type { Exercise, Prescription } from '@/engine/types';
import { buildCtx, savePlanDay, saveWorkout, useStore } from '@/store';
import { ExerciseBrowser } from '@/ui/browser';
import { back } from '@/ui/hooks';
import { Header, Txt } from '@/ui/kit';
import { C, S } from '@/ui/theme';

/** Choosing by hand. Always free. Works for a live session (w) or a plan day (d). x is the item being replaced. */
export default function Pick() {
  const { w: wid, d: did, x } = useLocalSearchParams<{ w?: string; d?: string; x?: string }>();
  const i = useSafeAreaInsets();
  const { workouts, plan, profile } = useStore();
  const w = workouts.find((y) => y.id === wid), day = plan?.days.find((y) => y.id === did);
  const taken = w?.exercises.map((y) => y.exerciseId) ?? day?.items.map((y) => y.exerciseId) ?? [];
  const oldId = w ? w.exercises.find((y) => y.id === x)?.exerciseId : x;
  const old = oldId ? getExercise(oldId) : null;
  const choose = (e: Exercise) => {
    const rx: Prescription = prescribe(e, isCompound(e.pattern) ? 'second' : 'accessory', profile!.goal, profile!.level);
    if (taken.includes(e.id)) return back();
    if (w) {
      const idx = w.exercises.findIndex((y) => y.id === x);
      const prev = w.exercises[idx];
      const made = buildExercise(rx, buildCtx(), { swappedFrom: prev?.exerciseId ?? null });
      const xs = [...w.exercises];
      if (!prev) xs.push(made);
      // Sets already done stay on the record; the new exercise covers what was left.
      else if (prev.sets.some((s) => s.doneAt)) xs.splice(idx, 1, { ...prev, sets: prev.sets.filter((s) => s.doneAt) }, made);
      else xs[idx] = made;
      saveWorkout({ ...w, exercises: xs });
    } else if (day) {
      const items = x ? day.items.map((r) => (r.exerciseId === x ? { ...rx, sets: r.sets } : r)) : [...day.items, rx];
      savePlanDay({ ...day, items, focus: dayFocus(items) });
    }
    back();
  };
  return <View style={{ flex: 1, backgroundColor: C.bg }}><ExerciseBrowser taken={taken} pattern={old} onPick={choose} header={<View style={{ paddingTop: Platform.OS === 'ios' ? S.l : i.top + S.s }}><Header title={old ? 'Replace exercise' : 'Add exercise'} onBack={back} />{old ? <Txt v="small">Similar movements to {old.name} are listed first.</Txt> : null}</View>} /></View>;
}
