import type { BrushKind, BrushTip } from "@/types";

/**
 * The Brush tool's brushes. The Brush Stroke panel lists "my brushes" (at first the three of
 * "brush.svg"); the Brush Library holds every built-in brush to add back or add more; + makes a
 * custom brush (a brush with its own tip, renamable). How each kind paints is lib/drawStroke.ts.
 * The list, likes, the chosen brush and tip are a per-person preference kept in the browser.
 */
export type BrushDef = { id: string; name: string; kind: BrushKind; tip?: BrushTip; custom?: boolean };

export const BRUSH_LIBRARY: BrushDef[] = [
  { id: "scribble", name: "Scribble Brush", kind: "scribble" },
  { id: "watercolour", name: "Watercolour", kind: "watercolour" },
  { id: "blurry", name: "Blurry Brush", kind: "blurry" },
  { id: "ink", name: "Ink Pen", kind: "ink" },
  { id: "chalk", name: "Chalk", kind: "chalk" },
  { id: "marker", name: "Marker", kind: "marker" },
];

export const BRUSH_TIPS: { id: BrushTip; label: string }[] = [
  { id: "round", label: "Small round tip" },
  { id: "roundLarge", label: "Large round tip (twice the weight)" },
  { id: "flat", label: "Flat tip (calligraphic, held at 39°)" },
  { id: "tapered", label: "Tapered round tip (thin at both ends)" },
];

export type BrushPrefs = { list: BrushDef[]; liked: string[]; selected: string; tip: BrushTip };

export const defaultBrushPrefs = (): BrushPrefs => ({ list: BRUSH_LIBRARY.slice(0, 3), liked: [], selected: "scribble", tip: "round" });

const KEY = "cb-brushes-v1";
const KINDS = new Set(BRUSH_LIBRARY.map((item) => item.kind));
const TIPS = new Set(BRUSH_TIPS.map((item) => item.id));

export function loadBrushPrefs(): BrushPrefs {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return defaultBrushPrefs();
    const data = JSON.parse(raw) as Partial<BrushPrefs>;
    const list = (Array.isArray(data.list) ? data.list : []).filter((item): item is BrushDef => Boolean(item && typeof item.id === "string" && typeof item.name === "string" && KINDS.has(item.kind)));
    if (!list.length) return defaultBrushPrefs();
    return {
      list,
      liked: Array.isArray(data.liked) ? data.liked.filter((id) => typeof id === "string") : [],
      selected: list.some((item) => item.id === data.selected) ? (data.selected as string) : list[0].id,
      tip: data.tip && TIPS.has(data.tip) ? data.tip : "round",
    };
  } catch {
    return defaultBrushPrefs();
  }
}

export function saveBrushPrefs(prefs: BrushPrefs) {
  try { window.localStorage.setItem(KEY, JSON.stringify(prefs)); } catch { /* private window or storage blocked: the choice lasts this visit only */ }
}
