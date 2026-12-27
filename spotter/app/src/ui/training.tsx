import { router } from 'expo-router';
import { Check, Minus } from 'lucide-react-native';
import { View } from 'react-native';
import { getExercise } from '@/content/exercises';
import { DAY_LONG, DAY_SHORT } from '@/content/labels';
import type { PR } from '@/engine/analytics';
import type { Units, Workout } from '@/engine/types';
import { addDays, formatLoad, weekStart } from '@/engine/util';
import { mediumDate, repRange } from './hooks';
import { ListRow, Press, Row, Rule, Txt } from './kit';
import { C, S } from './theme';

/** Planned loads come from the log. When there isn't one yet the row says so instead of guessing. */
export function ExerciseLines({ workout, units, limit }: { workout: Workout; units: Units; limit?: number }) {
  const xs = limit ? workout.exercises.slice(0, limit) : workout.exercises;
  return <View>{xs.map((x, i) => {
    const e = getExercise(x.exerciseId), work = x.sets.filter((s) => s.kind === 'work');
    const kg = work.find((s) => !s.doneAt)?.targetKg ?? work[0]?.targetKg ?? null;
    return <View key={x.id}>{i ? <Rule /> : null}<Row between style={{ paddingVertical: 11 }}>
      <Txt style={{ flex: 1 }}>{e.name}</Txt>
      <Txt v="small" style={{ fontVariant: ['tabular-nums'] }}>{work.length} × {repRange(x.rx)}{kg ? <Txt v="small" color={C.text}>{`  ${formatLoad(kg, units)}`}</Txt> : null}</Txt>
    </Row></View>;
  })}{xs.length < workout.exercises.length ? <Txt v="small">and {workout.exercises.length - xs.length} more</Txt> : null}</View>;
}

export function WeekStrip({ workouts, today, onDay }: { workouts: Workout[]; today: string; onDay?: (d: string) => void }) {
  const mon = weekStart(today);
  return <Row gap={4}>{DAY_SHORT.map((l, i) => {
    const d = addDays(mon, i), on = workouts.filter((w) => w.date === d);
    const done = on.some((w) => w.status === 'done'), open = on.find((w) => w.status === 'planned' || w.status === 'active');
    const missed = !!open && d < today, isToday = d === today;
    const state = done ? 'trained' : missed ? 'not done yet' : open ? open.name : 'rest';
    return <Press key={l} onPress={() => onDay?.(d)} disabled={!onDay} accessibilityLabel={`${DAY_LONG[i]}, ${state}`} style={{ flex: 1, alignItems: 'center', gap: 7, paddingVertical: 4, opacity: 1 }}>
      <Txt v="caption" color={isToday ? C.text : C.faint}>{l}</Txt>
      <View style={{ width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: done ? C.accent : C.surface, borderWidth: isToday || open ? 1.5 : 0, borderStyle: missed ? 'dashed' : 'solid', borderColor: isToday && !done ? C.accent : C.lineStrong }}>
        {done ? <Check size={18} color={C.accentInk} strokeWidth={3} /> : open ? <Txt v="small" color={C.text}>{Number(d.slice(8))}</Txt> : isToday ? <Txt v="small" color={C.dim}>{Number(d.slice(8))}</Txt> : <Minus size={14} color={C.lineStrong} />}
      </View>
    </Press>;
  })}</Row>;
}

export const prText = (p: PR, u: Units) => p.type === 'reps' ? (getExercise(p.exerciseId).loadType === 'timed' ? `${p.value} s` : `${p.value} reps${p.kg ? ` at ${formatLoad(p.kg, u)}` : ''}`) : p.type === 'weight' ? `${formatLoad(p.value, u)} × ${p.reps}` : `Est. max ${formatLoad(Math.round(p.value), u)}`;
export const PR_KIND = { weight: 'Heaviest set', e1rm: 'Best estimated max', reps: 'Most reps' } as const;
export function PRList({ prs, units }: { prs: PR[]; units: Units }) {
  return <View>{prs.map((p, i) => <View key={`${p.workoutId}${p.exerciseId}${p.type}`}>{i ? <Rule /> : null}<ListRow title={getExercise(p.exerciseId).name} detail={`${PR_KIND[p.type]}, ${mediumDate(p.date)}`} onPress={() => router.push(`/exercise/${p.exerciseId}`)} right={<Txt v="heading">{prText(p, units)}</Txt>} /></View>)}</View>;
}
