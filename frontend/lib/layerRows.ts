import type { CharacterKeyframe, EditorObject } from "@/types";
// The timeline's frame grid: the project's frame rate.
import { sceneFps as GRID_FPS } from "./frameRate";

/**
 * Timeline layers that hold several objects (Merge Layers, Animate style). Objects keep their own
 * entries in the scene (exports and both backends read them as before); a shared `layer` tag puts
 * them on one timeline row. An object without a tag is a layer of its own, keyed by its id.
 */
export const layerKeyOf = (object: EditorObject) => object.layer || object.id;

/**
 * Is a layer drawn at this time? The same frames the timeline shows as its span: from its start
 * frame up to the frame before start + length (the next frame is a blank frame, as in Animate).
 * public/render-harness.html repeats this rule for export.
 */
export function inLayerSpan(object: EditorObject, seconds: number): boolean {
  const start = Math.max(0, Number(object.startTime || 0));
  const frame = Math.floor(seconds * GRID_FPS + 1e-4);
  const startFrame = Math.round(start * GRID_FPS);
  if (frame < startFrame) return false;
  if (!object.actionDurationMs) return true;
  return frame < Math.max(startFrame + 1, Math.round((start + object.actionDurationMs / 1000) * GRID_FPS));
}

/** The objects on a layer, bottom to top (scene order). */
export const layerMembers = (objects: EditorObject[], key: string) => objects.filter((item) => layerKeyOf(item) === key);

/**
 * ⌘G groups on the timeline (like a symbol in Animate): a group's objects show as one row, keyed
 * "group:<id>", until the group is entered; then the timeline shows only the group's own layers.
 */
const GROUP_ROW = "group:";
export const isGroupRow = (key: string | null | undefined) => Boolean(key && key.startsWith(GROUP_ROW));
export const groupOfRow = (key: string) => key.slice(GROUP_ROW.length);
/** The timeline row an object is on: its group's row (unless that group is entered), else its layer. */
export const rowKeyOf = (object: EditorObject, enteredGroup?: string | null) =>
  (object.group && object.group !== enteredGroup ? `${GROUP_ROW}${object.group}` : layerKeyOf(object));
/** The objects on a row (a group row: every object of the group), bottom to top. */
export const rowMembersOf = (objects: EditorObject[], key: string) =>
  (isGroupRow(key) ? objects.filter((item) => item.group === groupOfRow(key)) : layerMembers(objects, key));

/**
 * Who may share a layer: anything except characters; a character's layer holds just that
 * character — except body-part layers (Distribute to Layers) of one character, which may share.
 */
/** Sound with anything else on one layer: an audio layer holds only sound (no drawing, object, character or body part). */
export function mixesSound(objects: EditorObject[]) {
  const things = objects.filter((item) => item.type !== "empty");
  return things.some((item) => item.type === "audio") && things.some((item) => item.type !== "audio");
}

export function canShareLayer(objects: EditorObject[]) {
  const things = objects.filter((item) => item.type !== "empty");
  if (mixesSound(things)) return false;
  const characters = things.filter((item) => item.type === "character");
  if (!characters.length) return true;
  return characters.length === things.length && characters.every((item) => item.onlyParts?.length && item.assetUrl === characters[0].assetUrl);
}

/**
 * One timeline row per layer, bottom to top like the scene (the timeline lists them top first). A
 * layer of one object is that object itself; a layer of several, or a ⌘G group, is a combined row:
 * one frame span over all of them, and their keyframes. Rows are ordered by each one's top object.
 * Inside an entered group only the group's own layers are listed.
 */
/** The shape tweens of a layer's objects: each drawing marked shapeTween whose span runs into another drawing's keyframe. */
export function shapeTweenSpans(members: EditorObject[]): Array<{ from: number; to: number; id: string; ease: number }> {
  const frameOf = (item: EditorObject) => Math.round(Math.max(0, Number(item.startTime || 0)) * GRID_FPS);
  const out: Array<{ from: number; to: number; id: string; ease: number }> = [];
  for (const item of members) {
    if (!item.shapeTween || item.type !== "drawing" || !item.actionDurationMs) continue;
    const from = frameOf(item), end = Math.round((Math.max(0, Number(item.startTime || 0)) + Number(item.actionDurationMs) / 1000) * GRID_FPS);
    if (members.some((other) => other !== item && other.type === "drawing" && frameOf(other) === end) && end > from) out.push({ from, to: end - 1, id: item.id, ease: (item.shapeEase?.easeOut ?? 0) - (item.shapeEase?.easeIn ?? 0) });
  }
  return out;
}

export function timelineRows(allObjects: EditorObject[], enteredGroup?: string | null): EditorObject[] {
  const objects = enteredGroup ? allObjects.filter((item) => item.group === enteredGroup) : allObjects;
  const keyOf = (item: EditorObject) => rowKeyOf(item, enteredGroup);
  const topIndex = new Map<string, number>();
  objects.forEach((item, index) => topIndex.set(keyOf(item), index));
  const keys = Array.from(topIndex.keys()).sort((a, b) => topIndex.get(a)! - topIndex.get(b)!);
  return keys.map((key) => {
    const members = objects.filter((item) => keyOf(item) === key);
    if (members.length === 1 && members[0].id === key) return members[0];
    const top = members[members.length - 1];
    // What the row is named and drawn as: its content, not its blank keyframes (they hold nothing).
    const filled = members.filter((item) => item.type !== "empty");
    const lead = filled[filled.length - 1] ?? top;
    const groupName = isGroupRow(key) ? top.groupName || "Group" : null;
    const starts = members.map((item) => Math.max(0, Number(item.startTime || 0)));
    const start = Math.min(...starts);
    const openEnded = members.some((item) => !item.actionDurationMs);
    const end = Math.max(...members.map((item, index) => starts[index] + Number(item.actionDurationMs || 0) / 1000));
    const characters = members.filter((item) => item.type === "character");
    // Keyframe marks of every object (their tween arrows are left out: they belong to one object each).
    // A group's row shows the group's own motion (keyframes and tweens).
    const keyframes: CharacterKeyframe[] = isGroupRow(key)
      ? (top.groupMotion?.keyframes || []).map((frame) => ({ id: frame.id, time: frame.time, x: frame.x, y: frame.y, rotation: frame.rotation, scale: frame.scale, tween: frame.tween }))
      : members.filter((item) => item.type === "character" || (item.keyframes || []).length).flatMap((item) => (item.keyframes || []).map((frame) => ({ ...frame, tween: members.length > 1 ? false as const : frame.tween })));
    const sameType = (filled.length ? filled : members).every((item) => item.type === lead.type);
    // Each object starts a keyframe of the layer (Animate: content keyframes ◆, blank keyframes ◇).
    const rowKeys = isGroupRow(key) ? undefined : Array.from(members.reduce((map, item) => {
      const frame = Math.round(Math.max(0, Number(item.startTime || 0)) * GRID_FPS);
      map.set(frame, (map.get(frame) ?? true) && item.type === "empty");
      return map;
    }, new Map<number, boolean>())).map(([frame, blank]) => ({ frame, blank }));
    return {
      ...lead,
      id: key,
      type: sameType ? lead.type : characters.length ? "character" : "prop",
      rowKeys,
      rowShapeTweens: isGroupRow(key) ? undefined : shapeTweenSpans(members),
      // The row shows the group's name, the layer's own name (layerName, kept on every object), else its objects' names, top first.
      name: groupName || top.layerName || [...(filled.length ? filled : members)].reverse().map((item) => item.name).filter((name, index, all) => all.indexOf(name) === index).join(", "),
      layerName: groupName || top.layerName,
      startTime: start,
      actionDurationMs: openEnded ? undefined : (end - start) * 1000,
      keyframes,
      partKeyframes: {},
      animationClips: [],
      manualMotionRange: null,
      sourceAnimationClips: [],
      hidden: members.every((item) => item.hidden),
      locked: members.every((item) => item.locked),
      loopMode: characters.some((item) => item.loopMode === "loop") ? "loop" : top.loopMode,
      assetKind: characters.length && characters.every((item) => item.assetKind === "animate-createjs") ? "animate-createjs" : top.assetKind,
    };
  });
}

/**
 * Copies (paste, ⌥-drag) get layers and ⌘G groups (timeline groups and groups inside a layer) of their own: copies that shared a merged layer
 * or a group share a new one, never the originals'; a lone copy is a plain object again.
 */
export function retagCopies(copies: EditorObject[], stamp: number) {
  for (const field of ["layer", "group", "shapeGroup"] as const) {
    const counts = new Map<string, number>();
    copies.forEach((copy) => { const tag = copy[field]; if (tag) counts.set(tag, (counts.get(tag) || 0) + 1); });
    const fresh = new Map<string, string>();
    for (const copy of copies) {
      const tag = copy[field];
      if (!tag) continue;
      if ((counts.get(tag) || 0) < 2) {
        delete copy[field];
        if (field === "layer") delete copy.layerName;
        continue;
      }
      if (!fresh.has(tag)) fresh.set(tag, `${field}-${stamp.toString(36)}-${fresh.size}`);
      copy[field] = fresh.get(tag);
    }
  }
  return copies;
}

/** Rebuilds the stacking order from row keys (bottom to top), each row's objects kept together. The
 *  rows' objects take the places they held among themselves (inside a group: only the group's). */
export function orderByLayers(objects: EditorObject[], keysBottomUp: string[]): EditorObject[] {
  const ordered = keysBottomUp.flatMap((key) => rowMembersOf(objects, key));
  const moving = new Set(ordered);
  if (moving.size !== ordered.length) return objects;
  let next = 0;
  return objects.map((item) => (moving.has(item) ? ordered[next++] : item));
}
