/**
 * Stage C1: the scene as an Animate-style main timeline (layers → frame spans → elements), converted from and back to the
 * scene's saved objects (EditorData).
 *
 * Nothing reads this yet: C2 draws from it, C3 edits it, C5 makes it what is saved. Until then the conversion has one hard rule:
 * fromScene(toScene(data)) gives back exactly `data` (tools/stage-c/c1_roundtrip.js checks every saved scene).
 *
 * How the scene maps:
 * - A timeline layer is the scene's layer (objects sharing `layer`, else one object), listed bottom to top like timelineRows.
 * - A frame span is a run of frames (Animate's keyframe + its held frames): objects of a layer that start and end together share
 *   one span. A span without an end (no actionDurationMs) runs to the end of the scene, as today.
 * - An element is one scene object: its kind, its transform as a matrix about its centre (the canvas's own composition:
 *   translate · rotate · skew · scale × stretch · flip), its opacity and its motion keys. `source` keeps the object exactly, for
 *   everything the timeline model does not hold yet (text style, drawing paths, character edits, groups, …).
 * - Characters are one kind: whether a character is drawn by the native engine or by its Animate player is decided when it is
 *   drawn (C2), not stored.
 *
 * Going back, an element whose matrix, span, opacity, keys, name or layer was changed writes those into its object; untouched
 * elements give back their object as it was.
 */
import type { CharacterKeyframe, EditorData, EditorObject, ProjectLibrary } from "@/types";
import { layerKeyOf } from "../layerRows";
// The timeline's frame grid: the project's frame rate (a live value, see lib/frameRate.ts).
import { sceneFps as SCENE_FPS } from "../frameRate";
export { SCENE_FPS };

export const SCENE_FORMAT = "cb-scene-timeline" as const;
export const SCENE_VERSION = 1;

/** [a, b, c, d, tx, ty]: x' = a·x + c·y + tx, y' = b·x + d·y + ty (canvas setTransform order, as lib/native). */
export type Matrix = [number, number, number, number, number, number];
export type SceneElementKind = "character" | "drawing" | "text" | "bitmap" | "prop" | "audio" | "empty";
/** A motion key (CharacterKeyframe) on the frame grid: `f` is its frame; `time` stays exact for the way back. */
export type SceneMotionKey = CharacterKeyframe & { f: number };
export type SceneElement = {
  id: string;
  k: SceneElementKind;
  name: string;
  /** The object's own units (its centre at 0, 0) to stage px. */
  m: Matrix;
  /** The registration point, 0..1 over the object's box (centre 0.5, 0.5). */
  pivot: [number, number];
  alpha: number;
  keys: SceneMotionKey[];
  /** Its place in the scene's stacking order (the old objects list); new elements have none and go on top of their layer. */
  z?: number;
  /** The scene object exactly as saved. */
  source: EditorObject;
};
/** A run of frames: [i, i + d) on the grid; `open`: no end of its own (runs to the end of the scene). */
export type SceneSpan = { i: number; d: number; open: boolean; elements: SceneElement[] };
export type SceneLayer = {
  /** The scene's layer key (lib/layerRows layerKeyOf). */
  key: string;
  name: string;
  /** Set only on a layer of several objects with its own name (layerName). */
  ownName?: boolean;
  hidden: boolean;
  locked: boolean;
  /** Bottom to top within the layer is the elements' order inside each span. */
  spans: SceneSpan[];
};
export type SceneDocument = {
  format: typeof SCENE_FORMAT;
  version: number;
  fps: number;
  /** Frames in the scene: its duration, or further when a span runs past it. */
  length: number;
  background: string;
  backgroundImage?: string | null;
  library?: ProjectLibrary;
  /** Any other field the saved scene has (kept as it is). */
  extra?: Record<string, unknown>;
  /** Bottom to top (the stacking order); the timeline lists them top first. */
  layers: SceneLayer[];
};

// ---------------------------------------------------------------- transforms

const rad = (deg: number) => (deg * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const MAX_SKEW = 80;
const mul = (p: Matrix, q: Matrix): Matrix => [
  p[0] * q[0] + p[2] * q[1], p[1] * q[0] + p[3] * q[1],
  p[0] * q[2] + p[2] * q[3], p[1] * q[2] + p[3] * q[3],
  p[0] * q[4] + p[2] * q[5] + p[4], p[1] * q[4] + p[3] * q[5] + p[5],
];

/** The values the canvas composes (StageCanvas stretchOf / skewOf clamp them the same way). */
export function transformOf(object: EditorObject) {
  return {
    x: Number(object.x || 0), y: Number(object.y || 0),
    scale: Number(object.scale ?? 1), rotation: Number(object.rotation || 0),
    stretchX: clamp(Number(object.stretchX ?? 1) || 1, 0.02, 50), stretchY: clamp(Number(object.stretchY ?? 1) || 1, 0.02, 50),
    skewX: clamp(Number(object.skewX || 0), -MAX_SKEW, MAX_SKEW), skewY: clamp(Number(object.skewY || 0), -MAX_SKEW, MAX_SKEW),
    flipX: Boolean(object.flipX),
  };
}
export type Transform = ReturnType<typeof transformOf>;

/** translate(x, y) · rotate · skew(skewX, skewY) · scale(scale × stretch) · flip — StageCanvas layerTransformCss about the centre. */
export function composeMatrix(t: Transform): Matrix {
  const c = Math.cos(rad(t.rotation)), s = Math.sin(rad(t.rotation));
  let m: Matrix = [c, s, -s, c, t.x, t.y];
  m = mul(m, [1, Math.tan(rad(t.skewY)), Math.tan(rad(t.skewX)), 1, 0, 0]);
  m = mul(m, [t.scale * t.stretchX, 0, 0, t.scale * t.stretchY, 0, 0]);
  if (t.flipX) m = mul(m, [-1, 0, 0, 1, 0, 0]);
  return m;
}
export const matrixOf = (object: EditorObject) => composeMatrix(transformOf(object));

/**
 * The scene's fields for a matrix (skewY is folded into rotation and skewX; `scale` keeps the object's own scale and the rest goes
 * to stretch, as the Transform panel shows them). compose(decompose(m)) = m.
 */
export function decomposeMatrix(m: Matrix, keepScale = 1): Transform {
  const flipX = m[0] * m[3] - m[1] * m[2] < 0;
  const a = flipX ? -m[0] : m[0], b = flipX ? -m[1] : m[1];
  const rotation = deg(Math.atan2(b, a));
  const sx = Math.hypot(a, b);
  const c = Math.cos(rad(rotation)), s = Math.sin(rad(rotation));
  // R⁻¹ · (second column): [c·m2 + s·m3, −s·m2 + c·m3] = [tan(skewX)·sy, sy]
  const k = c * m[2] + s * m[3], sy = -s * m[2] + c * m[3];
  const skewX = deg(Math.atan2(k, sy));
  const scale = keepScale || 1;
  return { x: m[4], y: m[5], scale, rotation, stretchX: sx / scale, stretchY: sy / scale, skewX, skewY: 0, flipX };
}
const sameMatrix = (p: Matrix, q: Matrix) => p.every((v, i) => Math.abs(v - q[i]) < 1e-9);

// ---------------------------------------------------------------- frames

/** The frames an object shows on (lib/layerRows inLayerSpan's rule). */
export function spanOf(object: EditorObject): { i: number; d: number; open: boolean } {
  const start = Math.max(0, Number(object.startTime || 0));
  const i = Math.round(start * SCENE_FPS);
  if (!object.actionDurationMs) return { i, d: 0, open: true };
  const end = Math.max(i + 1, Math.round((start + object.actionDurationMs / 1000) * SCENE_FPS));
  return { i, d: end - i, open: false };
}
const kindOf = (object: EditorObject): SceneElementKind => {
  switch (object.type) {
    case "character": return "character";
    case "drawing": return "drawing";
    case "text": return "text";
    case "background": return "bitmap";
    case "audio": return "audio";
    case "empty": return "empty";
    default: return object.assetKind === "image" ? "bitmap" : "prop";
  }
};
export const keysOf = (object: EditorObject): SceneMotionKey[] =>
  (object.keyframes || []).map((key) => ({ ...key, f: Math.round(Number(key.time || 0) * SCENE_FPS) }));

// ---------------------------------------------------------------- scene → timeline

export function toScene(data: EditorData, durationSeconds?: number): SceneDocument {
  const objects = data.objects || [];
  // Layers in stacking order: each by its top object (timelineRows), so a layer's row sits where its top object is.
  const top = new Map<string, number>();
  objects.forEach((object, index) => top.set(layerKeyOf(object), index));
  const keys = [...top.keys()].sort((a, b) => top.get(a)! - top.get(b)!);
  let length = Math.max(1, Math.round(Number(durationSeconds || 0) * SCENE_FPS));
  const layers: SceneLayer[] = keys.map((key) => {
    const members = objects.map((object, z) => ({ object, z })).filter(({ object }) => layerKeyOf(object) === key);
    const spans: SceneSpan[] = [];
    for (const { object, z } of members) {
      const span = spanOf(object);
      if (!span.open) length = Math.max(length, span.i + span.d);
      else length = Math.max(length, span.i + 1);
      const element: SceneElement = {
        id: object.id, k: kindOf(object), name: object.name, m: matrixOf(object),
        pivot: [Number(object.pivotX ?? 0.5), Number(object.pivotY ?? 0.5)], alpha: Number(object.opacity ?? 1),
        keys: keysOf(object), z, source: object,
      };
      const same = spans.find((s) => s.i === span.i && s.d === span.d && s.open === span.open);
      if (same) same.elements.push(element); else spans.push({ ...span, elements: [element] });
    }
    spans.sort((a, b) => a.i - b.i);
    const named = members.find(({ object }) => object.layerName)?.object.layerName;
    const only = members.length === 1 ? members[0].object : null;
    return {
      key,
      name: named || (only ? only.name : members[members.length - 1].object.name),
      ...(named ? { ownName: true } : {}),
      hidden: members.every(({ object }) => object.hidden),
      locked: members.every(({ object }) => object.locked),
      spans,
    };
  });
  const extra = Object.fromEntries(Object.entries(data).filter(([k]) => !["objects", "background", "backgroundImage", "library"].includes(k)));
  // Open spans run to the end of the scene.
  for (const layer of layers) for (const span of layer.spans) if (span.open) span.d = Math.max(1, length - span.i);
  return {
    format: SCENE_FORMAT, version: SCENE_VERSION, fps: SCENE_FPS, length,
    background: data.background,
    ...("backgroundImage" in data ? { backgroundImage: data.backgroundImage } : {}),
    ...(data.library ? { library: data.library } : {}),
    ...(Object.keys(extra).length ? { extra } : {}),
    layers,
  };
}

// ---------------------------------------------------------------- timeline → scene

function objectOf(element: SceneElement, span: SceneSpan, layer: SceneLayer): EditorObject {
  const src = element.source;
  let out: EditorObject = src;
  const edit = (patch: Partial<EditorObject>) => { if (out === src) out = { ...src }; Object.assign(out, patch); };
  if (element.name !== src.name) edit({ name: element.name });
  if (!sameMatrix(element.m, matrixOf(src))) {
    const t = decomposeMatrix(element.m, Number(src.scale ?? 1));
    edit({ x: t.x, y: t.y, scale: t.scale, rotation: t.rotation, stretchX: t.stretchX, stretchY: t.stretchY, skewX: t.skewX, skewY: t.skewY, flipX: t.flipX });
  }
  const [px, py] = element.pivot;
  if (px !== Number(src.pivotX ?? 0.5) || py !== Number(src.pivotY ?? 0.5)) edit({ pivotX: px, pivotY: py });
  if (element.alpha !== Number(src.opacity ?? 1)) edit({ opacity: element.alpha });
  const was = spanOf(src);
  const wasEnd = was.open ? null : was.i + was.d;
  const nowEnd = span.open ? null : span.i + span.d;
  if (span.i !== was.i || nowEnd !== wasEnd) {
    edit({ startTime: span.i / SCENE_FPS });
    if (span.open) { if (out === src) out = { ...src }; delete out.actionDurationMs; } else edit({ actionDurationMs: (span.d / SCENE_FPS) * 1000 });
  }
  const keysNow = JSON.stringify(element.keys.map(({ f, ...key }) => ({ ...key, time: Math.round(Number(key.time || 0) * SCENE_FPS) === f ? key.time : f / SCENE_FPS })));
  if (keysNow !== JSON.stringify(src.keyframes || [])) {
    const keyframes = JSON.parse(keysNow) as CharacterKeyframe[];
    if (keyframes.length || src.keyframes) edit({ keyframes });
  }
  if (layerKeyOf(src) !== layer.key) edit({ layer: layer.key });
  if (layer.ownName && src.layerName !== layer.name) edit({ layerName: layer.name });
  return out;
}

/** The scene's saved objects for a timeline: elements in their old stacking order, new ones on top of their layer. */
export function fromScene(doc: SceneDocument): EditorData {
  const placed: Array<{ object: EditorObject; z: number }> = [];
  let after = -1;
  for (const layer of doc.layers) {
    for (const span of layer.spans) for (const element of span.elements) {
      const z = element.z ?? after + 0.001;
      after = Math.max(after, z);
      placed.push({ object: objectOf(element, span, layer), z });
    }
  }
  placed.sort((a, b) => a.z - b.z);
  const data: EditorData = { ...(doc.extra || {}), background: doc.background, objects: placed.map(({ object }) => object) };
  if ("backgroundImage" in doc) data.backgroundImage = doc.backgroundImage;
  if (doc.library) data.library = doc.library;
  return data;
}

/** The elements shown at a frame, bottom to top (what C2 draws). */
export function elementsAt(doc: SceneDocument, frame: number): Array<{ layer: SceneLayer; element: SceneElement }> {
  const out: Array<{ layer: SceneLayer; element: SceneElement; z: number }> = [];
  for (const layer of doc.layers) for (const span of layer.spans) {
    if (frame < span.i || frame >= span.i + span.d) continue;
    for (const element of span.elements) out.push({ layer, element, z: element.z ?? Infinity });
  }
  return out.sort((a, b) => a.z - b.z).map(({ layer, element }) => ({ layer, element }));
}
