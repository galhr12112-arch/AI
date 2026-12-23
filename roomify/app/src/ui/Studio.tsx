import { useEffect, useRef, useState, type ReactNode } from "react";
import { ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { LIMITS, patchSpec, ROOM_TYPES, STYLES, type ExtraId, type FloorId, type RoomSpec } from "../../../shared/catalog";
import { C, F, R } from "../lib/theme";
import { Engine } from "./Engine";
import type { EngineHandle, EngineIn } from "./engineTypes";
import { Icon } from "./icons";
import { Button, Chip, goBack, IconButton, Loading, Notice, Row, T, Tap, useWide } from "./kit";

export interface PhotoView { id: string; label: string; image: string; depth: string | null }
const WALLS: [string, string][] = [["", "Style"], ["#f1efe9", "Chalk"], ["#c9cfc2", "Sage"], ["#5e6f5c", "Olive"], ["#b8c7d1", "Mist"], ["#2c3e55", "Navy"], ["#d9a98a", "Clay"], ["#a4532f", "Rust"], ["#e6c86e", "Straw"], ["#33353b", "Charcoal"]];
const ACCENTS: [string, string][] = [["", "Style"], ["#c8492b", "Tomato"], ["#e0a030", "Amber"], ["#4f7a52", "Fern"], ["#2f6f8f", "Teal"], ["#3653b5", "Cobalt"], ["#7a4fb5", "Violet"], ["#d88aa0", "Rose"], ["#222222", "Black"]];
const FLOOR_NAMES: [FloorId | "", string][] = [["", "Style"], ["oak", "Oak"], ["pale-oak", "Pale oak"], ["walnut", "Walnut"], ["herringbone", "Herringbone"], ["concrete", "Concrete"], ["marble", "Marble"], ["carpet", "Carpet"], ["tatami", "Tatami"]];
const EXTRA_NAMES: [ExtraId, string][] = [["plants", "Plants"], ["led", "LED light"], ["rug", "Rug"], ["art", "Art"], ["curtains", "Curtains"], ["pendant", "Ceiling light"], ["floor-lamp", "Floor lamp"], ["armchair", "Armchair"], ["bookshelf", "Bookshelf"], ["mirror", "Mirror"]];
/** What the engine calls each extra, to know whether it is in the room now. */
const SEEN: Record<ExtraId, string[]> = { plants: ["Plant"], led: ["Light panels"], rug: ["Rug"], art: ["Artwork"], curtains: ["Curtains"], pendant: ["Pendant light"], "floor-lamp": ["Floor lamp"], armchair: ["Armchair"], bookshelf: ["Bookshelf"], mirror: ["Mirror"] };
const PANELS = ["Style", "Walls", "Floor", "Accent", "Items", "Size"] as const;

function Swatches({ list, value, onPick }: { list: [string, string][]; value?: string; onPick: (v: string) => void }) {
  return <>{list.map(([c, n]) => {
    const on = (value ?? "") === c;
    return <Tap key={n} onPress={() => onPick(c)} accessibilityLabel={c ? n : "As the style has it"} accessibilityState={{ selected: on }} style={{ alignItems: "center", gap: 5, width: 58 }}><View style={{ width: 46, height: 46, borderRadius: 23, backgroundColor: c || "transparent", borderWidth: on ? 3 : 1, borderColor: on ? C.citron : "rgba(248,249,246,.45)", alignItems: "center", justifyContent: "center" }}>{!c && <Icon name="close" size={16} color={C.paper} />}</View><Text style={{ fontFamily: F.medium, fontSize: 12.500, color: C.paper }}>{n}</Text></Tap>;
  })}</>;
}

/** The full-screen 3D experience: the person's photo in depth, and a furnished room they can restyle. */
export function Studio({ spec, onSpec, photos = [], initialPhoto, back, depthOff, pickRoom, footer }: { spec: RoomSpec; onSpec: (patch: Record<string, unknown>) => void; photos?: PhotoView[]; initialPhoto?: string; back: string; depthOff?: boolean; pickRoom?: boolean; footer?: ReactNode }) {
  const i = useSafeAreaInsets(), wide = useWide(), engine = useRef<EngineHandle>(null);
  const usable = photos.filter((p) => p.depth);
  const [view, setView] = useState<"photo" | "room">(usable.length ? "photo" : "room"), [photo, setPhoto] = useState(initialPhoto ?? photos[0]?.id);
  const [mode, setMode] = useState<"orbit" | "walk">("orbit"), [panel, setPanel] = useState<(typeof PANELS)[number]>("Style");
  const [busy, setBusy] = useState(true), [err, setErr] = useState<string | null>(null), [picked, setPicked] = useState<EngineIn | null>(null), [items, setItems] = useState<string[]>([]), [hint, setHint] = useState(true), [tryNo, setTry] = useState(0);
  const [lead] = useState(spec.style); // the style you arrive with comes first, so it is always in view
  const last = useRef("");
  const shown = usable.find((p) => p.id === photo) ?? usable[0], key = JSON.stringify(spec);

  useEffect(() => { engine.current?.send({ type: "background", color: C.wash }); }, []);
  useEffect(() => {
    setErr(null); setPicked(null);
    if (view === "photo" && shown) { setBusy(true); engine.current?.send({ type: "photo", color: shown.image, depth: shown.depth! }); engine.current?.send({ type: "auto", on: true }); last.current = ""; }
    if (view === "room") {
      const shape = `${spec.room}${spec.width}${spec.depth}${spec.height}`;
      if (!last.current) setBusy(true);
      engine.current?.send({ type: "room", spec, keep: last.current === shape });
      if (!last.current) { engine.current?.send({ type: "auto", on: false }); engine.current?.send({ type: "mode", mode }); }
      last.current = shape;
    }
  }, [view, shown?.id, key, tryNo]);

  const on = (e: EngineIn) => {
    if (e.type === "room") { setItems(e.items ?? []); setBusy(false); }
    if (e.type === "photo") setBusy(false);
    if (e.type === "touch") setHint(false);
    if (e.type === "select") setPicked(e.name ? e : null);
    if (e.type === "error" && !e.id) { setErr(e.message ?? "The 3D view stopped. Try again."); setBusy(false); }
  };
  const change = (patch: Record<string, unknown>) => onSpec(patch);
  const walk = (m: "orbit" | "walk") => { setMode(m); setHint(true); engine.current?.send({ type: "mode", mode: m }); };
  const has = (x: ExtraId) => (x === "led" ? !spec.remove?.includes("led") && (!!spec.add?.includes("led") || items.includes("Light panels")) : SEEN[x].some((n) => items.includes(n)));
  const step = (k: "width" | "depth" | "height", d: number) => change({ [k]: patchSpec(spec, { [k]: spec[k] + d })[k] });

  const controls = view === "room" ? (
    <>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 6, paddingHorizontal: 14 }}>
        {PANELS.map((p) => <Tap key={p} onPress={() => setPanel(p)} accessibilityRole="tab" accessibilityLabel={p} accessibilityState={{ selected: p === panel }} style={{ minHeight: 40, paddingHorizontal: 12, justifyContent: "center", borderBottomWidth: 2.500, borderBottomColor: p === panel ? C.citron : "transparent" }}><Text style={{ fontFamily: F.bold, fontSize: 15, color: p === panel ? C.paper : "#A9B6AE" }}>{p}</Text></Tap>)}
      </ScrollView>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, minHeight: 72 }} contentContainerStyle={{ gap: 8, paddingHorizontal: 14, alignItems: "center" }}>
        {panel === "Style" && [...STYLES].sort((a, b) => Number(b.id === lead) - Number(a.id === lead)).map((s) => <Chip dark key={s.id} label={s.name} on={s.id === spec.style} onPress={() => change({ style: s.id })} />)}
        {panel === "Walls" && <Swatches list={WALLS} value={spec.wallColor} onPick={(c) => change({ wallColor: c })} />}
        {panel === "Accent" && <Swatches list={ACCENTS} value={spec.accentColor} onPick={(c) => change({ accentColor: c })} />}
        {panel === "Floor" && FLOOR_NAMES.map(([f, n]) => <Chip dark key={n} label={n} on={(spec.floor ?? "") === f} onPress={() => change({ floor: f })} />)}
        {panel === "Items" && EXTRA_NAMES.map(([x, n]) => <Chip dark key={x} label={n} on={has(x)} onPress={() => change(has(x) ? { remove: [x] } : { add: [x] })} />)}
        {panel === "Size" && (["width", "depth", "height"] as const).map((k) => (
          <View key={k} style={{ flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: "rgba(248,249,246,.12)", borderRadius: R.pill, paddingHorizontal: 6, height: 50 }}>
            <Tap accessibilityLabel={`Less ${k}`} disabled={spec[k] <= LIMITS[k][0]} onPress={() => step(k, k === "height" ? -0.1 : -0.2)} style={{ width: 40, height: 44, alignItems: "center", justifyContent: "center" }}><Text style={{ color: C.paper, fontSize: 26, lineHeight: 30 }}>−</Text></Tap>
            <View accessible accessibilityLabel={`${k} ${spec[k].toFixed(1)} metres`} style={{ alignItems: "center", minWidth: 58 }}><Text style={{ fontFamily: F.bold, fontSize: 16, color: C.paper }}>{spec[k].toFixed(1)} m</Text><Text style={{ fontFamily: F.medium, fontSize: 12, color: "#A9B6AE" }}>{k[0]!.toUpperCase() + k.slice(1)}</Text></View>
            <Tap accessibilityLabel={`More ${k}`} disabled={spec[k] >= LIMITS[k][1]} onPress={() => step(k, k === "height" ? 0.1 : 0.2)} style={{ width: 40, height: 44, alignItems: "center", justifyContent: "center" }}><Text style={{ color: C.paper, fontSize: 24, lineHeight: 30 }}>+</Text></Tap>
          </View>
        ))}
      </ScrollView>
      {pickRoom && <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 8, paddingHorizontal: 14 }}>{ROOM_TYPES.map((r) => <Chip dark key={r.id} label={r.name} on={r.id === spec.room} onPress={() => change({ room: r.id, width: r.size[0], depth: r.size[1], height: r.size[2] })} />)}</ScrollView>}
      <T v="small" color="#A9B6AE" style={{ paddingHorizontal: 18 }}>{photos.length ? "A furnished model at your room's estimated size. It's a design sketch, not a scan." : "Drag to turn, pinch to zoom, tap furniture to see its size."}</T>
    </>
  ) : (
    <>
      {usable.length > 1 && <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 8, paddingHorizontal: 14 }}>{usable.map((p) => <Chip dark key={p.id} label={p.label} on={p.id === shown?.id} onPress={() => setPhoto(p.id)} />)}</ScrollView>}
      <T v="small" color="#A9B6AE" style={{ paddingHorizontal: 18 }}>Depth is estimated from this one picture, so you can lean around and move in, and hidden areas are filled in softly.</T>
    </>
  );
  return (
    <View style={{ flex: 1, backgroundColor: C.wash }}>
      <View style={{ flex: 1 }}>
        <Engine ref={engine} onEvent={on} label={view === "photo" ? "Your room in depth. Drag to look around." : "3D room. Drag to turn it."} />
        {busy && !err && <View pointerEvents="none" style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}><Loading label={view === "photo" ? "Building depth from your photo" : "Building the room"} /></View>}
        <View pointerEvents="box-none" style={{ position: "absolute", top: i.top + 10, left: 14, right: 14, gap: 10 }}>
          <Row style={{ justifyContent: "space-between" }}>
            <IconButton name="back" label="Back" onPress={() => goBack(back)} />
            {photos.length > 0 && usable.length > 0 && <View accessibilityRole="tablist" style={{ flexDirection: "row", backgroundColor: C.paper, borderRadius: R.pill, padding: 4 }}>{(["photo", "room"] as const).map((k) => <Tap key={k} accessibilityRole="tab" accessibilityLabel={k === "photo" ? "Your photo" : "3D room"} accessibilityState={{ selected: view === k }} onPress={() => setView(k)} style={{ height: 40, paddingHorizontal: 16, borderRadius: R.pill, justifyContent: "center", backgroundColor: view === k ? C.ink : "transparent" }}><Text style={{ fontFamily: F.bold, fontSize: 14.500, color: view === k ? C.paper : C.ink }}>{k === "photo" ? "Your photo" : "3D room"}</Text></Tap>)}</View>}
            {view === "room" ? <IconButton name={spec.time === "day" ? "moon" : "sun"} label={spec.time === "day" ? "Switch to evening" : "Switch to daytime"} onPress={() => change({ time: spec.time === "day" ? "evening" : "day" })} /> : <View style={{ width: 46 }} />}
          </Row>
          {photos.length > 0 && !usable.length && <Notice text={depthOff ? "The depth view of your photo isn't switched on for this server. Here's a furnished 3D room instead." : "We're still building depth from your photo. Here's a furnished 3D room meanwhile."} />}
          {err && <Notice tone="danger" text={err} action="Try again" onAction={() => { last.current = ""; setTry((n) => n + 1); }} />}
        </View>
        {view === "room" && !err && (
          <View pointerEvents="box-none" style={{ position: "absolute", left: 14, right: 14, bottom: 14, flexDirection: "row", justifyContent: "space-between", alignItems: "flex-end", gap: 10 }}>
            <View pointerEvents="none" style={{ flexShrink: 1 }}>{(picked || hint) && !busy && <View accessibilityLiveRegion="polite" style={{ backgroundColor: C.paper, borderRadius: R.md, paddingHorizontal: 15, paddingVertical: 10 }}>{picked ? <><T v="strong">{picked.name}</T><T v="small" soft>{picked.size!.join(" × ")} cm</T></> : <T v="small">{mode === "walk" ? "Drag to look. Tap the floor to walk there." : wide ? "Drag to turn. Scroll to zoom." : "Drag to turn. Pinch to zoom."}</T>}</View>}</View>
            <Button kind="primary" icon={mode === "orbit" ? "walk" : "cube"} label={mode === "orbit" ? "Step inside" : "Step out"} onPress={() => walk(mode === "orbit" ? "walk" : "orbit")} style={{ minHeight: 50, paddingVertical: 10 }} />
          </View>
        )}
      </View>
      <View style={{ backgroundColor: C.ink, paddingTop: 12, paddingBottom: Math.max(i.bottom, 14), gap: 10 }}>{controls}{footer && <View style={{ paddingHorizontal: 14 }}>{footer}</View>}</View>
    </View>
  );
}
