import { router } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ROOM_TYPES, STYLES, type RoomTypeId, type StyleId } from "../../../shared/catalog";
import { furnish } from "../../../shared/design";
import { useSession } from "../lib/session";
import { prefs } from "../lib/store";
import { C, R } from "../lib/theme";
import { Compare } from "../ui/Compare";
import { Engine } from "../ui/Engine";
import { assetBase, type EngineHandle } from "../ui/engineTypes";
import { Button, Chip, Loading, T, Tap, useWide, Wordmark } from "../ui/kit";
import { RENDERS } from "../ui/renders";

const TOUR: StyleId[] = ["contemporary", "japanese", "industrial", "scandinavian", "luxury-hotel"];

export default function Welcome() {
  const { finishOnboarding } = useSession(), i = useSafeAreaInsets(), wide = useWide();
  const [step, setStep] = useState(0), [style, setStyle] = useState<StyleId>("contemporary"), [room, setRoom] = useState<RoomTypeId>("bedroom"), [built, setBuilt] = useState(false);
  const engine = useRef<EngineHandle>(null), touched = useRef(false);
  useEffect(() => {
    if (step !== 1) return;
    engine.current?.send({ type: "background", color: C.wash });
    if (!touched.current) engine.current?.send({ type: "lock", on: true });
    engine.current?.send({ type: "design", design: furnish("living", style, [5.4, 4.8, 2.7]), base: assetBase() });
    if (!touched.current) engine.current?.send({ type: "auto", on: true });
  }, [step, style]);
  const leave = () => { finishOnboarding(); void prefs.set("room", room); router.replace("/"); };
  const pages = [
    { title: "Your dream room starts here", body: "Take one photo and step into your own room in 3D. Swap the bed, the desk, the lamp, and see it in real light.", action: "Show me more" },
    { title: "Then step inside", body: "Drag to look around and tap the floor to walk. This room is live, so try another style.", action: "Next" },
    { title: "Which room comes first?", body: "You can add the others later.", action: "Add my photo" },
  ];
  const p = pages[step]!;
  return (
    <View style={{ flex: 1, backgroundColor: C.plaster, flexDirection: wide ? "row" : "column" }}>
      <View style={{ flex: wide ? 1.35 : 1, overflow: "hidden", backgroundColor: C.wash, borderBottomLeftRadius: wide ? 0 : R.lg, borderBottomRightRadius: wide ? 0 : R.lg }}>
        {step === 0 && <Compare style={{ flex: 1 }} before={{ source: RENDERS.before, label: "a plain bedroom" }} after={{ source: RENDERS.after, label: "the same bedroom in Modern Luxury" }} />}
        {step === 1 && <>
          <Engine ref={engine} label="Live 3D living room. Drag to turn it." onEvent={(e) => { if (e.type === "room") setBuilt(true); if (e.type === "touch") touched.current = true; }} />
          {!built && <View style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}><Loading label="Building the room" /></View>}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ position: "absolute", left: 0, right: 0, bottom: 14, flexGrow: 0 }} contentContainerStyle={{ gap: 8, paddingHorizontal: 14 }}>{TOUR.map((s) => <Chip key={s} label={STYLES.find((x) => x.id === s)!.name} on={s === style} onPress={() => setStyle(s)} />)}</ScrollView>
        </>}
        {step === 2 && <View style={{ flex: 1, padding: 20, paddingTop: i.top + 74, justifyContent: "center", alignItems: "center" }}><View accessibilityRole="radiogroup" style={{ width: "100%", maxWidth: 480, gap: 8 }}>{ROOM_TYPES.map((r) => (
          <Tap key={r.id} accessibilityRole="radio" accessibilityLabel={r.name} accessibilityState={{ checked: r.id === room }} onPress={() => setRoom(r.id)} style={{ minHeight: 56, borderRadius: R.md, paddingHorizontal: 20, justifyContent: "center", backgroundColor: r.id === room ? C.ink : C.paper }}><T v="heading" color={r.id === room ? C.citron : C.ink}>{r.name}</T></Tap>
        ))}</View></View>}
        <View style={{ position: "absolute", top: i.top + 12, left: 18, right: 14, flexDirection: "row", justifyContent: "space-between", alignItems: "center" }} pointerEvents="box-none">
          <View style={{ backgroundColor: C.paper, borderRadius: R.pill, paddingHorizontal: 16, height: 44, justifyContent: "center" }} pointerEvents="none"><Wordmark /></View>
          {step < 2 && <Chip label="Skip" onPress={leave} />}
        </View>
      </View>
      <View style={{ flex: wide ? 1 : undefined, justifyContent: "center", padding: wide ? 56 : 24, paddingBottom: Math.max(i.bottom + 12, 24), gap: 14 }}>
        <T v="hero" style={wide ? { fontSize: 60, lineHeight: 60, letterSpacing: -2 } : { fontSize: 38, lineHeight: 40 }}>{p.title}</T>
        <T soft style={{ fontSize: 17, lineHeight: 25, maxWidth: 440, minHeight: wide || step === 2 ? undefined : 75 }}>{p.body}</T>
        <Button label={p.action} onPress={step < 2 ? () => setStep(step + 1) : leave} style={{ marginTop: 6, maxWidth: wide ? 320 : undefined }} />
        {step === 0 && <Button kind="text" label="I already have an account" onPress={() => { finishOnboarding(); router.replace("/"); router.push("/auth?mode=login"); }} style={{ minHeight: 44, paddingVertical: 8, maxWidth: wide ? 320 : undefined }} />}
      </View>
    </View>
  );
}
