import { router } from 'expo-router';
import { useMemo } from 'react';
import { View } from 'react-native';
import { DAY_LONG } from '@/content/labels';
import { applyReorg, missedThisWeek, reorganizeWeek } from '@/engine/schedule';
import { addDays, weekday, weekStart } from '@/engine/util';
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
  const mon = weekStart(today), changed = applyReorg(workouts, r), after = workouts.map((w) => changed.find((c) => c.id === w.id) ?? w).filter((w) => w.date >= mon && w.date <= addDays(mon, 6) && w.status !== 'skipped').sort((a, b) => a.date.localeCompare(b.date));
  return (
    <Screen footer={<><Button label={r.moves.length ? 'Use this week' : 'Got it'} onPress={() => { const run = () => { reorganize(r); void track('week_reorganized'); router.replace('/plan'); }; if (r.moves.length) smart(run); else run(); }} />{r.moves.length ? <AllowanceNote /> : null}<Button label={`Skip ${missed.length === 1 ? 'it' : 'them'} and carry on`} kind="ghost" onPress={() => { skipWorkouts(missed.map((m) => m.id)); back(); }} /></>}>
      <Header title="Rework your week" onBack={back} />
      <Txt color={C.dim}>{r.message}</Txt>
      <View>{after.map((w, i) => { const m = r.moves.find((x) => x.id === w.id); return <View key={w.id}>{i ? <Rule /> : null}<Row style={{ paddingVertical: S.l }}><Txt v="strong" color={m ? C.accentText : C.dim} style={{ width: 104 }}>{w.date === today ? 'Today' : day(w.date)}</Txt><View style={{ flex: 1 }}><Txt v="heading" color={w.status === 'done' ? C.dim : C.text}>{w.name}</Txt><Txt v="small">{w.status === 'done' ? 'Done' : m ? `Moved from ${day(m.from)}` : 'As planned'}</Txt></View></Row></View>; })}</View>
      {r.dropped.length ? <Col gap={4}><Txt v="strong">Left out this week</Txt><Txt color={C.dim}>{r.dropped.map((d) => d.name).join(', ')}. There isn’t enough room without cramming, and {plural(r.dropped.length, 'session')} won’t change your progress.</Txt></Col> : null}
    </Screen>
  );
}
