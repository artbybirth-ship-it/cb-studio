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
  /** The lines of the picked drawn shapes (Animate's stroke): weight (null when they differ), cap and corner (null when they differ); null: no lines picked. */
  stroke?: { w: number | null; caps: string | null; joints: string | null } | null;
};
/** A change to the lines of the picked drawn shapes: weight in pt, Animate's cap ("none" | "round" | "square") and joint ("miter" | "round" | "bevel"). */
/** `line`: dashes (dash null: a solid line again), width shape ("uniform": none) and arrowheads ("none"), as the Stroke panel sets them. */
export type PoseStrokeChange = Partial<{ w: number; caps: string; joints: string }> & {
  line?: { dash?: number | null; gap?: number; dash2?: number; gap2?: number; profile?: string; arrowStart?: string; arrowEnd?: string };
  /** The panel's whole setting now (weight, cap, corner, colour, extras): a filled outline picked with Direct Selection that has no line gets one like it. */
  base?: { w: number; caps: string; joints: string; colour: string; line: { dash?: number; gap?: number; dash2?: number; gap2?: number; profile?: string; arrowStart?: string; arrowEnd?: string } };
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
let stroker: ((change: PoseStrokeChange) => string | null) | null = null;
export function onPoseStroke(set: ((change: PoseStrokeChange) => string | null) | null) { stroker = set; }
/** Changes the lines of the shapes picked in the open pose (one undo step); answers why nothing changed, or null when it did. */
export const changePoseStroke = (change: PoseStrokeChange): string | null => (stroker ? stroker(change) : "Open a pose and pick a drawn shape first.");
export const usePoseNumbers = () => useSyncExternalStore((listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; }, () => shown, () => null);
