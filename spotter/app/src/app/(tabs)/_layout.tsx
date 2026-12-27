import { Redirect, Tabs } from 'expo-router';
import { CalendarDays, ChartLine, Dumbbell, Library, MessageCircle, type LucideIcon } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useStore } from '@/store';
import { tap } from '@/ui/kit';
import { C, F } from '@/ui/theme';

const TABS: [string, string, LucideIcon][] = [['today', 'Today', Dumbbell], ['plan', 'Plan', CalendarDays], ['progress', 'Progress', ChartLine], ['coach', 'Coach', MessageCircle], ['library', 'Library', Library]];
export default function TabLayout() {
  const i = useSafeAreaInsets();
  const ok = useStore((s) => !!s.profile && !!s.plan);
  if (!ok) return <Redirect href="/onboarding" />;
  return (
    <Tabs screenListeners={{ tabPress: tap }} screenOptions={{
      headerShown: false, sceneStyle: { backgroundColor: C.bg }, tabBarActiveTintColor: C.accent, tabBarInactiveTintColor: C.faint,
      tabBarStyle: { backgroundColor: '#0E0E10', borderTopColor: C.line, height: 58 + Math.max(i.bottom, 8), paddingTop: 6 }, tabBarLabelStyle: { fontFamily: F.medium, fontSize: 12 }, tabBarAllowFontScaling: false, tabBarLabelPosition: 'below-icon',
    }}>
      {TABS.map(([name, title, Icon]) => <Tabs.Screen key={name} name={name} options={{ title, tabBarIcon: ({ color }) => <Icon size={24} color={color as string} strokeWidth={2} /> }} />)}
    </Tabs>
  );
}
