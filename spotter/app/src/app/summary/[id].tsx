import { router, useLocalSearchParams } from 'expo-router';
import { ArrowLeft, Trash2 } from 'lucide-react-native';
import { useState } from 'react';
import { View } from 'react-native';
import { getExercise } from '@/content/exercises';
import { personalRecords, workoutVolume } from '@/engine/analytics';
import { isLogged } from '@/engine/history';
import { nextTarget } from '@/engine/progression';
import { formatLoad, sum, toUnits } from '@/engine/util';
import { deleteWorkout, useStore } from '@/store';
import { back, longDate, plural, sessionMinutes, setText } from '@/ui/hooks';
import { Appear, Button, Col, Confirm, Empty, Header, IconButton, Press, Row, Rule, Screen, Section, Txt } from '@/ui/kit';
import { C, S } from '@/ui/theme';
import { PRList } from '@/ui/training';

export default function Summary() {
  const { id, new: fresh } = useLocalSearchParams<{ id: string; new?: string }>();
  const { workouts, profile, today } = useStore();
  const [del, setDel] = useState(false);
  const w = workouts.find((x) => x.id === id);
  if (!w || !profile) return <Screen><Header title="Workout" onBack={back} backIcon={ArrowLeft} /><Empty title="Workout not found" body="It may have been deleted." action="Go to today" onAction={() => router.replace('/today')} /></Screen>;
  const u = profile.units, prs = personalRecords(workouts).filter((p) => p.workoutId === w.id), mins = sessionMinutes(w), vol = workoutVolume(w);
  const stats = [[String(sum(w.exercises.map((x) => x.sets.filter((s) => s.kind === 'work' && isLogged(s)).length))), 'sets'], ...(vol ? [[Math.round(toUnits(vol, u)).toLocaleString(), `${u} lifted`]] : []), ...(mins !== null ? [[String(mins), 'minutes']] : [])];
  const next = w.date === today ? w.exercises.slice(0, 5).map((x) => ({ x, t: nextTarget(x.exerciseId, x.rx, workouts, today, u) })) : [];
  return (
    <Screen footer={fresh ? <Button label="Done" onPress={() => router.replace('/today')} /> : undefined}>
      {fresh ? <Appear><Txt v="display" style={{ paddingTop: S.l }}>{prs.length ? (prs.length === 1 ? 'A new record' : `${prs.length} new records`) : 'That’s in the log'}</Txt><Txt color={C.dim}>{w.name}, {longDate(w.date)}</Txt></Appear>
        : <Header title={w.name} subtitle={longDate(w.date)} onBack={back} backIcon={ArrowLeft} right={<IconButton icon={Trash2} label="Delete workout" color={C.dim} onPress={() => setDel(true)} />} />}
      <Row gap={S.xl}>{stats.map(([v, l]) => <View key={l}><Txt v="title">{v}</Txt><Txt v="small">{l}</Txt></View>)}</Row>
      {prs.length ? <Section title="Records"><PRList prs={prs} units={u} /></Section> : null}
      {w.adaptations.length ? <Txt v="small">{w.adaptations.join(', ')}</Txt> : null}
      <Section title="What you did"><View>{w.exercises.map((x, i) => { const e = getExercise(x.exerciseId); return <View key={x.id}>{i ? <Rule /> : null}<Press onPress={() => router.push(`/exercise/${e.id}`)} scale={0.99} style={{ paddingVertical: S.m, gap: 2 }}><Txt v="strong">{e.name}</Txt>{x.sets.filter(isLogged).map((s) => <Txt key={s.id} v="small">{setText(s, e, u)}{s.kind === 'warmup' ? ', warm-up' : s.rir !== null ? `, ${s.rir >= 4 ? '4+' : s.rir} left` : ''}</Txt>)}{x.swappedFrom ? <Txt v="caption">Instead of {getExercise(x.swappedFrom).name}</Txt> : null}</Press></View>; })}</View></Section>
      {next.length ? <Section title="Next time">{next.map(({ x, t }) => <Col key={x.id} gap={2}><Row between><Txt v="strong" style={{ flex: 1 }}>{getExercise(x.exerciseId).name}</Txt>{t.kg ? <Txt v="heading">{formatLoad(t.kg, u)}</Txt> : null}</Row><Txt v="small">{t.reason}</Txt></Col>)}</Section> : null}
      <Confirm open={del} onClose={() => setDel(false)} danger title="Delete this workout?" body="Its sets and records are removed from your history and progress. This can’t be undone." action="Delete workout" onConfirm={() => { setDel(false); deleteWorkout(w.id); back(); }} />
    </Screen>
  );
}
