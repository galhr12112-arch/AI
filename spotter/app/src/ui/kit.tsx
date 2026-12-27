import * as Haptics from 'expo-haptics';
import { X, type LucideIcon } from 'lucide-react-native';
import { type ReactNode, useEffect, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View, type PressableProps, type StyleProp, type TextInputProps, type TextProps, type TextStyle, type ViewStyle } from 'react-native';
import Animated, { FadeIn, SlideInDown, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { C, F, GUTTER, isWeb, MAX_WIDTH, R, S } from './theme';

// ── Haptics
export const tap = () => { if (!isWeb) void Haptics.selectionAsync(); };
export const thud = () => { if (!isWeb) void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium); };
export const cheer = () => { if (!isWeb) void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success); };

// ── Type
const T = StyleSheet.create({
  display: { fontFamily: F.headBold, fontSize: 46, lineHeight: 46, color: C.text, letterSpacing: -0.3 },
  title: { fontFamily: F.headBold, fontSize: 32, lineHeight: 34, color: C.text },
  heading: { fontFamily: F.head, fontSize: 23, lineHeight: 27, color: C.text },
  number: { fontFamily: F.head, fontSize: 28, lineHeight: 30, color: C.text, fontVariant: ['tabular-nums'] },
  strong: { fontFamily: F.strong, fontSize: 16, lineHeight: 22, color: C.text },
  body: { fontFamily: F.body, fontSize: 16, lineHeight: 23, color: C.text },
  small: { fontFamily: F.medium, fontSize: 14, lineHeight: 19, color: C.dim },
  caption: { fontFamily: F.medium, fontSize: 13, lineHeight: 17, color: C.faint },
});
export type Variant = keyof typeof T;
export function Txt({ v = 'body', color, center, style, ...p }: TextProps & { v?: Variant; color?: string; center?: boolean }) {
  return <Text maxFontSizeMultiplier={v === 'display' || v === 'title' ? 1.2 : 1.45} accessibilityRole={v === 'title' || v === 'heading' || v === 'display' ? 'header' : undefined} {...p} style={[T[v], color ? { color } : null, center ? { textAlign: 'center' } : null, style]} />;
}

// ── Pressable with physical feedback
const APress = Animated.createAnimatedComponent(Pressable);
export function Press({ children, style, onPressIn, onPressOut, scale = 0.975, disabled, ...p }: Omit<PressableProps, 'style' | 'children'> & { children: ReactNode; style?: StyleProp<ViewStyle>; scale?: number }) {
  const k = useSharedValue(0);
  const a = useAnimatedStyle(() => ({ transform: [{ scale: 1 - k.value * (1 - scale) }], opacity: (1 - k.value * 0.18) * (disabled ? 0.38 : 1) }), [disabled]);
  return (
    <APress accessibilityRole="button" {...p} disabled={disabled} onPressIn={(e) => { k.value = withTiming(1, { duration: 70 }); onPressIn?.(e); }} onPressOut={(e) => { k.value = withTiming(0, { duration: 160 }); onPressOut?.(e); }} style={[a, style]}>
      {children}
    </APress>
  );
}

type Kind = 'primary' | 'secondary' | 'ghost' | 'danger';
export function Button({ label, onPress, kind = 'primary', icon: Icon, loading, disabled, style, small }: { label: string; onPress: () => void; kind?: Kind; icon?: LucideIcon; loading?: boolean; disabled?: boolean; style?: StyleProp<ViewStyle>; small?: boolean }) {
  const ink = kind === 'primary' ? C.accentInk : kind === 'danger' ? C.bad : C.text;
  return (
    <Press onPress={() => { tap(); onPress(); }} disabled={disabled || loading} accessibilityLabel={label} accessibilityState={{ busy: loading, disabled }}
      style={[st.button, small && st.buttonSmall, kind === 'primary' ? { backgroundColor: C.accent } : kind === 'ghost' ? null : { backgroundColor: kind === 'danger' ? C.badSoft : C.raised }, style]}>
      {loading ? <ActivityIndicator color={ink} /> : <>{Icon ? <Icon size={small ? 17 : 20} color={ink} strokeWidth={2.2} /> : null}<Txt v="strong" color={ink} style={small ? { fontSize: 15 } : { fontSize: 17 }} numberOfLines={1}>{label}</Txt></>}
    </Press>
  );
}
export function IconButton({ icon: Icon, label, onPress, color = C.text, bg, size = 22 }: { icon: LucideIcon; label: string; onPress: () => void; color?: string; bg?: string; size?: number }) {
  return <Press onPress={() => { tap(); onPress(); }} accessibilityLabel={label} hitSlop={4} style={[st.iconButton, bg ? { backgroundColor: bg } : null]}><Icon size={size} color={color} strokeWidth={2} /></Press>;
}
export function Chip({ label, on, onPress, icon: Icon, disabled }: { label: string; on?: boolean; onPress: () => void; icon?: LucideIcon; disabled?: boolean }) {
  return (
    <Press disabled={disabled} onPress={() => { tap(); onPress(); }} accessibilityState={{ selected: !!on }} style={[st.chip, on && { backgroundColor: C.accentSoft, borderColor: C.accent }]}>
      {Icon ? <Icon size={16} color={on ? C.accentText : C.dim} /> : null}<Txt v="small" color={on ? C.accentText : C.text}>{label}</Txt>
    </Press>
  );
}

// ── Structure
export const Row = ({ children, gap = S.m, style, between }: { children: ReactNode; gap?: number; style?: StyleProp<ViewStyle>; between?: boolean }) => <View style={[{ flexDirection: 'row', alignItems: 'center', gap }, between && { justifyContent: 'space-between' }, style]}>{children}</View>;
export const Col = ({ children, gap = S.m, style }: { children: ReactNode; gap?: number; style?: StyleProp<ViewStyle> }) => <View style={[{ gap }, style]}>{children}</View>;
export const Panel = ({ children, style, pad = S.l }: { children: ReactNode; style?: StyleProp<ViewStyle>; pad?: number }) => <View style={[{ backgroundColor: C.surface, borderRadius: R.l, padding: pad }, style]}>{children}</View>;
export const Rule = ({ inset = 0 }: { inset?: number }) => <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: C.line, marginLeft: inset }} />;
export const Dot = ({ color, size = 8 }: { color: string; size?: number }) => <View style={{ width: size, height: size, borderRadius: size, backgroundColor: color }} />;

export function Section({ title, action, onAction, children, style }: { title: string; action?: string; onAction?: () => void; children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[{ gap: S.m }, style]}>
      <Row between><Txt v="heading">{title}</Txt>{action && onAction ? <Press onPress={onAction} hitSlop={12}><Txt v="small" color={C.accentText}>{action}</Txt></Press> : null}</Row>
      {children}
    </View>
  );
}
export function Screen({ children, scroll = true, footer, pad = true, bottom = S.xxl, top = true }: { children: ReactNode; scroll?: boolean; footer?: ReactNode; pad?: boolean; bottom?: number; top?: boolean }) {
  const i = useSafeAreaInsets();
  const inner = { paddingTop: top ? i.top + S.s : S.s, paddingHorizontal: pad ? GUTTER : 0, width: '100%' as const, maxWidth: MAX_WIDTH, alignSelf: 'center' as const };
  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, backgroundColor: C.bg }}>
      {scroll ? <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" showsVerticalScrollIndicator={false} contentContainerStyle={[inner, { paddingBottom: bottom + (footer ? 0 : i.bottom), gap: S.xl }]}>{children}</ScrollView> : <View style={[inner, { flex: 1 }]}>{children}</View>}
      {footer ? <View style={{ paddingHorizontal: GUTTER, paddingTop: S.m, paddingBottom: Math.max(i.bottom, S.l), width: '100%', maxWidth: MAX_WIDTH, alignSelf: 'center', gap: S.s }}>{footer}</View> : null}
    </KeyboardAvoidingView>
  );
}
export function Header({ title, onBack, backIcon: Back = X, right, subtitle }: { title: string; onBack?: () => void; backIcon?: LucideIcon; right?: ReactNode; subtitle?: string }) {
  return (
    <Row between style={{ minHeight: 44 }}>
      <Row gap={S.s} style={{ flex: 1 }}>
        {onBack ? <View style={{ marginLeft: -10 }}><IconButton icon={Back} label={Back === X ? 'Close' : 'Back'} onPress={onBack} /></View> : null}
        <View style={{ flex: 1 }}><Txt v="title" numberOfLines={2}>{title}</Txt>{subtitle ? <Txt v="small">{subtitle}</Txt> : null}</View>
      </Row>
      {right}
    </Row>
  );
}
export function ListRow({ title, detail, value, icon: Icon, onPress, right, danger, selected }: { title: string; detail?: string; value?: string; icon?: LucideIcon; onPress?: () => void; right?: ReactNode; danger?: boolean; selected?: boolean }) {
  const body = (
    <Row style={{ minHeight: 56, paddingVertical: S.m }}>
      {Icon ? <Icon size={21} color={danger ? C.bad : selected ? C.accent : C.dim} strokeWidth={2} /> : null}
      <View style={{ flex: 1, gap: 1 }}><Txt v="strong" color={danger ? C.bad : C.text}>{title}</Txt>{detail ? <Txt v="small">{detail}</Txt> : null}</View>
      {value ? <Txt v="small" style={{ maxWidth: '45%', textAlign: 'right' }}>{value}</Txt> : null}{right}
    </Row>
  );
  return onPress ? <Press onPress={() => { tap(); onPress(); }} scale={0.99} accessibilityLabel={[title, detail, value].filter(Boolean).join(', ')}>{body}</Press> : body;
}
/** A selectable answer. Big target, instant feedback. */
export function Choice({ title, detail, on, onPress, icon: Icon, action }: { action?: boolean; title: string; detail?: string; on?: boolean; onPress: () => void; icon?: LucideIcon }) {
  return (
    <Press onPress={() => { tap(); onPress(); }} accessibilityRole={action ? 'button' : 'radio'} accessibilityState={action ? undefined : { checked: !!on }} accessibilityLabel={title} accessibilityHint={detail} style={[st.choice, on && { borderColor: C.accent, backgroundColor: C.accentSoft }]}>
      {Icon ? <Icon size={24} color={on ? C.accent : C.dim} strokeWidth={1.9} /> : null}
      <View style={{ flex: 1, gap: 2 }}><Txt v="strong" style={{ fontSize: 17 }}>{title}</Txt>{detail ? <Txt v="small">{detail}</Txt> : null}</View>
    </Press>
  );
}
export function Field({ label, error, ...p }: TextInputProps & { label: string; error?: string | null }) {
  const [focus, setFocus] = useState(false);
  return (
    <View style={{ gap: 6 }}>
      <Txt v="small">{label}</Txt>
      <TextInput placeholderTextColor={C.faint} selectionColor={C.accent} accessibilityLabel={label} {...p} onFocus={(e) => { setFocus(true); p.onFocus?.(e); }} onBlur={(e) => { setFocus(false); p.onBlur?.(e); }}
        style={[st.input, { borderColor: error ? C.bad : focus ? C.accent : C.line }, p.style]} />
      {error ? <Txt v="small" color={C.bad}>{error}</Txt> : null}
    </View>
  );
}
export function Note({ children, tone = 'info', icon: Icon }: { children: ReactNode; tone?: 'info' | 'bad' | 'accent'; icon?: LucideIcon }) {
  const color = tone === 'bad' ? C.bad : tone === 'accent' ? C.accentText : C.dim;
  return <Row style={{ backgroundColor: tone === 'bad' ? C.badSoft : tone === 'accent' ? C.accentSoft : C.surface, borderRadius: R.m, padding: S.m, alignItems: 'flex-start' }}>{Icon ? <Icon size={18} color={color} style={{ marginTop: 1 }} /> : null}<Txt v="small" color={tone === 'info' ? C.dim : C.text} style={{ flex: 1 }}>{children}</Txt></Row>;
}
export function Empty({ title, body, action, onAction, icon: Icon }: { title: string; body: string; action?: string; onAction?: () => void; icon?: LucideIcon }) {
  return <Col gap={S.s} style={{ paddingVertical: S.xl, alignItems: 'flex-start' }}>{Icon ? <Icon size={28} color={C.faint} strokeWidth={1.7} /> : null}<Txt v="heading">{title}</Txt><Txt color={C.dim}>{body}</Txt>{action && onAction ? <Button label={action} onPress={onAction} kind="secondary" small style={{ marginTop: S.s }} /> : null}</Col>;
}

/** Bottom sheet, within thumb reach. */
export function Sheet({ open, onClose, title, children, footer }: { open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode }) {
  const i = useSafeAreaInsets();
  if (!open) return null;
  return (
    <Modal transparent visible animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, justifyContent: 'flex-end' }}>
        <Pressable accessible={false} importantForAccessibility="no" tabIndex={-1} onPress={onClose} style={[StyleSheet.absoluteFill, { backgroundColor: C.scrim }]} />
        <Animated.View entering={SlideInDown.duration(260)} accessibilityViewIsModal style={[st.sheet, { paddingBottom: Math.max(i.bottom, S.l) }]}>
          <Row between style={{ paddingHorizontal: GUTTER, paddingTop: S.l }}><Txt v="title" style={{ fontSize: 27, flex: 1 }}>{title}</Txt><IconButton icon={X} label="Close" onPress={onClose} color={C.dim} /></Row>
          <ScrollView keyboardShouldPersistTaps="handled" style={{ flexGrow: 0 }} contentContainerStyle={{ padding: GUTTER, paddingTop: S.m, gap: S.l }}>{children}</ScrollView>
          {footer ? <View style={{ paddingHorizontal: GUTTER, gap: S.s }}>{footer}</View> : null}
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
export function Confirm({ open, onClose, title, body, action, onConfirm, danger }: { open: boolean; onClose: () => void; title: string; body: string; action: string; onConfirm: () => void | Promise<void>; danger?: boolean }) {
  const [busy, setBusy] = useState(false);
  return <Sheet open={open} onClose={onClose} title={title} footer={<><Button label={action} kind={danger ? 'danger' : 'primary'} loading={busy} onPress={async () => { setBusy(true); try { await onConfirm(); } finally { setBusy(false); } }} /><Button label="Cancel" kind="ghost" onPress={onClose} /></>}><Txt color={C.dim}>{body}</Txt></Sheet>;
}
export function Toggle({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  const x = useSharedValue(on ? 1 : 0);
  useEffect(() => { x.value = withTiming(on ? 1 : 0, { duration: 160 }); }, [on, x]);
  const knob = useAnimatedStyle(() => ({ transform: [{ translateX: x.value * 20 }] }));
  return <Pressable accessibilityRole="switch" accessibilityLabel={label} accessibilityState={{ checked: on }} hitSlop={8} onPress={() => { tap(); onChange(!on); }} style={{ width: 52, height: 32, borderRadius: 16, padding: 3, backgroundColor: on ? C.accent : C.lineStrong }}><Animated.View style={[{ width: 26, height: 26, borderRadius: 13, backgroundColor: C.text }, knob]} /></Pressable>;
}
export const Appear = ({ children, delay = 0, style }: { children: ReactNode; delay?: number; style?: StyleProp<ViewStyle> }) => <Animated.View entering={FadeIn.duration(280).delay(delay)} style={style}>{children}</Animated.View>;

const st = StyleSheet.create({
  button: { minHeight: 54, borderRadius: R.m, paddingHorizontal: S.xl, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: S.s },
  buttonSmall: { minHeight: 44, paddingHorizontal: S.l, alignSelf: 'flex-start' },
  iconButton: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  chip: { minHeight: 44, alignSelf: 'flex-start', paddingHorizontal: 14, borderRadius: R.full, borderWidth: 1, borderColor: C.line, backgroundColor: C.surface, flexDirection: 'row', alignItems: 'center', gap: 6 },
  choice: { minHeight: 68, borderRadius: R.m, borderWidth: 1.5, borderColor: C.surface, backgroundColor: C.surface, paddingHorizontal: S.l, paddingVertical: S.m, flexDirection: 'row', alignItems: 'center', gap: S.l },
  input: { minHeight: 52, borderRadius: R.m, borderWidth: 1.5, backgroundColor: C.surface, paddingHorizontal: S.l, color: C.text, fontFamily: F.body, fontSize: 17 } as TextStyle,
  sheet: { backgroundColor: '#17171A', borderTopLeftRadius: 26, borderTopRightRadius: 26, maxHeight: '88%', width: '100%', maxWidth: MAX_WIDTH, alignSelf: 'center' },
});
