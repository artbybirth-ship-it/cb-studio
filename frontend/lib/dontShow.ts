/**
 * "Don't show again" for the dialogs a shortcut opens (user's Stroke sample, 6 Dec 2026). Ticked, the shortcut still does its
 * job (P still picks the Pen) but the dialog stays shut; picking it from its menu always opens it, with the box ticked, and
 * unticking it there brings the dialog back for the shortcut. Each dialog keeps its own choice in this browser.
 */
export type DontShowId =
  | "pen" | "brush" | "circle" | "rect" | "polygon" | "star" | "grid" | "stroke" | "library" | "pencil-options" | "eyedropper-options" | "text"
  | "find-replace" | "adjust" | "scale-rotate" | "reflect" | "transform";

const KEY = "cb.dontShowAgain.v1";
const listeners = new Set<() => void>();
let cache: Record<string, boolean> | null = null;

function read(): Record<string, boolean> {
  if (cache) return cache;
  try { cache = JSON.parse(window.localStorage.getItem(KEY) || "{}") || {}; } catch { cache = {}; }
  return cache!;
}

/** True when the user ticked "Don't show again" on this dialog. */
export function isDontShow(id: DontShowId): boolean {
  if (typeof window === "undefined") return false;
  return Boolean(read()[id]);
}

export function setDontShow(id: DontShowId, hidden: boolean) {
  const next = { ...read() };
  if (hidden) next[id] = true; else delete next[id];
  cache = next;
  try { window.localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* private mode: kept for this visit */ }
  listeners.forEach((listener) => listener());
}

export function subscribeDontShow(listener: () => void) {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => { if (event.key === KEY) { cache = null; listener(); } };
  window.addEventListener("storage", onStorage);
  return () => { listeners.delete(listener); window.removeEventListener("storage", onStorage); };
}
