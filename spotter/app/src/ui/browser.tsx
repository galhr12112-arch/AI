import { Check, ChevronRight, Search } from 'lucide-react-native';
import { type ReactElement, useMemo, useState } from 'react';
import { FlatList, ScrollView, TextInput, View } from 'react-native';
import { EXERCISES } from '@/content/exercises';
import { EQUIPMENT_LABEL, MUSCLE_LABEL } from '@/content/labels';
import { usable } from '@/engine/plan';
import type { Exercise, Muscle } from '@/engine/types';
import { activeGym, useStore } from '@/store';
import { Chip, Empty, ListRow, Row, Rule, Txt } from './kit';
import { C, F, GUTTER, MAX_WIDTH, R, S } from './theme';

const GROUPS: [string, Muscle[]][] = [['Chest', ['chest']], ['Back', ['lats', 'upper_back', 'traps', 'lower_back']], ['Shoulders', ['front_delts', 'side_delts', 'rear_delts']], ['Arms', ['biceps', 'triceps', 'forearms']], ['Legs', ['quads', 'hamstrings', 'adductors', 'calves']], ['Glutes', ['glutes']], ['Core', ['abs', 'obliques']]];
export const kitText = (e: Exercise) => (e.equipment.length ? e.equipment.map((x) => EQUIPMENT_LABEL[x]).join(', ') : 'Bodyweight');

export function ExerciseBrowser({ header, onPick, taken = [], pattern }: { header: ReactElement; onPick: (e: Exercise) => void; taken?: string[]; pattern?: Exercise | null }) {
  const [q, setQ] = useState('');
  const [group, setGroup] = useState<string | null>(null);
  const [mine, setMine] = useState(true);
  const gym = useStore((s) => activeGym(s));
  const results = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    const ms = GROUPS.find(([g]) => g === group)?.[1];
    return EXERCISES.filter((e) => {
      const hay = `${e.name} ${e.primary.map((m) => MUSCLE_LABEL[m]).join(' ')} ${kitText(e)} ${e.variations.join(' ')}`.toLowerCase();
      return words.every((w) => hay.includes(w)) && (!ms || e.primary.some((m) => ms.includes(m))) && (!mine || !gym || usable(e, gym.equipment));
    }).sort((a, b) => Number(b.pattern === pattern?.pattern) - Number(a.pattern === pattern?.pattern) || a.name.localeCompare(b.name));
  }, [q, group, mine, gym, pattern]);
  return (
    <FlatList data={results} keyExtractor={(e) => e.id} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" initialNumToRender={14} showsVerticalScrollIndicator={false}
      contentContainerStyle={{ paddingHorizontal: GUTTER, paddingBottom: 80, width: '100%', maxWidth: MAX_WIDTH, alignSelf: 'center' }}
      ListHeaderComponent={<View style={{ gap: S.m, paddingBottom: S.m }}>
        {header}
        <Row gap={S.s} style={{ backgroundColor: C.surface, borderRadius: R.m, paddingHorizontal: S.l }}><Search size={19} color={C.faint} />
          <TextInput value={q} onChangeText={setQ} placeholder="Search exercises, muscles, equipment" placeholderTextColor={C.faint} accessibilityLabel="Search exercises" autoCorrect={false} clearButtonMode="while-editing" returnKeyType="search" style={{ flex: 1, minHeight: 50, color: C.text, fontFamily: F.body, fontSize: 16 }} /></Row>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -GUTTER }} contentContainerStyle={{ gap: S.s, paddingHorizontal: GUTTER }}>
          <Chip label="At my gym" icon={mine ? Check : undefined} on={mine} onPress={() => setMine(!mine)} />
          {GROUPS.map(([g]) => <Chip key={g} label={g} on={group === g} onPress={() => setGroup(group === g ? null : g)} />)}
        </ScrollView>
      </View>}
      ListEmptyComponent={<Empty icon={Search} title="No matches" body={mine ? 'Nothing at your current gym fits. Look through every exercise instead.' : 'Try a shorter word, or clear the filters.'} action={mine ? 'Show all exercises' : 'Clear filters'} onAction={() => { if (mine) setMine(false); else { setQ(''); setGroup(null); } }} />}
      ItemSeparatorComponent={Rule}
      renderItem={({ item: e }) => <ListRow title={e.name} detail={`${e.primary.map((m) => MUSCLE_LABEL[m]).join(', ')} · ${kitText(e)}`} right={taken.includes(e.id) ? <Txt v="caption">Added</Txt> : <ChevronRight size={19} color={C.faint} />} onPress={() => onPick(e)} />}
    />
  );
}
