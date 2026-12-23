import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError, errorText, type Project } from "./api";

/** Loads one room and keeps checking while something is being made. */
export function useProject(id: string) {
  const [project, setProject] = useState<Project | null>(null);
  const [error, setError] = useState<{ text: string; missing: boolean } | null>(null);
  const live = useRef(true);
  const load = useCallback(async () => {
    try { const r = await api<{ project: Project }>(`/projects/${id}`); if (live.current) { setProject(r.project); setError(null); } }
    catch (e) { if (live.current) setError({ text: errorText(e), missing: e instanceof ApiError && (e.status === 404 || e.status === 401) }); }
  }, [id]);
  useEffect(() => { live.current = true; void load(); return () => { live.current = false; }; }, [load]);
  const busy = !!project && (project.status === "preparing" || project.versions.some((v) => v.status === "queued" || v.status === "working"));
  useEffect(() => { if (!busy) return; const t = setInterval(() => void load(), 2500); return () => clearInterval(t); }, [busy, load]);
  return { project, setProject, error, load, busy };
}
export const requestId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
