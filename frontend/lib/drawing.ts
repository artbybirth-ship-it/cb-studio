import type { DrawAnchor, DrawPath, EditorObject, GridOptions, OvalOptions, PolygonOptions, RectOptions, StarOptions } from "@/types";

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

/** A drawing layer's matrix as it is painted: turn · skew · size (scale × stretch) · flip (lib/scene/document composeMatrix, without its place). */
const drawingMatrix = (object: EditorObject) => {
  const limit = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));
  const rad = (degrees: number) => (degrees * Math.PI) / 180;
  const scale = object.scale || 1, turn = rad(object.rotation || 0), c = Math.cos(turn), s = Math.sin(turn);
  const kx = Math.tan(rad(limit(Number(object.skewX || 0), -80, 80))), ky = Math.tan(rad(limit(Number(object.skewY || 0), -80, 80)));
  const sx = scale * limit(Number(object.stretchX ?? 1) || 1, 0.02, 50) * (object.flipX ? -1 : 1), sy = scale * limit(Number(object.stretchY ?? 1) || 1, 0.02, 50);
  return { a: (c - s * ky) * sx, b: (s + c * ky) * sx, c: (c * kx - s) * sy, d: (s * kx + c) * sy };
};
/** Local (path) point → stage point of a drawing layer, and back (the layer's size, stretch, skew, rotation and flip). */
export const drawingToWorld = (object: EditorObject, p: Pt): Pt => {
  const m = drawingMatrix(object);
  return { x: object.x + m.a * p.x + m.c * p.y, y: object.y + m.b * p.x + m.d * p.y };
};
export const worldToDrawing = (object: EditorObject, p: Pt): Pt => {
  const m = drawingMatrix(object), dx = p.x - object.x, dy = p.y - object.y;
  const det = m.a * m.d - m.b * m.c || 1e-12;
  return { x: (m.d * dx - m.c * dy) / det, y: (m.a * dy - m.b * dx) / det };
};
/** How much bigger a drawing's line is painted than its weight (the mean of the two axes). */
export const drawingLineScale = (object: EditorObject) => { const m = drawingMatrix(object); return Math.sqrt(Math.abs(m.a * m.d - m.b * m.c)); };

/** The shape-tool records a drawing can carry; any edit of its points clears them all (see plainDrawing). */
export const SHAPE_KEYS = ["oval", "rect", "polygon", "star", "grid"] as const;
/** The drawing as an ordinary one: its points were edited, so it is no longer a shape-tool shape. */
export const plainShape = { oval: undefined, rect: undefined, polygon: undefined, star: undefined, grid: undefined } as const;

/** Move the layer's origin to the middle of its paths (so the selection box and rotation are about the drawing), without moving anything on the stage. */
export const recentre = (object: EditorObject): EditorObject => {
  const paths = object.paths || [];
  const box = pathsBounds(paths);
  const cx = box.minX + box.width / 2, cy = box.minY + box.height / 2;
  if (!cx && !cy) return object;
  const moved = drawingToWorld(object, { x: cx, y: cy });
  const shift = (a: DrawAnchor): DrawAnchor => ({ x: a.x - cx, y: a.y - cy, inX: a.inX - cx, inY: a.inY - cy, outX: a.outX - cx, outY: a.outY - cy });
  const moveBox = (box: { x0: number; y0: number; x1: number; y1: number }) => ({ x0: box.x0 - cx, y0: box.y0 - cy, x1: box.x1 - cx, y1: box.y1 - cy });
  const next: EditorObject = { ...object, x: moved.x, y: moved.y, paths: paths.map((path) => ({ ...path, anchors: path.anchors.map(shift) })) };
  // The shape tools' boxes (Circle, Rectangle, Polygon, Star, Rectangle Grid) move with the points.
  for (const key of SHAPE_KEYS) { const shape = object[key]; if (shape) (next as Record<string, unknown>)[key] = { ...shape, box: moveBox(shape.box) }; }
  return next;
};

/** Find what a point is on: an anchor, a handle, or a spot on a segment (with the curve position t). */
export const hitAnchor = (path: DrawPath, p: Pt, radius: number): number => {
  let best = -1, least = radius;
  path.anchors.forEach((a, i) => { const d = Math.hypot(a.x - p.x, a.y - p.y); if (d <= radius && (best < 0 || d < least)) { best = i; least = d; } });
  return best;
};
export const hitHandle = (path: DrawPath, p: Pt, radius: number): { index: number; side: "in" | "out" } | null => {
  for (let i = 0; i < path.anchors.length; i += 1) {
    const a = path.anchors[i];
    if ((a.outX !== a.x || a.outY !== a.y) && Math.hypot(a.outX - p.x, a.outY - p.y) <= radius) return { index: i, side: "out" };
    if ((a.inX !== a.x || a.inY !== a.y) && Math.hypot(a.inX - p.x, a.inY - p.y) <= radius) return { index: i, side: "in" };
  }
  return null;
};
/** The spot of a segment nearest to a point, exactly (however far in the view is zoomed), and its distance. */
const nearestOnSegment = (a: DrawAnchor, b: DrawAnchor, p: Pt): { t: number; d: number; x: number; y: number } => {
  if (!hasHandles(a) && !hasHandles(b)) {
    const dx = b.x - a.x, dy = b.y - a.y, l = dx * dx + dy * dy;
    const t = l ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l)) : 0;
    const x = a.x + dx * t, y = a.y + dy * t;
    return { t, d: Math.hypot(x - p.x, y - p.y), x, y };
  }
  const away = (t: number) => { const q = pointAt(a, b, t); return Math.hypot(q.x - p.x, q.y - p.y); };
  const N = 32, ds: number[] = [];
  for (let k = 0; k <= N; k += 1) ds.push(away(k / N));
  let best = { t: 0, d: Infinity };
  for (let k = 0; k <= N; k += 1) {
    if ((k > 0 && ds[k - 1] < ds[k]) || (k < N && ds[k + 1] < ds[k])) continue;
    // A dip in the distance: closed in on from both sides.
    let lo = Math.max(0, k - 1) / N, hi = Math.min(N, k + 1) / N;
    for (let step = 0; step < 40; step += 1) { const u = lo + (hi - lo) / 3, v = hi - (hi - lo) / 3; if (away(u) <= away(v)) hi = v; else lo = u; }
    const t = (lo + hi) / 2, d = away(t);
    if (d < best.d) best = { t, d };
  }
  return { ...best, ...pointAt(a, b, best.t) };
};
/** The segment nearest to a point, within `radius` (d: how far it is; x, y: the spot on it). */
export const hitSegment = (path: DrawPath, p: Pt, radius: number): { index: number; t: number; d: number; x: number; y: number } | null => {
  let best: { index: number; t: number; d: number; x: number; y: number } | null = null;
  for (let i = 0; i < segmentCount(path); i += 1) {
    const [a, b] = seg(path, i);
    // A curve stays within the box of its points and handles: far ones need no closer look.
    const r = best ? best.d : radius;
    if (p.x < Math.min(a.x, a.outX, b.inX, b.x) - r || p.x > Math.max(a.x, a.outX, b.inX, b.x) + r || p.y < Math.min(a.y, a.outY, b.inY, b.y) - r || p.y > Math.max(a.y, a.outY, b.inY, b.y) + r) continue;
    const spot = nearestOnSegment(a, b, p);
    if (spot.d <= radius && (!best || spot.d < best.d)) best = { index: i, ...spot };
  }
  return best;
};
/** The segments of a path that a box crosses or holds (exactly: the curve itself, not the box round it). */
export const segmentsInBox = (path: DrawPath, box: { x0: number; y0: number; x1: number; y1: number }): number[] => {
  const lx = Math.min(box.x0, box.x1), hx = Math.max(box.x0, box.x1), ly = Math.min(box.y0, box.y1), hy = Math.max(box.y0, box.y1);
  const mid = (p: Pt, q: Pt): Pt => ({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 });
  const inside = (p: Pt) => p.x >= lx && p.x <= hx && p.y >= ly && p.y <= hy;
  const crosses = (p0: Pt, p1: Pt, p2: Pt, p3: Pt, depth: number): boolean => {
    const x0 = Math.min(p0.x, p1.x, p2.x, p3.x), x1 = Math.max(p0.x, p1.x, p2.x, p3.x), y0 = Math.min(p0.y, p1.y, p2.y, p3.y), y1 = Math.max(p0.y, p1.y, p2.y, p3.y);
    if (x1 < lx || x0 > hx || y1 < ly || y0 > hy) return false;
    if (inside(p0) || inside(p3)) return true;
    if (depth >= 40) return false;
    const a = mid(p0, p1), b = mid(p1, p2), c = mid(p2, p3), ab = mid(a, b), bc = mid(b, c), m = mid(ab, bc);
    return crosses(p0, a, ab, m, depth + 1) || crosses(m, bc, c, p3, depth + 1);
  };
  const out: number[] = [];
  for (let i = 0; i < segmentCount(path); i += 1) {
    const [a, b] = seg(path, i);
    if (crosses({ x: a.x, y: a.y }, { x: a.outX, y: a.outY }, { x: b.inX, y: b.inY }, { x: b.x, y: b.y }, 0)) out.push(i);
  }
  return out;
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
/** Running length along a stroke at each of its points. */
const lengthsOf = (pts: Pt[]) => {
  const s = [0];
  for (let i = 1; i < pts.length; i += 1) s.push(s[i - 1] + vLen(vSub(pts[i], pts[i - 1])));
  return s;
};
/** The point `d` along the stroke (clamped to its ends). */
const atLength = (pts: Pt[], s: number[], d: number): Pt => {
  const last = pts.length - 1;
  if (d <= 0) return pts[0];
  if (d >= s[last]) return pts[last];
  let lo = 0, hi = last;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (s[mid] <= d) lo = mid; else hi = mid; }
  const k = (d - s[lo]) / (s[hi] - s[lo] || 1);
  return { x: pts[lo].x + (pts[hi].x - pts[lo].x) * k, y: pts[lo].y + (pts[hi].y - pts[lo].y) * k };
};
/** The stroke again with a point every `step` or so along it (its two ends exactly where they were). */
const resample = (pts: Pt[], step: number): Pt[] => {
  const s = lengthsOf(pts), total = s[s.length - 1];
  const n = Math.max(1, Math.round(total / step));
  const out: Pt[] = [];
  for (let k = 0; k <= n; k += 1) out.push(atLength(pts, s, (total * k) / n));
  out[0] = pts[0];
  out[n] = pts[pts.length - 1];
  return out;
};
/** How far the stroke turns at point i, looking `back` behind and `ahead` in front (radians, 0 = straight on, π = straight back). */
const turnAt = (pts: Pt[], s: number[], i: number, back: number, ahead: number) => {
  const u = vUnit(vSub(pts[i], atLength(pts, s, s[i] - back))), v = vUnit(vSub(atLength(pts, s, s[i] + ahead), pts[i]));
  if (!vLen(u) || !vLen(v)) return 0;
  return Math.acos(Math.max(-1, Math.min(1, vDot(u, v))));
};
/** A turn this sharp (seen about 10 screen pixels either side) is a corner. */
const CORNER_TURN = (60 * Math.PI) / 180;
/**
 * How nearly straight the stroke runs from s[i] for `reach` (forward, or back when `reach` < 0): the straight distance over
 * the distance along it (1 = straight; a curl that wraps round is far below).
 */
const straightness = (pts: Pt[], s: number[], i: number, reach: number) => {
  const len = Math.abs(reach);
  if (len < 1e-9) return 1;
  return vLen(vSub(atLength(pts, s, s[i] + reach), pts[i])) / len;
};
/**
 * The stroke's direction at each of its (evenly spaced) points, on a lightly ironed copy, wound on rather than wrapped
 * round: a curl that goes round twice has turned 4π, so a tight curl reads as the turning it is.
 */
const headings = (pts: Pt[]): number[] => {
  const soft = smoothRun(pts, 1), n = soft.length, out: number[] = [];
  for (let i = 0; i < n; i += 1) {
    const a = soft[Math.max(0, i - 1)], b = soft[Math.min(n - 1, i + 1)];
    let h = Math.atan2(b.y - a.y, b.x - a.x);
    if (i) { const prev = out[i - 1]; while (h - prev > Math.PI) h -= 2 * Math.PI; while (h - prev < -Math.PI) h += 2 * Math.PI; }
    out.push(h);
  }
  return out;
};
/** A corner's sides go on turning (the same way) at most this fraction as fast as the corner turns. */
const ARM_RATE = 0.4;
/** More turn than this in one spot is a loop, not a corner (a corner turns back on itself at most). */
const LOOP_TURN = (200 * Math.PI) / 180;
/**
 * The points where the hand made a corner (Illustrator's Pencil keeps them sharp), even one the hand rounded off a little,
 * at any size. Looked at on the stroke's direction as it winds on (headings):
 * - the corner does most (three quarters) of its turning, at least CORNER_TURN, in one short spot, no rounder than a bend
 *   of radius `r` (a soft bend of a C or an ellipse's end is rounder);
 * - its sides beyond it, looked at over up to 2.5 `r` (so a shaky hand's wobble evens out), go on turning the same way at
 *   most ARM_RATE as fast: a bend however tight (a small curl, a spiral, the top of a small s) turns on at its own rate;
 * - it turns less than LOOP_TURN (the knot of a tiny loop turns more), and each side is long enough to judge.
 * One corner per sharp spot that passes (at its sharpest point), none within `r` of the ends. `pts` are evenly spaced, `step` apart.
 */
const findCorners = (pts: Pt[], s: number[], r: number, step: number): number[] => {
  const n = pts.length, heading = headings(pts);
  const reach = Math.max(1, Math.round(r / step)), side = Math.round((r * 2.5) / step);
  const turnOver = (k: number, w: number) => heading[Math.min(n - 1, k + w)] - heading[Math.max(0, k - w)];
  const sharp = (k: number) => (k < reach || n - 1 - k < reach ? 0 : Math.abs(turnOver(k, reach)));
  const corners: number[] = [];
  let i = 0;
  while (i < n) {
    if (sharp(i) < CORNER_TURN) { i += 1; continue; }
    let j = i;
    while (j + 1 < n && sharp(j + 1) >= CORNER_TURN) j += 1;
    const prev = corners.length ? s[corners[corners.length - 1]] : -Infinity;
    let corner = false;
    for (let k = i; k <= j; k += 1) {
      if (s[k] - prev < r) continue;
      const whole = turnOver(k, reach), sign = Math.sign(whole);
      // the corner itself: the shortest stretch round k that holds three quarters of its turning
      let w = 1;
      while (w < reach && Math.abs(turnOver(k, w)) < Math.abs(whole) * 0.75) w += 1;
      const turn = Math.abs(turnOver(k, w));
      if (turn < CORNER_TURN || turn > LOOP_TURN || (2 * w * step) / turn > r) continue;
      // each side beyond it, as far as the stroke goes (up to 2.5 r): how fast it goes on turning the same way
      const before = Math.min(side, k - w), after = Math.min(side, n - 1 - k - w);
      if (Math.min(before, after) < Math.max(2, w * 1.5)) continue;
      const rate = turn / (2 * w);
      const beforeRate = Math.max(0, sign * (heading[k - w] - heading[k - w - before])) / before;
      const afterRate = Math.max(0, sign * (heading[k + w + after] - heading[k + w])) / after;
      if (beforeRate <= rate * ARM_RATE && afterRate <= rate * ARM_RATE) { corner = true; break; }
    }
    if (corner) {
      // the corner point is the middle of the hand's rounding: where the line r either side turns most
      let best = -1, bestTurn = 0;
      for (let k = i; k <= j; k += 1) {
        const t = s[k] - prev < r ? 0 : turnAt(pts, s, k, r, r);
        if (t > bestTurn) { best = k; bestTurn = t; }
      }
      if (best >= 0) corners.push(best);
    }
    i = j + 1;
  }
  return corners;
};
/**
 * A flick where the pen landed or lifted (a sharp turn in the first or last `hook` of the stroke) is cut off, as Illustrator's
 * Pencil does. A flick is a sharp point with a short straight tail; a small curl the hand meant to end on turns gradually,
 * so it is kept.
 */
const trimHooks = (pts: Pt[], r: number, hook: number, unit: number, keepStart: boolean): Pt[] => {
  const s = lengthsOf(pts), total = s[s.length - 1];
  if (total < hook * 4) return pts;
  const n = pts.length, heading = headings(pts), step = total / (n - 1);
  const w = Math.max(1, Math.round((unit * 3) / step)), side = Math.max(2, Math.round((unit * 6) / step));
  const at = (k: number) => heading[Math.max(0, Math.min(n - 1, k))];
  // A flick: a sharp turn (most of it within 3 screen px), a nearly straight tail after it, and the stroke just before it
  // (6 screen px) not already turning that way at that rate (the tight end of a spiral or a small curl turns on evenly).
  const flick = (i: number, tail: number, toEnd: boolean) => {
    const t = toEnd ? turnAt(pts, s, i, r, tail) : turnAt(pts, s, i, tail, r);
    if (t <= CORNER_TURN) return 0;
    const turn = at(i + w) - at(i - w), sign = Math.sign(turn), rate = Math.abs(turn) / (2 * w);
    const tailTurn = toEnd ? at(n - 1) - at(i + w) : at(i - w) - at(0);
    const len = Math.max(1, Math.min(side, toEnd ? i - w : n - 1 - i - w));
    const lead = toEnd ? at(i - w) - at(i - w - len) : at(i + w + len) - at(i + w);
    const sharpSpot = Math.abs(turn) >= t * 0.6, straightTail = Math.abs(tailTurn) <= Math.PI / 6;
    return sharpSpot && straightTail && Math.max(0, sign * lead) / len <= rate * ARM_RATE ? t : 0;
  };
  let start = 0, end = pts.length - 1, bestStart = CORNER_TURN, bestEnd = CORNER_TURN;
  for (let i = 1; !keepStart && i < pts.length - 1 && s[i] <= hook; i += 1) {
    if (s[i] < unit * 2) continue;
    const t = flick(i, s[i], false);
    if (t > bestStart) { bestStart = t; start = i; }
  }
  for (let i = pts.length - 2; i > 0 && total - s[i] <= hook; i -= 1) {
    if (total - s[i] < unit * 2) continue;
    const t = flick(i, total - s[i], true);
    if (t > bestEnd) { bestEnd = t; end = i; }
  }
  return pts.slice(start, end + 1);
};
/**
 * The hand's wobble ironed out: each point moves to the average of the points within `span` either side (a number, or one
 * per point), twice; the ends stay put.
 */
const smoothRun = (pts: Pt[], span: number | number[]): Pt[] => {
  let work = pts;
  for (let pass = 0; pass < 2; pass += 1) {
    const prev = work, n = prev.length;
    work = prev.map((p, i) => {
      const k = Math.min(typeof span === "number" ? span : span[i], i, n - 1 - i);
      if (!k) return p;
      let x = 0, y = 0;
      for (let j = i - k; j <= i + k; j += 1) { x += prev[j].x; y += prev[j].y; }
      return { x: x / (2 * k + 1), y: y / (2 * k + 1) };
    });
  }
  return work;
};
/**
 * The direction a stretch of stroke sets off in from its start (or, `fromEnd`, back from its end): seen from further along,
 * past the hand's rounding at a corner. A chord turns half as fast as a curve, so the turn between a near and a far chord is
 * carried back to the end.
 */
const endDirection = (pts: Pt[], s: number[], fromEnd: boolean, r: number): Pt => {
  const total = s[s.length - 1];
  const origin = fromEnd ? pts[pts.length - 1] : pts[0];
  const at = (d: number) => atLength(pts, s, fromEnd ? total - d : d);
  const d1 = Math.min(total / 3, r * 1.5), d2 = Math.min((total * 2) / 3, r * 3);
  const a1 = vSub(at(d1), origin), a2 = vSub(at(d2), origin);
  if (!vLen(a1)) return vUnit(vSub(fromEnd ? pts[0] : pts[pts.length - 1], origin));
  const ang1 = Math.atan2(a1.y, a1.x);
  let turn = Math.atan2(a2.y, a2.x) - ang1;
  while (turn > Math.PI) turn -= 2 * Math.PI;
  while (turn < -Math.PI) turn += 2 * Math.PI;
  const back = d2 > d1 ? Math.max(-0.35, Math.min(0.35, (turn * d1) / (d2 - d1))) : 0;
  return { x: Math.cos(ang1 - back), y: Math.sin(ang1 - back) };
};

/**
 * How far one curve may turn. A single curve can bend through a whole C within the tolerance, but not keep its roundness
 * (Illustrator puts a C on three or four points, a circle on four or five), so a stretch that turns further is split.
 */
const MAX_TURN = (120 * Math.PI) / 180;
/** How far the stroke turns between pts[from] and pts[to] (radians, both ways counted: an S turns twice), seen in steps of `step` on the ironed line. */
const netTurn = (pts: Pt[], s: number[], from: number, to: number, step: number) => {
  let total = 0, prev: number | null = null;
  for (let at = s[from]; at < s[to]; at += step) {
    const a = atLength(pts, s, at), b = atLength(pts, s, Math.min(s[to], at + step));
    if (vLen(vSub(b, a)) < 1e-9) continue;
    const ang = Math.atan2(b.y - a.y, b.x - a.x);
    if (prev != null) { let d = ang - prev; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; total += Math.abs(d); }
    prev = ang;
  }
  return total;
};

type Fitted = { b: Bz; from: number; to: number };
/** One curve for pts[from..to] with the given end directions, tried hard (re-parameterised) before giving up. */
const tryCubic = (pts: Pt[], from: number, to: number, t1: Pt, t2: Pt, err: number) => {
  const part = pts.slice(from, to + 1);
  let u = chordParams(part), b = genBezier(part, u, t1, t2), m = maxErr(part, b, u);
  if (m.worst >= err && m.worst < err * 64) {
    let best = { b, m };
    for (let k = 0; k < 24 && best.m.worst >= err; k += 1) {
      u = reparam(b, part, u); b = genBezier(part, u, t1, t2); m = maxErr(part, b, u);
      if (m.worst < best.m.worst) best = { b, m };
    }
    ({ b, m } = best);
  }
  return { b, worst: m.worst, split: from + m.split };
};
/** How far (squared) a curve over pts[from..to] may stray: one figure, or one that depends on the stretch (tighter where it bends tightly). */
type Allow = number | ((from: number, to: number) => number);
const allowed = (allow: Allow, from: number, to: number) => (typeof allow === "number" ? allow : allow(from, to));
const fitRange = (pts: Pt[], s: number[], from: number, to: number, t1: Pt, t2: Pt, allow: Allow, r: number, out: Fitted[]) => {
  if (to - from === 1) { const d = vLen(vSub(pts[to], pts[from])) / 3; out.push({ b: [pts[from], vAdd(pts[from], vMul(t1, d)), vAdd(pts[to], vMul(t2, d)), pts[to]], from, to }); return; }
  const err = allowed(allow, from, to);
  const fit = tryCubic(pts, from, to, t1, t2, err);
  const bends = netTurn(pts, s, from, to, r * 2) > MAX_TURN;
  if (fit.worst < err && !bends) { out.push({ b: fit.b, from, to }); return; }
  // too far from the stroke: split where it is furthest; too much of a bend for one curve: split halfway along
  let half = from;
  while (half < to && s[half] < (s[from] + s[to]) / 2) half += 1;
  const split = Math.min(to - 1, Math.max(from + 1, fit.worst < err ? half : fit.split));
  // the direction through the split point, seen a little either side (steadier than its two neighbours on a shaky line)
  const reach = Math.max(1e-6, Math.min(r, (s[split] - s[from]) / 2, (s[to] - s[split]) / 2));
  let centre = vUnit(vSub(atLength(pts, s, s[split] - reach), atLength(pts, s, s[split] + reach)));
  if (!vLen(centre)) centre = vUnit(vSub(pts[split - 1], pts[split + 1]));
  fitRange(pts, s, from, split, t1, centre, allow, r, out);
  fitRange(pts, s, split, to, vMul(centre, -1), t2, allow, r, out);
};
/** Fewer points: two neighbouring curves become one wherever one curve still follows the stroke closely enough. */
const mergeFitted = (pts: Pt[], s: number[], list: Fitted[], allow: Allow, r: number) => {
  let merged = true;
  while (merged && list.length > 1) {
    merged = false;
    for (let i = 0; i + 1 < list.length; i += 1) {
      const a = list[i], c = list[i + 1];
      const t1 = vUnit(vSub(a.b[1], a.b[0])), t2 = vUnit(vSub(c.b[2], c.b[3]));
      if (!vLen(t1) || !vLen(t2)) continue;
      const err = allowed(allow, a.from, c.to);
      const fit = tryCubic(pts, a.from, c.to, t1, t2, err);
      if (fit.worst < err && netTurn(pts, s, a.from, c.to, r * 2) <= MAX_TURN) { list.splice(i, 2, { b: fit.b, from: a.from, to: c.to }); merged = true; }
    }
  }
  return list;
};
/** Is the stretch a straight line (within the tolerance)? */
const isStraight = (pts: Pt[], tolerance: number) => {
  const a = pts[0], d = vSub(pts[pts.length - 1], a), len = vLen(d);
  if (!len) return false;
  for (let i = 1; i < pts.length - 1; i += 1) if (Math.abs((pts[i].x - a.x) * d.y - (pts[i].y - a.y) * d.x) / len > tolerance) return false;
  return true;
};
const turned = (v: Pt, a: number): Pt => ({ x: v.x * Math.cos(a) - v.y * Math.sin(a), y: v.x * Math.sin(a) + v.y * Math.cos(a) });
/** How well one curve with these end directions follows the stretch: the sum of its squared misses, and the worst one. */
const missOf = (pts: Pt[], u0: number[], t1: Pt, t2: Pt) => {
  let u = u0, b = genBezier(pts, u, t1, t2);
  for (let k = 0; k < 4; k += 1) { u = reparam(b, pts, u); b = genBezier(pts, u, t1, t2); }
  let sum = 0, worst = 0;
  for (let i = 0; i < pts.length; i += 1) { const d = vSub(bzAt(b, u[i]), pts[i]), e = vDot(d, d); sum += e; worst = Math.max(worst, e); }
  return { b, sum, worst };
};
/**
 * The end directions that let one curve follow the stretch best, searched for around the first guess (`t1`, `t2`): the
 * hand's rounding at a corner and a shaky start make any one guess a little off, and a little off is a visible bulge.
 */
const bestDirections = (pts: Pt[], t1: Pt, t2: Pt) => {
  const u0 = chordParams(pts);
  let a1 = 0, a2 = 0, best = missOf(pts, u0, t1, t2);
  for (let step = (10 * Math.PI) / 180; step > (0.4 * Math.PI) / 180; step /= 2) {
    for (let moved = true, rounds = 0; moved && rounds < 6; rounds += 1) {
      moved = false;
      for (const [d1, d2] of [[step, 0], [-step, 0], [0, step], [0, -step]]) {
        if (Math.abs(a1 + d1) > Math.PI / 4 || Math.abs(a2 + d2) > Math.PI / 4) continue;
        const next = missOf(pts, u0, turned(t1, a1 + d1), turned(t2, a2 + d2));
        if (next.sum < best.sum) { best = next; a1 += d1; a2 += d2; moved = true; }
      }
    }
  }
  return { t1: turned(t1, a1), t2: turned(t2, a2), b: best.b, worst: best.worst };
};
/** Curves through one stretch (no corners in it), as few as stay within the tolerance; `t1` / `t2` the first guess at its end directions. */
const fitStretch = (pts: Pt[], t1: Pt, t2: Pt, allow: Allow, r: number): Bz[] => {
  const s = lengthsOf(pts);
  if (pts.length > 3 && netTurn(pts, s, 0, pts.length - 1, r * 2) <= MAX_TURN) {
    const best = bestDirections(pts, t1, t2);
    if (best.worst < allowed(allow, 0, pts.length - 1)) return [best.b];
  }
  const run: Fitted[] = [];
  fitRange(pts, s, 0, pts.length - 1, t1, t2, allow, r, run);
  return mergeFitted(pts, s, run, allow, r).map((f) => f.b);
};

/**
 * Anchors (with handles) of curves through a freehand stroke, as Illustrator's Pencil makes them: the hand's wobble is
 * ironed out, sharp turns stay corner points (their two handles go their own ways), each stretch between them is a
 * smooth curve with as few points as fit (usually one), a straight stretch is a straight line, and a flick where the pen
 * landed or lifted is cut off. `tolerance` is how far, in layer units, the curve may stray; `unit` is one screen pixel in
 * layer units (corners and wobble are judged at screen size). `corners: false` rounds every turn and keeps the points as
 * given (Smooth); `hooks: false` keeps both ends exactly (a stroke that must start and end on a path), `"end"` trims
 * only a flick at the end (a stroke carrying a path on from its end).
 */
export const fitCurve = (points: Pt[], tolerance: number, options: { unit?: number; corners?: boolean; hooks?: boolean | "end" } = {}): DrawAnchor[] => {
  const unit = options.unit ?? 1;
  const gap = Math.min(0.5, unit * 0.75);
  let pts: Pt[] = [];
  for (const p of points) if (!pts.length || Math.hypot(p.x - pts[pts.length - 1].x, p.y - pts[pts.length - 1].y) > gap) pts.push(p);
  if (pts.length >= 2 && pts[pts.length - 1] !== points[points.length - 1]) pts[pts.length - 1] = points[points.length - 1]; // keep the exact end
  if (pts.length < 2) return [];
  if (pts.length === 2) return [cornerAnchor(pts[0].x, pts[0].y), cornerAnchor(pts[1].x, pts[1].y)];
  const r = Math.max(unit * 10, tolerance * 1.5);
  const err = Math.max(1e-4, tolerance * tolerance);
  const segs: Bz[] = [];
  if (options.corners === false) {
    const s = lengthsOf(pts);
    segs.push(...fitStretch(pts, endDirection(pts, s, false, unit * 3), endDirection(pts, s, true, unit * 3), err, r));
  } else {
    const step = unit * 1.5;
    pts = resample(pts, step);
    if (options.hooks !== false) pts = trimHooks(pts, r, unit * 12, unit, options.hooks === "end");
    if (pts.length < 3) return [cornerAnchor(pts[0].x, pts[0].y), cornerAnchor(pts[pts.length - 1].x, pts[pts.length - 1].y)];
    const s = lengthsOf(pts);
    const corners = findCorners(pts, s, r, step);
    const cuts = [0, ...corners, pts.length - 1];
    const span = Math.max(1, Math.round(Math.max(unit * 6, tolerance * 1.2) / step));
    for (let k = 0; k + 1 < cuts.length; k += 1) {
      const from = cuts[k], to = cuts[k + 1];
      // Everything is judged at the stretch's own size: a small curl may stray only a little (about 6% of its length,
      // never more than the tolerance), is looked at more closely, and is not ironed flat.
      const length = s[to] - s[from];
      const fine = Math.min(tolerance, Math.max(unit * 0.75, length * 0.06));
      const near = Math.min(r, Math.max(step * 2, length / 8));
      const raw = pts.slice(from, to + 1), rawS = lengthsOf(raw);
      // where the line bends tightly (radius R) the wobble is averaged over at most a third of R
      const look = Math.min(r, length / 4);
      const spans = raw.map((_, i) => {
        const bend = turnAt(raw, rawS, i, Math.min(look, rawS[i]), Math.min(look, length - rawS[i]));
        return bend < 1e-3 ? span : Math.min(span, Math.floor((look / bend / 3) / step));
      });
      let run = smoothRun(raw, spans);
      // the hand's rounding next to a corner is left out of the fit (at most a fifth of a short stretch)
      const rounding = Math.min(Math.ceil((r * 0.6) / step), Math.floor((to - from) / 5));
      const cutHead = k > 0 ? rounding : 0, cutTail = k + 2 < cuts.length ? rounding : 0;
      if (run.length - 2 > cutHead + cutTail + 2) run = [run[0], ...run.slice(1 + cutHead, run.length - 1 - cutTail), run[run.length - 1]];
      if (isStraight(run, Math.min(fine, unit * 1.5))) { segs.push([run[0], run[0], run[run.length - 1], run[run.length - 1]]); continue; }
      const rs = lengthsOf(run);
      // and where it bends tightly (radius R) a curve may stray at most a quarter of R
      const turning = headings(run), m = 3;
      const cap = run.map((_, i) => {
        const a = Math.max(0, i - m), b = Math.min(run.length - 1, i + m), bend = Math.abs(turning[b] - turning[a]);
        const radius = bend < 1e-6 ? Infinity : (rs[b] - rs[a]) / bend;
        return Math.max(unit * 0.75, Math.min(fine, radius / 4)) ** 2;
      });
      const allow = (a: number, b: number) => { let least = fine * fine; for (let i = a; i <= b; i += 1) least = Math.min(least, cap[i]); return Math.max(1e-4, least); };
      // (a short stretch's turning is followed at half the spacing, so a small hook is not taken for one curve's worth)
      segs.push(...fitStretch(run, endDirection(run, rs, false, near), endDirection(run, rs, true, near), allow, near < r ? near / 2 : near));
    }
  }
  const first = segs[0];
  const anchors: DrawAnchor[] = [{ x: first[0].x, y: first[0].y, inX: first[0].x, inY: first[0].y, outX: first[1].x, outY: first[1].y }];
  segs.forEach((b, i) => {
    const next = segs[i + 1];
    anchors.push({ x: b[3].x, y: b[3].y, inX: b[2].x, inY: b[2].y, outX: next ? next[1].x : b[3].x, outY: next ? next[1].y : b[3].y });
  });
  // A point between two curves that carry on almost in line is a smooth point (Illustrator puts no corner there).
  for (let i = 1; i < anchors.length - 1; i += 1) {
    const a = anchors[i], back = { x: a.x - a.inX, y: a.y - a.inY }, on = { x: a.outX - a.x, y: a.outY - a.y };
    const lb = vLen(back), lo = vLen(on);
    if (lb < 1e-9 || lo < 1e-9 || Math.acos(Math.max(-1, Math.min(1, vDot(back, on) / (lb * lo)))) >= ALMOST_IN_LINE) continue;
    const dir = vUnit(vAdd(vMul(back, 1 / lb), vMul(on, 1 / lo)));
    anchors[i] = { x: a.x, y: a.y, inX: a.x - dir.x * lb, inY: a.y - dir.y * lb, outX: a.x + dir.x * lo, outY: a.y + dir.y * lo };
  }
  return anchors;
};
/** Two curves meeting at less than this turn meet smoothly. */
const ALMOST_IN_LINE = (15 * Math.PI) / 180;

/**
 * A fitted stroke that ends where it began, as a closed path: the last anchor (on the first) is folded into the first. Where
 * the hand carried on round (no sharp turn there, like a circle) that point is a smooth point, its two handles in one line.
 */
export const closeFitted = (anchors: DrawAnchor[]): DrawAnchor[] => {
  if (anchors.length < 3) return anchors;
  const list = anchors.slice(0, -1);
  const end = anchors[anchors.length - 1], a = { ...list[0], inX: end.inX, inY: end.inY };
  const back = { x: a.x - a.inX, y: a.y - a.inY }, on = { x: a.outX - a.x, y: a.outY - a.y };
  const lb = vLen(back), lo = vLen(on);
  if (lb > 1e-9 && lo > 1e-9 && Math.acos(Math.max(-1, Math.min(1, vDot(back, on) / (lb * lo)))) < CORNER_TURN) {
    const dir = vUnit(vAdd(vMul(back, 1 / lb), vMul(on, 1 / lo)));
    a.inX = a.x - dir.x * lb; a.inY = a.y - dir.y * lb;
    a.outX = a.x + dir.x * lo; a.outY = a.y + dir.y * lo;
  }
  list[0] = a;
  return list;
};

const mirrorAnchor = (a: DrawAnchor): DrawAnchor => ({ x: a.x, y: a.y, inX: a.outX, inY: a.outY, outX: a.inX, outY: a.inY });
export const reversePath = (path: DrawPath): DrawPath => ({ ...path, anchors: path.anchors.slice().reverse().map(mirrorAnchor) });
/** Is the anchor an end of an open path (where Pen / Pencil carry the line on)? */
export const isEndAnchor = (path: DrawPath, index: number) => !path.closed && path.anchors.length >= 1 && (index === 0 || index === path.anchors.length - 1);

/** Carry an open path on from the end anchor `index` along a freehand stroke (the stroke is in the path's own units). */
export const continuePath = (path: DrawPath, index: number, stroke: Pt[], tolerance: number, unit = 1): DrawPath | null => {
  const base = index === 0 ? reversePath(path) : path;
  const end = base.anchors[base.anchors.length - 1];
  const fit = fitCurve([{ x: end.x, y: end.y }, ...stroke], tolerance, { unit, hooks: "end" });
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
export const reshapePath = (path: DrawPath, stroke: Pt[], tolerance: number, reach: number, unit = 1): DrawPath | null => {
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
  const fit = fitCurve(pts, tolerance, { unit, hooks: false });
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
    const fit = fitCurve(work, tolerance, { corners: false });
    return fit.length >= 2 ? { ...path, anchors: fit } : path;
  }
  const fit = fitCurve(work.concat([work[0]]), tolerance, { corners: false });
  if (fit.length < 3) return path;
  const end = fit[fit.length - 1];
  return { ...path, anchors: [{ ...fit[0], inX: end.inX, inY: end.inY }, ...fit.slice(1, -1)] };
};

/**
 * Illustrator's Smooth tool (Alt held with the Pencil or the Brush): only the stretch of the line the drag passes over is smoothed;
 * the rest keeps its points exactly. Start with the line as it is, feed the drag in with smoothAdd, and read smoothResult (always
 * worked from the line the drag began on, so going back and forth within one drag does not pile up; a second drag smooths more).
 * Units are the line's own; `unit` is one screen pixel in them.
 */
export type SmoothDrag = { path: DrawPath; unit: number; samples: Pt[][]; dist: Float64Array[] };
export const smoothStart = (path: DrawPath, unit: number): SmoothDrag => {
  const step = Math.max(1e-6, unit * 1.5);
  const samples: Pt[][] = [], dist: Float64Array[] = [];
  for (let i = 0; i < segmentCount(path); i += 1) {
    const [a, b] = seg(path, i);
    const curved = hasHandles(a) || hasHandles(b);
    const n = Math.max(1, Math.min(400, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / step) * (curved ? 2 : 1)));
    const list: Pt[] = [];
    for (let k = 0; k <= n; k += 1) { const t = k / n; list.push(curved ? pointAt(a, b, t) : { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }); }
    samples.push(list);
    dist.push(new Float64Array(list.length).fill(Infinity));
  }
  return { path, unit, samples, dist };
};
/** The drag moved from `from` to `to` (line units): every sample remembers how near the drag has come to it. */
export const smoothAdd = (drag: SmoothDrag, from: Pt, to: Pt) => {
  const dx = to.x - from.x, dy = to.y - from.y, len2 = dx * dx + dy * dy;
  drag.samples.forEach((list, i) => {
    const d = drag.dist[i];
    for (let k = 0; k < list.length; k += 1) {
      const p = list[k];
      const t = len2 ? Math.max(0, Math.min(1, ((p.x - from.x) * dx + (p.y - from.y) * dy) / len2)) : 0;
      const gap = Math.hypot(p.x - (from.x + dx * t), p.y - (from.y + dy * t));
      if (gap < d[k]) d[k] = gap;
    }
  });
};
/**
 * The line smoothed where the drag came within `radius` (fading out to 1.6 × radius). `level` 0 (a touch) to 4 (a lot): Pencil Tool
 * Options' Fidelity. Each touched run of segments is redrawn through a softened copy of itself between its two end points, which stay.
 */
export const smoothResult = (drag: SmoothDrag, radius: number, level: number): DrawPath => {
  const { path, unit } = drag;
  const n = drag.samples.length;
  if (!n) return path;
  const outer = radius * 1.6;
  const weight = (d: number) => (d <= radius ? 1 : d >= outer ? 0 : (outer - d) / (outer - radius));
  let touched = drag.dist.map((d) => d.some((x) => x < outer));
  if (!touched.some(Boolean)) return path;
  const lv = Math.max(0, Math.min(4, Math.round(level)));
  const reach = Math.max(1, Math.round((3 + lv * 3) / 1.5));
  const tolerance = unit * (1 + lv * 1.25);
  const soften = (pts: Pt[], w: number[], ring: boolean): Pt[] => {
    let work = pts;
    for (let pass = 0; pass < 2; pass += 1) {
      const prev = work, count = prev.length;
      work = prev.map((p, i) => {
        if (!w[i]) return p;
        const span = ring ? reach : Math.min(reach, i, count - 1 - i);
        if (!span) return p;
        let x = 0, y = 0;
        for (let j = -span; j <= span; j += 1) { const q = prev[(i + j + count) % count]; x += q.x; y += q.y; }
        x /= span * 2 + 1; y /= span * 2 + 1;
        return { x: p.x + (x - p.x) * w[i], y: p.y + (y - p.y) * w[i] };
      });
    }
    return work;
  };
  let anchors = path.anchors.map((a) => ({ ...a }));
  let samples = drag.samples, dist = drag.dist;
  if (path.closed && touched.every(Boolean)) {
    // The whole ring: smoothed all round and refitted closed.
    const pts: Pt[] = [], w: number[] = [];
    samples.forEach((list, i) => list.forEach((p, k) => { if (k < list.length - 1) { pts.push(p); w.push(weight(dist[i][k])); } }));
    const work = soften(pts, w, true);
    const fit = fitCurve(work.concat([work[0]]), tolerance, { unit, corners: false });
    if (fit.length < 3) return path;
    const end = fit[fit.length - 1];
    return { ...path, anchors: [{ ...fit[0], inX: end.inX, inY: end.inY }, ...fit.slice(1, -1)] };
  }
  if (path.closed && touched[n - 1]) {
    // A run on the closing segment: turn the ring so that it ends with an untouched segment (no run then wraps round).
    const r = touched.indexOf(false) + 1;
    const turn = <T,>(list: T[]) => list.slice(r).concat(list.slice(0, r));
    anchors = turn(anchors); samples = turn(samples); dist = turn(dist); touched = turn(touched);
  }
  // Runs of touched segments, last first, so the anchors before each run keep their places while it is replaced.
  const runs: Array<[number, number]> = [];
  for (let i = 0; i < n; i += 1) {
    if (!touched[i]) continue;
    if (runs.length && runs[runs.length - 1][1] === i - 1) runs[runs.length - 1][1] = i;
    else runs.push([i, i]);
  }
  for (const [first, last] of runs.reverse()) {
    const pts: Pt[] = [], w: number[] = [];
    for (let i = first; i <= last; i += 1) samples[i].forEach((p, k) => { if (i === first || k > 0) { pts.push(p); w.push(weight(dist[i][k])); } });
    w[0] = 0; w[w.length - 1] = 0; // the run's end points stay where they are
    const fit = fitCurve(soften(pts, w, false), tolerance, { unit, corners: false });
    if (fit.length < 2) continue;
    const startIndex = first, endIndex = (last + 1) % anchors.length;
    const start = anchors[startIndex], end = anchors[endIndex];
    const head: DrawAnchor = { ...start, outX: fit[0].outX - fit[0].x + start.x, outY: fit[0].outY - fit[0].y + start.y };
    const tailFit = fit[fit.length - 1];
    const tail: DrawAnchor = { ...end, inX: tailFit.inX - tailFit.x + end.x, inY: tailFit.inY - tailFit.y + end.y };
    const middle = fit.slice(1, -1);
    if (endIndex <= startIndex) continue; // cannot happen once the ring is turned
    anchors = [...anchors.slice(0, startIndex), head, ...middle, tail, ...anchors.slice(endIndex + 1)];
  }
  return { ...path, anchors };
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

// ---- Polygon, Star, Rectangle Grid and Line tools (Illustrator's tools of those names; Animate's PolyStar).
type Box = { x0: number; y0: number; x1: number; y1: number };
export const POLYGON_DEFAULTS: PolygonOptions = { sides: 6 };
export const STAR_DEFAULTS: StarOptions = { points: 5, inner: 38 };
export const GRID_DEFAULTS: GridOptions = { rows: 5, cols: 5 };
const clampInt = (value: number, low: number, high: number) => Math.max(low, Math.min(high, Math.round(Number.isFinite(value) ? value : low)));

/** A regular polygon of radius 1 about (0, 0) with a flat edge at the bottom (Illustrator: a hexagon has flat top and bottom, a pentagon a point up). */
const unitPolygon = (sides: number): Pt[] => {
  const n = clampInt(sides, 3, 100);
  return Array.from({ length: n }, (_, k) => { const a = Math.PI / 2 + Math.PI / n + (2 * Math.PI * k) / n; return { x: Math.cos(a), y: Math.sin(a) }; });
};
/** A star of outer radius 1 about (0, 0), its first point straight up; the inner points at `inner` % of the radius. */
const unitStar = (points: number, inner: number): Pt[] => {
  const n = clampInt(points, 3, 100), r = Math.max(1, Math.min(99, Number.isFinite(inner) ? inner : 38)) / 100;
  return Array.from({ length: n * 2 }, (_, k) => { const a = -Math.PI / 2 + (Math.PI * k) / n, radius = k % 2 ? r : 1; return { x: radius * Math.cos(a), y: radius * Math.sin(a) }; });
};
const boundsOf = (pts: Pt[]) => {
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
  return { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) };
};
/** The points stretched so their bounds fill the box exactly. */
const fitToBox = (pts: Pt[], box: Box): Pt[] => {
  const b = boundsOf(pts), lx = Math.min(box.x0, box.x1), ly = Math.min(box.y0, box.y1);
  const sx = Math.abs(box.x1 - box.x0) / Math.max(1e-9, b.maxX - b.minX), sy = Math.abs(box.y1 - box.y0) / Math.max(1e-9, b.maxY - b.minY);
  return pts.map((p) => ({ x: lx + (p.x - b.minX) * sx, y: ly + (p.y - b.minY) * sy }));
};
const closedCorners = (pts: Pt[]): DrawPath => ({ anchors: pts.map((p) => cornerAnchor(p.x, p.y)), closed: true });
const tooSmall = (box: Box) => Math.abs(box.x1 - box.x0) < 1e-6 || Math.abs(box.y1 - box.y0) < 1e-6;

/** The width ÷ height of the regular shape (what Shift keeps while dragging, so the polygon or star stays regular). */
export const polygonAspect = (options: PolygonOptions) => { const b = boundsOf(unitPolygon(options.sides)); return (b.maxX - b.minX) / (b.maxY - b.minY); };
export const starAspect = (options: StarOptions) => { const b = boundsOf(unitStar(options.points, options.inner)); return (b.maxX - b.minX) / (b.maxY - b.minY); };
/** The box of a regular polygon / star of this radius centred on a point (a click with the tool: Illustrator's Polygon / Star box). */
export const regularBox = (kind: "polygon" | "star", options: PolygonOptions | StarOptions, centre: Pt, radius: number): Box => {
  const pts = kind === "polygon" ? unitPolygon((options as PolygonOptions).sides) : unitStar((options as StarOptions).points, (options as StarOptions).inner);
  const b = boundsOf(pts);
  return { x0: centre.x + b.minX * radius, y0: centre.y + b.minY * radius, x1: centre.x + b.maxX * radius, y1: centre.y + b.maxY * radius };
};

/** The path of a polygon drawn in a box: all corner points, the polygon stretched to fill the box. */
export const polygonPaths = (box: Box, options: PolygonOptions): DrawPath[] => (tooSmall(box) ? [] : [closedCorners(fitToBox(unitPolygon(options.sides), box))]);
/** The path of a star drawn in a box: outer and inner corner points, stretched to fill the box. */
export const starPaths = (box: Box, options: StarOptions): DrawPath[] => (tooSmall(box) ? [] : [closedCorners(fitToBox(unitStar(options.points, options.inner), box))]);
/** A rectangular grid in a box: the frame (one closed rectangle, which takes the fill) and its dividers as open lines, evenly spaced. */
export const gridPaths = (box: Box, options: GridOptions): DrawPath[] => {
  if (tooSmall(box)) return [];
  const lx = Math.min(box.x0, box.x1), hx = Math.max(box.x0, box.x1), ly = Math.min(box.y0, box.y1), hy = Math.max(box.y0, box.y1);
  const rows = clampInt(options.rows, 0, 100), cols = clampInt(options.cols, 0, 100);
  const list: DrawPath[] = [closedCorners([{ x: lx, y: ly }, { x: hx, y: ly }, { x: hx, y: hy }, { x: lx, y: hy }])];
  const line = (a: Pt, b: Pt): DrawPath => ({ anchors: [cornerAnchor(a.x, a.y), cornerAnchor(b.x, b.y)], closed: false });
  for (let i = 1; i <= rows; i += 1) { const y = ly + ((hy - ly) * i) / (rows + 1); list.push(line({ x: lx, y }, { x: hx, y })); }
  for (let i = 1; i <= cols; i += 1) { const x = lx + ((hx - lx) * i) / (cols + 1); list.push(line({ x, y: ly }, { x, y: hy })); }
  return list;
};
/** A straight line from (x0, y0) to (x1, y1): two corner points, open. */
export const linePaths = (box: Box): DrawPath[] => (Math.hypot(box.x1 - box.x0, box.y1 - box.y0) < 1e-6 ? [] : [{ anchors: [cornerAnchor(box.x0, box.y0), cornerAnchor(box.x1, box.y1)], closed: false }]);

/** The box of a drag that keeps a width ÷ height (Shift with the Polygon / Star tool); Option draws it out from the press. */
export const aspectBox = (a: Pt, b: Pt, aspect: number | null, fromCentre: boolean): Box => {
  let dx = b.x - a.x, dy = b.y - a.y;
  if (aspect && aspect > 0) {
    // The bigger of the two ways the pointer went sets the size, the other follows the shape's proportions.
    const w = Math.max(Math.abs(dx), Math.abs(dy) * aspect), h = w / aspect;
    dx = Math.sign(dx || 1) * w; dy = Math.sign(dy || 1) * h;
  }
  return fromCentre ? { x0: a.x - dx, y0: a.y - dy, x1: a.x + dx, y1: a.y + dy } : { x0: a.x, y0: a.y, x1: a.x + dx, y1: a.y + dy };
};
/** A Line-tool drag: from the press to the pointer; Shift keeps it to 45° steps, Option draws it out both ways from the press (Illustrator). */
export const lineBox = (a: Pt, b: Pt, snap: boolean, fromCentre: boolean): Box => {
  let dx = b.x - a.x, dy = b.y - a.y;
  if (snap) {
    const length = Math.hypot(dx, dy), step = Math.PI / 4, angle = Math.round(Math.atan2(dy, dx) / step) * step;
    dx = length * Math.cos(angle); dy = length * Math.sin(angle);
    if (Math.abs(dx) < 1e-9) dx = 0;
    if (Math.abs(dy) < 1e-9) dy = 0;
  }
  return fromCentre ? { x0: a.x - dx, y0: a.y - dy, x1: a.x + dx, y1: a.y + dy } : { x0: a.x, y0: a.y, x1: a.x + dx, y1: a.y + dy };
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
 * Delete selected points with the segments that touch them, and selected segments (Illustrator's Delete with the Direct
 * Selection tool): what is left of the path splits into separate open paths.
 */
export const deleteAnchorsSplit = (path: DrawPath, indices: Set<number>, segments: Set<number> = new Set()): DrawPath[] => {
  const n = path.anchors.length;
  if (!indices.size && !segments.size) return [path];
  if (indices.size >= n) return [];
  let order = path.anchors.map((_, i) => i);
  if (path.closed) {
    // Start just after a cut, so every run of points left is in one piece.
    const first = order.find((i) => indices.has(i) || segments.has(i)) as number;
    order = [...order.slice(first + 1), ...order.slice(0, first + 1)];
  }
  const runs: DrawAnchor[][] = [];
  let run: DrawAnchor[] = [];
  const cut = () => { if (run.length) runs.push(run); run = []; };
  for (const i of order) {
    if (indices.has(i)) { cut(); continue; }
    run.push(path.anchors[i]);
    if (segments.has(i)) cut();
  }
  cut();
  return cutRuns(runs, false);
};

/** Delete one segment: an open path splits in two, a closed path opens there. */
export const deleteSegment = (path: DrawPath, index: number): DrawPath[] => deleteAnchorsSplit(path, new Set(), new Set([index]));

/**
 * Drag a segment with the Direct Selection tool: a straight one moves both its points; a curved one bends so the
 * spot that was grabbed (at t) follows the pointer (the two handles take the move, least change first; `together`: both
 * take the same move, so one of Animate's quadratic curves stays one curve instead of being cut into several).
 */
export const dragSegment = (path: DrawPath, index: number, t: number, dx: number, dy: number, together = false): DrawPath => {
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
  const k1 = together ? 1 / (w1 + w2) : w1 * k, k2 = together ? k1 : w2 * k;
  anchors[i] = { ...a, outX: a.outX + dx * k1, outY: a.outY + dy * k1 };
  anchors[j] = { ...anchors[j], inX: b.inX + dx * k2, inY: b.inY + dy * k2 };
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

/**
 * Join (⌘J, Illustrator's Object › Path › Join) for open paths given in one coordinate space:
 * one path is closed (its ends merge into one point when they touch); several are chained into one, each step
 * joining the two nearest free ends, with a straight segment between them, or merging them into one point when
 * they touch (within `touch`). The curves stay as they were; only the new segment is straight.
 */
export const joinOpenPaths = (paths: DrawPath[], touch = 0.5): DrawPath => {
  const noOut = (a: DrawAnchor): DrawAnchor => ({ ...a, outX: a.x, outY: a.y });
  const noIn = (a: DrawAnchor): DrawAnchor => ({ ...a, inX: a.x, inY: a.y });
  const merge = (end: DrawAnchor, start: DrawAnchor): DrawAnchor => ({ x: end.x, y: end.y, inX: end.inX, inY: end.inY, outX: start.outX - start.x + end.x, outY: start.outY - start.y + end.y });
  if (paths.length === 1) {
    const anchors = paths[0].anchors.slice();
    const first = anchors[0], last = anchors[anchors.length - 1];
    if (anchors.length > 2 && Math.hypot(first.x - last.x, first.y - last.y) <= touch) anchors.splice(0, 1, merge(last, first)), anchors.pop();
    else anchors.splice(0, 1, noIn(first)), anchors.splice(anchors.length - 1, 1, noOut(anchors[anchors.length - 1]));
    return { anchors, closed: true };
  }
  let current = paths[0];
  const rest = paths.slice(1);
  while (rest.length) {
    let best = { distance: Infinity, other: 0, fromStart: false, toEnd: false };
    const ends = (path: DrawPath) => [path.anchors[0], path.anchors[path.anchors.length - 1]];
    const [cs, ce] = ends(current);
    rest.forEach((path, other) => {
      const [os, oe] = ends(path);
      for (const [fromStart, a] of [[true, cs], [false, ce]] as const)
        for (const [toEnd, b] of [[false, os], [true, oe]] as const) {
          const distance = Math.hypot(a.x - b.x, a.y - b.y);
          if (distance < best.distance) best = { distance, other, fromStart, toEnd };
        }
    });
    const head = best.fromStart ? reversePath(current) : current;
    const tail = best.toEnd ? reversePath(rest[best.other]) : rest[best.other];
    rest.splice(best.other, 1);
    const touching = best.distance <= touch;
    current = {
      closed: false,
      anchors: touching
        ? [...head.anchors.slice(0, -1), merge(head.anchors[head.anchors.length - 1], tail.anchors[0]), ...tail.anchors.slice(1)]
        : [...head.anchors.slice(0, -1), noOut(head.anchors[head.anchors.length - 1]), noIn(tail.anchors[0]), ...tail.anchors.slice(1)],
    };
  }
  return current;
};

/**
 * What Copy takes of a drawing picked with Direct Selection (Illustrator): a drawing picked with none of its points or segments, whole;
 * otherwise the segments picked themselves and, for each solid (picked) point, the two segments it joins, as open paths (a closed path
 * all of whose segments are taken stays closed). Their end points keep only the handles inside. Open points between take nothing.
 */
export function copiedPieces(paths: DrawPath[], picked: (p: number, i: number) => boolean, segment: (p: number, i: number) => boolean): DrawPath[] {
  const anyPicked = paths.some((path, p) => path.anchors.some((_, i) => picked(p, i) || segment(p, i)));
  if (!anyPicked) return paths.map((path) => ({ closed: path.closed, anchors: path.anchors.map((a) => ({ ...a })) }));
  const out: DrawPath[] = [];
  paths.forEach((path, p) => {
    const n = path.anchors.length;
    if (n < 2) return;
    if (path.anchors.every((_, i) => picked(p, i))) { out.push({ closed: path.closed, anchors: path.anchors.map((a) => ({ ...a })) }); return; }
    const count = path.closed ? n : n - 1;
    // Illustrator: a solid (picked) point takes both segments it joins; a segment picked itself is taken alone. Open points take nothing.
    const span = new Set<number>();
    path.anchors.forEach((_, i) => {
      if (!picked(p, i)) return;
      if (i < count) span.add(i); // the segment from this point on
      if (i > 0) span.add(i - 1); else if (path.closed) span.add(n - 1); // the segment into it
    });
    const on = (i: number) => segment(p, i) || span.has(i);
    if (path.closed && Array.from({ length: count }, (_, i) => i).every(on)) { out.push({ closed: true, anchors: path.anchors.map((a) => ({ ...a })) }); return; }
    // A closed path is walked from a segment that is not picked, so a run over its start stays one piece.
    const start = path.closed ? Math.max(0, Array.from({ length: count }, (_, i) => i).find((i) => !on(i)) ?? 0) + 1 : 0;
    let run: number[] = [];
    const flush = () => {
      if (!run.length) return;
      const anchors = [...run.map((i) => ({ ...path.anchors[i % n] })), { ...path.anchors[(run[run.length - 1] + 1) % n] }];
      const first = anchors[0], last = anchors[anchors.length - 1];
      first.inX = first.x; first.inY = first.y;
      last.outX = last.x; last.outY = last.y;
      out.push({ closed: false, anchors });
      run = [];
    };
    for (let k = 0; k < count; k += 1) {
      const i = (start + k) % n;
      if (i >= count) { flush(); continue; }
      if (on(i)) run.push(i); else flush();
    }
    flush();
  });
  return out;
}

/**
 * Scissors (C, Illustrator): a path cut on segment `index` at curve position `t` (a point is added there, the curve keeping its shape),
 * or at the point itself when the cut lands on one. An open path becomes two open paths that meet there; a closed path opens there (one
 * open path starting and ending at the cut). Cutting the end of an open path changes nothing (the same path back).
 */
export const cutPath = (path: DrawPath, index: number, t: number): DrawPath[] => {
  const n = path.anchors.length;
  if (n < 2) return [path];
  let list: DrawPath, at: number;
  if (t <= 0.02) { list = path; at = index; }
  else if (t >= 0.98) { list = path; at = (index + 1) % n; }
  else { list = insertAnchor(path, index, t); at = index + 1; }
  const anchors = list.anchors.map((a) => ({ ...a }));
  const startOpen = (a: DrawAnchor): DrawAnchor => ({ ...a, inX: a.x, inY: a.y });
  const endOpen = (a: DrawAnchor): DrawAnchor => ({ ...a, outX: a.x, outY: a.y });
  if (path.closed) {
    const run = [...anchors.slice(at), ...anchors.slice(0, at + 1)];
    run[0] = startOpen(run[0]);
    run[run.length - 1] = endOpen(run[run.length - 1]);
    return [{ ...list, anchors: run, closed: false }];
  }
  if (at <= 0 || at >= anchors.length - 1) return [path];
  const first = anchors.slice(0, at + 1), second = anchors.slice(at);
  first[first.length - 1] = endOpen(first[first.length - 1]);
  second[0] = startOpen(second[0]);
  return [{ ...list, anchors: first, closed: false }, { ...list, anchors: second, closed: false }];
};
