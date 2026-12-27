import { useLocalSearchParams } from 'expo-router';
import { RotateCcw } from 'lucide-react-native';
import { useRef, useState } from 'react';
import { ActivityIndicator, Linking, View } from 'react-native';
import { EXERCISE_BY_ID } from '@/content/exercises';
import { PoseView, type PoseMessage } from '@/pose/PoseView';
import { type CounterState, type Landmark, newCounter, RULES, step } from '@/pose/reps';
import { usePoseResult } from '@/pose/result';
import { counterAvailable } from '@/pose/support';
import { track } from '@/services/analytics';
import { back, plural, useAwake } from '@/ui/hooks';
import { Button, Col, Empty, Header, Note, Row, Screen, thud, Txt } from '@/ui/kit';
import { C, isWeb, R, S } from '@/ui/theme';

const ERR: Record<string, string> = { denied: 'Camera access is off. You can turn it on in Settings, or keep counting yourself.', nocamera: 'No camera found on this device.', offline: 'The camera page couldn’t load. It needs a connection the first time.', failed: 'Tracking couldn’t start on this device. Count this one yourself.' };
export default function Counter() {
  useAwake('counter');
  const { e: id, s: setId } = useLocalSearchParams<{ e: string; s?: string }>();
  const rule = RULES[id], ex = EXERCISE_BY_ID[id];
  const [on, setOn] = useState(false), [status, setStatus] = useState('loading'), [err, setErr] = useState<string | null>(null);
  const [view, setView] = useState({ count: 0, tracking: false });
  const state = useRef<CounterState>(newCounter());
  const onMessage = (m: PoseMessage) => {
    if (m.type === 'status') setStatus(m.status);
    else if (m.type === 'error') setErr(m.error in ERR ? m.error : 'failed');
    else {
      const n = step(state.current, rule!, m.lm as unknown as Landmark[] | null, m.t);
      if (n.count > state.current.count) thud();
      state.current = n;
      setView((v) => (v.count === n.count && v.tracking === n.tracking ? v : { count: n.count, tracking: n.tracking }));
    }
  };
  if (!rule || !ex || !counterAvailable) return <Screen><Header title="Rep counter" onBack={back} /><Empty title="Not available for this exercise" body="The experimental counter only knows a few movements." /></Screen>;
  if (!on) return (
    <Screen footer={<Button label="Turn on the camera" onPress={() => { setOn(true); void track('rep_counter_used'); }} />}>
      <Header title="Rep counter" onBack={back} />
      <Txt v="display" style={{ fontSize: 38, lineHeight: 40 }}>An experiment, and it will miss some.</Txt>
      <Txt color={C.dim}>It follows one joint and counts full bends of your {ex.name}. We’ve tested the counting logic on simulated movement only, not on real lifters. Always check the number before you log it.</Txt>
      <Col gap={S.s}><Txt v="strong">Set up</Txt><Txt color={C.dim}>{rule.cue}. Use good light and keep other people out of the frame.</Txt></Col>
      <Note>It doesn’t check your form and can’t tell you whether a lift is safe. Video is processed on this device and never recorded or sent.</Note>
    </Screen>
  );
  return (
    <Screen scroll={false} footer={err ? <Button label="Go back" onPress={back} /> : <Row gap={S.s}><Button label="Reset" icon={RotateCcw} kind="secondary" onPress={() => { state.current = newCounter(); setView({ count: 0, tracking: false }); }} /><Button label={setId && view.count ? `Use ${plural(view.count, 'rep')}` : 'Done'} onPress={() => { if (setId && view.count) usePoseResult.setState({ setId, count: view.count }); back(); }} style={{ flex: 1 }} /></Row>}>
      <Header title={ex.name} subtitle="Experimental counter" onBack={back} />
      {err ? <Col gap={S.l} style={{ paddingTop: S.xl }}><Note tone="bad">{ERR[err]}</Note>{err === 'denied' && !isWeb ? <Button label="Open Settings" kind="secondary" small onPress={() => void Linking.openSettings()} /> : null}</Col> : <>
        <View style={{ flex: 1, borderRadius: R.l, overflow: 'hidden', backgroundColor: C.surface, marginTop: S.m }}><PoseView onMessage={onMessage} />{status !== 'ready' ? <View style={{ position: 'absolute', inset: 0, alignItems: 'center', justifyContent: 'center', gap: S.m, backgroundColor: C.surface }}><ActivityIndicator color={C.accent} /><Txt v="small">{status === 'camera' ? 'Waiting for the camera' : 'Loading the tracker'}</Txt></View> : null}</View>
        <Row between style={{ paddingTop: S.m }}><Txt v="small" color={view.tracking ? C.good : C.warn} style={{ flex: 1 }}>{view.tracking ? 'Tracking' : `Can’t see you clearly. ${rule.cue}.`}</Txt><Txt v="display" style={{ fontSize: 64, lineHeight: 66 }} accessibilityLiveRegion="polite">{view.count}</Txt></Row></>}
    </Screen>
  );
}
