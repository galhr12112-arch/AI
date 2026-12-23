import { usePreventRemove } from "expo-router";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Platform, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { STYLES, type FloorId } from "../../../shared/catalog";
import { addItem, alternatives, fitOpening, GROUPS, groupOf, LIMITS3D, modelById, MODELS, mount, moveItem, patchItem, removeItem, replaceItem, resize, restyle, sizeOf, wallLength, type Item, type Model, type Opening, type RoomDesign, type View as Eye, type Wall, type WallFinish } from "../../../shared/design";
import { errorText, media, type RoomOption } from "../lib/api";
import { C, F, R } from "../lib/theme";
import { same, useHistory } from "../lib/useHistory";
import { Compare } from "./Compare";
import { Engine } from "./Engine";
import { assetBase, type EngineHandle, type EngineIn } from "./engineTypes";
import { Icon, type IconName } from "./icons";
import { Button, Chip, goBack, IconButton, Loading, Notice, Pic, Row, Sheet, T, Tap, useToast, useWide } from "./kit";
import { RENDERS } from "./renders";
import { useLocked } from "./StylePicker";

const DIM = "#A9B6AE", GLASS = "rgba(248,249,246,.12)";
const PAINTS: [string, string][] = [["#f1efe9", "Chalk"], ["#ddd6ca", "Oat"], ["#c9cfc2", "Sage"], ["#5e6f5c", "Olive"], ["#b8c7d1", "Mist"], ["#2c3e55", "Navy"], ["#d9a98a", "Clay"], ["#a4532f", "Rust"], ["#e6c86e", "Straw"], ["#8a6d8f", "Plum"], ["#4a4d55", "Slate"], ["#26282d", "Ink"]];
const FABRICS: [string, string][] = [["#efece4", "Ivory"], ["#c9bda8", "Linen"], ["#9a9c9b", "Grey"], ["#33363b", "Charcoal"], ["#8a5a3a", "Tan"], ["#5a3a29", "Walnut"], ["#5f7356", "Moss"], ["#2f4a42", "Pine"], ["#7d96a8", "Sky"], ["#2c3e55", "Navy"], ["#b5563c", "Brick"], ["#d8a84a", "Ochre"], ["#cf9aa0", "Rose"]];
const FINISHES: [WallFinish, string][] = [["paint", "Paint"], ["plaster", "Plaster"], ["brick", "Brick"], ["white-brick", "White brick"], ["concrete", "Concrete"], ["wood", "Wood"], ["slats", "Slats"]];
const FINISH_COLOR: Partial<Record<WallFinish, string>> = { brick: "#6e5951", "white-brick": "#e4e1db", concrete: "#b9b7b2", wood: "#7d583d", slats: "#7d583d" };
const FLOORS: [FloorId, string][] = [["oak", "Oak"], ["pale-oak", "Pale oak"], ["walnut", "Walnut"], ["herringbone", "Herringbone"], ["concrete", "Concrete"], ["marble", "Marble"], ["carpet", "Carpet"], ["tatami", "Tatami"], ["gloss", "Gloss"]] as [FloorId, string][];
const WALLS: [Wall, string][] = [["back", "Back"], ["left", "Left"], ["right", "Right"], ["front", "Front"]];
const TABS = ["Add", "Style", "Walls", "Floor", "Windows", "Size", "Options"] as const;
type Tab = (typeof TABS)[number];
const cm = (i: Pick<Item, "model" | "scale">) => sizeOf(i).map((v) => Math.round(v * 100)).join(" × ");
const thumb = (id: string) => media(`/3d/thumbs/${id}.webp`);

export interface EditorProps {
  initial: RoomDesign; options?: RoomOption[]; back: string;
  /** The design that counts as saved. Left out when what is on screen has never been saved. */
  saved?: RoomDesign | null; savedOptions?: RoomOption[];
  /** It opens with changes that were never saved. */
  unsaved?: boolean;
  /** The room as it was rebuilt from the photo. */
  built?: RoomDesign | null;
  photo?: { image: string; depth: string | null; width: number; height: number };
  note?: string; footer?: ReactNode; fresh?: boolean;
  /** Unsaved work is handed over as it happens, so a closed tab or a dead battery doesn't lose it. */
  onDraft?: (d: { design: RoomDesign; options: RoomOption[] } | null) => void;
  onSave?: (d: RoomDesign, options: RoomOption[], cover: string) => Promise<void>;
}

/** The 3D room: look around, tap a piece to swap, colour, move or turn it, and save only when you say so. */
export function Editor({ initial, options: firstOptions = [], back, saved, savedOptions, unsaved, built, photo, note, footer, fresh, onDraft, onSave }: EditorProps) {
  const inset = useSafeAreaInsets(), wide = useWide(), toast = useToast(), locked = useLocked(), engine = useRef<EngineHandle>(null), h = useHistory(initial), d = h.now;
  const [options, setOptions] = useState(firstOptions), [pics, setPics] = useState<Record<string, string>>({}), [keep, setKeep] = useState({ design: saved === undefined ? initial : saved, options: savedOptions ?? firstOptions });
  const [ready, setReady] = useState(false), [load, setLoad] = useState(0), [err, setErr] = useState<string | null>(null), [tryNo, setTry] = useState(0);
  const [mode, setMode] = useState<"inside" | "overview">("inside"), [sel, setSel] = useState<string | null>(null), [tab, setTab] = useState<Tab>("Add"), [group, setGroup] = useState("sofa"), [colour, setColour] = useState(false), [open, setOpen] = useState(true), [hint, setHint] = useState(true), [info, setInfo] = useState(!!note);
  const [target, setTarget] = useState<Wall | "all">("all"), [win, setWin] = useState<number>(0), [inPhoto, setInPhoto] = useState(false);
  const [sheet, setSheet] = useState<null | "leave" | "more" | "compare">(null), [saving, setSaving] = useState(false), [pair, setPair] = useState<null | "busy" | { left: string; right: string; tag: string; ratio: number }>(null);
  const waiting = useRef<(() => void)[]>([]), next = useRef<string | null>(null), leave = useRef<(() => void) | null>(null), [free, setFree] = useState(false), sent = useRef<RoomDesign | null>(null);
  const item = d.items.find((i) => i.id === sel) ?? null, dirty = !!onSave && (!keep.design || !same(d, keep.design) || JSON.stringify(options) !== JSON.stringify(keep.options)), changed = dirty && (!!unsaved || h.canUndo || !!keep.design || options.length > 0);

  const show = (x: RoomDesign, home = false) => new Promise<void>((ok) => { waiting.current.push(ok); sent.current = x; engine.current!.send({ type: "design", design: x, base: assetBase(), home }); });
  useEffect(() => { engine.current?.send({ type: "background", color: C.wash }); }, []);
  useEffect(() => { if (pair === null && !inPhoto && sent.current !== d) void show(d, !sent.current); }, [d, tryNo, pair, inPhoto]);
  const covered = sheet !== null || (pair !== null && pair !== "busy");
  useEffect(() => { engine.current?.send({ type: "pause", on: covered }); }, [covered]);
  useEffect(() => { onDraft?.(changed ? { design: d, options } : null); }, [d, options, changed]);
  useEffect(() => {
    if (Platform.OS !== "web") return;
    const ask = (e: BeforeUnloadEvent) => { if (changed) e.preventDefault(); };
    const key = (e: KeyboardEvent) => { if (e.key.toLowerCase() !== "z" || !(e.metaKey || e.ctrlKey) || (e.target as HTMLElement)?.tagName === "INPUT") return; e.preventDefault(); if (e.shiftKey) h.redo(); else h.undo(); };
    addEventListener("beforeunload", ask); addEventListener("keydown", key);
    return () => { removeEventListener("beforeunload", ask); removeEventListener("keydown", key); };
  }, [changed]);
  usePreventRemove(changed && !free, ({ data }) => { leave.current = () => goBack(back); void data; setSheet("leave"); });
  useEffect(() => { if (free) { const go = leave.current; leave.current = null; go?.(); } }, [free]);

  const on = (e: EngineIn) => {
    if (e.type === "loading") setLoad(e.p ?? 0);
    if (e.type === "room") {
      waiting.current.splice(0).forEach((f) => f()); setReady(true); setErr(e.missing ? "Some furniture didn't load. Check your connection and try again." : null);
      if (next.current) { engine.current?.send({ type: "select", item: next.current }); next.current = null; }
    }
    if (e.type === "photo") setReady(true);
    if (e.type === "touch") { setHint(false); setInfo(false); }
    if (e.type === "select") { setSel(e.id ?? null); if (e.id) setOpen(true); else setColour(false); }
    if (e.type === "change" && e.id) h.commit(moveItem(h.read(), e.id, { x: e.x!, y: e.y!, z: e.z!, rot: e.rot! }));
    if (e.type === "undo") h.undo();
    if (e.type === "redo") h.redo();
    if (e.type === "surface" && e.face) { if (e.face !== "floor") { setTab("Walls"); setTarget(d.accent?.wall === e.face ? (e.face as Wall) : "all"); } else if (mode === "overview") setTab("Floor"); }
    if (e.type === "error" && !e.id) { setErr(e.message ?? "The 3D view stopped. Try again."); waiting.current.splice(0).forEach((f) => f()); setReady(true); }
  };
  const view = async () => JSON.parse(await engine.current!.request({ type: "view" })) as Eye;
  const pick = (id: string | null) => engine.current?.send({ type: "select", item: id });
  const go = (m: "inside" | "overview") => { setMode(m); engine.current?.send({ type: "mode", mode: m }); };
  const put = async (model: string, extra?: Partial<Item>) => {
    const at = await view().catch(() => undefined), r = addItem({ ...h.read(), ...(at ? { view: at } : {}) }, model, extra);
    if (!r) return;
    next.current = r.id; const { view: _, ...rest } = r.design; h.commit({ ...rest, ...(h.read().view ? { view: h.read().view! } : {}) });
  };
  const keepOption = async () => {
    const name = ["Option A", "Option B", "Option C"].find((n) => !options.some((o) => o.name === n)); if (!name) return;
    setOptions([...options, { name, design: d }]); toast(`${name} kept. Carry on changing, and come back to it whenever you like.`);
    const url = await engine.current!.request({ type: "capture", w: 320, h: 240, rounds: 8, samples: 4 }).catch(() => null); if (url) setPics((p) => ({ ...p, [name]: url }));
  };
  const save = async () => {
    if (!onSave || saving) return false; setSaving(true);
    try {
      const at = await view(), design = { ...h.read(), view: at }, cover = await engine.current!.request({ type: "capture", w: 960, h: 720, view: at, rounds: 40 });
      await onSave(design, options, cover.slice(cover.indexOf(",") + 1)); setKeep({ design, options }); toast("Your room is saved"); return true;
    } catch (e) { toast(`Not saved. ${errorText(e)}`); return false; } finally { setSaving(false); }
  };
  /** Draws two rooms from the same spot and puts a slider between them. */
  const compare = async (tag: string, other: RoomDesign | "photo") => {
    setSheet(null); pick(null); setPair("busy");
    try {
      const ratio = other === "photo" ? photo!.width / photo!.height : wide ? 1.5 : 0.8, w = Math.round(ratio >= 1 ? 1280 : 1280 * ratio), size = { w, h: Math.round(w / ratio), rounds: 40 };
      const at = other === "photo" ? built!.view : await view(), right = await engine.current!.request({ type: "capture", ...size, ...(at ? { view: at } : {}) });
      let left = other === "photo" ? photo!.image : "";
      if (other !== "photo") { await show(other); left = await engine.current!.request({ type: "capture", ...size, ...(at ? { view: at } : {}) }); void show(h.read()); }
      setPair({ left, right, tag, ratio });
    } catch (e) { toast(errorText(e)); setPair(null); }
  };

  // ---- panel ----
  const strip = (children: ReactNode, key?: string) => wide ? <View key={key} style={{ flexDirection: "row", flexWrap: "wrap", gap: 10, paddingHorizontal: 18 }}>{children}</View>
    : <ScrollView key={key} horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 9, paddingHorizontal: 14, alignItems: "center" }}>{children}</ScrollView>;
  const card = (key: string, name: string, src: { uri?: string; source?: number }, on: boolean, press: () => void, label = name) => (
    <Tap key={key} onPress={press} accessibilityLabel={label} accessibilityState={{ selected: on }} style={{ width: wide ? 103 : 104 }}>
      <View style={{ borderRadius: R.sm, overflow: "hidden", borderWidth: 3, borderColor: on ? C.citron : "transparent", backgroundColor: "#E9EBE5" }}><Pic {...src} label="" style={{ width: "100%", aspectRatio: 1.12 }} /></View>
      <Text numberOfLines={1} style={{ fontFamily: F.medium, fontSize: 13, color: on ? C.citron : C.paper, marginTop: 5 }}>{name}</Text>
    </Tap>
  );
  const models = (list: Model[], on: string | null, press: (m: Model) => void, verb: string) => strip(list.map((m) => card(m.id, m.name, { uri: thumb(m.id) }, m.id === on, () => press(m), `${verb} ${m.name}, ${cm({ model: m.id })} cm`)));
  const swatches = (list: [string, string][], value: string | undefined, press: (c: string) => void, none?: [string, () => void]) => strip([
    ...(none ? [<Tap key="none" onPress={none[1]} accessibilityLabel={none[0]} accessibilityState={{ selected: !value }} style={{ alignItems: "center", gap: 5, width: 60 }}><View style={{ width: 44, height: 44, borderRadius: 22, borderWidth: value ? 1 : 3, borderColor: value ? "rgba(248,249,246,.45)" : C.citron, alignItems: "center", justifyContent: "center" }}><Icon name="close" size={16} color={C.paper} /></View><Text numberOfLines={1} style={{ fontFamily: F.medium, fontSize: 12.500, color: C.paper }}>{none[0]}</Text></Tap>] : []),
    ...list.map(([c, n]) => <Tap key={n} onPress={() => press(c)} accessibilityLabel={n} accessibilityState={{ selected: value === c }} style={{ alignItems: "center", gap: 5, width: 60 }}><View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: c, borderWidth: value === c ? 3 : 1, borderColor: value === c ? C.citron : "rgba(248,249,246,.35)" }} /><Text numberOfLines={1} style={{ fontFamily: F.medium, fontSize: 12.500, color: C.paper }}>{n}</Text></Tap>),
  ]);
  const tool = (icon: IconName, label: string, press: () => void, o: { on?: boolean; off?: boolean } = {}) => (
    <Tap key={label} onPress={press} disabled={!!o.off} accessibilityLabel={label} accessibilityState={{ selected: !!o.on, disabled: !!o.off }} style={{ minWidth: 70, minHeight: 58, paddingHorizontal: 8, borderRadius: R.sm, backgroundColor: o.on ? C.citron : GLASS, alignItems: "center", justifyContent: "center", gap: 3 }}><Icon name={icon} size={20} color={o.on ? C.ink : C.paper} /><Text style={{ fontFamily: F.medium, fontSize: 12.500, color: o.on ? C.ink : C.paper }}>{label}</Text></Tap>
  );
  const stepper = (label: string, value: number, by: number, range: [number, number], press: (v: number) => void) => (
    <View key={label} style={{ flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: GLASS, borderRadius: R.pill, paddingHorizontal: 6, height: 52 }}>
      <Tap accessibilityLabel={`Less ${label.toLowerCase()}`} disabled={value - by < range[0] - 1e-6} onPress={() => press(value - by)} style={{ width: 40, height: 46, alignItems: "center", justifyContent: "center" }}><Icon name="smaller" color={C.paper} size={18} /></Tap>
      <View accessible accessibilityLabel={`${label} ${value.toFixed(1)} metres`} style={{ alignItems: "center", minWidth: 62 }}><Text style={{ fontFamily: F.bold, fontSize: 16, color: C.paper }}>{value.toFixed(1)} m</Text><Text style={{ fontFamily: F.medium, fontSize: 12, color: DIM }}>{label}</Text></View>
      <Tap accessibilityLabel={`More ${label.toLowerCase()}`} disabled={value + by > range[1] + 1e-6} onPress={() => press(value + by)} style={{ width: 40, height: 46, alignItems: "center", justifyContent: "center" }}><Icon name="bigger" color={C.paper} size={18} /></Tap>
    </View>
  );
  const say = (t: string) => <T v="small" color={DIM} style={{ paddingHorizontal: 18 }}>{t}</T>;

  const selected = () => {
    const i = item!, m = modelById(i.model)!, where = mount(m.kind), k = i.scale?.[0] ?? 1, picture = i.model === "photo-frame";
    const grow = (f: number) => { const v = Math.round(Math.max(0.6, Math.min(1.6, k + f)) * 100) / 100; h.commit(patchItem(d, i.id, { scale: v === 1 ? undefined : [v, v, v] } as Partial<Item>), `scale${i.id}`); };
    return <>
      <Row style={{ paddingHorizontal: 18, justifyContent: "space-between" }}><View accessibilityLiveRegion="polite" style={{ flex: 1 }}><T v="strong" color={C.paper}>{picture ? "Your picture" : m.name}</T><T v="small" color={DIM}>{cm(i)} cm</T></View><Tap onPress={() => pick(null)} accessibilityLabel="Done with this piece" style={{ minHeight: 44, paddingHorizontal: 18, borderRadius: R.pill, backgroundColor: GLASS, justifyContent: "center" }}><Text style={{ fontFamily: F.bold, fontSize: 15, color: C.paper }}>Done</Text></Tap></Row>
      {strip([
        ...(where === "wall" ? [] : [tool("turn", "Turn", () => h.commit(moveItem(d, i.id, { rot: i.rot + Math.PI / 4 }), `turn${i.id}`))]),
        ...(picture ? [] : [tool("drop", "Colour", () => setColour(!colour), { on: colour })]),
        tool("smaller", "Smaller", () => grow(-0.05), { off: k <= 0.6 }), tool("bigger", "Larger", () => grow(0.05), { off: k >= 1.6 }),
        tool("copy", "Duplicate", () => void put(i.model, { ...(i.tint ? { tint: i.tint } : {}), ...(i.scale ? { scale: i.scale } : {}), ...(i.img ? { img: i.img } : {}) })),
        tool("trash", "Remove", () => { h.commit(removeItem(d, i.id)); toast(`${picture ? "Your picture" : m.name} removed. Undo brings it back.`); }),
      ])}
      {colour && !picture ? swatches(FABRICS, i.tint, (c) => h.commit(patchItem(d, i.id, { tint: c }), `tint${i.id}`), ["Original", () => h.commit(patchItem(d, i.id, { tint: undefined } as Partial<Item>), `tint${i.id}`)])
        : models(alternatives(m.kind), i.model, (x) => h.commit(replaceItem(d, i.id, x.id)), "Swap for")}
    </>;
  };
  const surface = target === "all" || d.accent?.wall !== target ? d.wall : d.accent;
  const paint = (p: { finish?: WallFinish; color?: string }) => {
    const n = { ...surface, ...p }, look = { finish: n.finish, color: p.finish ? (FINISH_COLOR[p.finish] ?? (FINISH_COLOR[surface.finish] ? "#ddd6ca" : n.color)) : n.color };
    h.commit(target === "all" ? { ...d, wall: look } : { ...d, accent: { wall: target, ...look } }, "paint");
  };
  const o = d.windows[Math.min(win, d.windows.length - 1)], setO = (p: Partial<Opening>) => h.commit({ ...d, windows: d.windows.map((x) => (x === o ? fitOpening(d, { ...x, ...p }) : x)) }, "window");
  const tabs: Record<Tab, () => ReactNode> = {
    Add: () => <>{strip(GROUPS.filter((g) => g.id !== "kitchen" || d.room === "kitchen" || d.items.some((i) => groupOf(modelById(i.model)!.kind).id === "kitchen")).map((g) => <Chip dark key={g.id} label={g.name} on={g.id === group} onPress={() => setGroup(g.id)} />))}{models(MODELS.filter((m) => GROUPS.find((g) => g.id === group)!.kinds.includes(m.kind) && m.id !== "photo-frame"), null, (m) => void put(m.id), "Add")}</>,
    Style: () => <>{strip(STYLES.map((s) => card(s.id, s.name, { source: RENDERS[s.id] }, false, () => { if (locked(s.id)) return toast(`${s.name} is part of Pro.`); h.commit(restyle(d, s.id)); toast(`${s.name} it is. Undo brings your pieces back.`); }, `Restyle in ${s.name}`)))}{say("Swaps every piece, the walls and the floor. Your layout stays.")}</>,
    Walls: () => <>{strip([<Chip dark key="all" label="All walls" on={target === "all"} onPress={() => setTarget("all")} />, ...WALLS.map(([w, n]) => <Chip dark key={w} label={n} on={target === w} onPress={() => setTarget(w)} />)])}{strip([...FINISHES.map(([f, n]) => <Chip dark key={f} label={n} on={surface.finish === f} onPress={() => paint({ finish: f })} />), ...(d.accent ? [<Chip dark key="none" label="Make all walls match" onPress={() => { setTarget("all"); h.commit({ ...d, accent: null }); }} />] : [])])}{swatches(PAINTS, surface.color, (c) => paint({ color: c }))}{say(target === "all" ? "Pick one wall to give it its own finish." : "One wall at a time can stand out.")}</>,
    Floor: () => strip(FLOORS.map(([f, n]) => card(f, n, { uri: media(`/3d/textures/${f}.webp`) }, d.floor.finish === f, () => h.commit({ ...d, floor: { finish: f } }), `${n} floor`))),
    Windows: () => <>
      {strip([...d.windows.map((x, n) => <Chip dark key={n} label={`${WALLS.find(([w]) => w === x.wall)![1]} window`} on={x === o} onPress={() => setWin(n)} />), ...WALLS.filter(([w]) => !d.windows.some((x) => x.wall === w)).map(([w, n]) => <Tap key={w} onPress={() => { h.commit({ ...d, windows: [...d.windows, fitOpening(d, { wall: w, x: 0, y: 0.7, w: Math.min(1.8, wallLength(d, w) * 0.45), h: 1.5 })] }); setWin(d.windows.length); }} accessibilityLabel={`Add a window on the ${n.toLowerCase()} wall`} style={{ minHeight: 44, paddingHorizontal: 15, borderRadius: R.pill, borderWidth: 1, borderColor: "rgba(248,249,246,.35)", flexDirection: "row", gap: 6, alignItems: "center" }}><Icon name="plus" size={16} color={C.paper} /><Text style={{ fontFamily: F.bold, fontSize: 15, color: C.paper }}>{n}</Text></Tap>)])}
      {o && strip([stepper("Width", o.w, 0.2, [0.4, wallLength(d, o.wall) - 0.3], (v) => setO({ w: v })), stepper("Height", o.h, 0.1, [0.4, d.height - o.y - 0.12], (v) => setO({ h: v })), stepper("Along", o.x + wallLength(d, o.wall) / 2, 0.2, [o.w / 2 + 0.12, wallLength(d, o.wall) - o.w / 2 - 0.12], (v) => setO({ x: v - wallLength(d, o.wall) / 2 })), stepper("Sill", o.y, 0.1, [0, d.height - 0.7], (v) => setO({ y: v })), tool("trash", "Remove", () => { h.commit({ ...d, windows: d.windows.filter((x) => x !== o) }); setWin(0); })])}
      {swatches(FABRICS.slice(0, 9), d.curtains ?? undefined, (c) => h.commit({ ...d, curtains: c }, "curtains"), ["No curtains", () => h.commit({ ...d, curtains: null })])}
    </>,
    Size: () => <>{strip([stepper("Width", d.width, 0.2, LIMITS3D.width as never, (v) => h.commit(resize(d, { width: v }), "size")), stepper("Length", d.depth, 0.2, LIMITS3D.depth as never, (v) => h.commit(resize(d, { depth: v }), "size")), stepper("Height", d.height, 0.1, LIMITS3D.height as never, (v) => h.commit(resize(d, { height: v }), "size"))])}{say(photo ? "Estimated from your photo. If you've measured the room, set it here." : "Furniture keeps its distance from the walls.")}</>,
    Options: () => <>
      {strip([...options.map((x) => <View key={x.name}>{card(x.name, x.name, pics[x.name] ? { uri: pics[x.name]! } : { source: RENDERS[x.design.style] }, same(x.design, d), () => h.commit(x.design), `Show ${x.name}`)}<Tap onPress={() => { setOptions(options.filter((y) => y !== x)); }} accessibilityLabel={`Delete ${x.name}`} hitSlop={8} style={{ position: "absolute", right: 6, top: 6, width: 30, height: 30, borderRadius: 15, backgroundColor: "rgba(20,33,28,.85)", alignItems: "center", justifyContent: "center" }}><Icon name="close" size={15} color={C.paper} /></Tap></View>),
        ...(options.length < 3 ? [<Tap key="keep" onPress={() => void keepOption()} accessibilityLabel="Keep this as an option" style={{ width: options.length ? 104 : 210, height: 96, borderRadius: R.sm, borderWidth: 1, borderColor: "rgba(248,249,246,.35)", alignItems: "center", justifyContent: "center", gap: 6, padding: 8 }}><Icon name="plus" color={C.paper} /><Text style={{ fontFamily: F.bold, fontSize: 14, color: C.paper, textAlign: "center" }}>{options.length ? "Keep this" : "Keep this as Option A"}</Text></Tap>] : [])])}
      {say(options.length ? "Tap an option to step into it. Compare puts two side by side." : "Keep up to three versions of the room and switch between them.")}
    </>,
  };
  const panel = (
    <View style={{ gap: 12 }}>
      {item ? selected() : <>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 4, paddingHorizontal: 12 }}>{TABS.filter((t) => onSave || t !== "Options").map((t) => <Tap key={t} onPress={() => { setTab(t); setOpen(true); }} accessibilityRole="tab" accessibilityLabel={t} accessibilityState={{ selected: t === tab }} style={{ minHeight: 42, paddingHorizontal: wide ? 8 : 11, justifyContent: "center", borderBottomWidth: 2.500, borderBottomColor: t === tab ? C.citron : "transparent" }}><Text style={{ fontFamily: F.bold, fontSize: 15, color: t === tab ? C.paper : DIM }}>{t}</Text></Tap>)}</ScrollView>
        {tabs[tab]()}
      </>}
    </View>
  );
  const chosen = photo && built ? [{ tag: "Your photo", d: "photo" as const }] : [], rooms = [...(built && !same(built, d) ? [{ tag: "From your photo", d: built }] : []), ...(keep.design && saved && !same(keep.design, d) ? [{ tag: "Last saved", d: keep.design }] : []), ...options.filter((x) => !same(x.design, d)).map((x) => ({ tag: x.name, d: x.design }))], can = [...(built?.view ? chosen : []), ...rooms];
  const night = d.time === "evening";
  return (
    <View style={{ flex: 1, backgroundColor: C.ink, flexDirection: wide ? "row" : "column" }}>
      <View style={{ flex: 1, backgroundColor: C.wash }}>
        <Engine ref={engine} onEvent={on} label="Your 3D room. Drag to look around, tap a piece to change it." />
        {!ready && !err && <View pointerEvents="none" style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: C.wash }}>{fresh && photo && <Pic uri={photo.image} label="Your photo" style={{ width: "100%", height: "100%", opacity: 0.5 }} />}<View style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, justifyContent: "center", alignItems: "center" }}><View style={{ backgroundColor: C.paper, borderRadius: R.lg, paddingHorizontal: 22, height: 170, justifyContent: "center" }}><Loading label={load > 0 && load < 1 ? `Bringing in the furniture, ${Math.round(load * 100)}%` : "Building your room"} /></View></View></View>}
        <View pointerEvents="box-none" style={{ position: "absolute", top: inset.top + 10, left: 12, right: 12, gap: 10 }}>
          <Row style={{ justifyContent: "space-between", gap: 8 }}>
            <IconButton name="back" label="Back" onPress={() => goBack(back)} />
            <Row style={{ gap: 8 }}>
              <IconButton name="undo" label="Undo" onPress={h.canUndo ? h.undo : undefined} dim={!h.canUndo} /><IconButton name="redo" label="Redo" onPress={h.canRedo ? h.redo : undefined} dim={!h.canRedo} />
              {onSave && <><IconButton name="more" label="More" onPress={() => setSheet("more")} /><Button kind={dirty ? "accent" : "quiet"} label={dirty ? "Save" : "Saved"} busy={saving} disabled={!dirty || !ready} onPress={() => void save()} style={{ minHeight: 46, paddingVertical: 8, borderRadius: R.pill, minWidth: 84 }} /></>}
            </Row>
          </Row>
          {err && <Notice tone="danger" text={err} action="Try again" onAction={() => { setErr(null); setReady(false); sent.current = null; setTry((n) => n + 1); }} />}
          {info && note && ready && !err && <Tap onPress={() => setInfo(false)} accessibilityLabel={`${note} Tap to close.`} style={{ backgroundColor: C.paper, borderRadius: R.md, padding: 14, flexDirection: "row", gap: 10, maxWidth: 440 }}><T v="small" style={{ flex: 1 }}>{note}</T><Icon name="close" size={16} /></Tap>}
        </View>
        {ready && !err && (
          <View pointerEvents="box-none" style={{ position: "absolute", left: 12, right: 12, bottom: 12, gap: 10 }}>
            {hint && !item && <View pointerEvents="none" style={{ alignSelf: "center", backgroundColor: "rgba(20,33,28,.82)", borderRadius: R.pill, paddingHorizontal: 16, paddingVertical: 9 }}><T v="small" color={C.paper}>{inPhoto ? "Your photo, with depth. Drag gently." : "Drag to look around. Tap a piece to change it."}</T></View>}
            <Row style={{ justifyContent: "space-between", alignItems: "center", gap: 8 }}>
              {inPhoto ? <Button label="Back to the 3D room" icon="cube" onPress={() => { sent.current = null; setInPhoto(false); }} style={{ minHeight: 46, paddingVertical: 8 }} /> : <>
                <View accessibilityRole="tablist" style={{ flexDirection: "row", backgroundColor: C.paper, borderRadius: R.pill, padding: 3 }}>{([["inside", "Inside"], ["overview", "Overview"]] as const).map(([k, n]) => <Tap key={k} accessibilityRole="tab" accessibilityLabel={n} accessibilityState={{ selected: mode === k }} onPress={() => go(k)} style={{ height: 40, paddingHorizontal: 15, borderRadius: R.pill, justifyContent: "center", backgroundColor: mode === k ? C.ink : "transparent" }}><Text style={{ fontFamily: F.bold, fontSize: 14.500, color: mode === k ? C.paper : C.ink }}>{n}</Text></Tap>)}</View>
                <Row style={{ gap: 8 }}><IconButton name={night ? "sun" : "moon"} label={night ? "Switch to daytime" : "Switch to evening"} onPress={() => h.commit({ ...d, time: night ? "day" : "evening" })} />{can.length > 0 && <IconButton name="compare" label="Compare" onPress={() => setSheet("compare")} />}{!wide && <IconButton name={open ? "full" : "small"} label={open ? "Full view" : "Show the tools"} onPress={() => setOpen(!open)} />}</Row>
              </>}
            </Row>
          </View>
        )}
      </View>
      {!inPhoto && (wide ? <View style={{ width: 376, backgroundColor: C.ink }}><ScrollView contentContainerStyle={{ paddingTop: 16, paddingBottom: 24 }}>{panel}</ScrollView>{footer && <View style={{ padding: 16 }}>{footer}</View>}</View>
        : (open || footer) && <View style={{ backgroundColor: C.ink, paddingTop: 12, paddingBottom: Math.max(inset.bottom, 12), gap: 12 }}>{open && panel}{footer && !item && <View style={{ paddingHorizontal: 14 }}>{footer}</View>}</View>)}

      {pair !== null && <View style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: C.plaster }}>
        {pair === "busy" ? <Loading label="Drawing both rooms from the same spot" /> : <View style={{ flex: 1, paddingTop: inset.top + 10, paddingBottom: Math.max(inset.bottom, 14), paddingHorizontal: 14, gap: 14 }}>
          <Row><IconButton name="close" label="Close comparison" onPress={() => setPair(null)} /><T v="heading" style={{ flex: 1 }}>{pair.tag} and now</T></Row>
          <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}><Compare style={{ width: "100%", maxHeight: "100%", maxWidth: 1300, aspectRatio: pair.ratio, borderRadius: R.lg }} before={{ uri: pair.left, label: pair.tag }} after={{ uri: pair.right, label: "your room now" }} beforeTag={pair.tag} afterTag="Now" /></View>
        </View>}
      </View>}
      <Sheet open={sheet === "compare"} onClose={() => setSheet(null)} title="Compare with">{can.map((x) => <Button key={x.tag} kind="quiet" label={x.tag} onPress={() => void compare(x.tag, x.d)} />)}</Sheet>
      <Sheet open={sheet === "more"} onClose={() => setSheet(null)} title="Your room">
        {photo?.depth && <Button kind="quiet" icon="photo" label="Look around your photo" onPress={() => { setSheet(null); pick(null); setInPhoto(true); setHint(true); engine.current?.send({ type: "photo", color: photo.image, depth: photo.depth! }); }} />}
        <Button kind="quiet" icon="home" label="Back to where the photo was taken" disabled={!built?.view} onPress={() => { setSheet(null); setMode("inside"); void show({ ...d, view: built!.view! }, true); }} />
        {built && <Button kind="quiet" icon="undo" label="Start over from your photo" disabled={same(built, d)} onPress={() => { setSheet(null); h.commit(built); toast("Back to the room from your photo. Undo returns to your changes."); }} />}
      </Sheet>
      <Sheet open={sheet === "leave"} onClose={() => setSheet(null)} title="Save before you go?">
        <T soft>Your changes aren't saved yet.</T>
        <Button label="Save and leave" busy={saving} onPress={() => void save().then((ok) => { if (ok) { setSheet(null); setFree(true); } })} />
        <Button kind="danger" label="Leave without saving" onPress={() => { onDraft?.(null); setSheet(null); setFree(true); }} />
        <Button kind="quiet" label="Keep designing" onPress={() => setSheet(null)} />
      </Sheet>
    </View>
  );
}
