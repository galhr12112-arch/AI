import { router, useLocalSearchParams } from 'expo-router';
import { Check, ChevronDown, ChevronLeft, ChevronRight, Dumbbell, Ellipsis, Flame, Info, Minus, Plus, Repeat2, ScanLine, SlidersHorizontal, Square, Timer, Trash2, Undo2 } from 'lucide-react-native';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, StyleSheet, TextInput, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getExercise } from '@/content/exercises';
import { MUSCLE_LABEL } from '@/content/labels';
import { remainingMinutes } from '@/engine/duration';
import { personalRecords } from '@/engine/analytics';
import { exerciseHistory } from '@/engine/history';
import type { Exercise, SetLog, Units, Workout, WorkoutExercise } from '@/engine/types';
import { formatLoad, fromUnits, increment, toUnits, uid } from '@/engine/util';
import { track } from '@/services/analytics';
import { play, say } from '@/services/sound';
import { usePoseResult } from '@/pose/result';
import { countable, counterAvailable } from '@/pose/support';
import { discardWorkout, finishWorkout, saveWorkout, useStore } from '@/store';
import { AdaptSheet, UndoBar } from '@/ui/adapt';
import { Barbell } from '@/ui/barbell';
import { back, clock, plural, relDay, repRange, setText, useAwake, useNow, useUnits } from '@/ui/hooks';
import { Button, cheer, Col, Confirm, Empty, IconButton, ListRow, Press, Row, Rule, Screen, Sheet, tap, thud, Txt } from '@/ui/kit';
import { extendRest, startRest, stopRest, useRest } from '@/ui/rest';
import { SwapSheet } from '@/ui/swap';
import { C, F, GUTTER, MAX_WIDTH, R, S } from '@/ui/theme';

type Draft = { kg: string; reps: string };
const num = (s: string) => { const n = Number(s.replace(',', '.')); return s.trim() && Number.isFinite(n) && n >= 0 ? n : null; };
const nextOpen = (x: WorkoutExercise | undefined) => x?.sets.find((s) => !s.doneAt);

/** What the steppers start on: what you logged, else what you just lifted if you changed it, else the target. */
function initial(x: WorkoutExercise, s: SetLog, u: Units): Draft {
  if (s.doneAt) return { kg: s.kg === null ? '' : formatLoad(s.kg, u, false), reps: String(s.reps ?? '') };
  const prev = [...x.sets].reverse().find((y) => y.doneAt && y.kind === s.kind && s.kind === 'work');
  const changed = prev && prev.kg !== null && prev.kg !== prev.targetKg && s.targetKg === prev.targetKg;
  const kg = changed ? prev.kg : s.targetKg;
  return { kg: kg === null ? '' : formatLoad(kg, u, false), reps: String(s.targetReps) };
}

export default function WorkoutRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const w = useStore((s) => s.workouts.find((x) => x.id === id));
  if (!w || w.status !== 'active') return <Screen><Empty title="This workout isn’t open" body="It may have been finished or discarded." action="Go to today" onAction={() => router.replace('/today')} /></Screen>;
  return <Session w={w} />;
}

function Stepper({ label, value, onChange, onStep, placeholder, unit }: { label: string; value: string; onChange: (v: string) => void; onStep: (d: number) => void; placeholder?: string; unit: string }) {
  return (
    <View style={{ flex: 1, alignItems: 'center' }}>
      <Txt v="small">{label}</Txt>
      <TextInput value={value} onChangeText={(t) => onChange(t.replace(/[^0-9.,]/g, '').slice(0, 6))} keyboardType="decimal-pad" selectTextOnFocus placeholder={placeholder ?? '–'} placeholderTextColor={C.lineStrong} accessibilityLabel={`${label}, ${unit}`} selectionColor={C.accent} maxFontSizeMultiplier={1.1} style={st.big} />
      <Row gap={S.s}><IconButton icon={Minus} label={`Decrease ${label}`} bg={C.raised} onPress={() => onStep(-1)} size={24} /><IconButton icon={Plus} label={`Increase ${label}`} bg={C.raised} onPress={() => onStep(1)} size={24} /></Row>
    </View>
  );
}

function RestBar({ workout }: { workout: Workout }) {
  const r = useRest();
  const on = r.workoutId === workout.id;
  const now = useNow(250, on);
  const left = (r.endsAt - now) / 1000;
  const buzzed = useRef('');
  useEffect(() => { if (on && left <= 0 && buzzed.current !== `${r.setId}${r.endsAt}`) { buzzed.current = `${r.setId}${r.endsAt}`; if (left > -2) cheer(); } }, [on, left, r.setId, r.endsAt]);
  if (!on) return null;
  const set = workout.exercises.flatMap((x) => x.sets).find((s) => s.id === r.setId);
  const rate = (rir: number) => { tap(); saveWorkout({ ...workout, exercises: workout.exercises.map((x) => ({ ...x, sets: x.sets.map((s) => (s.id === r.setId ? { ...s, rir } : s)) })) }); };
  return (
    <Animated.View entering={FadeInDown.duration(220)} style={{ gap: S.m, paddingBottom: S.m }}>
      <View style={{ height: 3, backgroundColor: C.raised, borderRadius: 2 }}><View style={{ height: 3, borderRadius: 2, backgroundColor: C.accent, width: `${Math.max(0, Math.min(100, (left / r.total) * 100))}%` }} /></View>
      <Row between><Row gap={S.s}><Timer size={20} color={left > 0 ? C.accent : C.good} /><Txt v="number" accessibilityLabel={left > 0 ? `Rest, ${Math.round(left)} seconds left` : 'Rest done'}>{left > 0 ? clock(left) : 'Ready'}</Txt></Row><Row gap={S.s}><Button label="+30 s" kind="secondary" small onPress={() => extendRest(30)} /><Button label={left > 0 ? 'Skip' : 'Hide'} kind="secondary" small onPress={stopRest} /></Row></Row>
      {set?.doneAt && set.kind === 'work' ? <Col gap={6}><Txt v="small">How many more good reps were in you?</Txt><Row gap={6}>{[0, 1, 2, 3, 4].map((n) => <Press key={n} accessibilityLabel={n === 4 ? '4 or more reps left' : `${n} reps left`} accessibilityState={{ selected: set.rir === n }} onPress={() => rate(n)} style={{ flex: 1, height: 44, borderRadius: R.s, alignItems: 'center', justifyContent: 'center', backgroundColor: set.rir === n ? C.accent : C.raised }}><Txt v="strong" color={set.rir === n ? C.accentInk : C.text}>{n === 4 ? '4+' : n}</Txt></Press>)}</Row></Col> : null}
    </Animated.View>
  );
}

function Session({ w }: { w: Workout }) {
  useAwake('workout');
  const insets = useSafeAreaInsets();
  const u = useUnits(), { workouts, today } = useStore();
  const [xid, setXid] = useState(() => (w.exercises.find((x) => nextOpen(x)) ?? w.exercises[0])?.id);
  const [sid, setSid] = useState<string | null>(null);
  const [sheet, setSheet] = useState<null | 'swap' | 'adapt' | 'menu' | 'finish' | 'discard' | 'list'>(null);
  const [why, setWhy] = useState(false);
  const [timing, setTiming] = useState<number | null>(null);
  const [error, setError] = useState('');
  const elapsed = useNow(1000);

  const index = Math.max(0, w.exercises.findIndex((x) => x.id === xid));
  const x = w.exercises[index];
  const lastIndex = useRef(0);
  if (w.exercises[index]?.id === xid) lastIndex.current = index;
  const e = x ? getExercise(x.exerciseId) : null;
  const set = x?.sets.find((s) => s.id === sid) ?? nextOpen(x) ?? null;
  const [draft, setDraft] = useState<Draft>({ kg: '', reps: '' });
  // Reload the steppers when the set changes, or its target does (after an adjustment).
  useEffect(() => { if (x && set) setDraft(initial(x, set, u)); setError(''); setTiming(null); }, [x?.id, set?.id, set?.targetKg, set?.targetReps, !!set?.doneAt]);
  useEffect(() => { setWhy(false); setSid(null); }, [xid]);
  const counted = usePoseResult();
  useEffect(() => { if (counted.setId && counted.setId === set?.id) { setDraft((d) => ({ ...d, reps: String(counted.count) })); usePoseResult.setState({ setId: null }); } }, [counted.setId]);
  // Adding or swapping an exercise changes ids; stay somewhere that exists.
  useEffect(() => { if (w.exercises.length && !w.exercises.some((y) => y.id === xid)) setXid(w.exercises[Math.min(lastIndex.current, w.exercises.length - 1)]!.id); }, [w.exercises]);

  const last = useMemo(() => (e ? exerciseHistory(workouts, e.id)[0] : undefined), [e, workouts]);
  const edit = (f: (x: WorkoutExercise) => WorkoutExercise) => saveWorkout({ ...w, exercises: w.exercises.map((y) => (y.id === x!.id ? f(y) : y)) });
  const doneSets = w.exercises.reduce((a, y) => a + y.sets.filter((s) => s.doneAt).length, 0);
  const openSets = w.exercises.reduce((a, y) => a + y.sets.filter((s) => !s.doneAt).length, 0);
  const finish = () => { stopRest(); const d = finishWorkout(w); void track('workout_completed'); cheer(); play('finish');
    const records = personalRecords(useStore.getState().workouts).filter((p) => p.workoutId === d.id).length;
    say(`Workout complete.${records ? ` ${plural(records, 'new record')}.` : ''}`); router.replace(`/summary/${d.id}?new=1`); };

  // Tell someone holding a plank when they've reached the target. They can't look at the screen.
  useEffect(() => {
    if (timing === null || !set) return;
    const id = setTimeout(() => { play('done'); say('That’s your target'); }, Math.max(0, timing + set.targetReps * 1000 - Date.now()));
    return () => clearTimeout(id);
  }, [timing, set?.id]);

  const kg = num(draft.kg), kgStored = kg === null || kg === 0 ? null : fromUnits(kg, u);
  const log = () => {
    if (!x || !e || !set) return;
    let reps = num(draft.reps);
    if (timing !== null) { reps = Math.round((Date.now() - timing) / 1000); setTiming(null); }
    if (!reps || reps < 1 || reps > (e.loadType === 'timed' ? 3600 : 200)) { setError(e.loadType === 'timed' ? 'Enter how long you held it.' : 'Enter the reps you did.'); return; }
    if (e.loadType === 'external' && !kgStored) { setError('Enter the weight you used.'); return; }
    if ((kgStored ?? 0) > 700) { setError('Check that weight. It looks too high.'); return; }
    thud();
    const editing = !!set.doneAt;
    const sets = x.sets.map((s) => (s.id === set.id ? { ...s, kg: kgStored, reps: Math.round(reps!), doneAt: s.doneAt ?? new Date().toISOString() } : s));
    const exercises = w.exercises.map((y) => (y.id === x.id ? { ...y, sets } : y));
    saveWorkout({ ...w, exercises });
    setSid(null); setError('');
    if (editing) { play('log'); return; }
    const more = sets.find((s) => !s.doneAt);
    const nx = more ? null : w.exercises.slice(index + 1).find((y) => nextOpen(y)) ?? w.exercises.find((y) => y.id !== x.id && nextOpen(y));
    if (!more && !nx) { stopRest(); play('log'); say('That’s every set.'); return; }
    startRest(w.id, set.id, set.kind === 'warmup' ? Math.min(60, x.rx.restSec) : x.rx.restSec, more ? `Next: ${e.name}` : `Next: ${getExercise(nx!.exerciseId).name}`);
    if (nx) setXid(nx.id);
  };
  const stepKg = (d: number) => { if (!e) return; const inc = toUnits(e.loadType === 'external' ? increment(e, u) : u === 'lb' ? fromUnits(5, 'lb') : 2.5, u); const v = Math.max(0, (kg ?? 0) + d * inc); setDraft({ ...draft, kg: v ? String(Math.round(v * 100) / 100) : '' }); setError(''); };
  const stepReps = (d: number) => { const inc = e?.loadType === 'timed' ? 5 : 1; setDraft({ ...draft, reps: String(Math.max(1, (num(draft.reps) ?? 0) + d * inc)) }); setError(''); };
  const barbell = !!e && e.equipment.includes('barbell') && !e.equipment.includes('landmine') && e.loadType === 'external';
  const workNo = x && set ? x.sets.filter((s) => s.kind === set.kind).findIndex((s) => s.id === set.id) + 1 : 0;
  const workCount = x && set ? x.sets.filter((s) => s.kind === set.kind).length : 0;
  const allDone = w.exercises.length > 0 && openSets === 0;

  const Top = (
    <View style={{ paddingTop: insets.top + 4, paddingHorizontal: GUTTER, width: '100%', maxWidth: MAX_WIDTH, alignSelf: 'center' }}>
      <Row between gap={4}>
        <View style={{ marginLeft: -12 }}><IconButton icon={ChevronDown} label="Minimise workout" onPress={() => { back(); }} /></View>
        <View style={{ flex: 1 }}><Txt v="strong" numberOfLines={1}>{w.name}</Txt><Txt v="caption" style={{ fontVariant: ['tabular-nums'] }}>{clock((elapsed - Date.parse(w.startedAt!)) / 1000)}{openSets ? `, about ${remainingMinutes(w)} min left` : ''}</Txt></View>
        <IconButton icon={SlidersHorizontal} label="Adjust this session" onPress={() => setSheet('adapt')} />
        <Button label="Finish" kind="secondary" small onPress={() => setSheet('finish')} />
      </Row>
      <Press onPress={() => setSheet('list')} accessibilityLabel={`Exercise ${index + 1} of ${w.exercises.length}. Show all`} style={{ height: 44, marginTop: -6, marginBottom: -4, justifyContent: 'center' }}><Row gap={4}>{w.exercises.map((y, i) => { const f = y.sets.length ? y.sets.filter((s) => s.doneAt).length / y.sets.length : 0; return <View key={y.id} style={{ flex: 1, height: i === index ? 6 : 4, borderRadius: 3, backgroundColor: i === index ? C.lineStrong : C.raised, overflow: 'hidden' }}><View style={{ width: `${f * 100}%`, height: '100%', backgroundColor: C.accent }} /></View>; })}</Row></Press>
    </View>
  );
  const Bottom = ({ children }: { children?: ReactNode }) => <View style={{ borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.line, backgroundColor: '#0E0E10' }}><View style={{ paddingHorizontal: GUTTER, paddingTop: S.m, paddingBottom: Math.max(insets.bottom, S.m), width: '100%', maxWidth: MAX_WIDTH, alignSelf: 'center' }}><RestBar workout={w} />{children}</View></View>;

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      {Top}
      <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" automaticallyAdjustKeyboardInsets showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: GUTTER, paddingBottom: S.xl, gap: S.l, width: '100%', maxWidth: MAX_WIDTH, alignSelf: 'center' }}>
        <UndoBar workoutId={w.id} />
        {!x || !e ? <Empty icon={Dumbbell} title="Nothing here yet" body="Add the first thing you want to do." action="Add exercise" onAction={() => router.push(`/pick?w=${w.id}`)} /> : <>
          <Row style={{ alignItems: 'flex-start' }} between>
            <View style={{ flex: 1, gap: 2 }}><Txt v="display" style={{ fontSize: 36, lineHeight: 37 }}>{e.name}</Txt><Txt v="small">{e.primary.map((m) => MUSCLE_LABEL[m]).join(', ')}. {x.rx.sets} × {repRange(x.rx)}{e.unilateral ? ' each side' : ''}{e.loadType === 'timed' || !x.evidence.length ? '' : x.rx.rir ? `. Stop ${plural(x.rx.rir, 'rep')} short of your limit` : ''}</Txt></View>
            <Row gap={0} style={{ marginRight: -10 }}><IconButton icon={Repeat2} label={`Swap ${e.name}`} color={C.accent} onPress={() => setSheet('swap')} /><IconButton icon={Ellipsis} label="Exercise options" onPress={() => setSheet('menu')} /></Row>
          </Row>

          {set ? <View style={{ backgroundColor: C.surface, borderRadius: R.l, padding: S.l, gap: S.m }}>
            <Row between><Row gap={6}>{set.kind === 'warmup' ? <Flame size={16} color={C.dim} /> : null}<Txt v="strong">{set.doneAt ? 'Editing ' : ''}{set.kind === 'warmup' ? (set.doneAt ? 'warm-up' : 'Warm-up') : set.doneAt ? 'set' : 'Set'} {workNo} of {workCount}</Txt></Row>{set.doneAt ? <Button label="Undo set" icon={Undo2} kind="ghost" small onPress={() => { edit((y) => ({ ...y, sets: y.sets.map((s) => (s.id === set.id ? { ...s, doneAt: null, kg: null, reps: null, rir: null } : s)) })); setSid(null); }} style={{ minHeight: 32, paddingHorizontal: 0 }} /> : last && set.kind === 'work' && last.sets[workNo - 1] ? <Txt v="small">Last time {setText(last.sets[workNo - 1]!, e, u)}</Txt> : null}</Row>
            <Row gap={S.s}>
              <Stepper label={e.loadType === 'assisted' ? 'Assistance' : e.loadType === 'external' ? (e.perHand ? 'Each hand' : 'Weight') : 'Added weight'} unit={u} value={draft.kg} placeholder={e.loadType === 'external' ? '?' : '0'} onChange={(v) => { setDraft({ ...draft, kg: v }); setError(''); }} onStep={stepKg} />
              <Txt v="heading" color={C.faint} style={{ paddingTop: 8 }}>{u}</Txt>
              {e.loadType === 'timed' && timing !== null ? <View style={{ flex: 1, alignItems: 'center' }}><Txt v="small">Holding</Txt><Txt style={[st.big, { color: C.accent }]}>{clock((elapsed - timing) / 1000)}</Txt></View> : <Stepper label={e.loadType === 'timed' ? 'Seconds' : e.unilateral ? 'Reps each side' : 'Reps'} unit="reps" value={draft.reps} onChange={(v) => { setDraft({ ...draft, reps: v }); setError(''); }} onStep={stepReps} />}
            </Row>
            {barbell && kgStored ? <Barbell kg={kgStored} units={u} /> : null}
            {!set.targetKg && e.loadType === 'external' && !set.doneAt && !kgStored ? <Txt v="small" center>Pick a weight you’re confident with for {repRange(x.rx)} reps. Next time we’ll set it for you.</Txt> : null}
            {error ? <Txt v="small" color={C.bad} center accessibilityLiveRegion="assertive">{error}</Txt> : null}
          </View> : <View style={{ backgroundColor: C.surface, borderRadius: R.l, padding: S.l, gap: S.s }}><Row gap={S.s}><Check size={20} color={C.good} strokeWidth={3} /><Txt v="strong">{e.name} is done</Txt></Row>{allDone ? <Txt color={C.dim}>That’s everything. Nice work.</Txt> : null}</View>}

          <Press onPress={() => { tap(); setWhy(!why); }} accessibilityState={{ expanded: why }} scale={0.99}><Col gap={6}><Txt color={C.dim}>{x.reason}</Txt>{x.evidence.length ? why ? <View style={{ gap: 2 }}>{x.evidence.map((v) => <Txt key={v} v="small">{v}</Txt>)}</View> : <Txt v="small" color={C.accentText}>What this is based on</Txt> : null}{x.swappedFrom ? <Txt v="small">Swapped in for {getExercise(x.swappedFrom).name}</Txt> : null}</Col></Press>

          <View>{x.sets.map((s, i) => { const n = x.sets.slice(0, i + 1).filter((y) => y.kind === s.kind).length; const cur = s.id === set?.id; return (
            <View key={s.id}>{i ? <Rule /> : null}<Press onPress={() => { tap(); setSid(s.id); }} scale={0.99} accessibilityLabel={`${s.kind === 'warmup' ? 'Warm-up' : 'Set'} ${n}, ${s.doneAt ? `done, ${setText(s, e, u)}` : 'not done'}`}><Row style={{ minHeight: 48 }}>
              <View style={{ width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: s.doneAt ? C.accent : 'transparent', borderWidth: s.doneAt ? 0 : 1.5, borderColor: cur ? C.accent : C.lineStrong }}>{s.doneAt ? <Check size={15} color={C.accentInk} strokeWidth={3} /> : <Txt v="caption" color={cur ? C.text : C.dim}>{s.kind === 'warmup' ? 'W' : n}</Txt>}</View>
              <Txt style={{ flex: 1, fontVariant: ['tabular-nums'] }} color={s.doneAt || cur ? C.text : C.dim}>{s.doneAt ? setText(s, e, u) : setText({ kg: s.targetKg, reps: s.targetReps }, e, u)}</Txt>
              {s.doneAt && s.rir !== null ? <Txt v="small">{s.rir >= 4 ? '4+' : s.rir} left</Txt> : !s.doneAt ? <Txt v="small">{s.kind === 'warmup' ? 'warm-up' : 'target'}</Txt> : null}
            </Row></Press></View>); })}</View>
          <Row gap={S.s} between><Button label="Add set" icon={Plus} kind="ghost" small style={{ paddingHorizontal: 0 }} onPress={() => edit((y) => { const l = [...y.sets].reverse().find((s) => s.kind === 'work'); return { ...y, sets: [...y.sets, { id: uid(), kind: 'work', targetKg: l?.kg ?? l?.targetKg ?? null, targetReps: l?.targetReps ?? y.rx.repMin, kg: null, reps: null, rir: null, doneAt: null }] }; })} />
            <Row gap={0} style={{ marginRight: -10 }}><IconButton icon={ChevronLeft} label="Previous exercise" color={index ? C.text : C.lineStrong} onPress={() => index && setXid(w.exercises[index - 1]!.id)} /><Txt v="small">{index + 1} of {w.exercises.length}</Txt><IconButton icon={ChevronRight} label="Next exercise" color={index < w.exercises.length - 1 ? C.text : C.lineStrong} onPress={() => index < w.exercises.length - 1 && setXid(w.exercises[index + 1]!.id)} /></Row></Row>
        </>}
      </ScrollView>
      {Bottom({ children: allDone && !sid ? <Button label="Finish workout" onPress={finish} /> : set && e ? <Row gap={S.s}>
        {e.loadType === 'timed' && !set.doneAt && timing === null ? <Button label="Time it" icon={Timer} kind="secondary" onPress={() => { stopRest(); play('start'); say('Go'); setTiming(Date.now()); }} style={{ paddingHorizontal: S.l }} /> : null}
        <Button label={set.doneAt ? 'Save set' : timing !== null ? 'Stop and log' : 'Log set'} icon={timing !== null ? Square : Check} onPress={log} style={{ flex: 1 }} />
      </Row> : x ? <Button label="Next exercise" onPress={() => { const n = w.exercises.find((y) => nextOpen(y)); if (n) setXid(n.id); }} /> : null })}

      <AdaptSheet workout={w} open={sheet === 'adapt'} onClose={() => setSheet(null)} />
      <SwapSheet workout={w} item={x} open={sheet === 'swap'} onClose={() => setSheet(null)} onMoved={setXid} />
      <Sheet open={sheet === 'menu'} onClose={() => setSheet(null)} title={e?.name ?? ''}>
        {x && e ? <View>
          <ListRow icon={Info} title="How to do it" onPress={() => { setSheet(null); router.push(`/exercise/${e.id}`); }} /><Rule />
          {counterAvailable && countable(e.id) && set ? <><ListRow icon={ScanLine} title="Count reps with the camera" detail="Experimental" onPress={() => { setSheet(null); router.push(`/counter?e=${e.id}&s=${set.id}`); }} /><Rule /></> : null}
          <ListRow icon={Repeat2} title="Swap exercise" onPress={() => setSheet('swap')} /><Rule />
          <ListRow icon={Plus} title="Add another exercise" onPress={() => { setSheet(null); router.push(`/pick?w=${w.id}`); }} /><Rule />
          {nextOpen(x) && x.sets.length > 1 ? <><ListRow icon={Minus} title="Remove one set" onPress={() => { const l = [...x.sets].reverse().find((s) => !s.doneAt)!; edit((y) => ({ ...y, sets: y.sets.filter((s) => s.id !== l.id) })); setSheet(null); }} /><Rule /></> : null}
          {x.sets.some((s) => s.doneAt) ? (nextOpen(x) ? <ListRow icon={Check} title="Done with this one" detail="Keeps the sets you’ve logged" onPress={() => { edit((y) => ({ ...y, sets: y.sets.filter((s) => s.doneAt) })); setSheet(null); }} /> : null) : <ListRow icon={Trash2} danger title="Remove from this session" onPress={() => { saveWorkout({ ...w, exercises: w.exercises.filter((y) => y.id !== x.id) }); setSheet(null); }} />}
        </View> : null}
      </Sheet>
      <Sheet open={sheet === 'list'} onClose={() => setSheet(null)} title="This session" footer={<Button label="Add exercise" icon={Plus} kind="secondary" onPress={() => { setSheet(null); router.push(`/pick?w=${w.id}`); }} />}>
        <View>{w.exercises.map((y, i) => { const d = y.sets.filter((s) => s.doneAt).length; return <View key={y.id}>{i ? <Rule /> : null}<ListRow title={getExercise(y.exerciseId).name} detail={`${d} of ${plural(y.sets.length, 'set')}`} selected={i === index} onPress={() => { setXid(y.id); setSheet(null); }} right={d === y.sets.length ? <Check size={19} color={C.accent} strokeWidth={3} /> : null} /></View>; })}</View>
      </Sheet>
      <Sheet open={sheet === 'finish'} onClose={() => setSheet(null)} title={doneSets ? 'Finish workout?' : 'Nothing logged yet'} footer={<>{doneSets ? <Button label="Finish and save" onPress={() => { setSheet(null); finish(); }} /> : null}<Button label="Keep going" kind={doneSets ? 'ghost' : 'primary'} onPress={() => setSheet(null)} /><Button label="Discard workout" kind="danger" onPress={() => setSheet('discard')} /></>}>
        <Txt color={C.dim}>{doneSets ? (openSets ? `${plural(doneSets, 'set')} logged. The ${plural(openSets, 'set')} you didn’t do won’t count against you.` : `${plural(doneSets, 'set')} logged.`) : 'Log at least one set to save this workout, or discard it and it goes back on your plan.'}</Txt>
      </Sheet>
      <Confirm open={sheet === 'discard'} onClose={() => setSheet(null)} danger title="Discard this workout?" body={doneSets ? `This deletes the ${plural(doneSets, 'set')} you logged. It can’t be undone.` : w.planDayId ? `It goes back on your plan for ${relDay(w.date, today).toLowerCase()}.` : 'Nothing has been logged.'} action="Discard" onConfirm={() => { stopRest(); router.replace('/today'); discardWorkout(w); }} />
    </View>
  );
}
const st = StyleSheet.create({ big: { fontFamily: F.headBold, fontSize: 58, lineHeight: 64, height: 68, width: '100%', textAlign: 'center', color: C.text, fontVariant: ['tabular-nums'], padding: 0 } });
