import { router } from 'expo-router';
import { useMemo } from 'react';
import { View } from 'react-native';
import { DAY_LONG } from '@/content/labels';
import { missedThisWeek, reorganizeWeek } from '@/engine/schedule';
import { weekday } from '@/engine/util';
import { track } from '@/services/analytics';
import { reorganize, skipWorkouts, useStore } from '@/store';
import { AllowanceNote } from '@/ui/adapt';
import { back, plural, smart } from '@/ui/hooks';
import { Button, Col, Empty, Header, Row, Rule, Screen, Txt } from '@/ui/kit';
import { C, S } from '@/ui/theme';
const day = (d: string) => DAY_LONG[weekday(d)]!;
export default function WeekScreen() {
  const { workouts, plan, profile, today } = useStore();
  const missed = missedThisWeek(workouts, today);
  const r = useMemo(() => reorganizeWeek(workouts, plan, profile?.trainingDays ?? [], today), [workouts, plan, profile, today]);
  if (!r) return <Screen><Header title="Your week" onBack={back} /><Empty title="Nothing to catch up on" body="Your week is on track." action="See your plan" onAction={() => router.replace('/plan')} /></Screen>;
  return (
    <Screen footer={<><Button label={r.moves.length ? 'Use this week' : 'Got it'} onPress={() => { const run = () => { reorganize(r); void track('week_reorganized'); router.replace('/plan'); }; if (r.moves.length) smart(run); else run(); }} />{r.moves.length ? <AllowanceNote /> : null}<Button label={`Skip ${missed.length === 1 ? 'it' : 'them'} and carry on`} kind="ghost" onPress={() => { skipWorkouts(missed.map((m) => m.id)); back(); }} /></>}>
      <Header title="Rework your week" onBack={back} />
      <Txt color={C.dim}>{r.message}</Txt>
      {r.moves.length ? <View>{r.moves.map((m, i) => <View key={m.id}>{i ? <Rule /> : null}<Row between style={{ paddingVertical: S.l }}><Txt v="heading" style={{ flex: 1 }}>{m.name}</Txt><Col gap={0} style={{ alignItems: 'flex-end' }}><Txt v="strong" color={C.accentText}>{m.to === today ? 'Today' : day(m.to)}</Txt><Txt v="small">was {day(m.from)}</Txt></Col></Row></View>)}</View> : null}
      {r.dropped.length ? <Col gap={4}><Txt v="strong">Left out this week</Txt><Txt color={C.dim}>{r.dropped.map((d) => d.name).join(', ')}. There isn’t enough room without cramming, and {plural(r.dropped.length, 'session')} won’t change your progress.</Txt></Col> : null}
    </Screen>
  );
}
