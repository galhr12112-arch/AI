import { router } from 'expo-router';
import { ArrowLeft } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { DAY_LONG, DAY_SHORT, GOAL_LABEL, LEVEL_LABEL, MUSCLE_LABEL } from '@/content/labels';
import { getExercise } from '@/content/exercises';
import { generatePlan } from '@/engine/plan';
import type { Goal, Level, Muscle } from '@/engine/types';
import { regeneratePlan, useStore } from '@/store';
import { back } from '@/ui/hooks';
import { Button, Chip, Col, Header, ListRow, Panel, Row, Screen, Section, Txt } from '@/ui/kit';
import { C, S } from '@/ui/theme';
const FOCUS: Muscle[] = ['chest', 'upper_back', 'lats', 'side_delts', 'biceps', 'triceps', 'glutes', 'quads', 'hamstrings', 'abs', 'calves'];
export default function PlanSettings() {
  const { profile, gyms } = useStore();
  const p = profile!;
  const [d, setD] = useState({ goal: p.goal, level: p.level, trainingDays: p.trainingDays, sessionMinutes: p.sessionMinutes, focus: p.focus, activeGymId: p.activeGymId, avoid: p.avoid });
  const patch = (x: Partial<typeof d>) => setD((o) => ({ ...o, ...x }));
  const gym = gyms.find((g) => g.id === d.activeGymId) ?? gyms[0]!;
  const preview = useMemo(() => (d.trainingDays.length ? generatePlan({ ...p, ...d }, gym) : null), [d, gym, p]);
  return (
    <Screen footer={<><Button label="Build new plan" disabled={!preview} onPress={() => { regeneratePlan({ ...d, trainingDays: [...d.trainingDays].sort((a, b) => a - b) }); router.replace('/plan'); }} /><Txt v="small" center>Replaces upcoming sessions, including any edits to them. Your history and targets stay.</Txt></>}>
      <Header title="Change plan" onBack={back} backIcon={ArrowLeft} />
      <Section title="Goal"><Row gap={S.s} style={{ flexWrap: 'wrap' }}>{(Object.keys(GOAL_LABEL) as Goal[]).map((g) => <Chip key={g} label={GOAL_LABEL[g]} on={d.goal === g} onPress={() => patch({ goal: g })} />)}</Row></Section>
      <Section title="Experience"><Row gap={S.s} style={{ flexWrap: 'wrap' }}>{(Object.keys(LEVEL_LABEL) as Level[]).map((g) => <Chip key={g} label={LEVEL_LABEL[g]} on={d.level === g} onPress={() => patch({ level: g })} />)}</Row></Section>
      <Section title="Training days"><Row gap={S.s} style={{ flexWrap: 'wrap' }}>{DAY_SHORT.map((l, k) => { const on = d.trainingDays.includes(k); return <Chip key={l} label={l} on={on} disabled={!on && d.trainingDays.length >= 6} onPress={() => patch({ trainingDays: on ? d.trainingDays.filter((x) => x !== k) : [...d.trainingDays, k] })} />; })}</Row></Section>
      <Section title="Time per session"><Row gap={S.s} style={{ flexWrap: 'wrap' }}>{[30, 45, 60, 75, 90].map((m) => <Chip key={m} label={`${m} min`} on={d.sessionMinutes === m} onPress={() => patch({ sessionMinutes: m })} />)}</Row></Section>
      <Section title="Bring up"><Row gap={S.s} style={{ flexWrap: 'wrap' }}>{FOCUS.map((m) => { const on = d.focus.includes(m); return <Chip key={m} label={MUSCLE_LABEL[m]} on={on} disabled={!on && d.focus.length >= 2} onPress={() => patch({ focus: on ? d.focus.filter((x) => x !== m) : [...d.focus, m] })} />; })}</Row></Section>
      <Section title="Where" action="Edit gyms" onAction={() => router.push('/gyms')}><Row gap={S.s} style={{ flexWrap: 'wrap' }}>{gyms.map((g) => <Chip key={g.id} label={g.name} on={gym.id === g.id} onPress={() => patch({ activeGymId: g.id })} />)}</Row></Section>
      {d.avoid.length ? <Section title="Left out"><Txt v="small">Tap to allow again.</Txt><Row gap={S.s} style={{ flexWrap: 'wrap' }}>{d.avoid.map((a) => <Chip key={a} label={getExercise(a).name} onPress={() => patch({ avoid: d.avoid.filter((x) => x !== a) })} />)}</Row></Section> : null}
      {preview ? <Panel><Col gap={S.xs}><Txt v="heading">{preview.name}</Txt>{preview.days.map((x, i) => <ListRow key={x.id} title={x.name} detail={x.items.map((r) => getExercise(r.exerciseId).name).join(', ')} value={DAY_LONG[[...d.trainingDays].sort((a, b) => a - b)[i]!]} />)}</Col></Panel> : <Txt color={C.dim}>Pick at least one day.</Txt>}
    </Screen>
  );
}
