import { router } from 'expo-router';
import { ArrowLeft, Lock } from 'lucide-react-native';
import { useMemo } from 'react';
import { View } from 'react-native';
import { MUSCLE_LABEL } from '@/content/labels';
import { assessRecovery, MUSCLES } from '@/engine/recovery';
import { isPro, useStore } from '@/store';
import { BodyMap } from '@/ui/bodymap';
import { back } from '@/ui/hooks';
import { Button, Col, Dot, Header, Panel, Row, Rule, Screen, Section, Txt } from '@/ui/kit';
import { C, S } from '@/ui/theme';
export default function RecoveryScreen() {
  const { workouts, checkins, today } = useStore(), pro = useStore(isPro);
  const r = useMemo(() => assessRecovery(workouts, checkins, today), [workouts, checkins, today]);
  const tired = MUSCLES.filter((m) => r.muscles[m] < 0.95).sort((a, b) => r.muscles[a] - r.muscles[b]);
  const color = r.band === 'ready' ? C.good : r.band === 'rest' ? C.bad : r.band === 'easier' ? C.warn : C.dim;
  return (
    <Screen>
      <Header title="Recovery" onBack={back} backIcon={ArrowLeft} />
      <Col gap={S.s}><Row gap={S.s} style={{ alignItems: 'center' }}><Dot color={color} size={12} /><Txt v="display" style={{ fontSize: 38, lineHeight: 41, flex: 1 }}>{r.title}</Txt></Row><Txt color={C.dim} style={{ fontSize: 17 }}>{r.advice}</Txt></Col>
      <Button label={r.checkedInToday ? 'Update check-in' : 'Check in'} kind={r.checkedInToday ? 'secondary' : 'primary'} onPress={() => router.push('/checkin')} />
      {pro ? <>
        {r.factors.length ? <Section title="What went into this"><View>{r.factors.map((f, i) => <View key={f.label}>{i ? <Rule /> : null}<Row style={{ paddingVertical: S.m }}><Dot color={f.effect === 'good' ? C.good : f.effect === 'bad' ? C.warn : C.lineStrong} /><Txt style={{ flex: 1 }}>{f.label}</Txt><Txt v="small" style={{ maxWidth: '60%', textAlign: 'right' }}>{f.detail}</Txt></Row></View>)}</View></Section> : null}
        <Section title="Muscles still recovering"><BodyMap level={(m) => 1 - r.muscles[m]} label={tired.length ? `Still recovering: ${tired.map((m) => MUSCLE_LABEL[m]).join(', ')}` : 'All muscles fresh'} />
          {tired.length ? <View>{tired.slice(0, 8).map((m, i) => <View key={m}>{i ? <Rule /> : null}<Row between style={{ paddingVertical: 10 }}><Txt>{MUSCLE_LABEL[m]}</Txt><Txt v="small">{r.muscles[m] < 0.4 ? 'Trained hard' : r.muscles[m] < 0.7 ? 'Recovering' : 'Nearly fresh'}</Txt></Row></View>)}</View> : <Txt color={C.dim}>Nothing you’ve logged in the last few days is still weighing on you.</Txt>}</Section>
      </> : <Panel><Col gap={S.m}><Row><Lock size={19} color={C.dim} /><Txt v="strong" style={{ flex: 1 }}>See what’s behind it</Txt></Row><Txt color={C.dim}>Pro shows each factor and which muscles are still recovering from recent sessions.</Txt><Button label="See Pro" kind="secondary" small onPress={() => router.push('/paywall?from=recovery')} /></Col></Panel>}
      <Txt v="caption">This is an estimate from your logged sets and what you tell us. It isn’t a measurement or medical advice. If you feel unwell or something hurts, rest and speak to a professional.</Txt>
    </Screen>
  );
}
