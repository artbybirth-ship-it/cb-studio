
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

