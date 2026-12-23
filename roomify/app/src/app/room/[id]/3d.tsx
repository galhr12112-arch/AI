import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { patchSpec, styleById, type RoomSpec } from "../../../../../shared/catalog";
import { api, errorText, media } from "../../../lib/api";
import { useProject } from "../../../lib/project";
import { useSession } from "../../../lib/session";
import { Loading, Notice, Page, useToast } from "../../../ui/kit";
import { Studio } from "../../../ui/Studio";

export default function Room3D() {
  const { id, version } = useLocalSearchParams<{ id: string; version?: string }>();
  const { project, error, load } = useProject(id), { config } = useSession(), toast = useToast();
  const [spec, setSpec] = useState<RoomSpec | null>(null), queue = useRef<Promise<unknown>>(Promise.resolve());
  // The size estimate arrives with the analysis, so follow the server until it is ready.
  useEffect(() => { if (project && (!spec || project.status === "preparing")) setSpec(project.scene); }, [project?.id, project?.status]);
  const photos = useMemo(() => !project ? [] : [
    { id: "original", label: "Original", image: media(project.image), depth: project.depth && media(project.depth) },
    ...project.versions.filter((v) => v.status === "done").map((v) => ({ id: v.id, label: styleById(v.style)!.name, image: media(v.image!), depth: v.depth && media(v.depth) })),
  ], [project]);
  if (!project || !spec || project.status === "preparing") return <Page back={`/room/${id}`} title="">{error ? <Notice tone="danger" text={error.text} action={error.missing ? "See your rooms" : "Try again"} onAction={() => (error.missing ? router.replace("/rooms") : void load())} /> : <Loading label="Measuring your room" />}</Page>;
  const change = (patch: Record<string, unknown>) => {
    setSpec((s) => patchSpec(s!, patch));
    // Saved in order, so quick taps can't overwrite each other.
    queue.current = queue.current.then(() => api(`/projects/${id}/scene`, { method: "PUT", json: { patch } })).catch((e) => toast(`Your change shows here but wasn't saved. ${errorText(e)}`));
  };
  return <Studio back={`/room/${id}`} spec={spec} onSpec={change} photos={photos} initialPhoto={version} depthOff={!config?.depth.available} />;
}
