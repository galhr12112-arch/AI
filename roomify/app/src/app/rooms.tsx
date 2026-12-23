import { router, useFocusEffect } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, View } from "react-native";
import { api, errorText, media, type ProjectCard } from "../lib/api";
import { useSession } from "../lib/session";
import { C, R } from "../lib/theme";
import { Button, Loading, Notice, Pic, Row, T, TabPage, Tap, useWide } from "../ui/kit";
import { usePhotoPicker } from "../ui/usePhotoPicker";

export default function Rooms() {
  const { user } = useSession(), wide = useWide(), photo = usePhotoPicker();
  const [list, setList] = useState<ProjectCard[] | null>(null), [err, setErr] = useState<string | null>(null);
  const uid = user?.id;
  const load = useCallback(async () => { if (!uid) return setList([]); try { setList((await api<{ projects: ProjectCard[] }>("/projects")).projects); setErr(null); } catch (e) { setErr(errorText(e)); } }, [uid]);
  useFocusEffect(useCallback(() => { void load(); }, [load]));
  const busy = !!list?.some((p) => p.busy);
  useEffect(() => { if (!busy) return; const t = setInterval(() => void load(), 5000); return () => clearInterval(t); }, [busy, load]);
  return (
    <TabPage>
      <Row style={{ justifyContent: "space-between" }}><T v="title">Your rooms</T>{!!list?.length && <Button label="Add room" icon="plus" onPress={photo.start} busy={photo.busy} style={{ minHeight: 46, paddingVertical: 8 }} />}</Row>
      {err && <Notice tone="danger" text={err} action="Try again" onAction={() => void load()} />}
      {!list ? !err && <Loading label="Finding your rooms" /> : !list.length ? (
        <View style={{ alignItems: "center", gap: 16, paddingVertical: 60 }}><T v="heading" center>No rooms yet</T><T soft center style={{ maxWidth: 320 }}>Every photo you add is kept here with its 3D room.</T><Button label="Add a photo of your room" icon="camera" onPress={photo.start} busy={photo.busy} /></View>
      ) : (
        <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: wide ? "2.500%" : 0, rowGap: 26 } as never}>
          {list.map((p) => (
            <Tap key={p.id} accessibilityLabel={`Open ${p.name}`} onPress={() => router.push(`/room/${p.id}`)} style={{ width: wide ? "31.600%" : "100%" }}>
              <View style={{ borderRadius: R.lg, overflow: "hidden", backgroundColor: C.wash }}>
                <Pic uri={media(p.cover ?? p.latest ?? p.thumb)} label="" style={{ width: "100%", aspectRatio: 1.350 }} />
                {(p.cover || p.latest) && <Pic uri={media(p.thumb)} label="" style={{ position: "absolute", left: 12, bottom: 12, width: 72, height: 72, borderRadius: R.sm, borderWidth: 3, borderColor: C.paper }} />}
                {p.busy && <View style={{ position: "absolute", right: 12, top: 12, backgroundColor: C.ink, borderRadius: R.pill, paddingHorizontal: 14, height: 38, flexDirection: "row", alignItems: "center", gap: 8 }}><ActivityIndicator size="small" color={C.citron} /><T v="small" color={C.paper}>Designing</T></View>}
              </View>
              <Row style={{ justifyContent: "space-between", marginTop: 11 }}><T v="heading" numberOfLines={1} style={{ flex: 1 }}>{p.name}</T><T v="small" soft>{p.saved ? "3D room saved" : p.versionCount ? (p.versionCount === 1 ? "1 redesign" : `${p.versionCount} redesigns`) : ""}</T></Row>
            </Tap>
          ))}
        </View>
      )}
      {photo.sheet}
    </TabPage>
  );
}
