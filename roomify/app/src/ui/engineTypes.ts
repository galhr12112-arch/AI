import type { ViewStyle } from "react-native";
import type { RoomDesign, View } from "../../../shared/design";
import { media } from "../lib/api";

export interface ShareInput { before: string; after: string; format: "9:16" | "4:5" | "2:3" | "1:1"; layout: "split" | "stack" | "after"; title: string; subtitle: string; watermark: boolean }
export type EngineOut =
  | { type: "design"; design: RoomDesign; base: string; home?: boolean } | { type: "photo"; color: string; depth: string }
  | { type: "mode"; mode: "inside" | "overview" } | { type: "auto"; on: boolean } | { type: "lock" | "pause"; on: boolean } | { type: "select"; item: string | null } | { type: "background"; color: string };
export type EngineIn = { type: string; id?: string | null; message?: string; data?: string; p?: number; x?: number; y?: number; z?: number; rot?: number; face?: string; missing?: number; video?: string | null };
/** Where the engine finds furniture and surfaces. */
export const assetBase = () => media("/3d");
export interface EngineHandle {
  send(m: EngineOut): void;
  /** Asks the engine for a finished file, returned as a data URL. */
  request(m: { type: "view" } | { type: "capture"; w: number; h: number; view?: View; rounds?: number; samples?: number } | { type: "shareImage" | "shareVideo"; input: ShareInput }, onProgress?: (p: number) => void): Promise<string>;
}
export interface EngineProps { style?: ViewStyle; onEvent?: (e: EngineIn) => void; label: string; hidden?: boolean }

/** Queues messages until the engine is up and matches replies to requests. Shared by the web and native hosts. */
export function makeHandle(post: (m: object) => void) {
  let ready = false, n = 0;
  const queue: object[] = [], open = new Map<string, { ok(v: string): void; no(e: Error): void; p?: (p: number) => void; timer: ReturnType<typeof setTimeout> }>();
  const send = (m: object) => (ready ? post(m) : void queue.push(m));
  const done = (id?: string | null) => { const r = id ? open.get(id) : undefined; if (r) { clearTimeout(r.timer); open.delete(id!); } return r; };
  return {
    handle: {
      send,
      request: (m, onProgress) => new Promise<string>((ok, no) => {
        const id = `r${++n}`;
        const timer = setTimeout(() => { open.delete(id); no(new Error("This took too long. Try again.")); }, 90_000);
        open.set(id, { ok, no, p: onProgress, timer });
        send({ ...m, id });
      }),
    } as EngineHandle,
    receive(e: EngineIn) {
      if (e.type === "ready") { ready = true; queue.splice(0).forEach(post); }
      if (e.type === "progress") open.get(e.id ?? "")?.p?.(e.p ?? 0);
      if (e.type === "result") done(e.id)?.ok(e.data ?? "");
      if (e.type === "error" && e.id) done(e.id)?.no(new Error(e.message));
    },
    reset() { ready = false; open.forEach((r) => { clearTimeout(r.timer); r.no(new Error("The 3D view was closed.")); }); open.clear(); },
  };
}
