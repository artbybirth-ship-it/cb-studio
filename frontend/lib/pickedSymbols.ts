import { useSyncExternalStore } from "react";

/**
 * The symbols of the parts picked in the open pose: the Library (⌘L) ticks them and scrolls to them. Kept outside the editor's own state,
 * so that picking a part does not send the whole library again.
 */
const NONE: readonly string[] = [];
/** What is picked is drawn on the stage and is no symbol: nothing in the Library is it. */
export const PLAIN_DRAWING: readonly string[] = [];
let picked: readonly string[] = NONE;
const listeners = new Set<() => void>();

export function showPickedSymbols(items: readonly string[]) {
  picked = items.length || items === PLAIN_DRAWING ? items : NONE;
  listeners.forEach((listener) => listener());
}
export const usePickedSymbols = () => useSyncExternalStore((listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; }, () => picked, () => NONE);
