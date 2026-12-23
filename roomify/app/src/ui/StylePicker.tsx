import { ScrollView, View } from "react-native";
import { STYLES, type StyleId } from "../../../shared/catalog";
import { useSession } from "../lib/session";
import { C, R } from "../lib/theme";
import { Icon } from "./icons";
import { Pic, T, Tap, useWide } from "./kit";
import { RENDERS } from "./renders";

/** True when billing is on and this style needs a paid plan. While billing is off every style is open. */
export function useLocked() {
  const { config, user } = useSession();
  return (id: StyleId) => !!config?.billing.enabled && (user?.plan ?? "free") === "free" && STYLES.find((s) => s.id === id)!.tier !== "free";
}

export function StylePicker({ value, onPick, grid }: { value?: StyleId; onPick: (s: StyleId) => void; grid?: boolean }) {
  const wide = useWide(), locked = useLocked();
  const items = STYLES.map((s) => {
    const on = s.id === value;
    return (
      <Tap key={s.id} onPress={() => onPick(s.id)} accessibilityLabel={`${s.name}. ${s.tagline}${locked(s.id) ? ". Pro style" : ""}`} accessibilityState={{ selected: on }} style={grid ? { width: wide ? "18.4%" : "47.8%", flexGrow: 0 } : { width: wide ? 168 : 142 }}>
        <View style={{ borderRadius: R.md, overflow: "hidden", borderWidth: 3, borderColor: on ? C.ink : "transparent", backgroundColor: C.wash }}>
          <Pic source={RENDERS[s.id]} label="" style={{ width: "100%", aspectRatio: 0.8 }} />
          {on && <View style={{ position: "absolute", top: 8, right: 8, width: 30, height: 30, borderRadius: 15, backgroundColor: C.citron, alignItems: "center", justifyContent: "center" }}><Icon name="check" size={18} width={2.600} /></View>}
          {locked(s.id) && !on && <View style={{ position: "absolute", top: 8, right: 8, width: 30, height: 30, borderRadius: 15, backgroundColor: C.paper, alignItems: "center", justifyContent: "center" }}><Icon name="lock" size={17} /></View>}
        </View>
        <T v="strong" style={{ marginTop: 9 }}>{s.name}</T>
        <T v="small" soft>{s.tagline}</T>
      </Tap>
    );
  });
  if (grid) return <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: wide ? "2%" : "4.400%", rowGap: 20 } as never}>{items}</View>;
  return <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -20 }} contentContainerStyle={{ gap: 12, paddingHorizontal: 20 }}>{items}</ScrollView>;
}
