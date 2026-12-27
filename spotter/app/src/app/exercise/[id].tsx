import { router, useLocalSearchParams } from 'expo-router';
import { ArrowLeft, Ban, ChevronRight, ScanLine } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { EXERCISE_BY_ID } from '@/content/exercises';
import { MUSCLE_LABEL } from '@/content/labels';
import { strengthTrend } from '@/engine/analytics';
import { exerciseHistory } from '@/engine/history';
import { isCompound, prescribe } from '@/engine/plan';
import { substitutes } from '@/engine/substitute';
import { formatLoad, toUnits } from '@/engine/util';
import { activeGym, updateProfile, useStore } from '@/store';
import { BodyMap } from '@/ui/bodymap';
import { kitText } from '@/ui/browser';
import { LineChart } from '@/ui/charts';
import { back, mediumDate, plural, setText } from '@/ui/hooks';
import { Button, Chip, Col, Empty, Header, ListRow, Row, Rule, Screen, Section, Txt } from '@/ui/kit';
import { counterAvailable, countable } from '@/pose/support';
import { C, S } from '@/ui/theme';

const DIFF = { 1: 'Beginner friendly', 2: 'Some experience', 3: 'Advanced' } as const;
export default function ExerciseScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const e = EXERCISE_BY_ID[id];
  const { workouts, profile } = useStore();
  const gym = useStore((s) => activeGym(s));
  const [all, setAll] = useState(false);
  const hist = useMemo(() => (e ? exerciseHistory(workouts, e.id) : []), [workouts, e]);
  const alts = useMemo(() => (e && profile ? substitutes(e.id, prescribe(e, isCompound(e.pattern) ? 'second' : 'accessory', profile.goal, profile.level), { profile, equipment: gym?.equipment ?? [], workouts, inSession: [], blocked: [] }, 4) : []), [e, profile, gym, workouts]);
  if (!e || !profile) return <Screen><Header title="Exercise" onBack={back} backIcon={ArrowLeft} /><Empty title="Exercise not found" body="It may have been renamed." action="Open the library" onAction={() => router.replace('/library')} /></Screen>;
  const u = profile.units, avoided = profile.avoid.includes(e.id);
  const timed = e.loadType === 'timed', rm = hist.some((h) => h.best1rm);
  const pts = [...hist].reverse().map((h) => ({ date: h.date, value: rm ? (h.best1rm ? toUnits(h.best1rm, u) : NaN) : Math.max(...h.sets.map((s) => s.reps!)) })).filter((p) => !Number.isNaN(p.value));
  const t = strengthTrend(hist);
  return (
    <Screen>
      <Header title={e.name} onBack={back} backIcon={ArrowLeft} />
      <BodyMap height={210} level={(m) => (e.primary.includes(m) ? 1 : e.secondary.includes(m) ? 0.38 : 0)} label={`Works ${e.primary.map((m) => MUSCLE_LABEL[m]).join(', ')}`} />
      <Col gap={S.s}>
        <Row><Txt v="small" style={{ width: 96 }}>Main muscles</Txt><Txt style={{ flex: 1 }}>{e.primary.map((m) => MUSCLE_LABEL[m]).join(', ')}</Txt></Row>
        {e.secondary.length ? <Row><Txt v="small" style={{ width: 96 }}>Also works</Txt><Txt style={{ flex: 1 }}>{e.secondary.map((m) => MUSCLE_LABEL[m]).join(', ')}</Txt></Row> : null}
        <Row><Txt v="small" style={{ width: 96 }}>Equipment</Txt><Txt style={{ flex: 1 }}>{kitText(e)}</Txt></Row>
        <Row><Txt v="small" style={{ width: 96 }}>Level</Txt><Txt style={{ flex: 1 }}>{DIFF[e.difficulty]}</Txt></Row>
      </Col>
      <Section title="How to do it">{e.instructions.map((s, i) => <Row key={s} style={{ alignItems: 'flex-start' }}><Txt v="heading" color={C.accent} style={{ width: 20 }}>{i + 1}</Txt><Txt style={{ flex: 1 }}>{s}</Txt></Row>)}</Section>
      <Section title="Common mistakes">{e.mistakes.map((s) => <Txt key={s} color={C.dim}>{s}</Txt>)}</Section>
      {counterAvailable && countable(e.id) ? <Button label="Count reps with the camera (experimental)" kind="secondary" icon={ScanLine} onPress={() => router.push(`/counter?e=${e.id}`)} style={{ paddingHorizontal: S.m }} /> : null}

      <Section title="Your history">
        {hist.length ? <Col gap={S.l}>
          {pts.length > 1 ? <Col gap={S.s}><Txt v="small">{rm ? 'Estimated one-rep max' : timed ? 'Longest hold' : 'Most reps in a set'}</Txt><LineChart points={pts} title={`${e.name} progress`} format={(v) => (rm ? `${Math.round(v)} ${u}` : timed ? `${Math.round(v)} s` : `${Math.round(v)} reps`)} /></Col> : null}
          {t ? <Txt color={C.dim}>{t.status === 'early' ? 'A few more sessions and we can show a trend.' : t.status === 'up' ? `Going up about ${t.pctPerMonth.toFixed(1)}% a month over ${plural(t.sessions, 'session')}.` : t.status === 'flat' ? `Holding steady over ${plural(t.sessions, 'session')}.` : `Down a little over ${plural(t.sessions, 'session')}.`}</Txt> : null}
          <View>{(all ? hist : hist.slice(0, 4)).map((h, i) => <View key={h.workoutId}>{i ? <Rule /> : null}<View style={{ paddingVertical: S.m }}><Txt v="small">{mediumDate(h.date)}</Txt><Txt>{h.sets.map((s) => setText(s, e, u)).join(', ')}</Txt></View></View>)}</View>
          {hist.length > 4 && !all ? <Button label={`Show all ${hist.length} sessions`} kind="ghost" small onPress={() => setAll(true)} /> : null}
          {rm ? <Txt v="caption">Estimated from your weight, reps and effort (Epley formula). It’s a guide, not a tested max.</Txt> : null}
        </Col> : <Txt color={C.dim}>You haven’t logged this one yet.</Txt>}
      </Section>
      {alts.length ? <Section title={`Alternatives at ${gym?.name ?? 'your gym'}`}><View>{alts.map((a, i) => <View key={a.exercise.id}>{i ? <Rule /> : null}<ListRow title={a.exercise.name} detail={a.reasons[0]} onPress={() => router.push(`/exercise/${a.exercise.id}`)} right={<ChevronRight size={19} color={C.faint} />} /></View>)}</View></Section> : null}
      {e.variations.length ? <Section title="Variations"><Txt color={C.dim}>{e.variations.join(', ')}</Txt></Section> : null}
      <Col gap={S.s} style={{ alignItems: 'flex-start' }}><Chip icon={Ban} on={avoided} label={avoided ? 'Left out of new plans' : 'Leave out of my plans'} onPress={() => updateProfile({ avoid: avoided ? profile.avoid.filter((x) => x !== e.id) : [...profile.avoid, e.id] })} /><Txt v="caption">Spotter won’t suggest it in new plans or swaps while this is on.</Txt></Col>
    </Screen>
  );
}
