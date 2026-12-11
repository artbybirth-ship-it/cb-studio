import type { DrawAnchor, DrawPath, EditorObject } from "@/types";
import { insertAnchor, pathsBounds } from "./drawing";

/**
 * Shape tween of scene drawings (Animate's Create Shape Tween on a drawing layer): a drawing marked `shapeTween` turns, over its
 * frames, into the next drawing on its layer (the keyframe after it). The outlines are matched path by path (by order) and anchor by
 * anchor (the one with fewer anchors gets more, splitting its longest segments, and a closed path starts at the anchor nearest the
 * other's first and runs the same way round); a path with no partner grows from, or shrinks to, its own middle. Colours and line
 * weight blend too. Pure: used by the scene engine (editor and MP4).
 */

type Box = ReturnType<typeof pathsBounds>;
const centreOf = (box: Box) => ({ x: box.minX + box.width / 2, y: box.minY + box.height / 2 });

const shift = (path: DrawPath, dx: number, dy: number): DrawPath => ({
  ...path,
  anchors: path.anchors.map((a) => ({ x: a.x + dx, y: a.y + dy, inX: a.inX + dx, inY: a.inY + dy, outX: a.outX + dx, outY: a.outY + dy })),
});

const segLength = (path: DrawPath, i: number) => {
  const a = path.anchors[i], b = path.anchors[(i + 1) % path.anchors.length];
  return Math.hypot(a.outX - a.x, a.outY - a.y) + Math.hypot(b.inX - a.outX, b.inY - a.outY) + Math.hypot(b.x - b.inX, b.y - b.inY);
};

/** More anchors on the path, splitting its longest segment each time, until it has `count`. */
const grow = (path: DrawPath, count: number): DrawPath => {
  let work = path;
  let guard = 0;
  while (work.anchors.length < count && guard++ < 2000) {
    const segments = work.closed ? work.anchors.length : work.anchors.length - 1;
    if (segments < 1) { work = { ...work, anchors: [...work.anchors, { ...work.anchors[0] }] }; continue; }
    let best = 0, longest = -1;
    for (let i = 0; i < segments; i += 1) { const length = segLength(work, i); if (length > longest) { longest = length; best = i; } }
    work = insertAnchor(work, best, 0.5);
  }
  return work;
};

const area = (path: DrawPath) => {
  let sum = 0;
  const list = path.anchors;
  for (let i = 0; i < list.length; i += 1) { const a = list[i], b = list[(i + 1) % list.length]; sum += a.x * b.y - b.x * a.y; }
  return sum / 2;
};
const reversed = (path: DrawPath): DrawPath => ({
  ...path,
  anchors: [...path.anchors].reverse().map((a) => ({ x: a.x, y: a.y, inX: a.outX, inY: a.outY, outX: a.inX, outY: a.inY })),
});

/** `b` laid out like `a`: the same way round, starting at the anchor that fits `a` best (closed paths only). */
const align = (a: DrawPath, b: DrawPath): DrawPath => {
  if (!a.closed || !b.closed || a.anchors.length !== b.anchors.length) return b;
  let work = b;
  if (Math.sign(area(a)) !== Math.sign(area(b)) && area(a) && area(b)) work = reversed(b);
  const n = work.anchors.length;
  let bestShift = 0, least = Infinity;
  for (let s = 0; s < n; s += 1) {
    let cost = 0;
    for (let i = 0; i < n; i += 1) { const p = a.anchors[i], q = work.anchors[(i + s) % n]; cost += (p.x - q.x) ** 2 + (p.y - q.y) ** 2; }
    if (cost < least) { least = cost; bestShift = s; }
  }
  return bestShift ? { ...work, anchors: work.anchors.map((_, i) => work.anchors[(i + bestShift) % n]) } : work;
};

/** A path squeezed into one point (its middle): what a path with no partner grows from or shrinks to. */
const collapsed = (path: DrawPath): DrawPath => {
  const c = centreOf(pathsBounds([path]));
  return { ...path, anchors: path.anchors.map(() => ({ x: c.x, y: c.y, inX: c.x, inY: c.y, outX: c.x, outY: c.y })) };
};

const mix = (p: number, q: number, t: number) => p + (q - p) * t;
const mixAnchor = (a: DrawAnchor, b: DrawAnchor, t: number): DrawAnchor => ({
  x: mix(a.x, b.x, t), y: mix(a.y, b.y, t), inX: mix(a.inX, b.inX, t), inY: mix(a.inY, b.inY, t), outX: mix(a.outX, b.outX, t), outY: mix(a.outY, b.outY, t),
});

/** The paths of both drawings, each centred on its own box (as they are painted), matched pair by pair. */
export function matchDrawings(from: DrawPath[], to: DrawPath[]): Array<[DrawPath, DrawPath]> {
  const ca = centreOf(pathsBounds(from)), cb = centreOf(pathsBounds(to));
  const a = from.map((path) => shift(path, -ca.x, -ca.y)), b = to.map((path) => shift(path, -cb.x, -cb.y));
  const pairs: Array<[DrawPath, DrawPath]> = [];
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
    let p = a[i], q = b[i];
    if (!p) p = collapsed(q);
    if (!q) q = collapsed(p);
    if (p.anchors.length < q.anchors.length) p = grow(p, q.anchors.length);
    if (q.anchors.length < p.anchors.length) q = grow(q, p.anchors.length);
    pairs.push([p, align(p, q)]);
  }
  return pairs;
}

const hex = (value?: string) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(value || "").trim()) || /^#?([0-9a-f]{3})$/i.exec(String(value || "").trim());
  if (!m) return null;
  const h = m[1].length === 3 ? m[1].split("").map((c) => c + c).join("") : m[1];
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
};
/** Blends two colours (#rrggbb); when one is not a plain colour (none, a gradient) the other takes over half way. */
export const mixColour = (a: string | undefined, b: string | undefined, t: number) => {
  const p = hex(a), q = hex(b);
  if (!p || !q) return t < 0.5 ? a : b;
  return `#${p.map((v, i) => Math.round(mix(v, q[i], t)).toString(16).padStart(2, "0")).join("")}`;
};

/** The look of the drawing `t` (0..1) of the way into its shape tween to `to`: paths (centred, as painted) and colours. */
export function morphDrawing(from: EditorObject, to: EditorObject, t: number, pairs = matchDrawings(from.paths || [], to.paths || [])): EditorObject {
  const paths = pairs.map(([p, q]) => ({ closed: t < 0.5 ? p.closed : q.closed, anchors: p.anchors.map((a, i) => mixAnchor(a, q.anchors[i] ?? a, t)) }));
  return {
    ...from,
    paths,
    fillColor: mixColour(from.fillColor, to.fillColor, t),
    strokeColor: mixColour(from.strokeColor, to.strokeColor, t),
    strokeWidth: mix(Number(from.strokeWidth ?? 0), Number(to.strokeWidth ?? from.strokeWidth ?? 0), t),
    opacity: from.opacity == null && to.opacity == null ? from.opacity : mix(Number(from.opacity ?? 1), Number(to.opacity ?? 1), t),
    oval: undefined, rect: undefined, polygon: undefined, star: undefined, grid: undefined,
  };
}
