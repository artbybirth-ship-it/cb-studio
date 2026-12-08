/**
 * The Scale (S, then Return), Rotate (R, then Return) and Reflect (O, then Return) dialogs: what they do to layers, without the editor.
 * Rotate's angle is clockwise on the screen; Reflect's axis is Illustrator's, anticlockwise (lib/reflect). A layer is scaled along its own axes when it is alone, along the stage's when several are selected.
 */
import type { DrawAnchor, EditorObject } from "@/types";
import { rectPaths, SHAPE_KEYS } from "@/lib/drawing";
import { reflectOrientation, reflectPoint } from "@/lib/reflect";
import { composeMatrix, decomposeMatrix, transformOf } from "@/lib/scene/document";

export type ScaleSpec = { kind: "scale"; fx: number; fy: number; corners: boolean; strokes: boolean };
export type RotateSpec = { kind: "rotate"; angle: number };
export type ReflectSpec = { kind: "reflect"; angle: number };
export type DialogSpec = ScaleSpec | RotateSpec | ReflectSpec;
export type Point = { x: number; y: number };

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
export const isNothing = (spec: DialogSpec) => (spec.kind === "reflect" ? false : spec.kind === "rotate" ? Math.abs(spec.angle % 360) < 1e-9 : Math.abs(spec.fx - 1) < 1e-9 && Math.abs(spec.fy - 1) < 1e-9);
export const wrapAngle = (value: number) => { const next = ((value % 360) + 360) % 360; return next > 180 ? next - 360 : next; };

/** Where a layer is drawn now (position, turn and size, group motion included) and the layer itself. */
export type LayerNow = { item: EditorObject; x: number; y: number; scale: number; rotation: number };
export type LayerPatch = { x: number; y: number; scale?: number; rotation?: number; skewX?: number; skewY?: number; stretchX?: number; stretchY?: number; flipX?: boolean };

/** The new place, size and turn of each layer, about `anchor` (a stage point). */
export function layerPatches(layers: LayerNow[], spec: DialogSpec, anchor: Point): Array<{ id: string; patch: LayerPatch }> {
  if (spec.kind === "reflect") {
    return layers.map(({ item, x, y, rotation }) => {
      const own = transformOf(item), next = reflectOrientation({ rotation, flipX: own.flipX, skewX: own.skewX, skewY: own.skewY }, spec.angle);
      return { id: item.id, patch: { ...reflectPoint(x, y, anchor.x, anchor.y, spec.angle), rotation: next.rotation, flipX: next.flipX,
        ...(own.skewX ? { skewX: next.skewX } : {}), ...(own.skewY ? { skewY: next.skewY } : {}) } };
    });
  }
  if (spec.kind === "rotate") {
    const turn = (spec.angle * Math.PI) / 180, c = Math.cos(turn), s = Math.sin(turn);
    return layers.map(({ item, x, y, rotation }) => {
      const dx = x - anchor.x, dy = y - anchor.y;
      return { id: item.id, patch: { x: anchor.x + c * dx - s * dy, y: anchor.y + s * dx + c * dy, rotation: wrapAngle(rotation + spec.angle) } };
    });
  }
  if (spec.fx === spec.fy) {
    // One factor for all of them, so layers scaled together stay together at the size limits.
    const f = clamp(spec.fx, Math.max(...layers.map((l) => 0.02 / l.scale)), Math.min(...layers.map((l) => 20 / l.scale)));
    return layers.map(({ item, x, y, scale }) => ({ id: item.id, patch: { x: anchor.x + (x - anchor.x) * f, y: anchor.y + (y - anchor.y) * f, scale: scale * f } }));
  }
  if (layers.length === 1) {
    const { item, x, y, rotation, scale } = layers[0];
    const t = { ...transformOf(item), x, y, rotation, scale };
    const stretchX = clamp(t.stretchX * spec.fx, 0.02, 50), stretchY = clamp(t.stretchY * spec.fy, 0.02, 50);
    const m = composeMatrix(t), n = composeMatrix({ ...t, stretchX, stretchY });
    // The anchor as a point of the layer, and where that point would be drawn: the layer moves so that it stays.
    const det = m[0] * m[3] - m[1] * m[2] || 1e-9, dx = anchor.x - m[4], dy = anchor.y - m[5];
    const lx = (m[3] * dx - m[2] * dy) / det, ly = (-m[1] * dx + m[0] * dy) / det;
    return [{ id: item.id, patch: { x: anchor.x - (n[0] * lx + n[2] * ly), y: anchor.y - (n[1] * lx + n[3] * ly), stretchX, stretchY } }];
  }
  return layers.map(({ item, x, y, rotation, scale }) => {
    const own = { ...transformOf(item), x, y, rotation, scale };
    const m = composeMatrix(own);
    const place = { x: anchor.x + (x - anchor.x) * spec.fx, y: anchor.y + (y - anchor.y) * spec.fy };
    const d = decomposeMatrix([m[0] * spec.fx, m[1] * spec.fy, m[2] * spec.fx, m[3] * spec.fy, place.x, place.y], scale);
    const sizes = { stretchX: clamp(d.stretchX, 0.02, 50), stretchY: clamp(d.stretchY, 0.02, 50) };
    // A layer that stands straight only changes size; a turned one leans as well.
    if (Math.abs(Math.sin((2 * rotation * Math.PI) / 180)) < 1e-6 && !own.skewX && !own.skewY) return { id: item.id, patch: { ...place, ...sizes } };
    return { id: item.id, patch: { ...place, ...sizes, rotation: wrapAngle(d.rotation), skewX: clamp(d.skewX, -80, 80), skewY: 0 } };
  });
}

const hasEffect = (item: EditorObject) => Boolean(item.textStrokeColor || item.textShadowColor || item.textShadow !== false);
/** Can Scale Corners / Scale Strokes & Effects change anything on this layer? (An instance of a Library symbol always scales whole.) */
export const cornersApply = (item: EditorObject) => item.type === "drawing" && !item.symbolId && Boolean(item.rect?.radii.some((r) => Math.abs(r) > 1e-6));
export const strokesApply = (item: EditorObject) => item.type === "character" || (item.type === "drawing" && !item.symbolId && Boolean(item.strokeColor && item.strokeColor !== "none"))
  || (item.type === "text" && hasEffect(item));

const times = (item: EditorObject, f: number) => {
  for (const key of ["strokeWidth", "strokeDash", "strokeGap", "strokeDash2", "strokeGap2"] as const) if (item[key] != null) item[key] = Number(item[key]) * f;
};
const radiiTimes = (item: EditorObject, f: number) => { if (item.rect) item.rect = { ...item.rect, radii: item.rect.radii.map((r) => r * f) as [number, number, number, number] }; };

/**
 * After the layer took its new size: keeps its line thickness (Scale Strokes & Effects off) and rounded corners (Scale Corners off) as
 * they were. `before` is the layer before the change. The new size goes into the drawing's own points (a text's font size) instead of the
 * layer's scale. When the size went elsewhere (a ⌘G group's keyframe), the line and corners are made smaller or larger to match instead.
 */
export function keepLook(item: EditorObject, before: EditorObject, spec: ScaleSpec) {
  const keepCorners = !spec.corners && cornersApply(item), keepStrokes = !spec.strokes && strokesApply(item);
  if (!keepCorners && !keepStrokes) return;
  const was = transformOf(before), now = transformOf(item);
  const rx = (now.scale * now.stretchX) / (was.scale * was.stretchX), ry = (now.scale * now.stretchY) / (was.scale * was.stretchY);
  const onGroup = Math.abs(rx - 1) < 1e-9 && Math.abs(ry - 1) < 1e-9 && !isNothing(spec);
  const g = onGroup ? Math.sqrt(spec.fx * spec.fy) : Math.sqrt(rx * ry);
  if (item.type === "character") { item.strokeScale = clamp(Number(item.strokeScale ?? 1) / g, 0.02, 50); return; }
  if (item.type === "text") {
    if (onGroup) { if (item.textStrokeColor) item.textStrokeWidth = Number(item.textStrokeWidth ?? 2) / g; return; }
    item.fontSize = Number(item.fontSize || 52) * g;
    if (item.lineHeight) item.lineHeight = Number(item.lineHeight) * g;
    item.scale = before.scale;
    item.stretchX = (was.stretchX * rx) / g;
    item.stretchY = (was.stretchY * ry) / g;
    if (Math.abs(item.stretchX - 1) < 1e-6 && before.stretchX == null) delete item.stretchX;
    if (Math.abs(item.stretchY - 1) < 1e-6 && before.stretchY == null) delete item.stretchY;
    return;
  }
  if (onGroup) {
    if (keepStrokes) times(item, 1 / g);
    if (keepCorners && item.rect) { radiiTimes(item, 1 / g); item.paths = rectPaths(item.rect.box, item.rect); }
    return;
  }
  item.scale = before.scale;
  for (const key of ["stretchX", "stretchY"] as const) if (before[key] == null) delete item[key]; else item[key] = before[key];
  const point = (a: DrawAnchor): DrawAnchor => ({ x: a.x * rx, y: a.y * ry, inX: a.inX * rx, inY: a.inY * ry, outX: a.outX * rx, outY: a.outY * ry });
  item.paths = (item.paths || []).map((path) => ({ ...path, anchors: path.anchors.map(point) }));
  for (const key of SHAPE_KEYS) {
    const shape = item[key];
    if (shape) (item as Record<string, unknown>)[key] = { ...shape, box: { x0: shape.box.x0 * rx, y0: shape.box.y0 * ry, x1: shape.box.x1 * rx, y1: shape.box.y1 * ry } };
  }
  if (!keepStrokes) times(item, g);
  if (keepCorners && item.rect) item.paths = rectPaths(item.rect.box, item.rect); else radiiTimes(item, g);
}
