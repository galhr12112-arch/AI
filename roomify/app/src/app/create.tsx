import { Redirect, router } from "expo-router";
import { useEffect, useState } from "react";
import { ScrollView, TextInput, View } from "react-native";
import { ROOM_TYPES, roomById, type RoomTypeId, type StyleId } from "../../../shared/catalog";
import { api, ApiError, errorText, type Project } from "../lib/api";
import { draft, photoForm } from "../lib/photo";
import { requestId } from "../lib/project";
import { useSession } from "../lib/session";
import { prefs } from "../lib/store";
import { C, F, R } from "../lib/theme";
import { Button, Chip, Notice, Page, Pic, Row, Sheet, T, useWide } from "../ui/kit";
import { StylePicker, useLocked } from "../ui/StylePicker";
import { usePhotoPicker } from "../ui/usePhotoPicker";

export const IDEAS = ["Make it look more expensive", "Make this small room feel bigger", "Add a desk and warm lighting", "Dark walls and RGB lighting"];

export function Wish({ value, onChange }: { value: string; onChange: (s: string) => void }) {
  return (
    <View style={{ gap: 10 }}>
      <TextInput value={value} onChangeText={onChange} multiline maxLength={500} accessibilityLabel="Your instructions, optional" placeholder="A large desk, dark walls, futuristic furniture…" placeholderTextColor={C.soft}
        style={{ minHeight: 104, backgroundColor: C.paper, borderRadius: R.md, borderWidth: 1, borderColor: C.line, padding: 16, fontFamily: F.body, fontSize: 16.500, lineHeight: 23, color: C.ink, textAlignVertical: "top" }} />
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>{IDEAS.map((s) => <Chip key={s} label={s} onPress={() => onChange(value.includes(s) ? value : value ? `${value.trimEnd().replace(/[.,]$/, "")}. ${s}` : s)} />)}</View>
    </View>
  );
}

export default function Create() {
  const { config, user, ensureUser, consent, refresh } = useSession(), wide = useWide(), locked = useLocked(), picker = usePhotoPicker();
  const photo = draft.get(), ai = !!config?.redesign.available;
  const [room, setRoom] = useState<RoomTypeId>("bedroom"), [style, setStyle] = useState<StyleId>("modern-luxury"), [wish, setWish] = useState("");
  const [redo, setRedo] = useState(false);
  const [busy, setBusy] = useState<string | null>(null), [error, setError] = useState<{ text: string; code: string } | null>(null), [ask, setAsk] = useState(false);
  useEffect(() => { void prefs.get("room").then((r) => { if (r && roomById(r)) setRoom(r as RoomTypeId); }); }, []);
  if (!photo) return <Redirect href="/" />;

  const go = async (agreed = false) => {
    setError(null);
    if (locked(style) && ai && redo) { router.push("/plans"); return; }
    let saved: string | null = null;
    try {
      setBusy("Saving your photo");
      const u = await ensureUser();
      if (config!.notices.length && !u.consented && !user?.consented) { if (!agreed) { setBusy(null); setAsk(true); return; } await consent(); }
      const { project } = await api<{ project: Project }>("/projects", { form: await photoForm(photo, room), timeout: 90_000 });
      saved = project.id;
      void prefs.set("room", room);
      if (ai && redo) { setBusy("Starting the redesign"); await api(`/projects/${project.id}/versions`, { json: { style, instructions: wish.trim(), requestId: requestId() } }); }
      void refresh();
      draft.set(null);
      router.replace(`/room/${project.id}/3d?fresh=1`);
    } catch (e) {
      // The room was saved but the redesign couldn't start: show the room, which explains what to do.
      if (saved) { draft.set(null); router.replace(`/room/${saved}?problem=${encodeURIComponent(errorText(e))}`); return; }
      setError({ text: errorText(e), code: e instanceof ApiError ? e.code : "error" });
      setBusy(null);
    }
  };
  const name = roomById(room)!.name.toLowerCase();
  const preview = (
    <View style={wide ? { flex: 1 } : null}>
      <Pic uri={photo.uri} label="Your room photo" style={{ width: "100%", aspectRatio: Math.max(0.85, Math.min(1.8, photo.width / photo.height)), maxHeight: wide ? 620 : 340, borderRadius: R.lg, backgroundColor: C.wash }} />
      <View style={{ position: "absolute", right: 12, bottom: 12 }}><Chip label="Change photo" onPress={picker.start} /></View>
    </View>
  );
  return (
    <Page title="Your room in 3D" back="/" max={wide ? 1080 : 720} footer={<>{error && <Notice tone="danger" text={error.text} action={error.code === "project_limit" ? "Manage your rooms" : undefined} onAction={() => router.replace("/rooms")} />}<Button label={busy ?? `Build my ${name} in 3D`} busy={!!busy} onPress={() => void go()} /></>}>
      <View style={{ flexDirection: wide ? "row" : "column", gap: wide ? 40 : 24 }}>
        {preview}
        <View style={{ flex: wide ? 1.15 : undefined, gap: 28, minWidth: 0 }}>
          <View style={{ gap: 12 }}>
            <T v="heading">What room is this?</T>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -20 }} contentContainerStyle={{ gap: 8, paddingHorizontal: 20 }}>{ROOM_TYPES.map((r) => <Chip key={r.id} label={r.name} on={r.id === room} onPress={() => setRoom(r.id)} />)}</ScrollView>
          </View>
          <View style={{ gap: 6 }}><T v="heading">What happens next</T><T soft>{config?.rebuild.available ? "We measure the room from your photo, find the furniture in it and rebuild it in 3D with the closest matches. Then you can walk in and change any piece." : "Rebuilding from a photo isn't switched on for this server yet, so you'll get a furnished room to adjust to yours."}</T></View>
          {ai && <Row style={{ justifyContent: "space-between" }}><View style={{ flex: 1 }}><T v="heading">Redesign the photo too?</T><T soft>AI redraws your picture in a new style.</T></View><Chip label={redo ? "Yes" : "No"} on={redo} onPress={() => setRedo(!redo)} /></Row>}
          {ai && redo && <View style={{ gap: 12 }}><T v="heading">Pick a style</T><StylePicker value={style} onPick={setStyle} /></View>}
          {ai && redo && <View style={{ gap: 12 }}><Row style={{ justifyContent: "space-between" }}><T v="heading">Anything specific?</T><T v="small" soft>Optional</T></Row><Wish value={wish} onChange={setWish} /></View>}
        </View>
      </View>
      {picker.sheet}
      <Sheet open={ask} onClose={() => setAsk(false)} title="Before your first photo">
        {config!.notices.map((n) => <T key={n}>{n}</T>)}
        <T soft>We remove location data, never use your photos for ads, and you can delete everything at any time.</T>
        <Button label="Agree and continue" onPress={() => { setAsk(false); void go(true); }} />
        <Button kind="text" label="How we handle photos" onPress={() => { setAsk(false); router.push("/privacy"); }} />
      </Sheet>
    </Page>
  );
}

