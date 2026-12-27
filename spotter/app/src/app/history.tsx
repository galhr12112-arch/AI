import { router } from 'expo-router';
import { ArrowLeft, ChevronRight } from 'lucide-react-native';
import { useMemo } from 'react';
import { SectionList, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { workoutVolume } from '@/engine/analytics';
import { completed } from '@/engine/history';
import { parseKey, toUnits } from '@/engine/util';
import { useStore } from '@/store';
import { back, longDate, plural, useUnits } from '@/ui/hooks';
import { Empty, Header, ListRow, Rule, Txt } from '@/ui/kit';
import { C, GUTTER, MAX_WIDTH, S } from '@/ui/theme';
export default function History() {
  const i = useSafeAreaInsets(), u = useUnits(), workouts = useStore((s) => s.workouts);
  const sections = useMemo(() => {
    const m = new Map<string, typeof workouts>();
    for (const w of completed(workouts).reverse()) { const k = parseKey(w.date).toLocaleDateString('en', { month: 'long', year: 'numeric' }); m.set(k, [...(m.get(k) ?? []), w]); }
    return [...m].map(([title, data]) => ({ title, data }));
  }, [workouts]);
  return <View style={{ flex: 1, backgroundColor: C.bg }}><SectionList sections={sections} keyExtractor={(w) => w.id} stickySectionHeadersEnabled={false} contentContainerStyle={{ paddingTop: i.top + S.s, paddingHorizontal: GUTTER, paddingBottom: 60, width: '100%', maxWidth: MAX_WIDTH, alignSelf: 'center' }}
    ListHeaderComponent={<Header title="History" onBack={back} backIcon={ArrowLeft} />}
    ListEmptyComponent={<Empty title="No workouts yet" body="Finished sessions are kept here." action="Import from Strong or Hevy" onAction={() => router.push('/data')} />}
    renderSectionHeader={({ section }) => <Txt v="heading" style={{ paddingTop: S.xl, paddingBottom: S.xs }}>{section.title}</Txt>} ItemSeparatorComponent={Rule}
    renderItem={({ item: w }) => <ListRow title={w.name} detail={`${longDate(w.date)}, ${plural(w.exercises.length, 'exercise')}${workoutVolume(w) ? `, ${Math.round(toUnits(workoutVolume(w), u)).toLocaleString()} ${u}` : ''}`} onPress={() => router.push(`/summary/${w.id}`)} right={<ChevronRight size={19} color={C.faint} />} />} /></View>;
}
