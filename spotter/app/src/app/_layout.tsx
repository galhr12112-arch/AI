import '@expo/metro-runtime';
import { Barlow_400Regular } from '@expo-google-fonts/barlow/400Regular';
import { Barlow_500Medium } from '@expo-google-fonts/barlow/500Medium';
import { Barlow_600SemiBold } from '@expo-google-fonts/barlow/600SemiBold';
import { BarlowCondensed_600SemiBold } from '@expo-google-fonts/barlow-condensed/600SemiBold';
import { BarlowCondensed_700Bold } from '@expo-google-fonts/barlow-condensed/700Bold';
import { useFonts } from 'expo-font';
import { Stack, type ErrorBoundaryProps } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import { useEffect } from 'react';
import { View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { initMonitoring, report } from '@/services/monitoring';
import { boot, useStore } from '@/store';
import { Button, Txt } from '@/ui/kit';
import { C, S } from '@/ui/theme';

initMonitoring();
void SplashScreen.preventAutoHideAsync();
void SystemUI.setBackgroundColorAsync(C.bg);
let booted = false;

export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  useEffect(() => { report(error, 'render'); void SplashScreen.hideAsync(); }, [error]);
  return <View style={{ flex: 1, backgroundColor: C.bg, justifyContent: 'center', padding: S.xl, gap: S.l }}><Txt v="title">Something broke</Txt><Txt color={C.dim}>Your logged sets are saved on this device. Try again, and restart the app if it keeps happening.</Txt><Button label="Try again" onPress={() => void retry()} /></View>;
}
export default function Root() {
  const [fonts, fontError] = useFonts({ Barlow_400Regular, Barlow_500Medium, Barlow_600SemiBold, BarlowCondensed_600SemiBold, BarlowCondensed_700Bold });
  const ready = useStore((s) => s.ready), failed = useStore((s) => s.loadError);
  useEffect(() => { if (!booted) { booted = true; void boot(); } }, []);
  const go = ready && (fonts || !!fontError);
  useEffect(() => { if (go) void SplashScreen.hideAsync(); }, [go]);
  if (!go) return <View style={{ flex: 1, backgroundColor: C.bg }} />;
  if (failed) return <View style={{ flex: 1, backgroundColor: C.bg, justifyContent: 'center', padding: S.xl, gap: S.l }}><Txt v="title">Couldn’t open your training log</Txt><Txt color={C.dim}>Your data hasn’t been changed. This can happen when the phone is out of storage. Free up some space, then try again.</Txt><Button label="Try again" onPress={() => { useStore.setState({ ready: false, loadError: false }); void boot(); }} /></View>;
  const modal = { presentation: 'modal' as const };
  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: C.bg }}>
      <SafeAreaProvider>
        <StatusBar style="light" />
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: C.bg } }}>
          <Stack.Screen name="index" options={{ animation: 'none' }} />
          <Stack.Screen name="onboarding" options={{ animation: 'fade', gestureEnabled: false }} />
          <Stack.Screen name="(tabs)" options={{ animation: 'fade', gestureEnabled: false }} />
          <Stack.Screen name="workout/[id]" options={{ gestureEnabled: false }} />
          <Stack.Screen name="summary/[id]" options={{ animation: 'fade', gestureEnabled: false }} />
          <Stack.Screen name="checkin" options={modal} /><Stack.Screen name="paywall" options={modal} /><Stack.Screen name="auth" options={modal} /><Stack.Screen name="pick" options={modal} /><Stack.Screen name="week" options={modal} />
        </Stack>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
