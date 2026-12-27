import { router } from 'expo-router';
import { ChevronRight, SlidersHorizontal } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { DAY_LONG, GOAL_LABEL } from '@/content/labels';
import { planMinutes } from '@/engine/duration';
import type { Workout } from '@/engine/types';
import { addDays, weekday, weekStart } from '@/engine/util';
import { activeGym, moveWorkout, skipWorkouts, startWorkout, useStore } from '@/store';
import { plural, relDay } from '@/ui/hooks';
import { Button, Chip, Col, IconButton, ListRow, Press, Row, Rule, Screen, Section, Sheet, Txt } from '@/ui/kit';
import { C, S } from '@/ui/theme';

export default function PlanTab() {
  const { plan, profile, workouts, today } = useStore();
  const gym = useStore((s) => activeGym(s));
  const [sel, setSel] = useState<Workout | null>(null);
  const [why, setWhy] = useState(false);
  const mon = weekStart(today);
  const days = useMemo(() => Array.from({ length: 14 }, (_, i) => addDays(mon, i)), [mon]);
  const p = plan!, busy = workouts.some((w) => w.status === 'active');
  const open = (w: Workout) => (w.status === 'done' ? router.push(`/summary/${w.id}`) : w.status === 'active' ? router.push(`/workout/${w.id}`) : setSel(w));
  const week = (from: number) => days.slice(from, from + 7).map((d) => {
    const ws = workouts.filter((w) => w.date === d && w.status !== 'skipped');
    const isToday = d === today, past = d < today;
    return <Row key={d} style={{ alignItems: 'flex-start', minHeight: 48 }} gap={S.l}>
      <View style={{ width: 54, paddingTop: 13 }}><Txt v="small" color={isToday ? C.accentText : past ? C.faint : C.dim}>{DAY_LONG[weekday(d)]!.slice(0, 3)} {Number(d.slice(8))}</Txt></View>
      <View style={{ flex: 1 }}>{ws.length ? ws.map((w) => <Press key={w.id} onPress={() => open(w)} scale={0.99} style={{ minHeight: 48, justifyContent: 'center' }}><Row between>
        <View style={{ flex: 1 }}><Txt v="strong" color={w.status === 'done' ? C.dim : C.text}>{w.name}</Txt>{w.status === 'done' ? <Txt v="small" color={C.good}>Done</Txt> : w.status === 'active' ? <Txt v="small" color={C.accentText}>In progress</Txt> : past ? <Txt v="small">Not done</Txt> : w.movedFrom ? <Txt v="small">Moved from {DAY_LONG[weekday(w.movedFrom)]}</Txt> : null}</View><ChevronRight size={19} color={C.faint} /></Row></Press>)
        : <Txt v="small" color={C.faint} style={{ paddingTop: 12 }}>Rest</Txt>}</View>
    </Row>;
  });
  return (
    <Screen>
      <Row between><View style={{ flex: 1 }}><Txt v="title">{p.name}</Txt><Txt v="small">{GOAL_LABEL[p.goal]}, {plural(p.days.length, 'day')} a week at {gym?.name}</Txt></View><IconButton icon={SlidersHorizontal} label="Change plan" onPress={() => router.push('/plan-settings')} /></Row>
      <Section title="This week"><View>{week(0)}</View></Section>
      <Section title="Next week"><View>{week(7)}</View></Section>
      <Section title="Workouts in this plan" action={why ? 'Hide reasoning' : 'Why this plan'} onAction={() => setWhy(!why)}>
        {why ? <Col gap={S.s}>{p.rationale.map((r) => <Txt key={r} color={C.dim}>{r}</Txt>)}</Col> : null}
        <View>{p.days.map((d, i) => <View key={d.id}>{i ? <Rule /> : null}<ListRow title={d.name} detail={`${plural(d.items.length, 'exercise')}, about ${planMinutes(d.items)} min`} onPress={() => router.push(`/day/${d.id}`)} right={<ChevronRight size={19} color={C.faint} />} /></View>)}</View>
      </Section>
      <Sheet open={!!sel} onClose={() => setSel(null)} title={sel?.name ?? ''} footer={sel ? <Button label={busy ? 'Finish your current workout first' : sel.date === today ? 'Start workout' : 'Do it today'} disabled={busy} onPress={() => { const w = startWorkout(sel); setSel(null); router.push(`/workout/${w.id}`); }} /> : undefined}>
        {sel ? <Col gap={S.l}>
          <Txt color={C.dim}>{relDay(sel.date, today)}</Txt>
          <Col gap={S.s}><Txt v="strong">Move to</Txt><Row gap={S.s} style={{ flexWrap: 'wrap' }}>{days.filter((d) => d >= today && weekStart(d) === (sel.date < today ? mon : weekStart(sel.date)) && d !== sel.date).map((d) => { const taken = workouts.some((w) => w.date === d && w.status !== 'skipped'); return <Chip key={d} label={`${DAY_LONG[weekday(d)]!.slice(0, 3)} ${Number(d.slice(8))}${taken ? ' (has one)' : ''}`} onPress={() => { moveWorkout(sel, d); setSel(null); }} />; })}</Row></Col>
          <Row gap={S.s} style={{ flexWrap: 'wrap' }}><Button label="View and edit" kind="secondary" small onPress={() => { const id = sel.planDayId; setSel(null); router.push(`/day/${id}`); }} /><Button label="Skip it" kind="secondary" small onPress={() => { skipWorkouts([sel.id]); setSel(null); }} /></Row>
        </Col> : null}
      </Sheet>
    </Screen>
  );
}
