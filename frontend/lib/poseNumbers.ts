import { useSyncExternalStore } from "react";

/**
 * The part picked in a pose open in place: what the Control bar (components/ControlBar) shows and sets. Kept outside the editor's own
 * state, so that dragging a part redraws only the bar.
 */
export type PoseNumbers = {
  /** The layer the part is on. */
  label: string;
  /** How many parts are picked (the numbers are for one part only). */
  count: number;
  locked: boolean;
  /** Where the transformation point stands, the size in % of the part's own, the rotation in degrees. */
  numbers: { x: number; y: number; w: number; h: number; rotation: number } | null;
  /** 0–1; null: it has none of its own (a drawn shape). */
  alpha: number | null;
};
export type PoseChange = Partial<{ x: number; y: number; w: number; h: number; rotation: number; alpha: number }>;

let shown: PoseNumbers | null = null;
let setter: ((change: PoseChange) => void) | null = null;
const listeners = new Set<() => void>();

export function showPoseNumbers(next: PoseNumbers | null) {
  shown = next;
  listeners.forEach((listener) => listener());
}
export function onPoseChange(set: ((change: PoseChange) => void) | null) { setter = set; }
export const changePosePart = (change: PoseChange) => setter?.(change);
export const usePoseNumbers = () => useSyncExternalStore((listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; }, () => shown, () => null);
