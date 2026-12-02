import type { DrawAnchor, DrawPath, EditorObject, OvalOptions, RectOptions } from "@/types";

/** Pure helpers for the Draw tools: Bezier paths made of anchors with handles (see DrawAnchor). */
export type Pt = { x: number; y: number };

export const cornerAnchor = (x: number, y: number): DrawAnchor => ({ x, y, inX: x, inY: y, outX: x, outY: y });
export const hasHandles = (a: DrawAnchor) => a.inX !== a.x || a.inY !== a.y || a.outX !== a.x || a.outY !== a.y;
/** Pull the out-handle to (x, y) and mirror the in-handle (Illustrator: drag while placing a point). */
export const dragOutHandle = (a: DrawAnchor, x: number, y: number): DrawAnchor => ({ ...a, outX: x, outY: y, inX: 2 * a.x - x, inY: 2 * a.y - y });

const segmentCount = (path: DrawPath) => (path.closed ? path.anchors.length : path.anchors.length - 1);
const seg = (path: DrawPath, i: number): [DrawAnchor, DrawAnchor] => [path.anchors[i], path.anchors[(i + 1) % path.anchors.length]];

/** SVG path data. */
export const pathD = (path: DrawPath): string => {
  const list = path.anchors;
  if (!list.length) return "";
  let d = `M${list[0].x} ${list[0].y}`;
  for (let i = 0; i < segmentCount(path); i += 1) {
    const [a, b] = seg(path, i);
    const curved = hasHandles(a) || hasHandles(b);
    if (!curved && path.closed && i === segmentCount(path) - 1) break; // Z draws the straight closing line itself
    d += curved ? ` C${a.outX} ${a.outY} ${b.inX} ${b.inY} ${b.x} ${b.y}` : ` L${b.x} ${b.y}`;
  }
  return path.closed ? `${d}Z` : d;
};

const bez = (p0: number, p1: number, p2: number, p3: number, t: number) => {
  const u = 1 - t;
  return u * u * u * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t * p3;
};
const pointAt = (a: DrawAnchor, b: DrawAnchor, t: number): Pt => ({ x: bez(a.x, a.outX, b.inX, b.x, t), y: bez(a.y, a.outY, b.inY, b.y, t) });

/** The real extent of the curves (sampled), not of the handles. */
export const pathsBounds = (paths: DrawPath[]) => {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const take = (p: Pt) => { minX = Math.min(minX, p.x); minY = Math.min(minY, p.y); maxX = Math.max(maxX, p.x); maxY = Math.max(maxY, p.y); };
  for (const path of paths) {
    path.anchors.forEach(take);
    for (let i = 0; i < segmentCount(path); i += 1) {
      const [a, b] = seg(path, i);
      if (hasHandles(a) || hasHandles(b)) for (let k = 1; k < 24; k += 1) take(pointAt(a, b, k / 24));
    }
  }
  return Number.isFinite(minX) ? { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY } : { minX: 0, minY: 0, maxX: 0, maxY: 0, width: 0, height: 0 };
};

/** Local (path) point → stage point of a drawing layer, and back (the layer's scale, rotation and flip). */
export const drawingToWorld = (object: EditorObject, p: Pt): Pt => {
  const scale = object.scale || 1, turn = ((object.rotation || 0) * Math.PI) / 180;
  const x = p.x * scale * (object.flipX ? -1 : 1), y = p.y * scale;
  return { x: object.x + x * Math.cos(turn) - y * Math.sin(turn), y: object.y + x * Math.sin(turn) + y * Math.cos(turn) };
};
export const worldToDrawing = (object: EditorObject, p: Pt): Pt => {
  const scale = object.scale || 1, turn = ((object.rotation || 0) * Math.PI) / 180;
  const dx = p.x - object.x, dy = p.y - object.y;
  const x = dx * Math.cos(turn) + dy * Math.sin(turn), y = -dx * Math.sin(turn) + dy * Math.cos(turn);
  return { x: (x / scale) * (object.flipX ? -1 : 1), y: y / scale };
};

/** Move the layer's origin to the middle of its paths (so the selection box and rotation are about the drawing), without moving anything on the stage. */
export const recentre = (object: EditorObject): EditorObject => {
  const paths = object.paths || [];
  const box = pathsBounds(paths);
  const cx = box.minX + box.width / 2, cy = box.minY + box.height / 2;
  if (!cx && !cy) return object;
  const moved = drawingToWorld(object, { x: cx, y: cy });
  const shift = (a: DrawAnchor): DrawAnchor => ({ x: a.x - cx, y: a.y - cy, inX: a.inX - cx, inY: a.inY - cy, outX: a.outX - cx, outY: a.outY - cy });
  const moveBox = (box: { x0: number; y0: number; x1: number; y1: number }) => ({ x0: box.x0 - cx, y0: box.y0 - cy, x1: box.x1 - cx, y1: box.y1 - cy });
  const oval = object.oval && { ...object.oval, box: moveBox(object.oval.box) };
  const rect = object.rect && { ...object.rect, box: moveBox(object.rect.box) };
  return { ...object, x: moved.x, y: moved.y, paths: paths.map((path) => ({ ...path, anchors: path.anchors.map(shift) })), ...(oval ? { oval } : {}), ...(rect ? { rect } : {}) };
};

/** Find what a point is on: an anchor, a handle, or a spot on a segment (with the curve position t). */
export const hitAnchor = (path: DrawPath, p: Pt, radius: number): number => path.anchors.findIndex((a) => Math.hypot(a.x - p.x, a.y - p.y) <= radius);
export const hitHandle = (path: DrawPath, p: Pt, radius: number): { index: number; side: "in" | "out" } | null => {
  for (let i = 0; i < path.anchors.length; i += 1) {
    const a = path.anchors[i];
    if ((a.outX !== a.x || a.outY !== a.y) && Math.hypot(a.outX - p.x, a.outY - p.y) <= radius) return { index: i, side: "out" };
    if ((a.inX !== a.x || a.inY !== a.y) && Math.hypot(a.inX - p.x, a.inY - p.y) <= radius) return { index: i, side: "in" };
  }
  return null;
};
export const hitSegment = (path: DrawPath, p: Pt, radius: number): { index: number; t: number } | null => {
  let best: { index: number; t: number; d: number } | null = null;
  for (let i = 0; i < segmentCount(path); i += 1) {
    const [a, b] = seg(path, i);
    for (let k = 0; k <= 40; k += 1) {
      const t = k / 40, q = hasHandles(a) || hasHandles(b) ? pointAt(a, b, t) : { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
      const d = Math.hypot(q.x - p.x, q.y - p.y);
      if (d <= radius && (!best || d < best.d)) best = { index: i, t, d };
    }
  }
  return best ? { index: best.index, t: best.t } : null;
};

/** Add an anchor on segment `index` at curve position `t`, keeping the curve's shape (de Casteljau split). */
export const insertAnchor = (path: DrawPath, index: number, t: number): DrawPath => {
  const [a, b] = seg(path, index);
  const lerp = (p: Pt, q: Pt): Pt => ({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });
  const p0 = { x: a.x, y: a.y }, p1 = { x: a.outX, y: a.outY }, p2 = { x: b.inX, y: b.inY }, p3 = { x: b.x, y: b.y };
  const straight = !hasHandles(a) && !hasHandles(b);
  const q0 = lerp(p0, p1), q1 = lerp(p1, p2), q2 = lerp(p2, p3), r0 = lerp(q0, q1), r1 = lerp(q1, q2), s = lerp(r0, r1);
  const made: DrawAnchor = straight ? cornerAnchor(s.x, s.y) : { x: s.x, y: s.y, inX: r0.x, inY: r0.y, outX: r1.x, outY: r1.y };
  const list = path.anchors.map((item) => ({ ...item }));
  const next = (index + 1) % list.length;
  if (!straight) { list[index] = { ...list[index], outX: q0.x, outY: q0.y }; list[next] = { ...list[next], inX: q2.x, inY: q2.y }; }
  list.splice(index + 1, 0, made);
  return { ...path, anchors: list };
};

export const deleteAnchor = (path: DrawPath, index: number): DrawPath | null => {
  const list = path.anchors.filter((_, i) => i !== index);
  return list.length >= 2 ? { ...path, anchors: list } : null;
};

/** Convert Anchor: a corner gets smooth handles (a third of the way to its neighbours), a smooth point becomes a corner. */
export const convertAnchor = (path: DrawPath, index: number): DrawPath => {
  const list = path.anchors.map((item) => ({ ...item }));
  const a = list[index];
  if (hasHandles(a)) list[index] = cornerAnchor(a.x, a.y);
  else {
    const before = list[(index - 1 + list.length) % list.length], after = list[(index + 1) % list.length];
    const open = !path.closed && (index === 0 || index === list.length - 1);
    const dx = (open && index === 0 ? after.x : after.x - before.x) / (open ? 3 : 6);
    const dy = (open && index === 0 ? after.y : after.y - before.y) / (open ? 3 : 6);
    const reach = open && index === list.length - 1 ? { x: -(a.x - before.x) / 3, y: -(a.y - before.y) / 3 } : { x: dx, y: dy };
    list[index] = { x: a.x, y: a.y, inX: a.x - reach.x, inY: a.y - reach.y, outX: a.x + reach.x, outY: a.y + reach.y };
  }
  return { ...path, anchors: list };
};

/** A new drawing layer for the finished anchors (the paths are recentred on the layer). */
export const makeDrawing = (anchors: DrawAnchor[], closed: boolean, id: string, name: string, style: { strokeColor: string; strokeWidth: number; fillColor?: string }): EditorObject =>
  recentre({ id, type: "drawing", name, x: 0, y: 0, scale: 1, rotation: 0, opacity: 1, startTime: 0, paths: [{ anchors, closed }], strokeColor: style.strokeColor, strokeWidth: style.strokeWidth, fillColor: style.fillColor, strokeCap: "round" });

// ---- Pencil: fit smooth Bezier curves to a freehand stroke (Schneider's algorithm), and edit paths with it.
type Bz = [Pt, Pt, Pt, Pt];
const vAdd = (a: Pt, b: Pt): Pt => ({ x: a.x + b.x, y: a.y + b.y });
const vSub = (a: Pt, b: Pt): Pt => ({ x: a.x - b.x, y: a.y - b.y });
const vMul = (a: Pt, k: number): Pt => ({ x: a.x * k, y: a.y * k });
const vDot = (a: Pt, b: Pt) => a.x * b.x + a.y * b.y;
const vLen = (a: Pt) => Math.hypot(a.x, a.y);
const vUnit = (a: Pt): Pt => { const l = vLen(a); return l ? { x: a.x / l, y: a.y / l } : { x: 0, y: 0 }; };
const bzAt = (b: Bz, t: number): Pt => ({ x: bez(b[0].x, b[1].x, b[2].x, b[3].x, t), y: bez(b[0].y, b[1].y, b[2].y, b[3].y, t) });
const bzD1 = (b: Bz, t: number): Pt => { const u = 1 - t; return vAdd(vAdd(vMul(vSub(b[1], b[0]), 3 * u * u), vMul(vSub(b[2], b[1]), 6 * u * t)), vMul(vSub(b[3], b[2]), 3 * t * t)); };
const bzD2 = (b: Bz, t: number): Pt => vAdd(vMul(vAdd(vSub(b[2], vMul(b[1], 2)), b[0]), 6 * (1 - t)), vMul(vAdd(vSub(b[3], vMul(b[2], 2)), b[1]), 6 * t));

const chordParams = (pts: Pt[]) => {
  const u = [0];
  for (let i = 1; i < pts.length; i += 1) u.push(u[i - 1] + vLen(vSub(pts[i], pts[i - 1])));
  const total = u[u.length - 1] || 1;
  return u.map((x) => x / total);
};
const genBezier = (pts: Pt[], u: number[], t1: Pt, t2: Pt): Bz => {
  const first = pts[0], last = pts[pts.length - 1];
  let c00 = 0, c01 = 0, c11 = 0, x0 = 0, x1 = 0;
  for (let i = 0; i < pts.length; i += 1) {
    const t = u[i], m = 1 - t;
    const b0 = m * m * m, b1 = 3 * t * m * m, b2 = 3 * t * t * m, b3 = t * t * t;
    const a0 = vMul(t1, b1), a1 = vMul(t2, b2);
    c00 += vDot(a0, a0); c01 += vDot(a0, a1); c11 += vDot(a1, a1);
    const tmp = vSub(pts[i], vAdd(vMul(first, b0 + b1), vMul(last, b2 + b3)));
    x0 += vDot(a0, tmp); x1 += vDot(a1, tmp);
  }
  const det = c00 * c11 - c01 * c01;
  const alphaL = det === 0 ? 0 : (x0 * c11 - x1 * c01) / det, alphaR = det === 0 ? 0 : (c00 * x1 - c01 * x0) / det;
  const seg = vLen(vSub(last, first)), eps = 1e-6 * seg;
  const thirds = (): Bz => { const d = seg / 3; return [first, vAdd(first, vMul(t1, d)), vAdd(last, vMul(t2, d)), last]; };
  if (alphaL < eps || alphaR < eps) return thirds();
  // Handles that reach past each other along the chord make a spike on noisy strokes (Paper.js PathFitter has the same check).
  const line = vSub(last, first);
  if (vDot(vMul(t1, alphaL), line) - vDot(vMul(t2, alphaR), line) > seg * seg) return thirds();
  return [first, vAdd(first, vMul(t1, alphaL)), vAdd(last, vMul(t2, alphaR)), last];
};
const reparam = (b: Bz, pts: Pt[], u: number[]) => u.map((t, i) => {
  const d = vSub(bzAt(b, t), pts[i]), d1 = bzD1(b, t), d2 = bzD2(b, t);
  const den = vDot(d1, d1) + vDot(d, d2);
  return den === 0 ? t : Math.min(1, Math.max(0, t - vDot(d, d1) / den));
});
const maxErr = (pts: Pt[], b: Bz, u: number[]) => {
  let worst = 0, split = Math.floor(pts.length / 2);
  for (let i = 1; i < pts.length - 1; i += 1) {
    const d = vSub(bzAt(b, u[i]), pts[i]), e = vDot(d, d);
    if (e >= worst) { worst = e; split = i; }
  }
  return { worst, split };
};
const fitCubic = (pts: Pt[], t1: Pt, t2: Pt, err: number, out: Bz[]) => {
  if (pts.length === 2) { const d = vLen(vSub(pts[1], pts[0])) / 3; out.push([pts[0], vAdd(pts[0], vMul(t1, d)), vAdd(pts[1], vMul(t2, d)), pts[1]]); return; }
  let u = chordParams(pts), b = genBezier(pts, u, t1, t2), m = maxErr(pts, b, u);
  if (m.worst < err) { out.push(b); return; }
  if (m.worst < err * 16) {
    for (let k = 0; k < 20; k += 1) {
      u = reparam(b, pts, u); b = genBezier(pts, u, t1, t2); m = maxErr(pts, b, u);
      if (m.worst < err) { out.push(b); return; }
    }
  }
  const centre = vUnit(vSub(pts[m.split - 1], pts[m.split + 1]));
  fitCubic(pts.slice(0, m.split + 1), t1, centre, err, out);
  fitCubic(pts.slice(m.split), vMul(centre, -1), t2, err, out);
};

/** Anchors (with handles) of smooth curves through a freehand stroke; `tolerance` is how far, in layer units, the curve may stray. */
export const fitCurve = (points: Pt[], tolerance: number): DrawAnchor[] => {
  const pts: Pt[] = [];
  for (const p of points) if (!pts.length || Math.hypot(p.x - pts[pts.length - 1].x, p.y - pts[pts.length - 1].y) > 0.5) pts.push(p);
  if (pts.length < 2) return [];
  if (pts.length === 2) return [cornerAnchor(pts[0].x, pts[0].y), cornerAnchor(pts[1].x, pts[1].y)];
  const reach = Math.min(pts.length - 1, 3);
  const t1 = vUnit(vSub(pts[reach], pts[0])), t2 = vUnit(vSub(pts[pts.length - 1 - reach], pts[pts.length - 1]));
  const segs: Bz[] = [];
  fitCubic(pts, t1, t2, Math.max(0.01, tolerance * tolerance), segs);
  const anchors: DrawAnchor[] = [{ x: segs[0][0].x, y: segs[0][0].y, inX: segs[0][0].x, inY: segs[0][0].y, outX: segs[0][1].x, outY: segs[0][1].y }];
  segs.forEach((s, i) => {
    const next = segs[i + 1];
    anchors.push({ x: s[3].x, y: s[3].y, inX: s[2].x, inY: s[2].y, outX: next ? next[1].x : s[3].x, outY: next ? next[1].y : s[3].y });
  });
  return anchors;
};

const mirrorAnchor = (a: DrawAnchor): DrawAnchor => ({ x: a.x, y: a.y, inX: a.outX, inY: a.outY, outX: a.inX, outY: a.inY });
export const reversePath = (path: DrawPath): DrawPath => ({ ...path, anchors: path.anchors.slice().reverse().map(mirrorAnchor) });
/** Is the anchor an end of an open path (where Pen / Pencil carry the line on)? */
export const isEndAnchor = (path: DrawPath, index: number) => !path.closed && path.anchors.length >= 1 && (index === 0 || index === path.anchors.length - 1);

/** Carry an open path on from the end anchor `index` along a freehand stroke (the stroke is in the path's own units). */
export const continuePath = (path: DrawPath, index: number, stroke: Pt[], tolerance: number): DrawPath | null => {
  const base = index === 0 ? reversePath(path) : path;
  const end = base.anchors[base.anchors.length - 1];
  const fit = fitCurve([{ x: end.x, y: end.y }, ...stroke], tolerance);
  if (fit.length < 2) return null;
  const list = base.anchors.slice(0, -1).concat([{ ...end, outX: fit[0].outX, outY: fit[0].outY }], fit.slice(1));
  return { ...base, anchors: list };
};

const armLength = (list: DrawAnchor[], from: number, to: number) => {
  let sum = 0;
  for (let i = from; i !== to; i = (i + 1) % list.length) sum += Math.hypot(list[(i + 1) % list.length].x - list[i].x, list[(i + 1) % list.length].y - list[i].y);
  return sum;
};
/** Reshape: the stretch of the path between where the stroke starts and ends is redrawn along the stroke (null: the stroke is not on the path). */
export const reshapePath = (path: DrawPath, stroke: Pt[], tolerance: number, reach: number): DrawPath | null => {
  if (stroke.length < 2 || path.anchors.length < 2) return null;
  const s = hitSegment(path, stroke[0], reach), e = hitSegment(path, stroke[stroke.length - 1], reach);
  if (!s || !e) return null;
  const [first, second] = s.index < e.index || (s.index === e.index && s.t <= e.t) ? [s, e] : [e, s];
  let work = insertAnchor(path, second.index, second.t);
  work = insertAnchor(work, first.index, first.index === second.index ? first.t / Math.max(second.t, 1e-6) : first.t);
  const ia = first.index + 1, ib = second.index + 2;
  const list = work.anchors;
  let X = ia, Y = ib;
  let ring = list;
  if (path.closed) {
    const forward = armLength(list, ia, ib), wrap = armLength(list, ib, ia);
    if (wrap < forward) { X = ib; Y = ia; }
    ring = list.slice(X).concat(list.slice(0, X));
    Y = (Y - X + list.length) % list.length;
    X = 0;
  }
  const from = ring[X], to = ring[Y];
  const pts = stroke.slice();
  if (Math.hypot(pts[0].x - from.x, pts[0].y - from.y) > Math.hypot(pts[0].x - to.x, pts[0].y - to.y)) pts.reverse();
  pts[0] = { x: from.x, y: from.y };
  pts[pts.length - 1] = { x: to.x, y: to.y };
  const fit = fitCurve(pts, tolerance);
  if (fit.length < 2) return null;
  const middle = fit.slice(1, -1);
  const head: DrawAnchor = { ...from, outX: fit[0].outX, outY: fit[0].outY };
  const tail: DrawAnchor = { ...to, inX: fit[fit.length - 1].inX, inY: fit[fit.length - 1].inY };
  const result = ring.slice(0, X).concat([head], middle, [tail], ring.slice(Y + 1));
  return { ...path, anchors: result };
};

/**
 * Smooth (Pencil Stroke panel): the line is redrawn through a softened copy of itself, so every press
 * smooths it a little more. `level` is the Smooth Level, 0 (a touch) to 4 (a lot). Open lines keep their ends.
 */
export const smoothPath = (path: DrawPath, level: number): DrawPath => {
  const list = path.anchors;
  if (list.length < 2) return path;
  const pts: Pt[] = [];
  for (let i = 0; i < segmentCount(path); i += 1) {
    const [a, b] = seg(path, i);
    const curved = hasHandles(a) || hasHandles(b);
    const n = Math.max(1, Math.min(200, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 1.5) * (curved ? 2 : 1)));
    for (let k = i === 0 ? 0 : 1; k <= n; k += 1) {
      const t = k / n;
      pts.push(curved ? pointAt(a, b, t) : { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    }
  }
  if (path.closed) pts.pop(); // the last point is the first again
  if (pts.length < 3) return path;
  const lv = Math.max(0, Math.min(4, Math.round(level)));
  // Each point moves to the average of its neighbours within 3 (level 0) to 15 (level 4) units, twice; then the
  // curve is refitted loosely (1 to 6 units), so the line comes out smoother and with fewer points.
  const reach = Math.max(1, Math.round((3 + lv * 3) / 1.5));
  let work = pts;
  for (let pass = 0; pass < 2; pass += 1) {
    const count = work.length, prev = work;
    work = prev.map((p, i) => {
      const span = path.closed ? reach : Math.min(reach, i, count - 1 - i);
      if (!span) return p;
      let x = 0, y = 0;
      for (let j = -span; j <= span; j += 1) { const q = prev[(i + j + count) % count]; x += q.x; y += q.y; }
      return { x: x / (span * 2 + 1), y: y / (span * 2 + 1) };
    });
  }
  const tolerance = 1 + lv * 1.25;
  if (!path.closed) {
    const fit = fitCurve(work, tolerance);
    return fit.length >= 2 ? { ...path, anchors: fit } : path;
  }
  const fit = fitCurve(work.concat([work[0]]), tolerance);
  if (fit.length < 3) return path;
  const end = fit[fit.length - 1];
  return { ...path, anchors: [{ ...fit[0], inX: end.inX, inY: end.inY }, ...fit.slice(1, -1)] };
};

// ---- Circle tool: an oval in a box, with Animate's Oval options (start / end angle, inner radius, close path).
export const OVAL_DEFAULTS: OvalOptions = { start: 0, end: 0, inner: 0, close: true };

/** Anchors along an elliptical arc (angles in radians, clockwise on screen from 3 o'clock), at most 90° per curve. The two ends have no outer handle. */
const arcAnchors = (cx: number, cy: number, rx: number, ry: number, from: number, sweep: number): DrawAnchor[] => {
  const n = Math.max(1, Math.ceil(sweep / (Math.PI / 2) - 1e-9));
  const step = sweep / n, k = (4 / 3) * Math.tan(step / 4);
  const list: DrawAnchor[] = [];
  for (let i = 0; i <= n; i += 1) {
    const a = from + i * step, x = cx + rx * Math.cos(a), y = cy + ry * Math.sin(a);
    const tx = -rx * Math.sin(a) * k, ty = ry * Math.cos(a) * k;
    list.push({ x, y, inX: x - tx, inY: y - ty, outX: x + tx, outY: y + ty });
  }
  list[0] = { ...list[0], inX: list[0].x, inY: list[0].y };
  const last = list.length - 1;
  list[last] = { ...list[last], outX: list[last].x, outY: list[last].y };
  return list;
};
/** A whole ellipse: four smooth points, the first at the start angle. */
const ellipsePath = (cx: number, cy: number, rx: number, ry: number, from: number): DrawPath => {
  const list = arcAnchors(cx, cy, rx, ry, from, Math.PI * 2);
  const end = list.pop() as DrawAnchor;
  list[0] = { ...list[0], inX: end.inX, inY: end.inY };
  return { anchors: list, closed: true };
};

/**
 * The paths of an oval drawn in a box: a whole oval when start = end, else a pie (close path) or an arc;
 * an inner radius cuts a hole (a ring, or a ring segment). Holes run the other way round, so the fill leaves them empty.
 */
export const ovalPaths = (box: { x0: number; y0: number; x1: number; y1: number }, options: OvalOptions): DrawPath[] => {
  const cx = (box.x0 + box.x1) / 2, cy = (box.y0 + box.y1) / 2, rx = Math.abs(box.x1 - box.x0) / 2, ry = Math.abs(box.y1 - box.y0) / 2;
  if (rx < 1e-6 || ry < 1e-6) return [];
  const inner = Math.max(0, Math.min(99, options.inner)) / 100;
  const rad = (deg: number) => (deg * Math.PI) / 180;
  const sweepDeg = (((options.end - options.start) % 360) + 360) % 360;
  const from = rad(options.start);
  if (sweepDeg < 1e-6) {
    const outer = ellipsePath(cx, cy, rx, ry, from);
    return inner > 0 ? [outer, reversePath(ellipsePath(cx, cy, rx * inner, ry * inner, from))] : [outer];
  }
  const sweep = rad(sweepDeg);
  const outer = arcAnchors(cx, cy, rx, ry, from, sweep);
  if (inner <= 0) return options.close ? [{ anchors: [cornerAnchor(cx, cy), ...outer], closed: true }] : [{ anchors: outer, closed: false }];
  const hole = arcAnchors(cx, cy, rx * inner, ry * inner, from, sweep);
  if (!options.close) return [{ anchors: outer, closed: false }, { anchors: hole, closed: false }];
  return [{ anchors: [...outer, ...reversePath({ anchors: hole, closed: false }).anchors], closed: true }];
};
/** The box of a drag from (x0, y0) to (x1, y1): Shift makes it a circle, Option draws it out from the press. */
export const dragBox = (a: Pt, b: Pt, square: boolean, fromCentre: boolean) => {
  let dx = b.x - a.x, dy = b.y - a.y;
  if (square) { const side = Math.max(Math.abs(dx), Math.abs(dy)); dx = Math.sign(dx || 1) * side; dy = Math.sign(dy || 1) * side; }
  return fromCentre ? { x0: a.x - dx, y0: a.y - dy, x1: a.x + dx, y1: a.y + dy } : { x0: a.x, y0: a.y, x1: a.x + dx, y1: a.y + dy };
};

// ---- Rectangle tool: a rectangle in a box, with a radius per corner (Animate's Rectangle options).
export const RECT_DEFAULTS: RectOptions = { radii: [0, 0, 0, 0], locked: true };

/** The corner radii a rectangle really gets: scaled down together when two corners on a side would overlap. */
export const rectCornerRadii = (box: { x0: number; y0: number; x1: number; y1: number }, radii: RectOptions["radii"]): number[] => {
  const w = Math.abs(box.x1 - box.x0), h = Math.abs(box.y1 - box.y0);
  const r = radii.map((value) => (Number.isFinite(value) ? value : 0));
  const a = r.map(Math.abs);
  const fit = Math.min(1, w / Math.max(1e-9, a[0] + a[1]), h / Math.max(1e-9, a[1] + a[2]), w / Math.max(1e-9, a[2] + a[3]), h / Math.max(1e-9, a[3] + a[0]));
  return r.map((value) => value * fit);
};

/**
 * The path of a rectangle drawn in a box, clockwise from the top-left corner. Each corner is square (radius 0),
 * rounded (radius > 0) or scooped inwards (radius < 0, a quarter circle round the corner, Animate). The radii are
 * scaled down together when two corners on a side would overlap.
 */
export const rectPaths = (box: { x0: number; y0: number; x1: number; y1: number }, options: RectOptions): DrawPath[] => {
  const lx = Math.min(box.x0, box.x1), hx = Math.max(box.x0, box.x1), ly = Math.min(box.y0, box.y1), hy = Math.max(box.y0, box.y1);
  const w = hx - lx, h = hy - ly;
  if (w < 1e-6 || h < 1e-6) return [];
  const r = rectCornerRadii(box, options.radii);
  const k = 0.5522847498;
  // Each corner: where it is, the way the edge runs into it, and the way the next edge runs out of it.
  const corners = [
    { x: lx, y: ly, inDir: { x: 0, y: -1 }, outDir: { x: 1, y: 0 } },
    { x: hx, y: ly, inDir: { x: 1, y: 0 }, outDir: { x: 0, y: 1 } },
    { x: hx, y: hy, inDir: { x: 0, y: 1 }, outDir: { x: -1, y: 0 } },
    { x: lx, y: hy, inDir: { x: -1, y: 0 }, outDir: { x: 0, y: -1 } },
  ];
  const list: DrawAnchor[] = [];
  corners.forEach((corner, index) => {
    const radius = r[index], size = Math.abs(radius);
    if (size < 1e-6) { list.push(cornerAnchor(corner.x, corner.y)); return; }
    const { inDir: d1, outDir: d2 } = corner;
    const ax = corner.x - d1.x * size, ay = corner.y - d1.y * size, bx = corner.x + d2.x * size, by = corner.y + d2.y * size;
    // Rounded: the handles run along the edges; scooped: across them (a quarter circle about the corner).
    const outA = radius > 0 ? d1 : d2, inB = radius > 0 ? d2 : d1;
    list.push({ x: ax, y: ay, inX: ax, inY: ay, outX: ax + outA.x * k * size, outY: ay + outA.y * k * size });
    list.push({ x: bx, y: by, inX: bx - inB.x * k * size, inY: by - inB.y * k * size, outX: bx, outY: by });
  });
  // Corners that meet along a side (their radii fill it) share one point.
  const merged: DrawAnchor[] = [];
  for (const anchor of list) {
    const last = merged[merged.length - 1];
    if (last && Math.hypot(last.x - anchor.x, last.y - anchor.y) < 1e-6) merged[merged.length - 1] = { ...last, outX: anchor.outX, outY: anchor.outY };
    else merged.push(anchor);
  }
  if (merged.length > 1) {
    const first = merged[0], last = merged[merged.length - 1];
    if (Math.hypot(last.x - first.x, last.y - first.y) < 1e-6) { merged[0] = { ...first, inX: last.inX, inY: last.inY }; merged.pop(); }
  }
  return [{ anchors: merged, closed: true }];
};

// ---- Direct Selection (Illustrator's A): editing a path's points, handles and segments.

/** The two points a segment joins (segment i runs from point i to the next; on a closed path the last one runs back to the first). */
export const segmentEnds = (path: DrawPath, index: number): [number, number] => [index, (index + 1) % path.anchors.length];

/** A path's runs of points cut where segments were removed: an end point loses the handle of the segment that went. Runs of one point go. */
const cutRuns = (runs: DrawAnchor[][], closed: boolean): DrawPath[] => runs
  .filter((run) => run.length >= 2)
  .map((run) => {
    const list = run.map((a) => ({ ...a }));
    if (!closed) {
      list[0] = { ...list[0], inX: list[0].x, inY: list[0].y };
      const last = list.length - 1;
      list[last] = { ...list[last], outX: list[last].x, outY: list[last].y };
    }
    return { anchors: list, closed };
  });

/**
 * Delete selected points with the segments that touch them (Illustrator's Delete with the Direct Selection tool):
 * what is left of the path splits into separate open paths.
 */
export const deleteAnchorsSplit = (path: DrawPath, indices: Set<number>): DrawPath[] => {
  const n = path.anchors.length;
  if (!indices.size) return [path];
  if (indices.size >= n) return [];
  let order = path.anchors.map((_, i) => i);
  if (path.closed) {
    // Start just after a deleted point, so every run of points left is in one piece.
    const first = order.find((i) => indices.has(i)) as number;
    order = [...order.slice(first + 1), ...order.slice(0, first + 1)];
  }
  const runs: DrawAnchor[][] = [];
  let run: DrawAnchor[] = [];
  for (const i of order) {
    if (indices.has(i)) { if (run.length) runs.push(run); run = []; } else run.push(path.anchors[i]);
  }
  if (run.length) runs.push(run);
  return cutRuns(runs, false);
};

/** Delete one segment: an open path splits in two, a closed path opens there. */
export const deleteSegment = (path: DrawPath, index: number): DrawPath[] => {
  const n = path.anchors.length;
  if (path.closed) {
    const start = (index + 1) % n;
    const order = [...path.anchors.slice(start), ...path.anchors.slice(0, start)];
    return cutRuns([order], false);
  }
  return cutRuns([path.anchors.slice(0, index + 1), path.anchors.slice(index + 1)], false);
};

/**
 * Drag a segment with the Direct Selection tool: a straight one moves both its points; a curved one bends so the
 * spot that was grabbed (at t) follows the pointer (the two handles take the move, least change first).
 */
export const dragSegment = (path: DrawPath, index: number, t: number, dx: number, dy: number): DrawPath => {
  const [i, j] = segmentEnds(path, index);
  const anchors = path.anchors.map((a) => ({ ...a }));
  const a = anchors[i], b = anchors[j];
  const straight = a.outX === a.x && a.outY === a.y && b.inX === b.x && b.inY === b.y;
  const shift = (p: DrawAnchor): DrawAnchor => ({ x: p.x + dx, y: p.y + dy, inX: p.inX + dx, inY: p.inY + dy, outX: p.outX + dx, outY: p.outY + dy });
  if (straight) {
    anchors[i] = shift(a);
    if (j !== i) anchors[j] = shift(b);
    return { ...path, anchors };
  }
  const tt = Math.max(0.05, Math.min(0.95, t));
  const w1 = 3 * (1 - tt) * (1 - tt) * tt, w2 = 3 * (1 - tt) * tt * tt, k = 1 / (w1 * w1 + w2 * w2);
  anchors[i] = { ...a, outX: a.outX + dx * w1 * k, outY: a.outY + dy * w1 * k };
  anchors[j] = { ...anchors[j], inX: b.inX + dx * w2 * k, inY: b.inY + dy * w2 * k };
  return { ...path, anchors };
};

/** Is a point smooth (its two handles point opposite ways along one line)? */
export const isSmoothAnchor = (a: DrawAnchor) => {
  const ix = a.inX - a.x, iy = a.inY - a.y, ox = a.outX - a.x, oy = a.outY - a.y;
  const li = Math.hypot(ix, iy), lo = Math.hypot(ox, oy);
  if (li < 1e-6 || lo < 1e-6) return false;
  return (ix * ox + iy * oy) / (li * lo) < -0.995;
};

/**
 * Drag one handle to (x, y) (Illustrator): on a smooth point the other handle turns with it and keeps its own length;
 * on a corner point, or with Option (which makes it a corner), only this handle moves.
 */
export const moveHandle = (a: DrawAnchor, side: "in" | "out", x: number, y: number, independent: boolean): DrawAnchor => {
  const smooth = !independent && isSmoothAnchor(a);
  const next = side === "out" ? { ...a, outX: x, outY: y } : { ...a, inX: x, inY: y };
  if (!smooth) return next;
  const ux = x - a.x, uy = y - a.y, l = Math.hypot(ux, uy);
  if (l < 1e-6) return next;
  const other = side === "out" ? Math.hypot(a.inX - a.x, a.inY - a.y) : Math.hypot(a.outX - a.x, a.outY - a.y);
  const ox = a.x - (ux / l) * other, oy = a.y - (uy / l) * other;
  return side === "out" ? { ...next, inX: ox, inY: oy } : { ...next, outX: ox, outY: oy };
};

/** Move a point and its handles. */
export const shiftAnchor = (a: DrawAnchor, dx: number, dy: number): DrawAnchor => ({ x: a.x + dx, y: a.y + dy, inX: a.inX + dx, inY: a.inY + dy, outX: a.outX + dx, outY: a.outY + dy });

/** Live corners (Illustrator): where each corner's knob sits (the centre of its rounding, at least `minimum` in), in the rectangle's units. */
export const liveCornerKnobs = (rect: { box: { x0: number; y0: number; x1: number; y1: number }; radii: RectOptions["radii"] }, minimum: number) => {
  const lx = Math.min(rect.box.x0, rect.box.x1), hx = Math.max(rect.box.x0, rect.box.x1), ly = Math.min(rect.box.y0, rect.box.y1), hy = Math.max(rect.box.y0, rect.box.y1);
  const fitted = rectCornerRadii(rect.box, rect.radii);
  const limit = Math.min(hx - lx, hy - ly) / 2;
  const corners = [{ x: lx, y: ly, dx: 1, dy: 1 }, { x: hx, y: ly, dx: -1, dy: 1 }, { x: hx, y: hy, dx: -1, dy: -1 }, { x: lx, y: hy, dx: 1, dy: -1 }];
  return corners.map((corner, index) => {
    const offset = Math.min(limit, Math.max(minimum, Math.abs(fitted[index])));
    return { x: corner.x + corner.dx * offset, y: corner.y + corner.dy * offset, dx: corner.dx, dy: corner.dy, radius: fitted[index], limit };
  });
};
