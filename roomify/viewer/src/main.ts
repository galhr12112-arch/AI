import type { RoomSpec } from "../../shared/catalog";
import { renderShareImage, renderShareVideo, videoSupport, type ShareInput } from "./share";
import { Viewer } from "./viewer";

// One page, two hosts: an iframe on the web, a WebView on iOS and Android.
type Rn = { postMessage(s: string): void };
const rn = (window as unknown as { ReactNativeWebView?: Rn }).ReactNativeWebView;
const send = (m: Record<string, unknown>) => (rn ? rn.postMessage(JSON.stringify(m)) : parent.postMessage({ roomify: true, ...m }, "*"));

const canvas = document.getElementById("c") as HTMLCanvasElement;
let viewer: Viewer | null = null;
const v = () => (viewer ??= new Viewer(canvas, send, { still: !!(window as unknown as { __still?: boolean }).__still }));

type Msg =
  | { type: "room"; spec: RoomSpec & { plain?: boolean }; keep?: boolean }
  | { type: "photo"; color: string; depth: string }
  | { type: "mode"; mode: "orbit" | "walk" }
  | { type: "auto"; on: boolean }
  | { type: "background"; color: string }
  | { type: "capture"; id: string; w: number; h: number }
  | { type: "shareImage"; id: string; input: ShareInput }
  | { type: "shareVideo"; id: string; input: ShareInput };

export async function handle(m: Msg) {
  try {
    switch (m.type) {
      case "room": return v().setRoom(m.spec, m.keep);
      case "photo": return await v().setPhoto(m.color, m.depth);
      case "mode": return v().setMode(m.mode);
      case "auto": return v().setAuto(m.on);
      case "background": return v().setBackground(m.color);
      case "capture": return send({ type: "result", id: m.id, data: v().capture(m.w, m.h) });
      case "shareImage": return send({ type: "result", id: m.id, data: await renderShareImage(m.input) });
      case "shareVideo": return send({ type: "result", id: m.id, data: await renderShareVideo(m.input, (p) => send({ type: "progress", id: m.id, p })) });
    }
  } catch (e) {
    const message = m.type === "photo" ? "We couldn't load this photo in 3D. Check your connection and try again." : m.type.startsWith("share") ? "We couldn't create that export. Try again, or choose an image instead." : "This device couldn't start the 3D view.";
    send({ type: "error", id: "id" in m ? m.id : undefined, message, detail: String(e) });
  }
}

(window as unknown as Record<string, unknown>).roomify = { handle, viewer: v };
const receive = (e: Event) => {
  const d = (e as MessageEvent).data;
  if (!rn && e instanceof MessageEvent && e.source !== parent) return;
  const m = typeof d === "string" ? (() => { try { return JSON.parse(d); } catch { return null; } })() : d;
  if (m && !m.roomify && typeof m.type === "string") void handle(m);
};
addEventListener("message", receive);
document.addEventListener("message", receive); // Android WebView
send({ type: "ready", video: videoSupport() });
