import { router } from 'expo-router';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ExerciseBrowser } from '@/ui/browser';
import { Txt } from '@/ui/kit';
import { C, S } from '@/ui/theme';
export default function LibraryTab() {
  const i = useSafeAreaInsets();
  return <View style={{ flex: 1, backgroundColor: C.bg }}><ExerciseBrowser onPick={(e) => router.push(`/exercise/${e.id}`)} header={<Txt v="title" style={{ paddingTop: i.top + S.l }}>Library</Txt>} /></View>;
}
