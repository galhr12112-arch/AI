import { router } from 'expo-router';
import { ArrowLeft, Check } from 'lucide-react-native';
import { useEffect, useMemo, useState } from 'react';
import { BackHandler, View } from 'react-native';
import { BRAND, cloudEnabled, DOWNLOAD } from '@/config';
import { getExercise } from '@/content/exercises';
import { DAY_LONG, DAY_SHORT, EQUIPMENT_PRESETS, GOAL_LABEL, LEVEL_LABEL, MUSCLE_LABEL } from '@/content/labels';
import { planMinutes } from '@/engine/duration';
import { generatePlan } from '@/engine/plan';
import type { Equipment, Goal, Gym, Level, Muscle, Profile, Units } from '@/engine/types';
import { uid } from '@/engine/util';
import { track } from '@/services/analytics';
import { completeOnboarding, useStore } from '@/store';
import { PlateArt } from '@/ui/barbell';
import { EquipmentPicker } from '@/ui/equipment';
import { repRange } from '@/ui/hooks';
import { Appear, Button, Chip, Choice, Col, Field, IconButton, Note, Panel, Press, Row, Screen, tap, Txt } from '@/ui/kit';
import { C, GUTTER, R, S } from '@/ui/theme';

const GOALS: [Goal, string][] = [['muscle', 'Moderate reps, plenty of quality sets'], ['strength', 'Heavier lifts, longer rests'], ['fat_loss', 'Hold on to muscle while you diet'], ['general', 'Balanced training you can keep up']];
const LEVELS: [Level, string][] = [['beginner', 'Less than six months of regular training'], ['intermediate', 'I know the main lifts and train most weeks'], ['advanced', 'Years of consistent, structured training']];
const FOCUS: Muscle[] = ['chest', 'upper_back', 'lats', 'side_delts', 'biceps', 'triceps', 'glutes', 'quads', 'hamstrings', 'abs', 'calves'];
const STEPS = ['welcome', 'goal', 'level', 'gym', 'days', 'prefs', 'plan'] as const;
const guessUnits = (): Units => { try { return /-(US|LR|MM)\b/.test(Intl.DateTimeFormat().resolvedOptions().locale) ? 'lb' : 'kg'; } catch { return 'kg'; } };

export default function Onboarding() {
  const [i, setI] = useState(0);
  const [goal, setGoal] = useState<Goal | null>(null);
  const [level, setLevel] = useState<Level | null>(null);
  const [preset, setPreset] = useState<string | null>(null);
  const [equipment, setEquipment] = useState<Equipment[]>([]);
  const [custom, setCustom] = useState(false);
  const [days, setDays] = useState<number[]>([]);
  const [minutes, setMinutes] = useState(60);
  const [units, setUnits] = useState<Units>(guessUnits);
  const [focus, setFocus] = useState<Muscle[]>([]);
  const [name, setName] = useState('');
  const step = STEPS[i]!;
  // Signing in to an existing account brings the plan with it.
  const restored = useStore((s) => !!s.profile && !!s.plan);
  useEffect(() => { if (restored) router.replace('/today'); }, [restored]);
  const go = (d: number) => setI((x) => Math.max(0, Math.min(STEPS.length - 1, x + d)));
  useEffect(() => { const h = BackHandler.addEventListener('hardwareBackPress', () => { if (i === 0) return false; go(-1); return true; }); return () => h.remove(); }, [i]);

  const made = useMemo(() => {
    if (step !== 'plan' || !goal || !level) return null;
    const gym: Gym = { id: uid(), name: EQUIPMENT_PRESETS.find((p) => p.id === preset)?.name ?? 'My gym', equipment };
    const profile: Profile = { id: 'me', name: name.trim(), goal, level, units, trainingDays: [...days].sort((a, b) => a - b), sessionMinutes: minutes, focus, activeGymId: gym.id, avoid: [], createdAt: new Date().toISOString(), aiConsentAt: null, analyticsOptIn: false };
    return { gym, profile, plan: generatePlan(profile, gym) };
  }, [step]);

  if (step === 'welcome') return (
    <Screen scroll={false} footer={<><Button label="Build my plan" onPress={() => go(1)} />{cloudEnabled ? <Button label="I already have an account" kind="ghost" onPress={() => router.push('/auth')} /> : DOWNLOAD ? <Button label="Restore a backup" kind="ghost" onPress={() => router.push('/data')} /> : null}</>}>
      <View style={{ flex: 1, justifyContent: 'space-between', paddingTop: S.xl }}>
        <Txt v="strong" color={C.accent}>{BRAND.name}</Txt>
        <Appear style={{ flex: 1, marginRight: -GUTTER, justifyContent: 'center', maxHeight: 360 }}><PlateArt /></Appear>
        <Col gap={S.m} style={{ paddingBottom: S.xl }}>
          <Txt v="display" style={{ fontSize: 54, lineHeight: 53 }}>{'Your gym.\nYour goals.\nYour plan.'}</Txt>
          <Txt color={C.dim} style={{ fontSize: 18, lineHeight: 26 }}>Know what to lift, how heavy, and what to do when the machine you need is taken.</Txt>
        </Col>
      </View>
    </Screen>
  );

  const toggle = <T,>(a: T[], v: T) => (a.includes(v) ? a.filter((x) => x !== v) : [...a, v]);
  const Q: Record<string, { title: string; sub: string; ok: boolean }> = {
    goal: { title: 'What are you training for?', sub: 'This sets your reps, rest and effort. You can change it whenever you like.', ok: !!goal },
    level: { title: 'How much lifting have you done?', sub: 'So we start you with movements that suit you.', ok: !!level },
    gym: { title: 'What can you train with?', sub: 'We only pick exercises you can actually do there.', ok: !!preset },
    days: { title: 'Which days work for you?', sub: 'Pick the ones you can keep on a normal week. Up to six.', ok: days.length > 0 },
    prefs: { title: 'A few last details', sub: 'Everything here is optional.', ok: true },
    plan: { title: 'Your first week', sub: '', ok: true },
  };
  const q = Q[step]!;
  const finish = () => { completeOnboarding(made!.profile, made!.gym, made!.plan); void track('onboarding_completed'); router.replace('/today'); };

  return (
    <Screen footer={<Button label={step === 'plan' ? 'Start training' : step === 'prefs' ? 'Show my plan' : 'Continue'} disabled={!q.ok} onPress={() => (step === 'plan' ? finish() : go(1))} />} bottom={S.l}>
      <Row gap={S.m}>
        <View style={{ marginLeft: -10 }}><IconButton icon={ArrowLeft} label="Back" onPress={() => go(-1)} /></View>
        <Row gap={5} style={{ flex: 1 }}>{STEPS.slice(1).map((s, k) => <View key={s} style={{ flex: 1, height: 4, borderRadius: 2, backgroundColor: k < i ? C.accent : C.raised }} />)}</Row>
      </Row>
      <Appear key={step} style={{ gap: S.xl }}>
        <Col gap={S.s}><Txt v="display" style={{ fontSize: 38, lineHeight: 39 }}>{q.title}</Txt>{q.sub ? <Txt color={C.dim}>{q.sub}</Txt> : null}</Col>

        {step === 'goal' ? <Col gap={S.s}>{GOALS.map(([g, d]) => <Choice key={g} title={GOAL_LABEL[g]} detail={d} on={goal === g} onPress={() => setGoal(g)} />)}</Col> : null}
        {step === 'level' ? <Col gap={S.s}>{LEVELS.map(([l, d]) => <Choice key={l} title={LEVEL_LABEL[l]} detail={d} on={level === l} onPress={() => setLevel(l)} />)}</Col> : null}
        {step === 'gym' ? <Col gap={S.s}>
          {EQUIPMENT_PRESETS.map((p) => <Choice key={p.id} title={p.name} detail={p.hint} on={preset === p.id} onPress={() => { setPreset(p.id); setEquipment(p.equipment); }} />)}
          {preset ? <Button label={custom ? 'Hide equipment list' : 'Adjust equipment'} kind="ghost" small onPress={() => setCustom(!custom)} /> : null}
          {preset && custom ? <EquipmentPicker value={equipment} onChange={setEquipment} /> : null}
        </Col> : null}
        {step === 'days' ? <Col gap={S.xl}>
          <Row gap={6}>{DAY_SHORT.map((d, k) => { const on = days.includes(k); return (
            <Press key={d} accessibilityLabel={DAY_LONG[k]} accessibilityState={{ selected: on }} disabled={!on && days.length >= 6} onPress={() => { tap(); setDays(toggle(days, k)); }} style={{ flex: 1, height: 64, borderRadius: R.m, alignItems: 'center', justifyContent: 'center', gap: 5, backgroundColor: on ? C.accent : C.surface }}>
              <Txt v="small" color={on ? C.accentInk : C.text}>{d}</Txt>{on ? <Check size={15} color={C.accentInk} strokeWidth={3} /> : <View style={{ height: 15 }} />}
            </Press>); })}</Row>
          <Col gap={S.s}><Txt v="strong">Time per session</Txt><Row gap={S.s} style={{ flexWrap: 'wrap' }}>{[30, 45, 60, 75, 90].map((m) => <Chip key={m} label={`${m} min`} on={minutes === m} onPress={() => setMinutes(m)} />)}</Row></Col>
          {days.length > 0 && days.length < 3 && goal !== 'general' ? <Note>{days.length === 1 ? 'One day still counts. You’ll get a full-body session.' : 'Two full-body days cover every major muscle twice a week.'}</Note> : null}
        </Col> : null}
        {step === 'prefs' ? <Col gap={S.xl}>
          <Col gap={S.s}><Txt v="strong">Units</Txt><Row gap={S.s}><Chip label="Kilograms" on={units === 'kg'} onPress={() => setUnits('kg')} /><Chip label="Pounds" on={units === 'lb'} onPress={() => setUnits('lb')} /></Row></Col>
          <Col gap={S.s}><Txt v="strong">Anything you want to bring up?</Txt><Txt v="small">Choose up to two.</Txt><Row gap={S.s} style={{ flexWrap: 'wrap' }}>{FOCUS.map((m) => <Chip key={m} label={MUSCLE_LABEL[m]} on={focus.includes(m)} disabled={!focus.includes(m) && focus.length >= 2} onPress={() => setFocus(toggle(focus, m))} />)}</Row></Col>
          <Field label="First name" value={name} onChangeText={setName} placeholder="Optional" autoComplete="given-name" textContentType="givenName" maxLength={40} returnKeyType="done" />
          <Note>{BRAND.short} gives general fitness guidance, not medical advice. Check with a doctor before you start if you have a health condition, an injury, or you’re pregnant.</Note>
        </Col> : null}
        {made && step === 'plan' ? <Col gap={S.l}>
          <Txt style={{ marginTop: -S.m }} color={C.dim}>{made.plan.name}, {made.plan.days.length === 1 ? 'one day' : `${made.plan.days.length} days`} a week. Weights come after your first session, once we know what you lift.</Txt>
          {made.plan.days.map((d, k) => <Appear key={d.id} delay={k * 70}><Panel><Col gap={S.m}>
            <Row between><View><Txt v="heading">{d.name}</Txt><Txt v="small">{DAY_LONG[made.profile.trainingDays[k]!]}</Txt></View><Txt v="small">about {planMinutes(d.items)} min</Txt></Row>
            <Col gap={6}>{d.items.map((x) => <Row key={x.exerciseId} between><Txt style={{ flex: 1 }}>{getExercise(x.exerciseId).name}</Txt><Txt v="small" style={{ fontVariant: ['tabular-nums'] }}>{x.sets} × {repRange(x)}</Txt></Row>)}</Col>
          </Col></Panel></Appear>)}
          <Col gap={S.s}><Txt v="heading">Why this plan</Txt>{made.plan.rationale.map((r) => <Txt key={r} color={C.dim}>{r}</Txt>)}</Col>
        </Col> : null}
      </Appear>
    </Screen>
  );
}
