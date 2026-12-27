import { router } from 'expo-router';
import { CalendarClock, ChevronRight, CircleUserRound, HeartPulse, SlidersHorizontal, Trophy } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { insights, personalRecords, weekStreak, workoutVolume } from '@/engine/analytics';
import { remainingMinutes } from '@/engine/duration';
import { assessRecovery } from '@/engine/recovery';
import { missedThisWeek } from '@/engine/schedule';
import { addDays, sum, toUnits, weekStart } from '@/engine/util';
import { track } from '@/services/analytics';
import { hydrate, isPro, startEmpty, startWorkout, useStore } from '@/store';
import { AdaptSheet, UndoBar } from '@/ui/adapt';
import { greeting, longDate, plural, relDay, sessionMinutes } from '@/ui/hooks';
import { Appear, Button, Col, IconButton, ListRow, Panel, Press, Row, Screen, Section, Txt } from '@/ui/kit';
import { C, S } from '@/ui/theme';
import { ExerciseLines, PRList, WeekStrip } from '@/ui/training';

export default function Today() {
  const { profile, workouts, checkins, today } = useStore();
  const pro = useStore(isPro);
  const [adapt, setAdapt] = useState(false);
  const p = profile!, u = p.units;
  const active = workouts.find((w) => w.status === 'active');
  const planned = workouts.filter((w) => w.status === 'planned' && w.date === today)[0];
  const doneToday = workouts.filter((w) => w.status === 'done' && w.date === today && w.source !== 'import').slice(-1)[0];
  const next = workouts.filter((w) => w.status === 'planned' && w.date > today).sort((a, b) => a.date.localeCompare(b.date))[0];
  const missed = missedThisWeek(workouts, today);
  const session = useMemo(() => (planned ? hydrate(planned) : null), [planned, workouts]);
  const rec = useMemo(() => assessRecovery(workouts, checkins, today), [workouts, checkins, today]);
  const prs = useMemo(() => personalRecords(workouts).sort((a, b) => b.date.localeCompare(a.date)).filter((x, i, all) => all.findIndex((y) => y.exerciseId === x.exerciseId) === i).slice(0, 3), [workouts]);
  const tips = useMemo(() => insights(workouts, p, today), [workouts, p, today]);
  const mon = weekStart(today);
  const doneWeek = workouts.filter((w) => w.status === 'done' && w.date >= mon && w.date <= addDays(mon, 6)).length;
  const target = p.trainingDays.length, streak = weekStreak(workouts, today, target);
  const begin = (w: typeof planned) => { const s = startWorkout(w!); void track('workout_started'); router.push(`/workout/${s.id}`); };

  return (
    <Screen>
      <Row between>
        <View style={{ flex: 1 }}><Txt v="small">{longDate(today)}</Txt><Txt v="title">{p.name ? `${greeting()}, ${p.name}` : greeting()}</Txt></View>
        <View style={{ marginRight: -8 }}><IconButton icon={CircleUserRound} label="Profile and settings" size={27} onPress={() => router.push('/settings')} /></View>
      </Row>

      {active ? (
        <Panel style={{ backgroundColor: C.accentSoft }} pad={20}><Col gap={S.l}>
          <View><Txt v="small" color={C.accentText}>In progress</Txt><Txt v="display" style={{ fontSize: 40, lineHeight: 42 }}>{active.name}</Txt><Txt color={C.dim}>{active.exercises.length ? `${sum(active.exercises.map((x) => x.sets.filter((s) => s.doneAt).length))} sets logged, about ${remainingMinutes(active)} min left` : 'Add your first exercise'}</Txt></View>
          <Button label="Resume" onPress={() => router.push(`/workout/${active.id}`)} />
        </Col></Panel>
      ) : session ? (
        <Col gap={S.l}>
          <View><Txt v="display" style={{ fontSize: 52, lineHeight: 53 }}>{session.name}</Txt><Txt color={C.dim}>{plural(session.exercises.length, 'exercise')}, about {remainingMinutes(session)} min</Txt></View>
          <UndoBar workoutId={session.id} />
          <ExerciseLines workout={session} units={u} />
          <Row gap={S.s}><Button label="Start workout" onPress={() => begin(session)} style={{ flex: 1 }} /><Button label="Adjust" icon={SlidersHorizontal} kind="secondary" onPress={() => setAdapt(true)} style={{ paddingHorizontal: S.l }} /></Row>
          <AdaptSheet workout={session} open={adapt} onClose={() => setAdapt(false)} />
        </Col>
      ) : doneToday ? (
        <Press onPress={() => router.push(`/summary/${doneToday.id}`)} scale={0.99}><Col gap={S.s}>
          <Txt v="small" color={C.good}>Done for today</Txt><Txt v="display">{doneToday.name}</Txt>
          <Txt color={C.dim}>{[plural(sum(doneToday.exercises.map((x) => x.sets.filter((s) => s.kind === 'work').length)), 'set'), workoutVolume(doneToday) ? `${Math.round(toUnits(workoutVolume(doneToday), u)).toLocaleString()} ${u} lifted` : null, sessionMinutes(doneToday) !== null ? `${sessionMinutes(doneToday)} min` : null].filter(Boolean).join(', ')}</Txt>
          {next ? <Txt v="small">Next: {next.name}, {relDay(next.date, today)}</Txt> : null}
        </Col></Press>
      ) : (
        <Col gap={S.l}>
          <View><Txt v="display">Rest day</Txt><Txt color={C.dim}>{next ? `${next.name} is next, ${relDay(next.date, today).toLowerCase() === 'tomorrow' ? 'tomorrow' : `on ${relDay(next.date, today)}`}.` : 'Nothing left on this week’s plan.'}</Txt></View>
          <Row gap={S.s} style={{ flexWrap: 'wrap' }}>{next ? <Button label="Train it today" kind="secondary" small onPress={() => begin(next)} /> : null}<Button label="Open session" kind="secondary" small onPress={() => { const w = startEmpty(); router.push(`/workout/${w.id}`); }} /></Row>
        </Col>
      )}

      {missed.length && !active ? <Press onPress={() => router.push('/week')} scale={0.99}><Panel><Row><CalendarClock size={22} color={C.accent} /><View style={{ flex: 1 }}><Txt v="strong">{missed.length === 1 ? `${missed[0]!.name} didn’t happen` : `${missed.length} sessions didn’t happen`}</Txt><Txt v="small">No problem. See how the rest of the week can absorb it.</Txt></View><ChevronRight size={20} color={C.faint} /></Row></Panel></Press> : null}

      <Section title="This week" action="History" onAction={() => router.push('/history')}>
        <WeekStrip workouts={workouts} today={today} onDay={() => router.push('/plan')} />
        <Txt v="small">{doneWeek} of {plural(target, 'session')} done{streak > 1 ? `, ${streak}-week streak.` : '.'}</Txt>
      </Section>

      <Section title="Recovery" action={rec.checkedInToday ? 'Details' : 'Check in'} onAction={() => router.push(rec.checkedInToday ? '/recovery' : '/checkin')}>
        <Press onPress={() => router.push('/recovery')} scale={0.99}><Row style={{ alignItems: 'flex-start' }}><HeartPulse size={22} color={rec.band === 'ready' ? C.good : rec.band === 'rest' ? C.bad : rec.band === 'easier' ? C.warn : C.dim} style={{ marginTop: 2 }} /><View style={{ flex: 1, gap: 2 }}><Txt v="strong">{rec.title}</Txt><Txt color={C.dim}>{rec.advice}</Txt></View></Row></Press>
      </Section>

      {tips.length ? <Section title="From your coach" action="All findings" onAction={() => router.push('/progress')}>
        {pro ? <Col gap={4}><Txt v="strong">{tips[0]!.title}</Txt><Txt color={C.dim}>{tips[0]!.body}</Txt><Txt>{tips[0]!.next}</Txt></Col>
          : <ListRow title={plural(tips.length, 'finding') + ' in your log'} detail="Analysis with next steps is part of Pro" right={<ChevronRight size={20} color={C.faint} />} onPress={() => router.push('/paywall?from=insights')} />}
      </Section> : null}

      {prs.length ? <Section title="Recent records"><PRList prs={prs} units={u} /></Section>
        : <Appear><Row style={{ alignItems: 'flex-start' }}><Trophy size={20} color={C.faint} style={{ marginTop: 2 }} /><Txt v="small" style={{ flex: 1 }}>Records show up here once you’ve done an exercise twice.</Txt></Row></Appear>}
    </Screen>
  );
}
