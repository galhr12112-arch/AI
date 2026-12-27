import { router } from 'expo-router';
import { ChartLine, ChevronRight, Lock } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { getExercise } from '@/content/exercises';
import { GOAL_LABEL, MUSCLE_LABEL } from '@/content/labels';
import { insights, personalRecords, SET_GUIDE, strengthTrend, weeklySeries, weekStreak } from '@/engine/analytics';
import { completed, exerciseHistory } from '@/engine/history';
import { muscleSets, MUSCLES } from '@/engine/recovery';
import { addDays, toUnits, weekStart } from '@/engine/util';
import { isPro, useStore } from '@/store';
import { BodyMap } from '@/ui/bodymap';
import { BarChart, LineChart, RangeBar, Spark } from '@/ui/charts';
import { mediumDate, plural } from '@/ui/hooks';
import { InsightItem } from '@/ui/insight';
import { Button, Chip, Col, Empty, ListRow, Panel, Row, Rule, Screen, Section, Txt } from '@/ui/kit';
import { C, GUTTER, S } from '@/ui/theme';
import { PRList } from '@/ui/training';

export default function Progress() {
  const { workouts, profile, today } = useStore();
  const pro = useStore(isPro);
  const p = profile!, u = p.units;
  const done = useMemo(() => completed(workouts), [workouts]);
  const target = p.trainingDays.length;
  const weeks = useMemo(() => weeklySeries(workouts, today, target, 8), [workouts, today, target]);
  const [metric, setMetric] = useState<'sessions' | 'sets' | 'volume'>('sessions');
  const lifts = useMemo(() => [...new Set(done.flatMap((w) => w.exercises.map((x) => x.exerciseId)))].map((id) => ({ id, h: exerciseHistory(workouts, id).filter((s) => s.best1rm) })).filter((x) => x.h.length >= 2).sort((a, b) => b.h.length - a.h.length).slice(0, 8), [done, workouts]);
  const [lift, setLift] = useState<string | null>(null);
  const sel = lifts.find((l) => l.id === lift) ?? lifts[0];
  const tips = useMemo(() => insights(workouts, p, today), [workouts, p, today]);
  const prs = useMemo(() => personalRecords(workouts).sort((a, b) => b.date.localeCompare(a.date)), [workouts]);
  const [allPrs, setAllPrs] = useState(false);
  const [span, setSpan] = useState<'this' | 'last'>('this');
  const from = addDays(weekStart(today), span === 'this' ? 0 : -7);
  const sets = useMemo(() => muscleSets(workouts, from, addDays(from, 6)), [workouts, from]);
  const [lo, hi] = SET_GUIDE[p.goal];
  const streak = weekStreak(workouts, today, target);

  if (!done.length) return <Screen><Txt v="title">Progress</Txt><Empty icon={ChartLine} title="Your charts start with your first workout" body="Coming from Strong or Hevy? Bring your history with you, and your targets and trends are ready from day one." action="Import history" onAction={() => router.push('/data')} /></Screen>;

  const t = sel ? strengthTrend(sel.h) : null;
  return (
    <Screen>
      <Row between><Txt v="title">Progress</Txt><Button label="History" kind="secondary" small onPress={() => router.push('/history')} /></Row>

      <Section title="Consistency">
        <Txt color={C.dim}>{plural(done.length, 'workout')} logged since {mediumDate(done[0]!.date)}.{streak > 1 ? ` ${streak}-week streak.` : ''}</Txt>
        <Row gap={S.s}>{(['sessions', 'sets', 'volume'] as const).map((m) => <Chip key={m} label={{ sessions: 'Sessions', sets: 'Hard sets', volume: 'Weight lifted' }[m]} on={metric === m} onPress={() => setMetric(m)} />)}</Row>
        <BarChart key={metric} title={`Weekly ${metric}`} target={metric === 'sessions' ? target : undefined}
          bars={weeks.map((w, i) => ({ label: mediumDate(w.start).split(',')[0]!, now: i === weeks.length - 1, value: metric === 'sessions' ? w.done : metric === 'sets' ? w.sets : Math.round(toUnits(w.volume, u)) }))}
          format={(v) => (metric === 'sessions' ? plural(v, 'session') : metric === 'sets' ? plural(v, 'set') : `${v.toLocaleString()} ${u}`)} />
        {metric === 'sessions' ? <Txt v="caption">The dashed line is your plan of {plural(target, 'day')} a week. A week keeps your streak alive when you do at least two-thirds of it.</Txt> : null}
      </Section>

      <Section title="Strength">
        {sel ? <>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -GUTTER }} contentContainerStyle={{ gap: S.s, paddingHorizontal: GUTTER }}>{lifts.map((l) => <Chip key={l.id} label={getExercise(l.id).name} on={l.id === sel.id} onPress={() => setLift(l.id)} />)}</ScrollView>
          <Txt v="small">Estimated one-rep max</Txt>
          <LineChart key={sel.id} title={`${getExercise(sel.id).name} estimated max`} points={[...sel.h].reverse().map((h) => ({ date: h.date, value: toUnits(h.best1rm!, u) }))} format={(v) => `${Math.round(v)} ${u}`} />
          <ListRow title={!t || t.status === 'early' ? 'Too early for a trend' : t.status === 'up' ? `Up about ${t.pctPerMonth.toFixed(1)}% a month` : t.status === 'flat' ? 'Holding steady' : 'Down slightly'} detail={!t || t.status === 'early' ? 'Four sessions over three weeks makes it reliable' : `${plural(t.sessions, 'session')} over ${t.spanDays} days`} onPress={() => router.push(`/exercise/${sel.id}`)} right={<Row gap={S.s}><Spark values={[...sel.h].reverse().slice(-8).map((h) => h.best1rm!)} /><ChevronRight size={19} color={C.faint} /></Row>} />
        </> : <Txt color={C.dim}>Do the same weighted exercise twice and its curve appears here.</Txt>}
      </Section>

      <Section title="What your log says">
        {!tips.length ? <Txt color={C.dim}>{done.length < 2 ? 'Findings start after two workouts, and get useful after about three weeks.' : 'Nothing to flag. Findings about plateaus and balance need two to four weeks of training.'}</Txt>
          : pro ? <View>{tips.map((i, k) => <View key={i.id}>{k ? <Rule /> : null}<InsightItem i={i} /></View>)}</View>
          : <Panel><Col gap={S.m}><Row><Lock size={19} color={C.dim} /><Txt v="strong" style={{ flex: 1 }}>{plural(tips.length, 'finding')} waiting</Txt></Row><Txt color={C.dim}>Pro reads your log for lifts that are moving, lifts that have stalled and muscles that get too little work, and says what to do next.</Txt><Button label="See Pro" kind="secondary" small onPress={() => router.push('/paywall?from=insights')} /></Col></Panel>}
      </Section>

      <Section title="Sets per muscle">
        {pro ? <Col gap={S.l}>
          <Row gap={S.s}><Chip label="This week" on={span === 'this'} onPress={() => setSpan('this')} /><Chip label="Last week" on={span === 'last'} onPress={() => setSpan('last')} /></Row>
          <BodyMap level={(m) => Math.min(1, sets[m] / hi)} label="Hard sets per muscle. The list below has the numbers." />
          <Col gap={S.m}>{MUSCLES.filter((m) => sets[m] > 0).sort((a, b) => sets[b] - sets[a]).map((m) => <Col key={m} gap={5}><Row between><Txt v="small" color={C.text}>{MUSCLE_LABEL[m]}</Txt><Txt v="small" style={{ fontVariant: ['tabular-nums'] }}>{sets[m]}</Txt></Row><RangeBar value={sets[m]} range={[lo, hi]} max={Math.max(hi * 1.2, 24)} /></Col>)}</Col>
          {MUSCLES.every((m) => !sets[m]) ? <Txt color={C.dim}>No sets logged {span === 'this' ? 'yet this week' : 'last week'}.</Txt> : <Txt v="caption">The lighter band is a common range for your goal ({GOAL_LABEL[p.goal].toLowerCase()}): {lo}–{hi} hard sets a week. Supporting muscles count as half a set. Treat it as a guide.</Txt>}
        </Col> : <ListRow icon={Lock} title="See where your work goes" detail="Weekly sets for every muscle, part of Pro" onPress={() => router.push('/paywall?from=muscles')} right={<ChevronRight size={19} color={C.faint} />} />}
      </Section>

      <Section title="Records" action={prs.length > 5 ? (allPrs ? 'Show fewer' : 'Show all') : undefined} onAction={() => setAllPrs(!allPrs)}>
        {prs.length ? <PRList prs={allPrs ? prs : prs.slice(0, 5)} units={u} /> : <Txt color={C.dim}>The first time you do a lift sets the baseline. Beat it and it shows up here.</Txt>}
      </Section>
    </Screen>
  );
}
