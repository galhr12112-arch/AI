import { Activity, Clock, Undo2, Users, Wrench, X } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { getExercise } from '@/content/exercises';
import { EQUIPMENT_LABEL } from '@/content/labels';
import { type Adaptation, easier, fitTime, forCrowdedGym, withoutEquipment } from '@/engine/adapt';
import { remainingMinutes } from '@/engine/duration';
import type { SwapContext } from '@/engine/substitute';
import type { Equipment, Workout } from '@/engine/types';
import { track } from '@/services/analytics';
import { activeGym, applyAdaptation, buildCtx, dismissUndo, hydrate, isPro, smartLeft, undoAdaptation, useStore } from '@/store';
import { plural, smart } from './hooks';
import { Button, Chip, Choice, Col, IconButton, Note, Row, Rule, Sheet, Txt } from './kit';
import { C, R, S } from './theme';

export const swapCtx = (w: Workout, blocked: Equipment[] = [], crowded = false): SwapContext => {
  const s = useStore.getState();
  return { profile: s.profile!, equipment: activeGym(s)?.equipment ?? [], workouts: s.workouts, inSession: w.exercises.map((x) => x.exerciseId), blocked, crowded };
};
type Mode = 'time' | 'crowded' | 'easier' | 'equipment';

export function AllowanceNote() {
  const pro = useStore(isPro), left = useStore(smartLeft);
  if (pro) return null;
  return <Txt v="small" center>{left > 0 ? `${plural(left, 'free smart change')} left this week` : 'You’ve used this week’s free smart changes'}</Txt>;
}
export function AdaptSheet({ workout: input, open, onClose, initial }: { workout: Workout; open: boolean; onClose: () => void; initial?: { mode: Mode; minutes?: number } }) {
  const w = useMemo(() => hydrate(input), [input, open]);
  const [mode, setMode] = useState<Mode | null>(initial?.mode ?? null);
  const left = remainingMinutes(w);
  const [minutes, setMinutes] = useState<number | null>(initial?.minutes ?? null);
  const [blocked, setBlocked] = useState<Equipment[]>([]);
  const kit = useMemo(() => [...new Set(w.exercises.filter((x) => !x.sets.some((s) => s.doneAt)).flatMap((x) => getExercise(x.exerciseId).equipment))], [w]);
  const close = () => { setMode(initial?.mode ?? null); setMinutes(initial?.minutes ?? null); setBlocked([]); onClose(); };

  const plan: { a: Adaptation; label: string } | null = useMemo(() => {
    if (!open) return null;
    if (mode === 'time' && minutes) return { a: fitTime(w, minutes), label: `Fitted to ${minutes} minutes` };
    if (mode === 'crowded') return { a: forCrowdedGym(w, swapCtx(w, [], true), buildCtx()), label: 'Adjusted for a busy gym' };
    if (mode === 'easier') return { a: easier(w, buildCtx()), label: 'Lightened' };
    if (mode === 'equipment' && blocked.length) return { a: withoutEquipment(w, blocked, swapCtx(w, blocked), buildCtx()), label: `Without ${blocked.map((b) => EQUIPMENT_LABEL[b].toLowerCase()).join(', ')}` };
    return null;
  }, [open, mode, minutes, blocked, w]);
  const apply = () => {
    if (!plan) return;
    const run = () => { applyAdaptation(w, plan.a, plan.label); void track(mode === 'time' ? 'adapt_time' : mode === 'crowded' ? 'adapt_crowded' : mode === 'easier' ? 'adapt_easier' : 'adapt_equipment'); close(); };
    // Backing off when you're tired is a safety feature, so it is never behind the paywall.
    if (mode === 'easier') run(); else { close(); smart(run); }
  };
  const useful = !!plan?.a.changes.length;

  return (
    <Sheet open={open} onClose={close} title={mode === null ? 'What’s changed?' : mode === 'time' ? 'How long have you got?' : mode === 'crowded' ? 'Busy gym' : mode === 'easier' ? 'Take it easier' : 'What can’t you use?'}
      footer={mode ? <><Button label={useful ? 'Apply changes' : 'Nothing to change'} disabled={!useful} onPress={apply} />{mode !== 'easier' ? <AllowanceNote /> : null}{!initial ? <Button label="Back" kind="ghost" onPress={() => { setMode(null); setMinutes(null); setBlocked([]); }} /> : null}</> : undefined}>
      {mode === null ? <Col gap={S.s}>
        <Choice action icon={Clock} title="I’m short on time" detail={`About ${left} minutes left right now`} onPress={() => setMode('time')} />
        <Choice action icon={Users} title="The gym is packed" detail="Avoid the stations people queue for" onPress={() => setMode('crowded')} />
        <Choice action icon={Wrench} title="Something’s taken or broken" detail="Rebuild without that equipment" onPress={() => setMode('equipment')} />
        <Choice action icon={Activity} title="I’m more tired than usual" detail="Same movements, less strain" onPress={() => setMode('easier')} />
      </Col> : null}
      {mode === 'time' ? <Row gap={S.s} style={{ flexWrap: 'wrap' }}>{[15, 20, 25, 30, 40, 50, 60].filter((m) => m < Math.max(left, 25) || m === minutes).map((m) => <Chip key={m} label={`${m} min`} on={minutes === m} onPress={() => setMinutes(m)} />)}</Row> : null}
      {mode === 'equipment' ? kit.length ? <Row gap={S.s} style={{ flexWrap: 'wrap' }}>{kit.map((e) => <Chip key={e} label={EQUIPMENT_LABEL[e]} on={blocked.includes(e)} onPress={() => setBlocked(blocked.includes(e) ? blocked.filter((x) => x !== e) : [...blocked, e])} />)}</Row> : <Txt color={C.dim}>Nothing left in this session needs equipment.</Txt> : null}
      {plan ? <Col gap={S.m}><Txt>{plan.a.summary}</Txt>
        {plan.a.changes.length ? <View style={{ backgroundColor: C.raised, borderRadius: R.m, paddingHorizontal: S.l }}>{plan.a.changes.map((c, i) => <View key={c + i}>{i ? <Rule /> : null}<Txt v="small" color={C.text} style={{ paddingVertical: S.m }}>{c}</Txt></View>)}</View> : null}
        {mode === 'time' && plan.a.changes.length ? <Txt v="small">About {remainingMinutes(plan.a.workout)} minutes after these changes.</Txt> : null}
        {mode === 'easier' ? <Note>If something hurts, stop. Pain is different from being tired.</Note> : null}
      </Col> : null}
    </Sheet>
  );
}
export function UndoBar({ workoutId }: { workoutId: string }) {
  const u = useStore((s) => s.undo);
  if (u?.workoutId !== workoutId) return null;
  return <Row between style={{ backgroundColor: C.accentSoft, borderRadius: R.m, paddingLeft: S.l, minHeight: 48 }}><Txt v="small" color={C.text} style={{ flex: 1 }}>{u.label}</Txt><Button label="Undo" icon={Undo2} kind="ghost" small onPress={undoAdaptation} /><IconButton icon={X} label="Dismiss" size={18} color={C.dim} onPress={dismissUndo} /></Row>;
}
