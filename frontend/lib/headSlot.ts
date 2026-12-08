import { useSyncExternalStore } from "react";

/**
 * The place at the right end of the timeline header where the canvas zoom bar sits. The scene's timeline and a pose's timeline
 * share the header, so whichever is showing holds the place; the editor draws the zoom bar into it (a portal).
 */
let slots: HTMLElement[] = [];
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((listener) => listener());

/** A ref for the element that holds the zoom bar: the latest one shown wins. */
export function holdHeadSlot(element: HTMLElement | null, previous: { current: HTMLElement | null }) {
  if (previous.current) slots = slots.filter((slot) => slot !== previous.current);
  previous.current = element;
  if (element) slots = [...slots, element];
  tell();
}

export function useHeadSlot(): HTMLElement | null {
  return useSyncExternalStore(
    (listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    () => slots[slots.length - 1] ?? null,
    () => null,
  );
}
