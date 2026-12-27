import { router, useLocalSearchParams } from 'expo-router';
import { ArrowDown, ArrowLeft, ArrowUp, Info, Minus, Plus, Repeat2, Trash2 } from 'lucide-react-native';
import { useState } from 'react';
import { View } from 'react-native';
import { getExercise } from '@/content/exercises';
import { planMinutes } from '@/engine/duration';
import { dayFocus } from '@/engine/plan';
import type { PlanDay, Prescription } from '@/engine/types';
import { clamp } from '@/engine/util';
import { savePlanDay, startPlanDay, useStore } from '@/store';
import { clock, back, plural, repRange } from '@/ui/hooks';
import { Button, Col, Empty, Field, Header, IconButton, ListRow, Row, Rule, Screen, Sheet, Txt } from '@/ui/kit';
import { C, S } from '@/ui/theme';

function Step({ label, value, onMinus, onPlus }: { label: string; value: string; onMinus: () => void; onPlus: () => void }) {
  return <Row between><Txt>{label}</Txt><Row gap={S.s}><IconButton icon={Minus} label={`Less ${label}`} bg={C.raised} onPress={onMinus} /><Txt v="heading" center style={{ minWidth: 66 }}>{value}</Txt><IconButton icon={Plus} label={`More ${label}`} bg={C.raised} onPress={onPlus} /></Row></Row>;
}
export default function DayEditor() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const day = useStore((s) => s.plan?.days.find((d) => d.id === id)), busy = useStore((s) => s.workouts.some((w) => w.status === 'active'));
  const [sel, setSel] = useState<string | null>(null);
  const [rename, setRename] = useState<string | null>(null);
  if (!day) return <Screen><Header title="Workout" onBack={back} backIcon={ArrowLeft} /><Empty title="This workout isn’t in your plan any more" body="Your plan has changed since. Finished sessions are in History." action="Go to plan" onAction={() => router.replace('/plan')} /></Screen>;
  const save = (items: Prescription[], patch: Partial<PlanDay> = {}) => savePlanDay({ ...day, ...patch, items, focus: dayFocus(items) });
  const i = day.items.findIndex((r) => r.exerciseId === sel), rx = day.items[i];
  const set = (p: Partial<Prescription>) => save(day.items.map((r, k) => (k === i ? { ...r, ...p } : r)));
  const move = (d: number) => { const a = [...day.items]; const [x] = a.splice(i, 1); a.splice(clamp(i + d, 0, a.length), 0, x!); save(a); };
  const timed = rx ? getExercise(rx.exerciseId).loadType === 'timed' : false, step = timed ? 5 : 1;
  return (
    <Screen footer={<Button label="Start this workout" disabled={busy || !day.items.length} onPress={() => { const w = startPlanDay(day); router.push(`/workout/${w.id}`); }} />}>
      <Header title={day.name} subtitle={`${plural(day.items.length, 'exercise')}, about ${planMinutes(day.items)} min`} onBack={back} backIcon={ArrowLeft} right={<Button label="Rename" kind="ghost" small onPress={() => setRename(day.name)} />} />
      <View>{day.items.map((r, k) => <View key={r.exerciseId}>{k ? <Rule /> : null}<ListRow title={getExercise(r.exerciseId).name} detail={`${r.sets} × ${repRange(r)}, rest ${clock(r.restSec)}`} onPress={() => setSel(r.exerciseId)} right={<Txt v="small" color={C.accentText}>Edit</Txt>} /></View>)}</View>
      <Button label="Add exercise" icon={Plus} kind="secondary" onPress={() => router.push(`/pick?d=${day.id}`)} />
      <Txt v="small">Changes apply to every upcoming {day.name} session. Finished workouts stay as they were.</Txt>
      <Sheet open={!!rx} onClose={() => setSel(null)} title={rx ? getExercise(rx.exerciseId).name : ''}>
        {rx ? <Col gap={S.l}>
          <Step label="Sets" value={`${rx.sets}`} onMinus={() => set({ sets: clamp(rx.sets - 1, 1, 10) })} onPlus={() => set({ sets: clamp(rx.sets + 1, 1, 10) })} />
          <Step label={timed ? 'Shortest hold' : 'Lowest reps'} value={`${rx.repMin}`} onMinus={() => set({ repMin: clamp(rx.repMin - step, 1, rx.repMax) })} onPlus={() => set({ repMin: clamp(rx.repMin + step, 1, rx.repMax) })} />
          <Step label={timed ? 'Longest hold' : 'Highest reps'} value={`${rx.repMax}`} onMinus={() => set({ repMax: clamp(rx.repMax - step, rx.repMin, 300) })} onPlus={() => set({ repMax: clamp(rx.repMax + step, rx.repMin, timed ? 300 : 50) })} />
          <Step label="Rest" value={clock(rx.restSec)} onMinus={() => set({ restSec: clamp(rx.restSec - 15, 15, 480) })} onPlus={() => set({ restSec: clamp(rx.restSec + 15, 15, 480) })} />
          <Rule />
          <Row gap={S.s} style={{ flexWrap: 'wrap' }}>
            <Button label="Earlier" icon={ArrowUp} kind="secondary" small disabled={i === 0} onPress={() => move(-1)} /><Button label="Later" icon={ArrowDown} kind="secondary" small disabled={i === day.items.length - 1} onPress={() => move(1)} />
            <Button label="Replace" icon={Repeat2} kind="secondary" small onPress={() => { setSel(null); router.push(`/pick?d=${day.id}&x=${rx.exerciseId}`); }} />
            <Button label="How to" icon={Info} kind="secondary" small onPress={() => { setSel(null); router.push(`/exercise/${rx.exerciseId}`); }} />
            <Button label="Remove" icon={Trash2} kind="danger" small onPress={() => { setSel(null); save(day.items.filter((_, k) => k !== i)); }} />
          </Row>
        </Col> : null}
      </Sheet>
      <Sheet open={rename !== null} onClose={() => setRename(null)} title="Rename workout" footer={<Button label="Save" disabled={!rename?.trim()} onPress={() => { save(day.items, { name: rename!.trim() }); setRename(null); }} />}><Field label="Name" value={rename ?? ''} onChangeText={setRename} maxLength={40} autoFocus /></Sheet>
    </Screen>
  );
}
