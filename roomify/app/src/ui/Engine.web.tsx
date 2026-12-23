import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef } from "react";
import { ENGINE_HTML } from "../generated/engine";
import { makeHandle, type EngineHandle, type EngineProps } from "./engineTypes";

/** On the web the 3D engine runs in a sandboxed frame. */
export const Engine = forwardRef<EngineHandle, EngineProps>(function Engine({ style, onEvent, label, hidden }, ref) {
  const frame = useRef<HTMLIFrameElement>(null), cb = useRef(onEvent);
  cb.current = onEvent;
  const h = useMemo(() => makeHandle((m) => frame.current?.contentWindow?.postMessage(m, "*")), []);
  useImperativeHandle(ref, () => h.handle, [h]);
  useEffect(() => {
    const on = (e: MessageEvent) => { if (e.source !== frame.current?.contentWindow || !e.data?.roomify) return; h.receive(e.data); cb.current?.(e.data); };
    addEventListener("message", on);
    return () => { removeEventListener("message", on); h.reset(); };
  }, [h]);
  return <iframe ref={frame} title={label} srcDoc={ENGINE_HTML} sandbox="allow-scripts" aria-hidden={hidden} tabIndex={hidden ? -1 : 0} style={{ border: 0, display: "block", width: "100%", height: "100%", ...(hidden ? { position: "absolute", width: 2, height: 2, opacity: 0, pointerEvents: "none" } : {}), ...(style as object) }} />;
});
