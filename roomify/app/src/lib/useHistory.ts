import { useRef, useState } from "react";
import type { RoomDesign } from "../../../shared/design";

/** Where you stand in the room is not a change to the room. */
export const plain = (d: RoomDesign) => JSON.stringify({ ...d, view: undefined });
export const same = (a: RoomDesign, b: RoomDesign) => a === b || plain(a) === plain(b);

/** Every step of a design session. Quick repeats of the same change (same key) count as one step. */
export function useHistory(first: RoomDesign) {
  const [, draw] = useState(0), h = useRef({ list: [first], at: 0, key: "", t: 0 }).current;
  const now = () => h.list[h.at]!;
  const step = (n: number) => { h.key = ""; h.at = Math.max(0, Math.min(h.list.length - 1, h.at + n)); draw((x) => x + 1); };
  return {
    now: now(), read: now, undo: () => step(-1), redo: () => step(1), canUndo: h.at > 0, canRedo: h.at < h.list.length - 1,
    commit(next: RoomDesign, key = "") {
      if (same(next, now())) return;
      const t = Date.now(), merge = !!key && key === h.key && t - h.t < 900 && h.at === h.list.length - 1 && h.at > 0;
      h.list = [...h.list.slice(0, merge ? h.at : h.at + 1), next].slice(-250); h.at = h.list.length - 1; h.key = key; h.t = t; draw((x) => x + 1);
    },
  };
}
