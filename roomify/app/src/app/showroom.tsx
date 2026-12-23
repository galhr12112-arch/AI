import { useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { defaultSpec, patchSpec, styleById, type RoomSpec, type StyleId } from "../../../shared/catalog";
import { Button } from "../ui/kit";
import { Studio } from "../ui/Studio";
import { usePhotoPicker } from "../ui/usePhotoPicker";

export default function Showroom() {
  const q = useLocalSearchParams<{ style?: string }>(), photo = usePhotoPicker();
  const [spec, setSpec] = useState<RoomSpec>(() => { const s = (styleById(q.style ?? "")?.id ?? "modern-luxury") as StyleId; return { ...defaultSpec(s === "gaming" ? "gaming" : s === "japanese" || s === "luxury-hotel" || s === "modern-luxury" ? "bedroom" : "living", s), time: s === "gaming" ? "evening" : "day" }; });
  return <><Studio pickRoom back="/" spec={spec} onSpec={(p) => setSpec((s) => patchSpec(s, p))} footer={<Button kind="accent" icon="camera" label="Try this on my room" onPress={photo.start} busy={photo.busy} />} />{photo.sheet}</>;
}
