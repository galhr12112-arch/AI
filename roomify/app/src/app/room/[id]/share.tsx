import * as Clipboard from "expo-clipboard";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, View } from "react-native";
import { roomById, styleById } from "../../../../../shared/catalog";
import { api, errorText, media } from "../../../lib/api";
import { deliver } from "../../../lib/files";
import { useProject } from "../../../lib/project";
import { useSession } from "../../../lib/session";
import { C, R } from "../../../lib/theme";
import { Engine } from "../../../ui/Engine";
import type { EngineHandle, ShareInput } from "../../../ui/engineTypes";
import { Button, Chip, Loading, Notice, Page, Pic, T, useToast, useWide } from "../../../ui/kit";

const FORMATS: [ShareInput["format"], string][] = [["9:16", "TikTok and Reels"], ["4:5", "Instagram post"], ["2:3", "Pinterest"], ["1:1", "Square"]];
const LAYOUTS: [ShareInput["layout"], string][] = [["split", "Side by side"], ["stack", "Stacked"], ["after", "After only"]];

export default function Share() {
  const { id, version } = useLocalSearchParams<{ id: string; version?: string }>();
  const { project, setProject, error, load } = useProject(id), { user, config } = useSession(), toast = useToast(), wide = useWide(), engine = useRef<EngineHandle>(null);
  const [format, setFormat] = useState<ShareInput["format"]>("9:16"), [layout, setLayout] = useState<ShareInput["layout"]>("split");
  const [img, setImg] = useState<string | null>(null), [err, setErr] = useState<string | null>(null), [video, setVideo] = useState<string | null | undefined>(undefined), [prog, setProg] = useState<number | null>(null), [busy, setBusy] = useState<"image" | "link" | null>(null);
  const v = project?.versions.find((x) => x.id === version && x.status === "done") ?? project?.versions.filter((x) => x.status === "done").at(-1);
  const plan = config?.plans.find((p) => p.id === (user?.plan ?? "free"));
  const input: ShareInput | null = project && v ? { before: media(project.image), after: media(v.image!), format, layout, title: `${styleById(v.style)!.name} ${roomById(project.room)!.name.toLowerCase()}`, subtitle: layout === "after" ? "Redesigned from one photo" : "Same room, before and after", watermark: plan?.watermark ?? true } : null;
  const key = JSON.stringify(input);
  useEffect(() => {
    if (!input) return;
    let live = true;
    setErr(null); setImg(null);
    engine.current?.request({ type: "shareImage", input }).then((d) => live && setImg(d), (e) => live && setErr(errorText(e)));
    return () => { live = false; };
  }, [key]);
  if (project && !v) return <Page back={`/room/${id}`} title="Share"><Notice text="There's no finished version to share yet." action="Back to the room" onAction={() => router.replace(`/room/${id}`)} /></Page>;

  const file = `roomify-${v?.style ?? "room"}-${format.replace(":", "x")}`;
  const give = async (data: string) => { const r = await deliver(data, file); if (r === "saved") toast("Saved to your downloads"); };
  const image = async () => { if (!img) return; setBusy("image"); try { await give(img); } catch (e) { toast(errorText(e)); } setBusy(null); };
  const film = async () => { setProg(0); try { await give(await engine.current!.request({ type: "shareVideo", input: input! }, setProg)); } catch (e) { toast(errorText(e)); } setProg(null); };
  const link = async (on: boolean) => {
    setBusy("link");
    try {
      const { share } = await api<{ share: string | null }>(`/versions/${v!.id}/share`, { method: "PUT", json: { on } });
      setProject((p) => (p ? { ...p, versions: p.versions.map((x) => (x.id === v!.id ? { ...x, share } : x)) } : p));
      if (share) { await Clipboard.setStringAsync(media(share)); toast("Link copied. Anyone with it can see this before and after."); } else toast("Link switched off");
    } catch (e) { toast(errorText(e)); }
    setBusy(null);
  };
  const [a, b] = format.split(":").map(Number) as [number, number];
  return (
    <View style={{ flex: 1 }}>
    {/* Outside the scrolling page: browsers pause frames that scroll out of view, which would stall a recording. */}
    <Engine ref={engine} hidden label="Export" onEvent={(e) => { if (e.type === "ready") setVideo(e.video ?? null); }} />
    <Page back={`/room/${id}`} title="Share" max={wide ? 940 : 560}>
      {!project ? error ? <Notice tone="danger" text={error.text} action="Try again" onAction={() => void load()} /> : <Loading label="Getting your design" /> : (
        <View style={{ flexDirection: wide ? "row" : "column", gap: wide ? 48 : 22, alignItems: wide ? "flex-start" : "stretch" }}>
          <View style={{ flex: wide ? 1 : undefined, alignItems: "center" }}>
            <View style={{ height: wide ? 600 : 400, maxWidth: "100%", aspectRatio: a / b, borderRadius: R.lg, overflow: "hidden", backgroundColor: C.wash, alignItems: "center", justifyContent: "center" }}>
              {img ? <Pic uri={img} label={`Preview of your ${format} image`} style={{ width: "100%", height: "100%" }} /> : err ? <View style={{ padding: 16 }}><T v="small" color={C.danger} center>{err}</T></View> : <ActivityIndicator color={C.ink} />}
            </View>
          </View>
          <View style={{ flex: wide ? 1 : undefined, gap: 22 }}>
            <View style={{ gap: 10 }}><T v="heading">Made for</T><View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>{FORMATS.map(([f, n]) => <Chip key={f} label={n} on={f === format} onPress={() => setFormat(f)} />)}</View></View>
            <View style={{ gap: 10 }}><T v="heading">Layout</T><View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>{LAYOUTS.map(([l, n]) => <Chip key={l} label={n} on={l === layout} onPress={() => setLayout(l)} />)}</View></View>
            <View style={{ gap: 10 }}>
              <Button label="Share image" icon="share" disabled={!img || prog !== null} busy={busy === "image"} onPress={() => void image()} />
              {video !== null && <Button kind="accent" icon="video" label={prog !== null ? `Making your video, ${Math.round(prog * 100)}%` : "Make a reveal video"} disabled={!img || prog !== null} onPress={() => void film()} />}
              {video !== null && <T v="small" soft>{`Eight seconds, vertical, ready for sound. ${video?.includes("webm") ? "This browser saves WebM, which TikTok accepts and Instagram may not." : ""}`.trim()}</T>}
              {video === null && <T v="small" soft>This device can't record video, but images work.</T>}
            </View>
            <View style={{ gap: 10 }}><T v="heading">Interactive link</T><T soft>Friends can drag the slider themselves. It shows your original photo too.</T><Button kind="quiet" icon="link" label={v!.share ? "Copy link" : "Create link"} busy={busy === "link"} onPress={() => void link(true)} />{v!.share && <Button kind="text" label="Switch link off" onPress={() => void link(false)} />}</View>
          </View>
        </View>
      )}
    </Page>
    </View>
  );
}
