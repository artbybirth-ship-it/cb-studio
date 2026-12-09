/**
 * A character's fixes (Auto rig "Move up"): a part taken out of the part that holds it and made a part of its own one level up — Sardar's
 * shirt, collar, tie and neck (one symbol) out of his torso, to stand beside it in the pose. Kept in a file next to the character's .fla
 * (FIXES_FILE), so every project, every pose and every export of the character has them (lib/native/loadDoc applies them on loading).
 *
 * The motion does not change: the part goes into a holder symbol with the timing of the symbol it was in (the same length, the part's
 * own layer with its keyframes and tweens), and the holder is placed on a new layer next to that symbol's layer, with the same keyframes,
 * tweens, eases and loop settings. So holder × part is drawn exactly where symbol × part was, at every frame.
 *
 * Nothing is taken away from the file's timelines: the part stays in its symbol, marked `movedUp` (not drawn or picked there), so what the
 * player calls the parts ("instance_9", which colour rules use) does not change; the new layers are marked `moved` and name nothing.
 * Applying a fix again changes nothing; a fix taken back (settleFixes) takes its layers and marks away again.
 */
import type { FlaElement, InstanceElement, Layer, Timeline } from "../fla/xfl";
import { insertLayer } from "./ops";
import { layerKey } from "./names";

export const FIXES_FILE = "cb-fixes.json";
export type PartFix = {
  id: string;
  kind: "moveUp";
  /** The symbol the part is in (the torso), the part's place there (lib/rig placeKey) and its library symbol. */
  symbol: string; place: string; item: string;
  /** The new part's layer name ("Neck"). */
  name: string;
  /** Its layer goes in front of (above) or behind (below) the layer of the symbol it came out of. */
  where: "above" | "below";
  /** The symbols that place `symbol` (looked at when the document is loaded). */
  parents: string[];
};
export type CharacterFixes = { version: 1; fixes: PartFix[] };

/** The holder symbol's library name. */
export const holderOf = (fix: PartFix) => `Moved up/${fix.item.split("/").pop()}`;

type Timelines = { get: (name: string) => Timeline | undefined; set: (name: string, timeline: Timeline) => void };

const placeOf = (layers: Layer[], li: number, e: number) => `${layerKey(layers, li).replace("\u0000", "|")}|${e}`;

/** Where the part is in its symbol: its layer and its place among the layer's elements. */
function partLayer(timeline: Timeline, fix: PartFix): { li: number; e: number } | null {
  for (let li = 0; li < timeline.layers.length; li += 1) {
    const layer = timeline.layers[li];
    for (const key of layer.frames) for (let e = 0; e < key.elements.length; e += 1) {
      const el = key.elements[e];
      if (el.k === "instance" && el.item === fix.item && placeOf(timeline.layers, li, e) === fix.place) return { li, e };
    }
  }
  return null;
}

/** Why the part cannot be moved up (null: it can). */
export function cannotMoveUp(timeline: Timeline | undefined, fix: Pick<PartFix, "place" | "item"> & Partial<PartFix>): string | null {
  if (!timeline) return "The part is not there any more";
  const at = partLayer(timeline, fix as PartFix);
  if (!at) return "The part is not there any more";
  const layer = timeline.layers[at.li], parent = layer.parent != null ? timeline.layers[layer.parent] : undefined;
  if (parent && parent.type === "mask") return "It is under a mask in its symbol: moving it up would show what the mask hides";
  if (layer.type === "mask" || layer.type === "guide") return "It is a mask or guide layer";
  return null;
}

/** The holder: the symbol's length, the part's layer with only the part on it. */
function holderTimeline(timeline: Timeline, fix: PartFix, li: number, e: number): Timeline {
  const layer = timeline.layers[li];
  const frames = layer.frames.map((key) => {
    const el = key.elements[e];
    const keep = el && el.k === "instance" && el.item === fix.item ? [{ ...el, movedUp: undefined } as FlaElement] : [];
    const { morph: _morph, ...rest } = key;
    void _morph;
    return { ...rest, ...(key.tween === "shape" ? { tween: undefined } : {}), elements: keep };
  });
  return { name: holderOf(fix), layers: [{ ...layer, name: fix.name, parent: null, type: "normal", fileName: "", frames, moved: fix.id }], length: timeline.length };
}

/**
 * Applies `fix` to the timelines `names` (and the part's symbol): the part marked in its symbol, the holder made, a layer for it beside
 * every layer that places the symbol. Returns the names changed (the holder's among them); [] when it was done already or cannot be.
 */
export function applyFix(timelines: Timelines, fix: PartFix, names: Iterable<string>): string[] {
  const changed: string[] = [];
  const source = timelines.get(fix.symbol);
  if (!source || cannotMoveUp(source, fix)) return changed;
  const { li, e } = partLayer(source, fix)!;
  // The part in its symbol: marked.
  const layer = source.layers[li];
  if (layer.frames.some((key) => { const el = key.elements[e]; return el?.k === "instance" && el.item === fix.item && el.movedUp !== fix.id; })) {
    const marked: Layer = { ...layer, frames: layer.frames.map((key) => { const el = key.elements[e]; return el?.k === "instance" && el.item === fix.item && el.movedUp !== fix.id ? { ...key, elements: key.elements.map((x, i) => (i === e ? { ...(x as InstanceElement), movedUp: fix.id } : x)) } : key; }) };
    timelines.set(fix.symbol, { ...source, layers: source.layers.map((l, i) => (i === li ? marked : l)) });
    changed.push(fix.symbol);
  }
  // The holder (made from the file's part as it is now).
  const holder = holderOf(fix);
  if (!timelines.get(holder)) { timelines.set(holder, holderTimeline(timelines.get(fix.symbol)!, fix, li, e)); changed.push(holder); }
  // Beside every layer that places the symbol: the holder's layer.
  for (const name of new Set(names)) {
    if (name === holder) continue;
    let timeline = timelines.get(name);
    if (!timeline) continue;
    let touched = false;
    for (let i = 0; i < timeline.layers.length; i += 1) {
      const here = timeline.layers[i];
      if (here.moved || !here.frames.some((key) => key.elements.some((el) => el.k === "instance" && el.item === fix.symbol))) continue;
      const beside = fix.where === "above" ? timeline.layers[i - 1] : timeline.layers[i + 1];
      if (beside?.moved === fix.id) continue;
      const frames = here.frames.map((key) => ({ ...key, elements: key.elements.filter((el): el is InstanceElement => el.k === "instance" && el.item === fix.symbol).map((el) => ({ ...el, item: holder, name: undefined, movedUp: undefined })) }));
      const made: Layer = { ...here, name: fix.name, fileName: "", frames, moved: fix.id, locked: false };
      const at = fix.where === "above" ? i : i + 1;
      // Under the same mask or in the same folder as the symbol's layer.
      let layers = insertLayer(timeline.layers, at, made);
      const parent = here.parent == null ? null : here.parent >= at ? here.parent + 1 : here.parent;
      layers = layers.map((l, n) => (n === at ? { ...l, parent } : l));
      timeline = { ...timeline, layers };
      touched = true;
      if (fix.where === "below") i += 1; // past the new layer
      else i += 1;
    }
    if (touched) { timelines.set(name, timeline); changed.push(name); }
  }
  return changed;
}

/** Takes the layers and marks of fixes not in `keep` out of `timeline` (a fix taken back); the timeline itself when there are none. */
export function withoutFixes(timeline: Timeline, keep: Set<string>): Timeline {
  const stale = (id: string | undefined) => Boolean(id && !keep.has(id));
  const gone = timeline.layers.map((l, i) => (stale(l.moved) ? i : -1)).filter((i) => i >= 0);
  const marked = timeline.layers.some((l) => l.frames.some((k) => k.elements.some((el) => el.k === "instance" && stale(el.movedUp))));
  if (!gone.length && !marked) return timeline;
  let layers = timeline.layers;
  if (gone.length) {
    // Remove those layers; parents after them move up.
    const removed = new Set(gone);
    const shift = (p: number | null) => (p == null ? null : p - gone.filter((g) => g < p).length);
    layers = layers.filter((_, i) => !removed.has(i)).map((l) => ({ ...l, parent: shift(l.parent) }));
  }
  if (marked) layers = layers.map((l) => ({ ...l, frames: l.frames.map((k) => ({ ...k, elements: k.elements.map((el) => (el.k === "instance" && stale(el.movedUp) ? { ...el, movedUp: undefined } : el)) })) }));
  return { ...timeline, layers };
}

/**
 * Saved timelines (a scene's pose edits, made before a fix or after one was taken back) brought in line with the character's fixes now:
 * marks and layers of fixes taken back removed, the fixes applied (each needs the holder, which the document has).
 */
export function settleFixes(symbols: Map<string, Timeline>, fixes: PartFix[], base: (name: string) => Timeline | undefined): string[] {
  const keep = new Set(fixes.map((fix) => fix.id));
  const changed = new Set<string>();
  for (const [name, timeline] of symbols) { const next = withoutFixes(timeline, keep); if (next !== timeline) { symbols.set(name, next); changed.add(name); } }
  for (const fix of fixes) {
    const timelines: Timelines = { get: (name) => symbols.get(name) ?? base(name), set: (name, timeline) => { symbols.set(name, timeline); changed.add(name); } };
    // Only what the saved timelines have: the document already has the fix.
    const mine = [...symbols.keys()];
    if (!symbols.has(fix.symbol) && !mine.some((name) => symbols.get(name)!.layers.some((l) => l.frames.some((k) => k.elements.some((el) => el.k === "instance" && el.item === fix.symbol))))) continue;
    applyFix(timelines, fix, mine);
  }
  // The holder is the document's: not kept with saved edits.
  for (const fix of fixes) if (changed.has(holderOf(fix)) && base(holderOf(fix))) { symbols.delete(holderOf(fix)); changed.delete(holderOf(fix)); }
  return [...changed];
}

/** The fixes the document was loaded with (lib/native/loadDoc). */
export const fixesOf = (doc: object): PartFix[] => (doc as { cbFixes?: PartFix[] }).cbFixes || [];

/** Puts `fixes` into a loaded document (each once): the symbols they change and the holders they make. */
export function fixDocument(doc: { symbols: Map<string, { name: string; type: string; timeline: Timeline; warnings: string[] }> }, fixes: PartFix[]): string[] {
  const changed: string[] = [];
  const timelines: Timelines = {
    get: (name) => doc.symbols.get(name)?.timeline,
    set: (name, timeline) => { const was = doc.symbols.get(name); doc.symbols.set(name, { ...(was || { name, type: "graphic", warnings: [] }), name, timeline }); },
  };
  for (const fix of fixes) changed.push(...applyFix(timelines, fix, [fix.symbol, ...fix.parents]));
  (doc as { cbFixes?: PartFix[] }).cbFixes = fixes;
  return changed;
}

/** Takes fixes out of a loaded document again (those not in `keep`): their layers and marks, and their holders. */
export function unfixDocument(doc: { symbols: Map<string, { name: string; type: string; timeline: Timeline; warnings: string[] }> }, keep: PartFix[]): void {
  const ids = new Set(keep.map((fix) => fix.id));
  for (const fix of fixesOf(doc)) {
    if (ids.has(fix.id)) continue;
    for (const name of [fix.symbol, ...fix.parents]) { const was = doc.symbols.get(name); if (was) { const next = withoutFixes(was.timeline, ids); if (next !== was.timeline) doc.symbols.set(name, { ...was, timeline: next }); } }
    doc.symbols.delete(holderOf(fix));
  }
  (doc as { cbFixes?: PartFix[] }).cbFixes = keep;
}

export function parseFixes(text: string): PartFix[] {
  try {
    const data = JSON.parse(text) as Partial<CharacterFixes>;
    return Array.isArray(data.fixes) ? data.fixes.filter((fix): fix is PartFix => Boolean(fix && fix.kind === "moveUp" && fix.id && fix.symbol && fix.item && fix.place)) : [];
  } catch { return []; }
}
