import { Redirect, router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { ScrollView, View } from "react-native";
import { api, media, type ProjectCard } from "../lib/api";
import { useSession } from "../lib/session";
import { C, R } from "../lib/theme";
import { Compare } from "../ui/Compare";
import { Button, Pic, Row, T, TabPage, Tap, useWide } from "../ui/kit";
import { RENDERS } from "../ui/renders";
import { StylePicker } from "../ui/StylePicker";
import { usePhotoPicker } from "../ui/usePhotoPicker";

export default function Home() {
  const { onboarded, user } = useSession(), wide = useWide(), photo = usePhotoPicker();
  const [recent, setRecent] = useState<ProjectCard[]>([]);
  const id = user?.id;
  useFocusEffect(useCallback(() => { if (id) api<{ projects: ProjectCard[] }>("/projects").then((r) => setRecent(r.projects.slice(0, 8))).catch(() => {}); else setRecent([]); }, [id]));
  if (!onboarded) return <Redirect href="/welcome" />;
  return (
    <TabPage>
      <View style={{ flexDirection: wide ? "row" : "column", gap: wide ? 48 : 20, alignItems: wide ? "center" : "stretch" }}>
        <View style={{ flex: wide ? 1 : undefined, gap: 18 }}>
          <T v="hero" style={wide ? { fontSize: 68, lineHeight: 66, letterSpacing: -2.400 } : undefined}>Your dream room starts here</T>
          <T soft style={{ fontSize: 17, lineHeight: 25, maxWidth: 420 }}>Add a photo and step into your own room in 3D. Swap the furniture, try new walls, and save what you love.</T>
          {wide && <Button label="Add a photo of your room" icon="camera" onPress={photo.start} busy={photo.busy} style={{ alignSelf: "flex-start", paddingHorizontal: 28, minHeight: 60 }} />}
        </View>
        <View style={{ flex: wide ? 1 : undefined, borderRadius: R.lg, overflow: "hidden" }}>
          <Compare style={{ width: "100%", aspectRatio: wide ? 0.92 : 0.98 }} before={{ source: RENDERS.before, label: "a plain bedroom" }} after={{ source: RENDERS.after, label: "the same bedroom in Modern Luxury" }} tagTop={14} />
          {!wide && <View style={{ position: "absolute", left: 12, right: 12, bottom: 12 }}><Button kind="accent" label="Add a photo of your room" icon="camera" onPress={photo.start} busy={photo.busy} style={{ minHeight: 60 }} /></View>}
        </View>
      </View>
      {recent.length > 0 && (
        <View style={{ gap: 14 }}>
          <Row style={{ justifyContent: "space-between" }}><T v="heading">Your rooms</T><Tap accessibilityRole="link" onPress={() => router.replace("/rooms")} style={{ minHeight: 44, justifyContent: "center" }}><T v="small">See all</T></Tap></Row>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -20 }} contentContainerStyle={{ gap: 12, paddingHorizontal: 20 }}>
            {recent.map((p) => <Tap key={p.id} accessibilityLabel={`Open ${p.name}`} onPress={() => router.push(`/room/${p.id}`)} style={{ width: 210 }}><Pic uri={media(p.cover ?? p.latest ?? p.thumb)} label="" style={{ width: 210, height: 150, borderRadius: R.md, backgroundColor: C.wash }} /><T v="strong" numberOfLines={1} style={{ marginTop: 9 }}>{p.name}</T></Tap>)}
          </ScrollView>
        </View>
      )}
      <View style={{ gap: 14 }}>
        <View style={{ gap: 4 }}><T v="heading">Walk through a style</T><T soft>Furnished 3D rooms you can walk into and change. No photo needed.</T></View>
        <StylePicker grid={wide} onPick={(s) => router.push(`/showroom?style=${s}`)} />
      </View>
      {photo.sheet}
    </TabPage>
  );
}
