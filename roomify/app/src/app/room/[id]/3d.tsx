import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { View } from "react-native";
import { roomById } from "../../../../../shared/catalog";
import { applyScene, type RoomDesign } from "../../../../../shared/design";
import { api, media, type Project, type RoomOption } from "../../../lib/api";
import { useProject } from "../../../lib/project";
import { prefs } from "../../../lib/store";
import { C, R } from "../../../lib/theme";
import { Editor } from "../../../ui/Editor";
import { Button, Loading, Notice, Page, Pic, Sheet, T } from "../../../ui/kit";

interface Draft { at: string; design: RoomDesign; options: RoomOption[] }

export default function Room3D() {
  const { id, apply, fresh } = useLocalSearchParams<{ id: string; apply?: string; fresh?: string }>();
  const { project, setProject, error, load } = useProject(id), key = `draft.${id}`;
  // Unsaved work from a session that was cut short. Undefined until we have looked.
  const [draft, setDraft] = useState<Draft | null | undefined>(undefined), [use, setUse] = useState<Draft | "saved" | null>(null), [first] = useState(fresh);
  useEffect(() => { void prefs.get(key).then((s) => { try { const d = s ? (JSON.parse(s) as Draft) : null; setDraft(d?.design?.items ? d : null); } catch { setDraft(null); } }); }, [key]);
  const start = useMemo(() => {
    if (!project?.design || draft === undefined) return null;
    let patch: Record<string, unknown> | null = null; try { patch = apply ? JSON.parse(apply) : null; } catch { /* a broken link just opens the room */ }
    const from = use && use !== "saved" ? use.design : project.design;
    return { design: patch ? applyScene(from, patch) : from, options: use && use !== "saved" ? use.options : project.options, patched: !!patch };
  }, [project?.id, !!project?.design, draft, use]);

  if (!project || project.status === "preparing" || !start)
    return project?.status === "preparing" ? (
      <View style={{ flex: 1, backgroundColor: C.wash }}><Pic uri={media(project.image)} label="Your photo" style={{ width: "100%", height: "100%", opacity: 0.55 }} /><View style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, alignItems: "center", justifyContent: "center" }}><View style={{ backgroundColor: C.paper, borderRadius: R.lg, paddingHorizontal: 26, height: 200, justifyContent: "center" }}><Loading label="Measuring your room and finding the furniture" /></View></View></View>
    ) : <Page back={`/room/${id}`} title="">{error ? <Notice tone="danger" text={error.text} action={error.missing ? "See your rooms" : "Try again"} onAction={() => (error.missing ? router.replace("/rooms") : void load())} /> : <Loading label="Opening your room" />}</Page>;
  if (draft && !use && !apply) return (
    <Page back={`/room/${id}`} title={project.name}>
      <Pic uri={media(project.cover ?? project.image)} label="" style={{ width: "100%", aspectRatio: 1.33, borderRadius: R.lg }} />
      <T v="title">Pick up where you left off?</T><T soft>You made changes last time and didn't save them.</T>
      <Button label="Continue with my changes" onPress={() => setUse(draft)} />
      <Button kind="quiet" label={project.saved ? "Open the saved room" : "Start from my photo"} onPress={() => { void prefs.clear(key); setUse("saved"); }} />
    </Page>
  );
  const save = async (design: RoomDesign, options: RoomOption[], cover: string) => { const r = await api<{ project: Project }>(`/projects/${id}/design`, { method: "PUT", json: { design, options, cover }, timeout: 60_000 }); setProject(r.project); void prefs.clear(key); };
  const name = roomById(project.room)!.name.toLowerCase(), rebuilt = !!project.analysis?.rebuilt;
  const note = start.patched ? "Here's the suggestion. Nothing is saved until you press Save." : project.saved || use ? undefined
    : rebuilt ? "Built from your photo with the closest matches we have. What the photo doesn't show is our best guess, so change anything that's off."
    : `We couldn't measure this photo well enough to rebuild it, so here's a furnished ${name} to start from. Set the size and windows to match yours.`;
  return <Editor key={use ? "again" : "first"} back={`/room/${id}`} fresh={!!first} initial={start.design} saved={project.saved ? project.design : null} options={start.options} savedOptions={project.options} unsaved={start.patched || (!!use && use !== "saved")} built={project.built}
    photo={{ image: media(project.image), depth: project.depth && media(project.depth), width: project.width, height: project.height }} {...(note ? { note } : {})}
    onDraft={(d) => void (d ? prefs.set(key, JSON.stringify({ at: project.updatedAt, ...d })) : prefs.clear(key))} onSave={save} />;
}
