import { useEffect, useMemo, useRef, useState } from "react";
import { PanResponder, Platform, Text, View, type ViewStyle } from "react-native";
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withSequence, withTiming } from "react-native-reanimated";
import { C, F } from "../lib/theme";
import { Pic } from "./kit";

type Src = { uri?: string; source?: number; label: string };

/** Drag anywhere to reveal. It opens itself once so people see that it moves. */
export function Compare({ before, after, style, beforeTag = "Before", afterTag = "After", intro = true, tagTop }: { before: Src; after: Src; style?: ViewStyle; beforeTag?: string; afterTag?: string; intro?: boolean; tagTop?: number }) {
  const [w, setW] = useState(0), [now, setNow] = useState(50);
  const x = useSharedValue(intro ? 0.96 : 0.5), start = useRef(0.5), width = useRef(1), still = useReducedMotion();
  width.current = w || 1;
  useEffect(() => {
    if (!w || !intro) return;
    if (still) { x.value = 0.5; return; }
    x.value = 0.96;
    x.value = withDelay(500, withSequence(withTiming(0.12, { duration: 1500, easing: Easing.inOut(Easing.cubic) }), withTiming(0.5, { duration: 900, easing: Easing.inOut(Easing.cubic) })));
  }, [!!w, after.uri, before.uri, still]);
  const pan = useMemo(() => {
    const set = (v: number) => { x.value = Math.max(0, Math.min(1, v)); };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 4 && Math.abs(g.dx) > Math.abs(g.dy),
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => { cancelAnimation(x); start.current = x.value; },
      onPanResponderMove: (_, g) => set(start.current + g.dx / width.current),
      onPanResponderRelease: () => setNow(Math.round(x.value * 100)),
    });
  }, []);
  const nudge = (d: number) => { const v = Math.max(0, Math.min(1, x.value + d)); x.value = withTiming(v, { duration: 160 }); setNow(Math.round(v * 100)); };
  const clip = useAnimatedStyle(() => ({ width: x.value * w })), bar = useAnimatedStyle(() => ({ transform: [{ translateX: x.value * w - 22 }] }));
  const leftTag = useAnimatedStyle(() => ({ opacity: Math.min(1, Math.max(0, (x.value - 0.16) * 9)) })), rightTag = useAnimatedStyle(() => ({ opacity: Math.min(1, Math.max(0, (0.84 - x.value) * 9)) }));
  const fill = { position: "absolute", top: 0, left: 0, bottom: 0 } as const;
  const tag = { position: "absolute", ...(tagTop === undefined ? { bottom: 14 } : { top: tagTop }), paddingHorizontal: 13, paddingVertical: 7, borderRadius: 99 } as const;
  const web = Platform.OS === "web" ? { tabIndex: 0 as const, onKeyDown: (e: any) => { const k = e.nativeEvent?.key ?? e.key; if (k === "ArrowLeft" || k === "ArrowRight") { e.preventDefault?.(); nudge(k === "ArrowLeft" ? -0.05 : 0.05); } } } : {};
  return (
    <View {...pan.panHandlers} {...web} accessible accessibilityRole="adjustable" accessibilityLabel={`Compare. ${before.label} and ${after.label}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={now} accessibilityActions={[{ name: "increment" }, { name: "decrement" }]} onAccessibilityAction={(e) => nudge(e.nativeEvent.actionName === "increment" ? 0.1 : -0.1)}
      onLayout={(e) => setW(e.nativeEvent.layout.width)} style={[{ overflow: "hidden", backgroundColor: C.wash }, Platform.OS === "web" && ({ touchAction: "pan-y", cursor: "ew-resize", userSelect: "none" } as unknown as ViewStyle), style]}>
      <Pic {...after} style={{ ...fill, right: 0, pointerEvents: "none" }} />
      <Animated.View pointerEvents="none" style={[fill, { overflow: "hidden" }, clip]}><Pic {...before} style={{ ...fill, width: w }} /></Animated.View>
      <Animated.View pointerEvents="none" style={[tag, { left: 14, backgroundColor: "rgba(20,33,28,0.82)" }, leftTag]}><Text style={{ fontFamily: F.bold, fontSize: 14, color: C.paper }}>{beforeTag}</Text></Animated.View>
      <Animated.View pointerEvents="none" style={[tag, { right: 14, backgroundColor: C.citron }, rightTag]}><Text style={{ fontFamily: F.bold, fontSize: 14, color: C.ink }}>{afterTag}</Text></Animated.View>
      <Animated.View pointerEvents="none" style={[fill, { width: 44, alignItems: "center", justifyContent: "center", opacity: w ? 1 : 0 }, bar]}>
        <View style={{ position: "absolute", top: 0, bottom: 0, width: 3, backgroundColor: C.paper }} />
        <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: C.paper, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7 }}>
          {[0, 1].map((k) => <View key={k} style={{ width: 9, height: 9, borderColor: C.ink, borderLeftWidth: 2.200, borderBottomWidth: 2.200, transform: [{ rotate: k ? "225deg" : "45deg" }] }} />)}
        </View>
      </Animated.View>
    </View>
  );
}
