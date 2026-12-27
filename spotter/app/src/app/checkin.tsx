import { router } from 'expo-router';
import { TriangleAlert } from 'lucide-react-native';
import { useState } from 'react';
import { View } from 'react-native';
import { MUSCLE_LABEL } from '@/content/labels';
import type { CheckIn, Muscle } from '@/engine/types';
import { track } from '@/services/analytics';
import { saveCheckIn, useStore } from '@/store';
import { back } from '@/ui/hooks';
import { Button, Chip, Col, Header, Note, Press, Row, Screen, Section, tap, Toggle, Txt } from '@/ui/kit';
import { C, R, S } from '@/ui/theme';

const ENERGY = ['Drained', 'Low', 'Okay', 'Good', 'Great'];
const AREAS: Muscle[] = ['chest', 'front_delts', 'upper_back', 'lats', 'lower_back', 'biceps', 'triceps', 'abs', 'glutes', 'quads', 'hamstrings', 'calves'];
export default function CheckInScreen() {
  const { checkins, today } = useStore();
  const old = checkins.find((c) => c.date === today);
  const [energy, setEnergy] = useState<CheckIn['energy'] | null>(old?.energy ?? null);
  const [sleep, setSleep] = useState<number | null>(old?.sleepHours ?? null);
  const [sore, setSore] = useState<CheckIn['sore']>(old?.sore ?? {});
  const [pain, setPain] = useState(old?.pain ?? false);
  const cycle = (m: Muscle) => setSore((s) => { const n = ((s[m] ?? 0) + 1) % 4; const { [m]: _, ...rest } = s; return n ? { ...rest, [m]: n as 1 | 2 | 3 } : rest; });
  return (
    <Screen footer={<Button label="Save check-in" disabled={!energy} onPress={() => { saveCheckIn({ id: today, date: today, energy: energy!, sleepHours: sleep, sore, pain }); void track('checkin_completed'); router.replace('/recovery'); }} />}>
      <Header title="How are you today?" onBack={back} />
      <Section title="Energy"><Row gap={6}>{ENERGY.map((l, i) => { const on = energy === i + 1; return <Press key={l} accessibilityLabel={l} accessibilityState={{ selected: on }} onPress={() => { tap(); setEnergy((i + 1) as CheckIn['energy']); }} style={{ flex: 1, height: 62, borderRadius: R.m, backgroundColor: on ? C.accent : C.surface, alignItems: 'center', justifyContent: 'center' }}><Txt v="small" color={on ? C.accentInk : C.text} style={{ fontSize: 13 }}>{l}</Txt></Press>; })}</Row></Section>
      <Section title="Sleep last night"><Row gap={S.s} style={{ flexWrap: 'wrap' }}>{[4, 5, 6, 7, 8, 9].map((h) => <Chip key={h} label={h === 4 ? '4 h or less' : h === 9 ? '9 h or more' : `${h} h`} on={sleep === h} onPress={() => setSleep(sleep === h ? null : h)} />)}</Row></Section>
      <Section title="Sore anywhere?"><Txt v="small">Tap again for more: a little, sore, very sore.</Txt><Row gap={S.s} style={{ flexWrap: 'wrap' }}>{AREAS.map((m) => <Chip key={m} label={`${MUSCLE_LABEL[m]}${sore[m] ? [', a little', ', sore', ', very sore'][sore[m]! - 1] : ''}`} on={!!sore[m]} onPress={() => cycle(m)} />)}</Row></Section>
      <Col gap={S.m}><Row between><View style={{ flex: 1 }}><Txt v="strong">Something hurts</Txt><Txt v="small">Sharp, new or getting worse. Not normal muscle soreness.</Txt></View><Toggle on={pain} onChange={setPain} label="Something hurts" /></Row>
        {pain ? <Note tone="bad" icon={TriangleAlert}>Don’t train through pain. Rest the area, and see a doctor or physio if it’s sharp, getting worse or not settling. This app can’t assess injuries.</Note> : null}</Col>
    </Screen>
  );
}
