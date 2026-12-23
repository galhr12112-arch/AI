import { BricolageGrotesque_600SemiBold, BricolageGrotesque_700Bold } from "@expo-google-fonts/bricolage-grotesque";
import { Figtree_400Regular, Figtree_500Medium, Figtree_600SemiBold } from "@expo-google-fonts/figtree";
import { useFonts } from "expo-font";
import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useEffect } from "react";
import { View } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { SessionProvider, useSession } from "../lib/session";
import { C } from "../lib/theme";
import { Button, Loading, T, ToastProvider, Wordmark } from "../ui/kit";

void SplashScreen.preventAutoHideAsync().catch(() => {});

function Root() {
  const { ready, offline, config, retry } = useSession();
  if (!ready) return <View style={{ flex: 1, backgroundColor: C.plaster }}><Loading label="Opening Roomify" /></View>;
  if (offline && !config)
    return <View style={{ flex: 1, backgroundColor: C.plaster, justifyContent: "center", alignItems: "center", padding: 28 }}><View style={{ maxWidth: 380, width: "100%", gap: 18 }}><Wordmark /><T v="title">We can't connect right now</T><T soft>{offline}</T><Button label="Try again" onPress={retry} /></View></View>;
  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: C.plaster } }}>
      {["index", "rooms", "you", "welcome"].map((n) => <Stack.Screen key={n} name={n} options={{ animation: "none" }} />)}
      <Stack.Screen name="room/[id]/share" options={{ presentation: "modal" }} />
      <Stack.Screen name="auth" options={{ presentation: "modal" }} />
      <Stack.Screen name="plans" options={{ presentation: "modal" }} />
    </Stack>
  );
}

export default function Layout() {
  const [fonts, failed] = useFonts({ BricolageGrotesque_600SemiBold, BricolageGrotesque_700Bold, Figtree_400Regular, Figtree_500Medium, Figtree_600SemiBold });
  const ok = fonts || !!failed;
  useEffect(() => { if (ok) void SplashScreen.hideAsync().catch(() => {}); }, [ok]);
  if (!ok) return null;
  return <SafeAreaProvider><StatusBar style="dark" /><SessionProvider><ToastProvider><Root /></ToastProvider></SessionProvider></SafeAreaProvider>;
}
