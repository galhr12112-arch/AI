import { Image } from "expo-image";
import { router, usePathname } from "expo-router";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { ActivityIndicator, Modal, Platform, Pressable, ScrollView, Text, useWindowDimensions, View, type PressableProps, type StyleProp, type TextProps, type TextStyle, type ViewStyle } from "react-native";
import Animated, { FadeIn, FadeInDown, FadeOut } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { C, F, R } from "../lib/theme";
import { Icon, type IconName } from "./icons";

export const useWide = () => useWindowDimensions().width >= 900;

const TYPE = {
  hero: { fontFamily: F.display, fontSize: 44, lineHeight: 45, letterSpacing: -1.4 },
  title: { fontFamily: F.display, fontSize: 30, lineHeight: 33, letterSpacing: -0.8 },
  heading: { fontFamily: F.heading, fontSize: 20, lineHeight: 25, letterSpacing: -0.3 },
  body: { fontFamily: F.body, fontSize: 16, lineHeight: 23 },
  strong: { fontFamily: F.bold, fontSize: 16, lineHeight: 22 },
  small: { fontFamily: F.medium, fontSize: 14, lineHeight: 19 },
} satisfies Record<string, TextStyle>;
export function T({ v = "body", soft, color, center, style, ...p }: TextProps & { v?: keyof typeof TYPE; soft?: boolean; color?: string; center?: boolean }) {
  const head = v === "hero" || v === "title" || v === "heading";
  return <Text accessibilityRole={head ? "header" : undefined} maxFontSizeMultiplier={head ? 1.3 : 1.6} {...p} style={[TYPE[v], { color: color ?? (soft ? C.soft : C.ink) }, center && { textAlign: "center" }, style]} />;
}

const focusRing = Platform.OS === "web" ? ({ outlineOffset: 3, outlineColor: C.ink } as ViewStyle) : null;
export function Tap({ style, children, ...p }: Omit<PressableProps, "style" | "children"> & { style?: StyleProp<ViewStyle>; children?: ReactNode }) {
  return <Pressable accessibilityRole="button" {...p} style={({ pressed }) => [focusRing, style, pressed && { opacity: 0.72 }, p.disabled && { opacity: 0.45 }]}>{children}</Pressable>;
}

export function Button({ label, icon, onPress, kind = "primary", busy, disabled, style }: { label: string; icon?: IconName; onPress?: () => void; kind?: "primary" | "accent" | "quiet" | "danger" | "text"; busy?: boolean; disabled?: boolean; style?: StyleProp<ViewStyle> }) {
  const [bg, fg] = { primary: [C.ink, C.paper], accent: [C.citron, C.ink], quiet: [C.wash, C.ink], danger: [C.dangerWash, C.danger], text: ["transparent", C.ink] }[kind] as [string, string];
  return (
    <Tap onPress={onPress} disabled={disabled || busy} accessibilityState={{ busy, disabled: disabled || busy }} accessibilityLabel={label}
      style={[{ minHeight: 54, borderRadius: R.md, backgroundColor: bg, paddingHorizontal: 20, paddingVertical: 14, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10 }, style]}>
      {busy ? <ActivityIndicator color={fg} /> : icon ? <Icon name={icon} color={fg} size={21} /> : null}
      <Text maxFontSizeMultiplier={1.4} style={{ fontFamily: F.bold, fontSize: 16.500, color: fg, flexShrink: 1, textAlign: "center" }}>{label}</Text>
    </Tap>
  );
}
export function IconButton({ name, label, onPress, dark, active, dim, size = 46 }: { name: IconName; label: string; onPress?: (() => void) | undefined; dark?: boolean; dim?: boolean; active?: boolean; size?: number }) {
  return <Tap onPress={onPress} disabled={!!dim} accessibilityLabel={label} accessibilityState={{ selected: active, disabled: !!dim }} style={{ width: size, height: size, borderRadius: size / 2, alignItems: "center", justifyContent: "center", backgroundColor: active ? C.citron : dark ? "rgba(20,33,28,0.82)" : C.paper }}><Icon name={name} color={dark && !active ? C.paper : C.ink} /></Tap>;
}
export function Chip({ label, on, onPress, dark }: { label: string; on?: boolean; onPress?: () => void; dark?: boolean }) {
  return (
    <Tap onPress={onPress} accessibilityState={{ selected: !!on }} style={{ minHeight: 44, paddingHorizontal: 17, borderRadius: R.pill, justifyContent: "center", backgroundColor: on ? (dark ? C.citron : C.ink) : dark ? "rgba(248,249,246,0.14)" : C.paper }}>
      <Text maxFontSizeMultiplier={1.4} style={{ fontFamily: F.bold, fontSize: 15, color: on ? (dark ? C.ink : C.paper) : dark ? C.paper : C.ink }}>{label}</Text>
    </Tap>
  );
}
export function Row({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) { return <View style={[{ flexDirection: "row", alignItems: "center", gap: 10 }, style]}>{children}</View>; }
export function Pic({ uri, source, label, style, fit = "cover" }: { uri?: string; source?: number; label: string; style?: any; fit?: "cover" | "contain" }) {
  return <Image source={uri ? { uri } : source} contentFit={fit} transition={180} accessibilityLabel={label} alt={label} style={style} />;
}
export function Notice({ text, tone = "plain", action, onAction }: { text: string; tone?: "plain" | "danger"; action?: string; onAction?: () => void }) {
  return (
    <View accessibilityLiveRegion="polite" style={{ backgroundColor: tone === "danger" ? C.dangerWash : C.wash, borderRadius: R.md, padding: 16, gap: 10 }}>
      <T v="small" color={tone === "danger" ? C.danger : C.ink}>{text}</T>
      {action && <Tap onPress={onAction} style={{ alignSelf: "flex-start", minHeight: 32, justifyContent: "center" }}><T v="small" style={{ fontFamily: F.bold, textDecorationLine: "underline" }}>{action}</T></Tap>}
    </View>
  );
}
export function Loading({ label }: { label: string }) { return <View accessibilityLiveRegion="polite" style={{ flex: 1, minHeight: 260, alignItems: "center", justifyContent: "center", gap: 14 }}><ActivityIndicator color={C.ink} size="large" /><T v="small" soft>{label}</T></View>; }

// ---- page scaffolding ----
const NAV = [["/", "home", "Create"], ["/rooms", "grid", "Rooms"], ["/you", "user", "You"]] as const;
function NavItems({ row }: { row?: boolean }) {
  const path = usePathname();
  return <>{NAV.map(([href, icon, label]) => {
    const on = path === href;
    return (
      <Tap key={href} accessibilityRole="link" accessibilityLabel={label} accessibilityState={{ selected: on }} onPress={() => { if (!on) router.replace(href); }} style={row ? { flexDirection: "row", gap: 8, alignItems: "center", height: 44, paddingHorizontal: 16, borderRadius: R.pill, backgroundColor: on ? C.wash : "transparent" } : { flex: 1, alignItems: "center", gap: 3, paddingVertical: 8 }}>
        <Icon name={icon} color={on ? C.ink : C.soft} width={on ? 2.200 : 1.700} />
        <Text maxFontSizeMultiplier={1.2} style={{ fontFamily: on ? F.bold : F.medium, fontSize: row ? 15 : 12.500, color: on ? C.ink : C.soft }}>{label}</Text>
      </Tap>
    );
  })}</>;
}
export const Wordmark = ({ color = C.ink }: { color?: string }) => <Text accessibilityLabel="Roomify 3D" maxFontSizeMultiplier={1.2} style={{ fontFamily: F.display, fontSize: 21, letterSpacing: -0.6, color }}>Roomify 3D</Text>;

/** A main screen with navigation. */
export function TabPage({ children, max = 1080 }: { children: ReactNode; max?: number }) {
  const i = useSafeAreaInsets(), wide = useWide();
  return (
    <View style={{ flex: 1, backgroundColor: C.plaster }}>
      <ScrollView contentContainerStyle={{ paddingTop: i.top + 18, paddingBottom: 40, paddingHorizontal: 20, alignItems: "center" }} keyboardShouldPersistTaps="handled">
        <View style={{ width: "100%", maxWidth: max, gap: 28 }}>
          <Row style={{ justifyContent: "space-between", minHeight: 44 }}><Wordmark />{wide && <Row style={{ gap: 4 }}><NavItems row /></Row>}</Row>
          {children}
        </View>
      </ScrollView>
      {!wide && <View accessibilityRole="tablist" style={{ flexDirection: "row", backgroundColor: C.paper, paddingBottom: Math.max(i.bottom, 6), paddingTop: 2, borderTopWidth: 1, borderTopColor: C.line }}><NavItems /></View>}
    </View>
  );
}
export const goBack = (fallback: string) => (router.canGoBack() ? router.back() : router.replace(fallback as never));
/** A detail screen with a back button. */
export function Page({ title, back, right, children, max = 720, scroll = true, footer }: { title?: string; back: string; right?: ReactNode; children: ReactNode; max?: number; scroll?: boolean; footer?: ReactNode }) {
  const i = useSafeAreaInsets();
  const inner = <View style={{ width: "100%", maxWidth: max, gap: 22, flex: scroll ? undefined : 1 }}>{children}</View>;
  return (
    <View style={{ flex: 1, backgroundColor: C.plaster }}>
      <View style={{ paddingTop: i.top + 8, paddingHorizontal: 14, paddingBottom: 8, flexDirection: "row", alignItems: "center", gap: 8 }}>
        <IconButton name="back" label="Back" onPress={() => goBack(back)} />
        <T v="heading" numberOfLines={1} style={{ flex: 1 }}>{title}</T>
        {right}
      </View>
      {scroll ? <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 8, paddingBottom: 40, alignItems: "center" }} keyboardShouldPersistTaps="handled">{inner}</ScrollView> : <View style={{ flex: 1, alignItems: "center", paddingHorizontal: 20 }}>{inner}</View>}
      {footer && <View style={{ paddingHorizontal: 20, paddingTop: 12, paddingBottom: Math.max(i.bottom, 16), alignItems: "center", backgroundColor: C.plaster, borderTopWidth: 1, borderTopColor: C.line }}><View style={{ width: "100%", maxWidth: max, gap: 10 }}>{footer}</View></View>}
    </View>
  );
}

// ---- sheet and toast ----
export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const i = useSafeAreaInsets(), wide = useWide();
  return (
    <Modal visible={open} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <View style={{ flex: 1, justifyContent: wide ? "center" : "flex-end", alignItems: "center" }}>
        <Pressable accessibilityLabel="Close" onPress={onClose} style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "rgba(20,33,28,0.5)" }} />
        <Animated.View entering={FadeInDown.duration(220)} accessibilityViewIsModal role="dialog" aria-label={title} style={{ width: "100%", maxWidth: 520, maxHeight: "88%", backgroundColor: C.paper, borderTopLeftRadius: R.lg, borderTopRightRadius: R.lg, borderBottomLeftRadius: wide ? R.lg : 0, borderBottomRightRadius: wide ? R.lg : 0, paddingBottom: wide ? 0 : i.bottom }}>
          <ScrollView contentContainerStyle={{ padding: 24, gap: 18 }} keyboardShouldPersistTaps="handled">
            <Row style={{ justifyContent: "space-between", alignItems: "flex-start" }}><T v="heading" style={{ flex: 1, fontSize: 23, lineHeight: 28 }}>{title}</T><Tap onPress={onClose} accessibilityLabel="Close" hitSlop={10} style={{ width: 32, height: 32, alignItems: "center", justifyContent: "center" }}><Icon name="close" /></Tap></Row>
            {children}
          </ScrollView>
        </Animated.View>
      </View>
    </Modal>
  );
}
const ToastCtx = createContext<(t: string) => void>(() => {});
export const useToast = () => useContext(ToastCtx);
export function ToastProvider({ children }: { children: ReactNode }) {
  const [msg, setMsg] = useState<{ t: string; n: number } | null>(null), n = useRef(0), i = useSafeAreaInsets();
  const show = useCallback((t: string) => setMsg({ t, n: ++n.current }), []);
  useEffect(() => { if (!msg) return; const t = setTimeout(() => setMsg(null), 2600 + msg.t.length * 45); return () => clearTimeout(t); }, [msg]);
  return (
    <ToastCtx.Provider value={show}>
      {children}
      {msg && <Animated.View key={msg.n} entering={FadeIn.duration(160)} exiting={FadeOut.duration(160)} pointerEvents="none" accessibilityLiveRegion="polite" role="status" style={{ position: "absolute", top: i.top + 68, left: 20, right: 20, alignItems: "center" }}><View style={{ backgroundColor: C.ink, borderRadius: R.md, paddingHorizontal: 20, paddingVertical: 14, maxWidth: 460 }}><T v="small" color={C.paper} center>{msg.t}</T></View></Animated.View>}
    </ToastCtx.Provider>
  );
}
