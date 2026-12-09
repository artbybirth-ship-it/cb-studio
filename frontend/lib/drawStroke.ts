import type { ArrowHead, BrushKind, BrushTip, DrawPath, StrokeProfile } from "@/types";
import { hasHandles, pathD } from "./drawing";

/**
 * How a drawing layer is painted (Stroke panel): its fill, then its line with a width shape
 * (profile), cap, corner, dashes and arrowheads. Plain geometry with no React: StageCanvas draws the
 * shapes this returns, and so does the video renderer (public/render-harness.html, through
 * public/vendor/cb-native.js), so the canvas and the MP4 match.
 *
 * A uniform line is an ordinary SVG stroke. Any other line is drawn as its outline, filled: the centre
 * line is sampled, each sample pushed out to both sides by half the width there, with the ends shaped
 * by the cap (dashes are separate outlines, one per dash). Drawings from before Cap and Corner may have
 * a Round edge instead, and keep the look it gave them until a cap or corner is picked (plainEnds).
 */

export const STROKE_PROFILES: { id: StrokeProfile; label: string }[] = [
  { id: "uniform", label: "Uniform" },
  { id: "taperBoth", label: "Pointy both ends" },
  { id: "taperStart", label: "Pointy start" },
  { id: "taperEnd", label: "Pointy end" },
];
export type StrokeCap = "butt" | "round" | "square";
export type StrokeJoin = "miter" | "round" | "bevel";
/** The Stroke panel's Cap and Corner (Illustrator's). */
export const STROKE_CAPS: { id: StrokeCap; label: string }[] = [
  { id: "butt", label: "Flat cap: the line stops at its end point" }, { id: "round", label: "Round cap" }, { id: "square", label: "Square cap: the line runs past its end point" },
];
export const STROKE_JOINS: { id: StrokeJoin; label: string }[] = [
  { id: "miter", label: "Sharp corner" }, { id: "round", label: "Round corner" }, { id: "bevel", label: "Cut-off corner (bevel)" },
];
/** Round edge (older drawings) is a % of the weight; 50 % makes the ends fully round. */
const ROUND_MAX = 50;

export const ARROWHEADS: { id: ArrowHead; label: string }[] = [
  { id: "none", label: "None" },
  { id: "arrow", label: "Arrow" },
  { id: "open", label: "Open arrow" },
  { id: "barbed", label: "Barbed arrow" },
  { id: "half", label: "Half arrow" },
  { id: "circle", label: "Circle" },
  { id: "ring", label: "Circle outline" },
  { id: "square", label: "Square" },
  { id: "diamond", label: "Diamond" },
  { id: "bar", label: "Bar" },
];

export type StrokeStyle = {
  /** Set on a Circle-tool drawing: its open arcs are not filled. */
  oval?: unknown;
  fillColor?: string;
  strokeColor?: string;
  strokeWidth?: number;
  strokeCap?: StrokeCap;
  strokeJoin?: StrokeJoin;
  strokeDash?: number;
  strokeGap?: number;
  strokeDash2?: number;
  strokeGap2?: number;
  strokeProfile?: StrokeProfile;
  strokeRound?: number;
  arrowStart?: ArrowHead;
  arrowEnd?: ArrowHead;
  brushKind?: BrushKind;
  brushTip?: BrushTip;
};
/** One SVG <path>: filled, or (stroke set) an ordinary stroke; brushes also use opacity. */
export type DrawShape = { d: string; fill: string; stroke?: string; strokeWidth?: number; dash?: string; cap?: StrokeCap; join?: StrokeJoin; opacity?: number };
/** Illustrator's miter limit: a corner sharper than about 11° is cut square instead of running out to a long spike. */
export const MITER_LIMIT = 10;

const isTapered = (style: StrokeStyle) => (style.strokeProfile || "uniform") !== "uniform";
/** The cap as drawn; null: an older drawing's Round edge that no cap looks like. */
export const capOf = (style: StrokeStyle): StrokeCap | null => {
  if (style.strokeRound == null) return style.strokeCap ?? "round";
  return style.strokeRound <= 0 ? "butt" : style.strokeRound >= ROUND_MAX && !isTapered(style) ? "round" : null;
};
/** The corner as drawn: an older line drawn as an outline always had round ones. */
export const joinOf = (style: StrokeStyle): StrokeJoin =>
  style.strokeRound != null && (isTapered(style) || !capOf(style)) ? "round" : style.strokeJoin ?? "round";
/** An older drawing's Round edge becomes the cap and corner nearest to it (before one of them is picked). */
export function plainEnds(item: StrokeStyle) {
  if (item.strokeRound == null) return;
  const cap = capOf(item) ?? (item.strokeRound * 2 >= ROUND_MAX ? "round" : "butt"), join = joinOf(item);
  delete item.strokeRound;
  item.strokeCap = cap;
  item.strokeJoin = join;
}

/** The dash pattern (dash, gap[, dash, gap]), or null for a solid line. A gap of 0 is as long as its dash. */
export const dashPattern = (style: StrokeStyle): number[] | null => {
  if (style.strokeDash == null) return null;
  const d1 = Math.max(0, style.strokeDash || 0), g1 = Math.max(0, style.strokeGap || 0) || d1;
  if (!d1 && !g1) return null;
  const d2 = Math.max(0, style.strokeDash2 || 0), g2 = Math.max(0, style.strokeGap2 || 0) || d2;
  return d2 || g2 ? [d1, g1, d2, g2] : [d1, g1];
};

// ---- width profiles: the share of the weight at each point along the line (u = 0 start … 1 end)
const TAPER = 0.28; // how much of the line a taper takes ("pen.pdf": 29 of 104.6)
const easeTaper = (v: number) => 1 - Math.pow(1 - Math.max(0, Math.min(1, v)), 2.5); // flat into the line, pointed at the tip
export const profileAt = (profile: StrokeProfile, u: number) => {
  let f = 1;
  if ((profile === "taperBoth" || profile === "taperStart") && u < TAPER) f = Math.min(f, easeTaper(u / TAPER));
  if ((profile === "taperBoth" || profile === "taperEnd") && u > 1 - TAPER) f = Math.min(f, easeTaper((1 - u) / TAPER));
  return f;
};

// ---- sampling the centre line
type Pt = { x: number; y: number };
/** `out`: a sharp corner's point, where the outside edge (left 1, right −1) is pushed out `by` times as far. */
type Sample = { x: number; y: number; tx: number; ty: number; s: number; out?: { side: 1 | -1; by: number } };
const bez = (p0: number, p1: number, p2: number, p3: number, t: number) => { const u = 1 - t; return u * u * u * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t * p3; };
const bezD = (p0: number, p1: number, p2: number, p3: number, t: number) => { const u = 1 - t; return 3 * u * u * (p1 - p0) + 6 * u * t * (p2 - p1) + 3 * t * t * (p3 - p2); };
const unit = (x: number, y: number): Pt | null => { const l = Math.hypot(x, y); return l > 1e-9 ? { x: x / l, y: y / l } : null; };

/** Points along the path about `step` apart, each with its direction and distance along the line; at a corner the direction turns on the spot (as `join` has it). */
function sampleLine(path: DrawPath, step: number, join: StrokeJoin = "round"): Sample[] {
  const list = path.anchors, out: Sample[] = [];
  const count = path.closed ? list.length : list.length - 1;
  let s = 0;
  let last: Pt | null = null; // the direction the line arrived with
  let first: Pt | null = null;
  const push = (x: number, y: number, t: Pt, corner?: Sample["out"]) => {
    const prev = out[out.length - 1];
    if (prev) s += Math.hypot(x - prev.x, y - prev.y);
    out.push({ x, y, tx: t.x, ty: t.y, s, ...(corner ? { out: corner } : {}) });
  };
  const turnTo = (to: Pt) => { // turn from the arriving direction to `to` where the line is
    const at = out[out.length - 1];
    if (!at || !last) return;
    const turn = Math.atan2(last.x * to.y - last.y * to.x, last.x * to.x + last.y * to.y);
    if (Math.abs(turn) < 0.02) return;
    if (join !== "round") {
      const by = 1 / Math.max(1e-9, Math.cos(turn / 2)), half = unit(last.x + to.x, last.y + to.y);
      if (join === "miter" && by <= MITER_LIMIT && half) push(at.x, at.y, half, { side: turn > 0 ? -1 : 1, by });
      push(at.x, at.y, to);
      return;
    }
    const steps = Math.ceil(Math.abs(turn) / (Math.PI / 16));
    for (let k = 1; k <= steps; k += 1) {
      const a = (turn * k) / steps, c = Math.cos(a), sn = Math.sin(a);
      push(at.x, at.y, { x: last.x * c - last.y * sn, y: last.x * sn + last.y * c });
    }
  };
  for (let i = 0; i < count; i += 1) {
    const a = list[i], b = list[(i + 1) % list.length];
    const curved = hasHandles(a) || hasHandles(b);
    const xs = [a.x, a.outX, b.inX, b.x], ys = [a.y, a.outY, b.inY, b.y];
    const chord = unit(b.x - a.x, b.y - a.y);
    const length = curved ? Math.hypot(xs[1] - xs[0], ys[1] - ys[0]) + Math.hypot(xs[2] - xs[1], ys[2] - ys[1]) + Math.hypot(xs[3] - xs[2], ys[3] - ys[2]) : Math.hypot(b.x - a.x, b.y - a.y);
    if (length < 1e-6) continue; // a segment with no length adds nothing
    const dirAt = (t: number): Pt => {
      if (!curved) return chord as Pt;
      const d = unit(bezD(xs[0], xs[1], xs[2], xs[3], t), bezD(ys[0], ys[1], ys[2], ys[3], t));
      if (d) return d;
      // A handle on its own anchor: the curve leaves toward the next control point.
      return (t < 0.5 ? unit(xs[2] - xs[0], ys[2] - ys[0]) || unit(xs[3] - xs[0], ys[3] - ys[0]) : unit(xs[3] - xs[1], ys[3] - ys[1]) || unit(xs[3] - xs[0], ys[3] - ys[0])) || last || { x: 1, y: 0 };
    };
    const start = dirAt(0);
    if (!out.length) { push(a.x, a.y, start); first = start; } else turnTo(start);
    const n = Math.max(1, Math.min(400, Math.ceil(length / step)));
    for (let k = 1; k <= n; k += 1) {
      const t = k / n;
      push(curved ? bez(xs[0], xs[1], xs[2], xs[3], t) : a.x + (b.x - a.x) * t, curved ? bez(ys[0], ys[1], ys[2], ys[3], t) : a.y + (b.y - a.y) * t, dirAt(t));
    }
    last = dirAt(1);
  }
  if (path.closed && first && out.length > 1) turnTo(first);
  return out;
}

/** The sample at distance `s` (between two samples: on the straight line joining them). `cursor.i` only moves forward. */
function sampleAt(pts: Sample[], s: number, cursor: { i: number }): Sample {
  while (cursor.i < pts.length - 2 && pts[cursor.i + 1].s <= s) cursor.i += 1;
  const p = pts[cursor.i], q = pts[cursor.i + 1];
  if (!q || q.s - p.s <= 1e-9) return { x: p.x, y: p.y, tx: p.tx, ty: p.ty, s };
  const k = Math.max(0, Math.min(1, (s - p.s) / (q.s - p.s)));
  const dir = unit(q.x - p.x, q.y - p.y) || { x: p.tx, y: p.ty };
  return { x: p.x + (q.x - p.x) * k, y: p.y + (q.y - p.y) * k, tx: dir.x, ty: dir.y, s };
}

const num = (v: number) => String(Math.round(v * 100) / 100);
const xy = (x: number, y: number) => `${num(x)} ${num(y)}`;

/**
 * An end of the outline: from the left edge round the front to the right edge (`t` points out of the
 * line, `h` is half the width there). Its corners are rounded by `rc` and it reaches `rc` past the end:
 * rc 0 is a flat end, rc = h a half circle; "square" reaches h past it with its corners kept.
 */
function endCap(x: number, y: number, t: Pt, h: number, rc: number | "square"): string {
  const nx = -t.y, ny = t.x; // left of the direction
  if (rc === "square") {
    if (h < 0.005) return "";
    return ` L${xy(x + (nx + t.x) * h, y + (ny + t.y) * h)} L${xy(x + (t.x - nx) * h, y + (t.y - ny) * h)} L${xy(x - nx * h, y - ny * h)}`;
  }
  if (rc < 0.005 || h < 0.005) return ` L${xy(x - nx * h, y - ny * h)}`;
  const r = Math.min(rc, h), inner = h - r;
  const c1x = x + nx * inner, c1y = y + ny * inner, c2x = x - nx * inner, c2y = y - ny * inner;
  const sweep = nx * t.y - ny * t.x > 0 ? 1 : 0;
  let d = ` A${num(r)} ${num(r)} 0 0 ${sweep} ${xy(c1x + t.x * r, c1y + t.y * r)}`;
  if (inner > 0.005) d += ` L${xy(c2x + t.x * r, c2y + t.y * r)}`;
  return `${d} A${num(r)} ${num(r)} 0 0 ${sweep} ${xy(c2x - nx * r, c2y - ny * r)}`;
}

type Width = (s: number) => number;
type Ends = (s: number) => number | "square";
/** How far the two edges are from the line at a sample (a sharp corner's outside further). */
const edges = (p: Sample, width: Width) => {
  const h = width(p.s) / 2;
  return { l: p.out?.side === 1 ? h * p.out.by : h, r: p.out?.side === -1 ? h * p.out.by : h };
};

/** The outline of the line from distance a to b, with its two ends shaped (endAt: how an end at that distance is, see endCap). */
function ribbon(pts: Sample[], a: number, b: number, width: Width, endAt: Ends, cursor: { i: number }): string {
  const head = sampleAt(pts, a, cursor);
  const from = cursor.i;
  const end = { i: from };
  const tail = sampleAt(pts, b, end);
  const run = [head];
  for (let j = from + 1; j < pts.length && pts[j].s < b; j += 1) if (pts[j].s > a) run.push(pts[j]);
  run.push(tail);
  cursor.i = end.i; // the next dash starts further along
  const left: string[] = [], right: string[] = [];
  for (const p of run) {
    const { l, r } = edges(p, width);
    left.push(xy(p.x - p.ty * l, p.y + p.tx * l));
    right.push(xy(p.x + p.ty * r, p.y - p.tx * r));
  }
  const hb = width(b) / 2, ha = width(a) / 2;
  const shaped = (s: number, h: number) => { const rc = endAt(s); return rc === "square" ? rc : Math.min(rc, h); };
  let d = `M${left.join(" L")}`;
  d += endCap(tail.x, tail.y, { x: tail.tx, y: tail.ty }, hb, shaped(b, hb));
  d += ` L${right.reverse().join(" L")}`;
  d += endCap(head.x, head.y, { x: -head.tx, y: -head.ty }, ha, shaped(a, ha));
  return `${d}Z`;
}

/** A closed line's outline: its outer and inner edges, drawn opposite ways so the middle stays empty. */
function ring(pts: Sample[], width: Width): string {
  const left: string[] = [], right: string[] = [];
  for (const p of pts) {
    const { l, r } = edges(p, width);
    left.push(xy(p.x - p.ty * l, p.y + p.tx * l));
    right.push(xy(p.x + p.ty * r, p.y - p.tx * r));
  }
  return `M${left.join(" L")}Z M${right.reverse().join(" L")}Z`;
}

const outlineCache = new Map<string, string>();
/** The filled outline of a path's line: its width shape, ends (a cap, or an older drawing's Round edge in %), corners and dashes. */
function lineOutline(path: DrawPath, weight: number, profile: StrokeProfile, ends: StrokeCap | number, join: StrokeJoin, dashes: number[] | null): string {
  const key = JSON.stringify([path, weight, profile, ends, join, dashes]);
  const hit = outlineCache.get(key);
  if (hit != null) return hit;
  const pts = sampleLine(path, 1.2, join);
  let d = "";
  if (pts.length >= 2) {
    const length = pts[pts.length - 1].s;
    const fraction = typeof ends === "number" ? Math.max(0, Math.min(ROUND_MAX, ends)) / 100 : 0;
    // A cap shapes every end as wide as the line is there, so a pointed end stays pointed.
    // Round edge on a uniform line rounds its ends (and its dashes' ends) by that share of the weight: 50 % is a half circle.
    // On a tapered line it rounds the tips: a tip is half the Round edge wide, ending in a half circle ("pen.pdf": 10 % is a
    // tiny blunt tip); its flat end and its dashes stay square.
    const tip = fraction / 2;
    const width: Width = (s) => weight * Math.max(profileAt(profile, length > 0 ? s / length : 0), tip);
    const tapersStart = profile === "taperBoth" || profile === "taperStart", tapersEnd = profile === "taperBoth" || profile === "taperEnd";
    const endAt: Ends = (s) => {
      if (typeof ends === "string") return ends === "square" ? "square" : ends === "round" ? width(s) / 2 : 0;
      if ((tapersStart && s <= 1e-6) || (tapersEnd && s >= length - 1e-6)) return fraction > 0 ? width(s) / 2 : 0;
      return profile === "uniform" ? fraction * weight : 0;
    };
    if (!dashes) d = path.closed ? ring(pts, width) : ribbon(pts, 0, length, width, endAt, { i: 0 });
    else {
      const parts: string[] = [], cursor = { i: 0 };
      const dots = typeof ends === "string" ? ends !== "butt" : profile === "uniform" && fraction > 0; // a dash of 0 is a dot only when its ends reach past it
      for (let s = 0, k = 0; s <= length && parts.length < 5000; k += 2) {
        const dash = dashes[k % dashes.length], gap = dashes[(k + 1) % dashes.length];
        if (dash > 0 || dots) parts.push(ribbon(pts, s, Math.min(length, s + dash), width, endAt, cursor));
        s += dash + gap;
      }
      d = parts.join(" ");
    }
  }
  if (outlineCache.size > 200) outlineCache.delete(outlineCache.keys().next().value as string);
  outlineCache.set(key, d);
  return d;
}

// ---- arrowheads: drawn in a frame where x runs out of the line's end and y to its left, in units of
// the weight (never smaller than 1); the end of the line is the origin, and the tip reaches past it.
type ArrowPart = { pts?: number[]; circle?: [number, number, number]; outline?: boolean };
const ARROW_PARTS: Record<Exclude<ArrowHead, "none">, ArrowPart[]> = {
  arrow: [{ pts: [5, 0, -2, 3, -2, -3] }],
  open: [{ pts: [-2, 3, 4, 0, -2, -3], outline: true }],
  barbed: [{ pts: [5, 0, -2.5, 3.5, -0.6, 0, -2.5, -3.5] }],
  half: [{ pts: [5, 0, -2, -3.4, -1, 0] }],
  circle: [{ circle: [0, 0, 2.6] }],
  ring: [{ circle: [2.6, 0, 2.1], outline: true }],
  square: [{ pts: [-2.3, -2.3, 2.3, -2.3, 2.3, 2.3, -2.3, 2.3] }],
  diamond: [{ pts: [3.2, 0, 0, 3, -3.2, 0, 0, -3] }],
  bar: [{ pts: [-0.6, -3.5, 0.6, -3.5, 0.6, 3.5, -0.6, 3.5] }],
};
/** How far an arrowhead can reach from the end of the line, in its units. */
const ARROW_REACH = 6;

function arrowShapes(kind: ArrowHead | undefined, x: number, y: number, t: Pt, weight: number, colour: string): DrawShape[] {
  if (!kind || kind === "none" || !ARROW_PARTS[kind]) return [];
  const k = Math.max(weight, 1);
  const nx = -t.y, ny = t.x;
  const at = (u: number, v: number) => xy(x + (t.x * u + nx * v) * k, y + (t.y * u + ny * v) * k);
  return ARROW_PARTS[kind].map((part): DrawShape => {
    let d: string;
    if (part.circle) {
      const [cu, cv, r] = part.circle;
      d = `M${at(cu - r, cv)} A${num(r * k)} ${num(r * k)} 0 1 0 ${at(cu + r, cv)} A${num(r * k)} ${num(r * k)} 0 1 0 ${at(cu - r, cv)}Z`;
    } else {
      const p = part.pts as number[];
      const pairs: string[] = [];
      for (let i = 0; i < p.length; i += 2) pairs.push(at(p[i], p[i + 1]));
      d = `M${pairs.join(" L")}${part.outline ? "" : "Z"}`;
    }
    return part.outline ? { d, fill: "none", stroke: colour, strokeWidth: weight, cap: "round" } : { d, fill: colour };
  });
}

/** The end directions of an open path (pointing out of the line at each end), from its first and last samples. */
function endDirections(path: DrawPath): { start: Pt; end: Pt } | null {
  const pts = sampleLine(path, 4);
  if (pts.length < 2) return null;
  const a = pts[0], b = pts[pts.length - 1];
  return { start: { x: -a.tx, y: -a.ty }, end: { x: b.tx, y: b.ty } };
}

// ---- brushes (Brush tool). A brushed line is painted as bands: outlines whose width and sideways shift
// change along the line. The tip sets the width (small / large round, a flat nib held at the design's
// 39° slant, a round that tapers); the brush sets how the bands look. Noise is seeded from the line's
// own shape, so a line looks the same every time it is drawn (canvas, previews and MP4 alike).
const NIB_ANGLE = (-39.16 * Math.PI) / 180; // "brush.svg": the flat tip's ellipse is turned -39.16°

const noise1D = (seed: number) => {
  const rnd = (i: number) => { const v = Math.sin(i * 127.1 + seed * 311.7) * 43758.5453; return v - Math.floor(v); };
  return (x: number) => { const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f); return rnd(i) * (1 - u) + rnd(i + 1) * u; };
};

/** The full tip width at a sample (u: 0 start … 1 end). */
const tipWidth = (tip: BrushTip, weight: number, p: Sample, u: number) => {
  if (tip === "roundLarge") return weight * 2;
  if (tip === "flat") return weight * 2 * (0.16 + 0.84 * Math.abs(Math.sin(Math.atan2(p.ty, p.tx) - NIB_ANGLE)));
  if (tip === "tapered") return weight * Math.max(profileAt("taperBoth", u), 0.05);
  return weight;
};

/** A band: left edge at shift + half, right edge at shift − half (to the left of the direction), ends rounded or square. */
function band(pts: Sample[], shift: number[], half: number[], from = 0, to = pts.length - 1, round = true): string {
  if (to - from < 1) return "";
  const left: string[] = [], right: string[] = [];
  for (let i = from; i <= to; i += 1) {
    const p = pts[i], nx = -p.ty, ny = p.tx, h = Math.max(0, half[i]), o = shift[i];
    left.push(xy(p.x + nx * (o + h), p.y + ny * (o + h)));
    right.push(xy(p.x + nx * (o - h), p.y + ny * (o - h)));
  }
  const a = pts[from], b = pts[to];
  const ca = { x: a.x - a.ty * shift[from], y: a.y + a.tx * shift[from] }, cb = { x: b.x - b.ty * shift[to], y: b.y + b.tx * shift[to] };
  const ha = Math.max(0, half[from]), hb = Math.max(0, half[to]);
  return `M${left.join(" L")}${endCap(cb.x, cb.y, { x: b.tx, y: b.ty }, hb, round ? hb : 0)} L${right.reverse().join(" L")}${endCap(ca.x, ca.y, { x: -a.tx, y: -a.ty }, ha, round ? ha : 0)}Z`;
}

/** Runs of samples where `on` holds (at least `min` long): the brush's stray hairs. */
function runs(count: number, on: (i: number) => boolean, min = 4): [number, number][] {
  const out: [number, number][] = [];
  let start = -1;
  for (let i = 0; i <= count; i += 1) {
    if (i < count && on(i)) { if (start < 0) start = i; } else if (start >= 0) { if (i - 1 - start >= min) out.push([start, i - 1]); start = -1; }
  }
  return out;
}

const brushCache = new Map<string, DrawShape[]>();
/** What a brush paints along one path, in the line's colour. */
function brushShapes(path: DrawPath, weight: number, colour: string, kind: BrushKind, tip: BrushTip): DrawShape[] {
  const key = JSON.stringify([path, weight, colour, kind, tip]);
  const hit = brushCache.get(key);
  if (hit) return hit;
  const pts = sampleLine(path, 1.2);
  const out: DrawShape[] = [];
  if (pts.length >= 2) {
    const n = pts.length, length = pts[n - 1].s || 1;
    const a0 = path.anchors[0], a1 = path.anchors[Math.min(1, path.anchors.length - 1)];
    const seed = Math.round((a1.x - a0.x) * 7.31 + (a1.y - a0.y) * 13.7 + path.anchors.length * 3.1) % 9973;
    const base = pts.map((p) => tipWidth(tip, weight, p, p.s / length));
    const zero = pts.map(() => 0);
    const fill = (d: string, opacity = 1) => { if (d) out.push(opacity >= 1 ? { d, fill: colour } : { d, fill: colour, opacity }); };
    if (kind === "scribble" || kind === "chalk") {
      // Dry brush: both edges ragged on their own, the ends lifting off, stray hairs along the sides.
      const rough = kind === "chalk" ? 0.6 : 0.42, grain = kind === "chalk" ? 0.55 : 0.9;
      const nA = noise1D(seed), nB = noise1D(seed + 17), nC = noise1D(seed + 29), nD = noise1D(seed + 41);
      const f = grain + weight * 0.35;
      const lift = (u: number) => Math.max(0.3, easeTaper(Math.min(u, 1 - u) / 0.07));
      const hl = pts.map((p, i) => (base[i] / 2) * (1 - rough * 0.5 + rough * nA(p.s / f) + 0.14 * (nC(p.s / (f * 0.35)) - 0.5)) * lift(p.s / length));
      const hr = pts.map((p, i) => (base[i] / 2) * (1 - rough * 0.5 + rough * nB(p.s / f) + 0.14 * (nC(p.s / (f * 0.35) + 9) - 0.5)) * lift(p.s / length));
      fill(band(pts, hl.map((l, i) => (l - hr[i]) / 2), hl.map((l, i) => (l + hr[i]) / 2)), kind === "chalk" ? 0.85 : 1);
      for (const side of [1, -1]) {
        const off = pts.map((p, i) => side * (base[i] / 2) * (1.12 + 0.1 * nD(p.s / (f * 2) + side * 5)));
        const hair = pts.map((p, i) => Math.max(0.12, base[i] * 0.045));
        for (const [s0, s1] of runs(n, (i) => nD(pts[i].s / (f * 3) + side * 11) > (kind === "chalk" ? 0.5 : 0.62))) fill(band(pts, off, hair, s0, s1), 0.9);
      }
    } else if (kind === "watercolour") {
      // Watercolour (CB's own): four wet washes, each wider or narrower, drifting and swelling on its own,
      // glazed over each other so the middle builds up; a thin darker rim where the pigment dries, and a
      // few soft blooms along the stroke.
      const layers = [1.3, 1.05, 0.8, 0.5];
      const thin = (u: number) => Math.max(0.3, easeTaper(Math.min(u, 1 - u) / 0.1)); // the wash runs thin where the brush lands and lifts
      let widest = "";
      layers.forEach((scale, j) => {
        const nw = noise1D(seed + j * 13), ns = noise1D(seed + 101 + j * 7);
        const half = pts.map((p, i) => (base[i] / 2) * scale * (0.85 + 0.4 * nw(p.s / (weight * 3 + 4))) * thin(p.s / length));
        const shift = pts.map((p, i) => base[i] * 0.16 * (ns(p.s / (weight * 4 + 6)) - 0.5));
        const d = band(pts, shift, half);
        if (j === 0) widest = d;
        fill(d, 0.24);
      });
      if (widest) out.push({ d: widest, fill: "none", stroke: colour, strokeWidth: Math.max(0.2, weight * 0.06), opacity: 0.22 });
      const nb = noise1D(seed + 211), step = weight * 7 + 6;
      for (let s = step * 0.8, k = 0; s < length - step * 0.4; s += step * (0.7 + nb(k * 3.7)), k += 1) {
        const p = sampleAt(pts, s, { i: 0 }), r = (tipWidth(tip, weight, p, s / length) / 2) * (0.45 + 0.5 * nb(k + 0.5)) * thin(s / length);
        fill(`M${xy(p.x - r, p.y)} A${num(r)} ${num(r)} 0 1 0 ${xy(p.x + r, p.y)} A${num(r)} ${num(r)} 0 1 0 ${xy(p.x - r, p.y)}Z`, 0.09);
      }
    } else if (kind === "blurry") {
      // Blurry: the design's stack of ever smaller, ever stronger copies ("brush.svg", Blurry Brash), from soft halo to solid core.
      const steps: [number, number][] = [[1.9, 0.05], [1.7, 0.07], [1.5, 0.09], [1.32, 0.12], [1.15, 0.15], [0.98, 0.19], [0.82, 0.25], [0.66, 0.34], [0.5, 0.5], [0.34, 1]];
      const lens = (u: number) => Math.max(0.12, easeTaper(Math.min(u, 1 - u) / 0.3)); // soft, pointed ends like the design's lens
      for (const [scale, opacity] of steps) fill(band(pts, zero, pts.map((p, i) => (base[i] / 2) * scale * lens(p.s / length))), opacity);
    } else if (kind === "ink") {
      // Ink: a smooth pen line that swells a little and comes to a point at both ends.
      const nw = noise1D(seed + 3);
      fill(band(pts, zero, pts.map((p, i) => (base[i] / 2) * Math.max(profileAt("taperBoth", p.s / length), 0.04) * (0.9 + 0.2 * nw(p.s / (weight * 6 + 8))))));
    } else {
      // Marker: a broad, see-through felt tip with square ends, darker where it crosses itself.
      fill(band(pts, zero, base.map((w) => w * 0.7), 0, n - 1, false), 0.6);
    }
  }
  if (brushCache.size > 200) brushCache.delete(brushCache.keys().next().value as string);
  brushCache.set(key, out);
  return out;
}

/**
 * What to draw for a drawing layer, in order: each path's fill, its line and its arrowheads.
 * `pad` is how far the drawing can reach past its paths (half the weight, round ends, arrowheads).
 */
export function drawingShapes(style: StrokeStyle, paths: DrawPath[]): { shapes: DrawShape[]; pad: number } {
  const weight = Math.max(0, style.strokeWidth ?? 1);
  const colour = style.strokeColor && style.strokeColor !== "none" ? style.strokeColor : null;
  const profile = style.strokeProfile || "uniform";
  const cap = capOf(style), join = joinOf(style);
  const dashes = dashPattern(style);
  const arrows = Boolean(colour) && ((style.arrowStart || "none") !== "none" || (style.arrowEnd || "none") !== "none");
  const shapes: DrawShape[] = [];
  // One fill for all the paths, so a path running the other way inside another is a hole (a ring from the Circle tool).
  // An open arc from the Circle tool (Close path off) has no fill (Animate).
  if (style.fillColor) { const all = paths.filter((path) => path.anchors.length && (path.closed || !style.oval)).map(pathD).join(" "); if (all) shapes.push({ d: all, fill: style.fillColor }); }
  for (const path of paths) {
    if (!path.anchors.length) continue;
    const d = pathD(path);
    if (!colour || weight <= 0 || path.anchors.length < 2) continue;
    if (style.brushKind) { shapes.push(...brushShapes(path, weight, colour, style.brushKind, style.brushTip || "round")); continue; }
    if (profile === "uniform" && cap) {
      shapes.push({ d, fill: "none", stroke: colour, strokeWidth: weight, dash: dashes ? dashes.map(num).join(" ") : undefined, cap, join });
    } else {
      const outline = lineOutline(path, weight, profile, cap ?? style.strokeRound ?? 0, join, dashes);
      if (outline) shapes.push({ d: outline, fill: colour });
    }
    if (arrows && !path.closed) {
      const ends = endDirections(path);
      const first = path.anchors[0], last = path.anchors[path.anchors.length - 1];
      if (ends) shapes.push(...arrowShapes(style.arrowStart, first.x, first.y, ends.start, weight, colour as string), ...arrowShapes(style.arrowEnd, last.x, last.y, ends.end, weight, colour as string));
    }
  }
  if (style.brushKind) return { shapes, pad: weight * 2.6 + 2 }; // a large or flat tip is twice the weight, washes and halos reach further
  return { shapes, pad: weight * (cap === "square" ? 0.71 : 0.5) + 1 + (arrows ? ARROW_REACH * Math.max(weight, 1) : 0) };
}
