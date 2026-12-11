import type { CharacterKeyframe, EditorObject } from "@/types";

export type CharacterTransform = {
  x: number;
  y: number;
  scale: number;
  rotation: number;
  /** Non-uniform size; left out: the object's own. */
  stretchX?: number;
  stretchY?: number;
};

const EPSILON = 1 / 120;

/** Eased tween progress (Animate classic-tween style). easeIn/easeOut are 0..100 strengths:
 *  a cubic curve whose start/end handles flatten as the ease grows; 0/0 is linear. */
export const easeProgress = (t: number, easeIn = 0, easeOut = 0) => {
  const inStrength = Math.max(0, Math.min(1, easeIn / 100));
  const outStrength = Math.max(0, Math.min(1, easeOut / 100));
  const y1 = (1 - inStrength) / 3;
  const y2 = 1 - (1 - outStrength) / 3;
  const u = 1 - t;
  return 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t;
};

export const sortKeyframes = (frames: CharacterKeyframe[] = []) =>
  [...frames].sort((a, b) => a.time - b.time);

/** Size, turn and stretch: a keyframe's own (look) or else the object's. */
export type Look = { scale: number; rotation: number; stretchX: number; stretchY: number };
export const objectLook = (object: EditorObject): Look => ({
  scale: Number(object.scale || 1), rotation: Number(object.rotation || 0),
  stretchX: Math.max(0.02, Number(object.stretchX ?? 1) || 1), stretchY: Math.max(0.02, Number(object.stretchY ?? 1) || 1),
});
export const keyLook = (key: CharacterKeyframe, base: Look): Look => (key.look
  ? { scale: Number(key.scale ?? base.scale), rotation: Number(key.rotation ?? base.rotation), stretchX: Number(key.stretchX ?? base.stretchX), stretchY: Number(key.stretchY ?? base.stretchY) }
  : base);
/** Whether any keyframe has its own look (size / turn / stretch keyed). */
export const keysLook = (object: EditorObject) => (object.keyframes || []).some((key) => key.look);

/** Where a keyframed object is drawn at a time: position from its keyframes, and size, turn and stretch too where they have
 *  their own (look); a classic tween blends all of them with its ease (Animate). */
export const resolveCharacterTransformAtTime = (object: EditorObject, timeSeconds: number): CharacterTransform => {
  const base = objectLook(object);
  const at = (x: number, y: number, look: Look): CharacterTransform => ({ x, y, ...look });
  const frames = sortKeyframes(object.keyframes || []);
  if (frames.length === 0) return at(Number(object.x || 0), Number(object.y || 0), base);

  const time = Math.max(0, Number(timeSeconds || 0));
  if (time <= frames[0].time + EPSILON) return at(frames[0].x, frames[0].y, keyLook(frames[0], base));
  const last = frames[frames.length - 1];
  if (time >= last.time - EPSILON) return at(last.x, last.y, keyLook(last, base));

  for (let index = 0; index < frames.length - 1; index += 1) {
    const left = frames[index];
    const right = frames[index + 1];
    if (time < left.time - EPSILON || time > right.time + EPSILON) continue;
    const from = keyLook(left, base);
    // No tween: everything holds until the next keyframe (Animate).
    if (left.tween === false) return at(left.x, left.y, from);
    const span = Math.max(EPSILON, right.time - left.time);
    const linear = Math.max(0, Math.min(1, (time - left.time) / span));
    const t = left.tween ? easeProgress(linear, left.tween.easeIn, left.tween.easeOut) : linear;
    const to = keyLook(right, base);
    const mix = (a: number, b: number) => a + (b - a) * t;
    return at(mix(left.x, right.x), mix(left.y, right.y), { scale: mix(from.scale, to.scale), rotation: mix(from.rotation, to.rotation), stretchX: mix(from.stretchX, to.stretchX), stretchY: mix(from.stretchY, to.stretchY) });
  }
  return at(Number(object.x || 0), Number(object.y || 0), base);
};

/** Every keyframe of the object gets its own look (the one it shows now), so a size or turn set on one keyframe stays there. */
export const withKeyedLook = (object: EditorObject): CharacterKeyframe[] => {
  const base = objectLook(object);
  return sortKeyframes(object.keyframes || []).map((key) => (key.look ? key : { ...key, ...keyLook(key, base), look: true as const }));
};

export const findKeyframeNearTime = (frames: CharacterKeyframe[] = [], timeSeconds: number) =>
  frames.find((frame) => Math.abs(frame.time - timeSeconds) <= EPSILON) || null;

export const upsertCharacterKeyframe = (
  object: EditorObject,
  timeSeconds: number,
  transform: CharacterTransform,
  generatedBy: "ai" | "manual" = "manual",
  /** Tween setting for a newly created keyframe (existing keyframes keep theirs). */
  newTween?: CharacterKeyframe["tween"],
): CharacterKeyframe[] => {
  const time = Math.max(0, Number(timeSeconds || 0));
  const frames = sortKeyframes(object.keyframes || []);
  const existing = frames.find((frame) => Math.abs(frame.time - time) <= EPSILON);
  // Keys with their own look: a new or rewritten key takes the size, turn and stretch shown there too.
  const look = frames.some((frame) => frame.look)
    ? { look: true as const, ...(transform.stretchX != null ? { stretchX: transform.stretchX } : {}), ...(transform.stretchY != null ? { stretchY: transform.stretchY } : {}) }
    : {};
  if (existing) {
    return sortKeyframes(frames.map((frame) => frame.id === existing.id ? {
      ...frame,
      time,
      x: transform.x,
      y: transform.y,
      scale: transform.scale,
      rotation: transform.rotation,
      ...look,
      generatedBy: existing.generatedBy || generatedBy,
    } : frame));
  }
  return sortKeyframes([...frames, {
    id: `kf-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    time,
    x: transform.x,
    y: transform.y,
    scale: transform.scale,
    rotation: transform.rotation,
    ...look,
    generatedBy,
    ...(newTween !== undefined ? { tween: newTween } : {}),
  }]);
};
