import type { DrawAnchor } from "@/types";

/**
 * Pencil Tool Options (Illustrator's dialog, double-click the Pencil or N then Return). Fidelity is the Pencil Stroke
 * panel's Smooth Level (0 Accurate … 4 Smooth): the two are one setting. Distances are screen pixels.
 */
export type PencilPrefs = {
  /** Fidelity / Smooth Level, 0–4. */
  fidelity: number;
  /** New Pencil lines take the fill colour (Illustrator: off). */
  fill: boolean;
  /** The line just drawn stays selected (Illustrator: on). */
  keepSelected: boolean;
  /** Letting go this near where the line began closes it. */
  close: boolean;
  closeWithin: number;
  /** Drawing from or across the selected line edits it instead of starting a new one. */
  edit: boolean;
  editWithin: number;
};
export const PENCIL_DEFAULTS: PencilPrefs = { fidelity: 2, fill: false, keepSelected: true, close: true, closeWithin: 15, edit: true, editWithin: 12 };
/** What PenOverlay needs of them. */
export type PencilReach = Pick<PencilPrefs, "close" | "closeWithin" | "edit" | "editWithin">;

const KEY = "cb-pencil-options";
export const loadPencilPrefs = (): PencilPrefs => {
  try {
    const saved = JSON.parse(window.localStorage.getItem(KEY) || "null");
    if (!saved || typeof saved !== "object") return { ...PENCIL_DEFAULTS };
    const out = { ...PENCIL_DEFAULTS };
    for (const key of Object.keys(PENCIL_DEFAULTS) as (keyof PencilPrefs)[]) {
      if (typeof saved[key] === typeof PENCIL_DEFAULTS[key]) (out as Record<string, unknown>)[key] = saved[key];
    }
    out.fidelity = Math.max(0, Math.min(4, Math.round(out.fidelity)));
    return out;
  } catch {
    return { ...PENCIL_DEFAULTS };
  }
};
export const savePencilPrefs = (prefs: PencilPrefs) => {
  try { window.localStorage.setItem(KEY, JSON.stringify(prefs)); } catch { /* not remembered */ }
};
export const isDefaultPencil = (prefs: PencilPrefs) => (Object.keys(PENCIL_DEFAULTS) as (keyof PencilPrefs)[]).every((key) => prefs[key] === PENCIL_DEFAULTS[key]);

/**
 * Record strokes (the Pencil Stroke panel's ☰ menu, for tuning the Pencil against Illustrator): every Pencil or Brush
 * stroke while it is on keeps its raw pen samples (stage units, with their time) and the anchors CB made of it.
 * Save downloads them as cb-pencil-strokes.json and starts a fresh list.
 */
export type RecordedStroke = {
  tool: "pencil" | "brush";
  /** new: a new line; continue / reshape: drawn from or across the selected line. */
  origin: string;
  /** Stage zoom while drawing: one screen pixel is 1 / zoom stage units. */
  zoom: number;
  /** Smooth Level 0–4. */
  level: number;
  closed: boolean;
  /** [x, y, ms since the stroke began] */
  points: [number, number, number][];
  /** The new line CB made (stage units); empty when it edited a line. */
  anchors: DrawAnchor[];
  at: string;
};
let recording = false;
let strokes: RecordedStroke[] = [];
let version = 0;
const listeners = new Set<() => void>();
const changed = () => { version += 1; listeners.forEach((listener) => listener()); };
export const pencilRecorder = {
  subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
  /** Changes whenever recording turns on or off or a stroke is added (for useSyncExternalStore). */
  version: () => version,
  isOn: () => recording,
  count: () => strokes.length,
  setOn: (on: boolean) => { recording = on; changed(); },
  add: (stroke: RecordedStroke) => { if (!recording) return; strokes.push(stroke); changed(); },
  /** Downloads the strokes so far as one JSON file and clears the list. */
  save: () => {
    if (!strokes.length) return;
    const body = JSON.stringify({ app: "CB Studio", kind: "pencil-strokes", version: 1, savedAt: new Date().toISOString(), strokes }, null, 1);
    const url = URL.createObjectURL(new Blob([body], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "cb-pencil-strokes.json";
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    strokes = [];
    changed();
  },
};
