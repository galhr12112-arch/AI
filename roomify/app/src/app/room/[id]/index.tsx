import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, ScrollView, TextInput, View } from "react-native";
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming } from "react-native-reanimated";
import { styleById, type StyleId } from "../../../../../shared/catalog";
import { api, errorText, media, type Project, type Version } from "../../../lib/api";
import { requestId, useProject } from "../../../lib/project";
import { useSession } from "../../../lib/session";
import { C, F, R } from "../../../lib/theme";
import { Compare } from "../../../ui/Compare";
import { Icon } from "../../../ui/icons";
import { Button, Chip, IconButton, Loading, Notice, Page, Pic, Row, Sheet, T, Tap, useToast, useWide } from "../../../ui/kit";
import { StylePicker, useLocked } from "../../../ui/StylePicker";
import { Wish } from "../../create";

const styleName = (id: string) => styleById(id)?.name ?? "Redesign";

function Working({ v, project }: { v: Version; project: Project }) {
  const y = useSharedValue(0), still = useReducedMotion(), [h, setH] = useState(0);
  useEffect(() => { if (!still) y.value = withRepeat(withTiming(1, { duration: 2400 }), -1, true); }, [still]);
  const line = useAnimatedStyle(() => ({ transform: [{ translateY: y.value * h }] }));
  const { config } = useSession();
  const mins = v.eta ? Math.max(1, Math.round(v.eta / 60)) : null;
  const text = v.status === "queued" ? "Waiting for a free spot" : project.status === "preparing" ? "Reading your room" : `Designing in ${styleName(v.style)}`;
  return (
    <View onLayout={(e) => setH(e.nativeEvent.layout.height)} style={{ width: "100%", height: "100%" }}>
      <Pic uri={media(project.image)} label="Your room, being redesigned" style={{ width: "100%", height: "100%" }} />
      <View style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "rgba(20,33,28,0.38)" }} />
      {!still && <Animated.View style={[{ position: "absolute", left: 0, right: 0, height: 3, backgroundColor: C.citron }, line]} />}
      <View accessibilityLiveRegion="polite" style={{ position: "absolute", left: 14, right: 14, bottom: 14, backgroundColor: C.ink, borderRadius: R.md, padding: 16, flexDirection: "row", gap: 14, alignItems: "center" }}>
        <ActivityIndicator color={C.citron} />
        <View style={{ flex: 1 }}><T v="strong" color={C.paper}>{text}</T><T v="small" color="#B9C4BC">{mins ? `About ${mins} ${mins === 1 ? "minute" : "minutes"} left. ` : config?.redesign.community ? "Volunteer computers can take several minutes. " : ""}You can leave this screen.</T></View>
      </View>
    </View>
  );
}

export default function RoomScreen() {
  const { id, problem } = useLocalSearchParams<{ id: string; problem?: string }>();
  const { project, setProject, error, load } = useProject(id), { config, refresh } = useSession(), wide = useWide(), toast = useToast(), locked = useLocked();
  const [sel, setSel] = useState<string | null>(null), [left, setLeft] = useState("original");
  const [sheet, setSheet] = useState<null | "menu" | "rename" | "delete" | "new" | "against" | "deleteVersion">(null);
  const [name, setName] = useState(""), [busy, setBusy] = useState(false), [note, setNote] = useState<string | null>(problem ?? null);
  const [style, setStyle] = useState<StyleId>("modern-luxury"), [wish, setWish] = useState(""), [from, setFrom] = useState<"original" | "version">("original");

  const versions = (project?.versions ?? []).filter((v) => v.status !== "deleted");
  const count = versions.length;
  useEffect(() => { setSel(versions.at(-1)?.id ?? null); setLeft("original"); }, [count]);
  if (!project) return <Page back="/rooms" title="">{error ? <Notice tone="danger" text={error.text} action={error.missing ? "See your rooms" : "Try again"} onAction={() => (error.missing ? router.replace("/rooms") : void load())} /> : <Loading label="Opening your room" />}</Page>;

  const v = versions.find((x) => x.id === sel) ?? versions.at(-1), ai = !!config?.redesign.available;
  const against = versions.find((x) => x.id === left && x.status === "done" && x.id !== v?.id);
  const ratio = Math.max(0.72, Math.min(1.9, project.width / project.height));
  const act = async (f: () => Promise<unknown>, done?: string) => { setBusy(true); try { await f(); setSheet(null); if (done) toast(done); } catch (e) { setSheet(null); toast(errorText(e)); } finally { setBusy(false); } };
  const redesign = (o: { style: StyleId; instructions: string; fromVersionId?: string }) => {
    if (locked(o.style)) { setSheet(null); router.push("/plans"); return; }
    setNote(null);
    void act(async () => { const r = await api<{ project: Project }>(`/projects/${id}/versions`, { json: { ...o, requestId: requestId() } }); setProject(r.project); setWish(""); void refresh(); });
  };
  const openNew = (f: "original" | "version" = "original") => { setFrom(f); setStyle(v?.style ?? project.scene.style); setSheet("new"); };

  const stage = (
    <View style={{ borderRadius: R.lg, overflow: "hidden", backgroundColor: C.wash, width: "100%", aspectRatio: ratio, maxHeight: wide ? 680 : 560 }}>
      {!v ? project.cover ? <Compare style={{ width: "100%", height: "100%" }} before={{ uri: media(project.image), label: "your photo" }} after={{ uri: media(project.cover), label: "your saved 3D room" }} beforeTag="Photo" afterTag="3D room" /> : <Pic uri={media(project.image)} label="Your room" style={{ width: "100%", height: "100%" }} />
        : v.status === "done" ? <Compare key={`${v.id}${against?.id}`} style={{ width: "100%", height: "100%" }} before={{ uri: media(against?.image ?? project.image), label: against ? styleName(against.style) : "your original room" }} after={{ uri: media(v.image!), label: `the ${styleName(v.style)} version` }} beforeTag={against ? styleName(against.style) : "Before"} afterTag={against ? styleName(v.style) : "After"} />
        : v.status === "failed" ? <><Pic uri={media(project.image)} label="Your room" style={{ width: "100%", height: "100%" }} /><View style={{ position: "absolute", left: 12, right: 12, bottom: 12, backgroundColor: C.paper, borderRadius: R.md, padding: 16, gap: 12 }}><T v="strong">This version didn't work out</T><T v="small" soft>{v.error} It didn't count towards your daily limit.</T><Button label="Try again" busy={busy} onPress={() => redesign({ style: v.style, instructions: v.instructions, fromVersionId: v.parentId ?? undefined })} /></View></>
        : <Working v={v} project={project} />}
    </View>
  );
  const strip = versions.length > 0 && (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -20, flexGrow: 0 }} contentContainerStyle={{ gap: 10, paddingHorizontal: 20 }}>
      {versions.map((x, n) => {
        const on = x.id === v?.id;
        return (
          <Tap key={x.id} onPress={() => { setSel(x.id); if (left === x.id) setLeft("original"); }} accessibilityLabel={`Version ${n + 1}, ${styleName(x.style)}${x.status === "failed" ? ", didn't work" : x.status === "done" ? "" : ", in progress"}`} accessibilityState={{ selected: on }} style={{ width: 86 }}>
            <View style={{ width: 86, height: 86, borderRadius: R.sm, overflow: "hidden", borderWidth: 3, borderColor: on ? C.ink : "transparent", backgroundColor: C.wash, alignItems: "center", justifyContent: "center" }}>
              {x.thumb ? <Pic uri={media(x.thumb)} label="" style={{ width: "100%", height: "100%" }} /> : x.status === "failed" ? <Icon name="close" color={C.danger} /> : <ActivityIndicator color={C.ink} />}
            </View>
            <T v="small" numberOfLines={1} style={{ marginTop: 5, fontSize: 13 }}>{styleName(x.style)}</T>
          </Tap>
        );
      })}
      {ai && <Tap onPress={() => openNew()} accessibilityLabel="New version" style={{ width: 86 }}><View style={{ width: 86, height: 86, borderRadius: R.sm, backgroundColor: C.paper, alignItems: "center", justifyContent: "center" }}><Icon name="plus" /></View><T v="small" style={{ marginTop: 5, fontSize: 13 }}>New</T></Tap>}
    </ScrollView>
  );
  const info = project.analysis?.ai, done = v?.status === "done";
  const actions = (
    <View style={{ gap: 10 }}>
      <Button label={project.saved ? "Open my 3D room" : "Step inside in 3D"} icon="cube" onPress={() => router.push(`/room/${id}/3d`)} />
      <Row>{done && <Button kind="quiet" label="Share" icon="share" onPress={() => router.push(`/room/${id}/share?version=${v.id}`)} style={{ flex: 1 }} />}
        {config?.assistant.available ? <Button kind="quiet" label="Ask AI" icon="chat" onPress={() => router.push(`/room/${id}/assistant`)} style={{ flex: 1 }} /> : ai && done ? <Button kind="quiet" label="Edit this" icon="edit" onPress={() => openNew("version")} style={{ flex: 1 }} /> : null}</Row>
      {!versions.length && ai && <Button kind="quiet" label="Redesign the photo with AI" onPress={() => openNew()} />}
    </View>
  );
  const details = (
    <View style={{ gap: 22 }}>
      {note && <Notice text={note} action="Dismiss" onAction={() => setNote(null)} />}
      {info && !info.is_room && <Notice text="This doesn't look like the inside of a room, so results may be odd. A photo of a whole room works best." />}
      {strip}
      {v && done && <Row style={{ justifyContent: "space-between", alignItems: "flex-start" }}><View style={{ flex: 1, gap: 3 }}><T v="heading">{styleName(v.style)}</T>{!!v.instructions && <T soft>{v.instructions}</T>}</View>
        {versions.filter((x) => x.status === "done").length > 1 && <Chip label="Compare" onPress={() => setSheet("against")} />}<IconButton name="trash" label="Delete this version" onPress={() => setSheet("deleteVersion")} /></Row>}
      {actions}
      {!!info?.summary && <View style={{ gap: 8 }}><T v="heading">What we see</T><T soft>{info.summary}</T></View>}
      {!!info?.ideas.length && config?.assistant.available && <View style={{ gap: 10 }}><T v="heading">Try asking for</T><View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>{info.ideas.map((s) => <Chip key={s} label={s} onPress={() => router.push(`/room/${id}/assistant?say=${encodeURIComponent(s)}`)} />)}</View></View>}
      {!!project.analysis?.palette.length && <View style={{ gap: 10 }}><T v="heading">Colours in your room now</T><View accessible accessibilityLabel={`Main colours: ${project.analysis.palette.join(", ")}`} style={{ flexDirection: "row", borderRadius: R.md, overflow: "hidden", height: 56 }}>{project.analysis.palette.map((c) => <View key={c} style={{ flex: 1, backgroundColor: c }} />)}</View></View>}
    </View>
  );
  return (
    <Page back="/rooms" title={project.name} max={wide ? 1160 : 720} right={<IconButton name="more" label="Room options" onPress={() => setSheet("menu")} />}>
      {error && <Notice tone="danger" text={error.text} action="Try again" onAction={() => void load()} />}
      <View style={{ flexDirection: wide ? "row" : "column", gap: wide ? 36 : 18, alignItems: wide ? "flex-start" : "stretch" }}><View style={{ flex: wide ? 1.500 : undefined }}>{stage}</View><View style={{ flex: wide ? 1 : undefined, minWidth: 0 }}>{details}</View></View>

      <Sheet open={sheet === "menu"} onClose={() => setSheet(null)} title={project.name}>
        <Button kind="quiet" icon="edit" label="Rename" onPress={() => { setName(project.name); setSheet("rename"); }} />
        <Button kind="danger" icon="trash" label="Delete room" onPress={() => setSheet("delete")} />
      </Sheet>
      <Sheet open={sheet === "rename"} onClose={() => setSheet(null)} title="Rename room">
        <TextInput autoFocus value={name} onChangeText={setName} maxLength={60} accessibilityLabel="Room name" returnKeyType="done" style={{ height: 56, borderRadius: R.md, borderWidth: 1, borderColor: C.line, paddingHorizontal: 16, fontFamily: F.medium, fontSize: 17, color: C.ink }} />
        <Button label="Save name" busy={busy} disabled={!name.trim()} onPress={() => void act(async () => setProject((await api<{ project: Project }>(`/projects/${id}`, { method: "PATCH", json: { name } })).project), "Name saved")} />
      </Sheet>
      <Sheet open={sheet === "delete"} onClose={() => setSheet(null)} title={`Delete ${project.name}?`}>
        <T soft>This deletes the photo and every version. You can't undo it.</T>
        <Button kind="danger" label="Delete room" busy={busy} onPress={() => void act(async () => { await api(`/projects/${id}`, { method: "DELETE" }); router.replace("/rooms"); }, "Room deleted")} />
        <Button kind="quiet" label="Keep it" onPress={() => setSheet(null)} />
      </Sheet>
      <Sheet open={sheet === "deleteVersion"} onClose={() => setSheet(null)} title="Delete this version?">
        <T soft>Your original photo and other versions stay. You can't undo this.</T>
        <Button kind="danger" label="Delete version" busy={busy} onPress={() => void act(async () => setProject((await api<{ project: Project }>(`/versions/${v!.id}`, { method: "DELETE" })).project), "Version deleted")} />
        <Button kind="quiet" label="Keep it" onPress={() => setSheet(null)} />
      </Sheet>
      <Sheet open={sheet === "against"} onClose={() => setSheet(null)} title={`Compare ${v ? styleName(v.style) : ""} with`}>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
          {[{ id: "original", uri: project.thumb, label: "Original" }, ...versions.filter((x) => x.status === "done" && x.id !== v?.id).map((x) => ({ id: x.id, uri: x.thumb!, label: styleName(x.style) }))].map((o) => <Tap key={o.id} accessibilityLabel={`Compare with ${o.label}`} accessibilityState={{ selected: left === o.id }} onPress={() => { setLeft(o.id); setSheet(null); }} style={{ width: 140 }}><Pic uri={media(o.uri)} label="" style={{ width: 140, height: 104, borderRadius: R.sm, borderWidth: 3, borderColor: left === o.id ? C.ink : "transparent" }} /><T v="small" style={{ marginTop: 5 }}>{o.label}</T></Tap>)}
        </View>
      </Sheet>
      <Sheet open={sheet === "new"} onClose={() => setSheet(null)} title="New version">
        {done && <Row><Chip label="Start fresh" on={from === "original"} onPress={() => setFrom("original")} /><Chip label={`Edit ${styleName(v.style)}`} on={from === "version"} onPress={() => { setFrom("version"); setStyle(v.style); }} /></Row>}
        {from === "original" && <StylePicker value={style} onPick={setStyle} />}
        <Wish value={wish} onChange={setWish} />
        <Button label={from === "original" ? `Create in ${styleName(style)}` : "Create edited version"} busy={busy} disabled={from === "version" && !wish.trim()} onPress={() => redesign({ style, instructions: wish.trim(), fromVersionId: from === "version" ? v?.id : undefined })} />
      </Sheet>
    </Page>
  );
}
