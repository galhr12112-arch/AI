import { useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { ScrollView, View } from "react-native";
import { ROOM_TYPES, roomById, styleById, type RoomTypeId, type StyleId } from "../../../shared/catalog";
import { furnish } from "../../../shared/design";
import { Editor } from "../ui/Editor";
import { Button, Chip } from "../ui/kit";
import { usePhotoPicker } from "../ui/usePhotoPicker";

const HOME: Partial<Record<StyleId, RoomTypeId>> = { gaming: "gaming", japanese: "bedroom", "luxury-hotel": "bedroom", "modern-luxury": "bedroom" };
/** Furnished rooms to play with. Everything works except saving, which needs a room of your own. */
export default function Showroom() {
  const q = useLocalSearchParams<{ style?: string }>(), photo = usePhotoPicker(), [style] = useState((styleById(q.style ?? "")?.id ?? "modern-luxury") as StyleId), [room, setRoom] = useState<RoomTypeId>(HOME[style] ?? "living");
  const [design, setDesign] = useState(() => make(room, style));
  return <>
    <Editor key={room} back="/" initial={design} footer={<View style={{ gap: 12 }}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -14, flexGrow: 0 }} contentContainerStyle={{ gap: 8, paddingHorizontal: 14 }}>{ROOM_TYPES.map((r) => <Chip dark key={r.id} label={r.name} on={r.id === room} onPress={() => { setDesign(make(r.id, style)); setRoom(r.id); }} />)}</ScrollView>
      <Button kind="accent" icon="camera" label="Try this on my room" onPress={photo.start} busy={photo.busy} /></View>} />
    {photo.sheet}
  </>;
}
const make = (room: RoomTypeId, style: StyleId) => ({ ...furnish(room, style, roomById(room)!.size as [number, number, number]), time: style === "gaming" ? ("evening" as const) : ("day" as const) });
