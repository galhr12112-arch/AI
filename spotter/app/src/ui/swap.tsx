import { router } from 'expo-router';
import { BookOpen, Clock } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { getExercise } from '@/content/exercises';
import { EQUIPMENT_LABEL } from '@/content/labels';
import { isLogged } from '@/engine/history';
import { nextTarget } from '@/engine/progression';
import { buildExercise } from '@/engine/session';
import { keyStation, substitutes, type SwapOption } from '@/engine/substitute';
import type { Workout, WorkoutExercise } from '@/engine/types';
import { formatLoad } from '@/engine/util';
import { track } from '@/services/analytics';
import { buildCtx, isPro, saveWorkout, smartLeft, useStore } from '@/store';
import { AllowanceNote, swapCtx } from './adapt';
import { smart, useUnits } from './hooks';
import { Button, Chip, Col, ListRow, Note, Press, Row, Rule, Sheet, tap, Txt } from './kit';
import { C, R, S } from './theme';

export function SwapSheet({ workout, item, open, onClose, onMoved }: { workout: Workout; item: WorkoutExercise | undefined; open: boolean; onClose: () => void; onMoved: (id: string) => void }) {
  const u = useUnits(), pro = useStore(isPro), left = useStore(smartLeft);
  const e = item ? getExercise(item.exerciseId) : null;
  const station = e ? keyStation(e) : null;
  const [taken, setTaken] = useState(true);
  const locked = !pro && left <= 0;
  const options = useMemo(() => (open && item && !locked ? substitutes(item.exerciseId, item.rx, swapCtx(workout, taken && station ? [station] : []), 4) : []), [open, item, taken, workout, locked]);
  if (!item || !e) return null;
  const doneWork = item.sets.filter((s) => s.kind === 'work' && isLogged(s)).length;
  const logged = item.sets.some((s) => s.doneAt);
  const last = workout.exercises.indexOf(item) === workout.exercises.length - 1;

  const choose = (o: SwapOption) => { onClose(); smart(() => {
    const made = buildExercise({ ...o.rx, sets: Math.max(1, o.rx.sets - doneWork) }, buildCtx(), { swappedFrom: item.exerciseId });
    const xs = workout.exercises.flatMap((x) => (x.id !== item.id ? [x] : logged ? [{ ...x, sets: x.sets.filter((s) => s.doneAt) }, made] : [made]));
    saveWorkout({ ...workout, exercises: xs });
    void track('smart_swap');
    onMoved(made.id);
  }); };
  const later = () => {
    const rest = workout.exercises.filter((x) => x.id !== item.id);
    const i = workout.exercises.indexOf(item);
    saveWorkout({ ...workout, exercises: [...rest, item] });
    onClose();
    onMoved(rest[Math.min(i, rest.length - 1)]!.id);
  };
  return (
    <Sheet open={open} onClose={onClose} title={`Swap ${e.name}`} footer={locked ? undefined : <AllowanceNote />}>
      {!last ? <Press onPress={() => { tap(); later(); }} style={{ backgroundColor: C.raised, borderRadius: R.m, padding: S.l }}><Row><Clock size={21} color={C.accent} /><View style={{ flex: 1 }}><Txt v="strong">Come back to it later</Txt><Txt v="small">Move it to the end and carry on with the next one</Txt></View></Row></Press> : null}
      {locked ? <Col gap={S.m}><Note tone="accent">You’ve used this week’s 2 free smart changes. Pro ranks the closest replacements every time.</Note><Button label="See Pro" onPress={() => { onClose(); router.push('/paywall?from=swap'); }} /></Col>
        : <Col gap={S.s}>
          {station ? <Chip label={`${EQUIPMENT_LABEL[station]} is taken`} on={taken} onPress={() => setTaken(!taken)} /> : null}
          {options.length ? <View>{options.map((o, i) => { const t = nextTarget(o.exercise.id, o.rx, useStore.getState().workouts, useStore.getState().today, u); return (
            <View key={o.exercise.id}>{i ? <Rule /> : null}<Press onPress={() => { tap(); choose(o); }} scale={0.99} accessibilityLabel={`${o.exercise.name}, ${o.match}. ${o.reasons.join('. ')}`} style={{ paddingVertical: S.m }}>
              <Row between style={{ alignItems: 'flex-start' }}>
                <View style={{ flex: 1, gap: 2 }}><Txt v="strong" style={{ fontSize: 17 }}>{o.exercise.name}</Txt><Txt v="small" color={i === 0 ? C.accentText : C.dim}>{o.match}</Txt>{o.reasons.slice(0, 2).map((r) => <Txt key={r} v="small">{r}</Txt>)}</View>
                <View style={{ alignItems: 'flex-end' }}>{t.kg ? <><Txt v="heading">{formatLoad(t.kg, u)}</Txt><Txt v="small">{t.action === 'estimate' ? 'estimate' : 'from your log'}</Txt></> : <Txt v="small" style={{ paddingTop: 3 }}>{o.exercise.loadType === 'external' || o.exercise.loadType === 'assisted' ? 'New to you' : 'Bodyweight'}</Txt>}</View>
              </Row>
            </Press></View>); })}</View> : <Txt color={C.dim}>Nothing else at your gym does the same job. Come back to it later, or choose something from the library.</Txt>}
        </Col>}
      <View><Rule /><ListRow icon={BookOpen} title="Choose from the library" detail="Always free" onPress={() => { onClose(); router.push(`/pick?w=${workout.id}&x=${item.id}`); }} /></View>
    </Sheet>
  );
}
