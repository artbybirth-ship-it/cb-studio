/**
 * CB's drawing tools inside a character (the native pose editor): a drawing made with the Pen, Pencil, Brush, Circle or Rectangle
 * becomes an Animate drawn shape (lib/fla/xfl ShapeElement: fill outlines and stroke lines of straight segments and quadratic
 * curves), so it saves, plays, shape-tweens and exports like the character's own art.
 *
 * The drawing is first drawn as the scene draws it (lib/drawStroke: width shape, Round edge, arrowheads, brush), then each of those
 * outlines is written as Animate curves: CB's cubic curves (and the circular arcs of round ends) are split into quadratic pieces that
 * stay within a small fraction of a unit of the cubic. And back: Direct Selection inside a character edits a shape's outlines as CB
 * paths (each quadratic is an exact cubic) and writes them back the same way.
 */
import type { Cmd, CubicRun, Fill, Matrix, Path, ShapeElement, Stroke } from "../fla/xfl";
import type { DrawAnchor, DrawPath, EditorObject } from "@/types";
import { drawingShapes, MITER_LIMIT, type StrokeStyle } from "../drawStroke";
import { setLineShapes } from "./render";

type P = [number, number];
type Seg = ["L", number, number] | ["C", number, number, number, number, number, number];
type Sub = { start: P; segs: Seg[]; closed: boolean };

const applyM = (m: Matrix, p: P): P => [m[0] * p[0] + m[2] * p[1] + m[4], m[1] * p[0] + m[3] * p[1] + m[5]];
export const invertMatrix = (m: Matrix): Matrix => {
  const det = m[0] * m[3] - m[1] * m[2] || 1e-9;
  return [m[3] / det, -m[1] / det, -m[2] / det, m[0] / det, (m[2] * m[5] - m[3] * m[4]) / det, (m[1] * m[4] - m[0] * m[5]) / det];
};

/** An SVG circular / elliptical arc (endpoint form, no rotation) as cubic pieces of at most 90°. */
function arcToCubics(from: P, rx: number, ry: number, large: boolean, sweep: boolean, to: P): Seg[] {
  if (rx <= 0 || ry <= 0) return [["L", to[0], to[1]]];
  const dx = (from[0] - to[0]) / 2, dy = (from[1] - to[1]) / 2;
  const lambda = (dx * dx) / (rx * rx) + (dy * dy) / (ry * ry);
  if (lambda > 1) { rx *= Math.sqrt(lambda); ry *= Math.sqrt(lambda); }
  const sign = large === sweep ? -1 : 1;
  const num = rx * rx * ry * ry - rx * rx * dy * dy - ry * ry * dx * dx, den = rx * rx * dy * dy + ry * ry * dx * dx;
  const k = sign * Math.sqrt(Math.max(0, num / (den || 1e-12)));
  const cxp = (k * rx * dy) / ry, cyp = (-k * ry * dx) / rx;
  const cx = cxp + (from[0] + to[0]) / 2, cy = cyp + (from[1] + to[1]) / 2;
  const angle = (ux: number, uy: number, vx: number, vy: number) => Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
  const t1 = angle(1, 0, (dx - cxp) / rx, (dy - cyp) / ry);
  let dt = angle((dx - cxp) / rx, (dy - cyp) / ry, (-dx - cxp) / rx, (-dy - cyp) / ry);
  if (!sweep && dt > 0) dt -= 2 * Math.PI;
  if (sweep && dt < 0) dt += 2 * Math.PI;
  const n = Math.max(1, Math.ceil(Math.abs(dt) / (Math.PI / 2) - 1e-9));
  const step = dt / n, h = (4 / 3) * Math.tan(step / 4);
  const out: Seg[] = [];
  for (let i = 0; i < n; i += 1) {
    const a = t1 + i * step, b = a + step;
    const p0: P = [cx + rx * Math.cos(a), cy + ry * Math.sin(a)], p3: P = [cx + rx * Math.cos(b), cy + ry * Math.sin(b)];
    out.push(["C", p0[0] - h * rx * Math.sin(a), p0[1] + h * ry * Math.cos(a), p3[0] + h * rx * Math.sin(b), p3[1] - h * ry * Math.cos(b), i === n - 1 ? to[0] : p3[0], i === n - 1 ? to[1] : p3[1]]);
  }
  return out;
}

/** The absolute M / L / C / Q / A / Z path data CB draws (lib/drawStroke, lib/drawing) as sub-paths of lines and cubics. */
export function parsePathData(d: string): Sub[] {
  const tokens = d.match(/[MLCQAZmlcqaz]|-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/g) || [];
  const subs: Sub[] = [];
  let cur: Sub | null = null, at: P = [0, 0], i = 0, cmd = "";
  const n = () => Number(tokens[i++]);
  while (i < tokens.length) {
    if (/[A-Za-z]/.test(tokens[i])) cmd = tokens[i++].toUpperCase();
    if (cmd === "Z") { if (cur) { cur.closed = true; at = cur.start; } cur = null; continue; }
    if (cmd === "M") { at = [n(), n()]; cur = { start: at, segs: [], closed: false }; subs.push(cur); cmd = "L"; continue; }
    if (!cur) { cur = { start: at, segs: [], closed: false }; subs.push(cur); }
    if (cmd === "L") { at = [n(), n()]; cur.segs.push(["L", at[0], at[1]]); }
    else if (cmd === "C") { const s: Seg = ["C", n(), n(), n(), n(), n(), n()]; cur.segs.push(s); at = [s[5], s[6]]; }
    else if (cmd === "Q") { const qx = n(), qy = n(), x = n(), y = n(); cur.segs.push(["C", at[0] + (2 / 3) * (qx - at[0]), at[1] + (2 / 3) * (qy - at[1]), x + (2 / 3) * (qx - x), y + (2 / 3) * (qy - y), x, y]); at = [x, y]; }
    else if (cmd === "A") { const rx = n(), ry = n(); n(); const large = n() !== 0, sweep = n() !== 0, x = n(), y = n(); cur.segs.push(...arcToCubics(at, rx, ry, large, sweep, [x, y])); at = [x, y]; }
    else i += 1; // anything else: skipped
  }
  return subs.filter((sub) => sub.segs.length);
}

/** A sub-path as Animate path commands (through `m`); a fill outline is always closed. */
function subToCmds(sub: Sub, m: Matrix, close: boolean, tolerance: number): Path {
  const start = applyM(m, sub.start);
  const out: Cmd[] = [["M", start[0], start[1]]];
  let at = start;
  for (const seg of sub.segs) {
    if (seg[0] === "L") { const p = applyM(m, [seg[1], seg[2]]); out.push(["L", p[0], p[1]]); at = p; continue; }
    const c1 = applyM(m, [seg[1], seg[2]]), c2 = applyM(m, [seg[3], seg[4]]), p = applyM(m, [seg[5], seg[6]]);
    const straight = Math.hypot(c1[0] - at[0], c1[1] - at[1]) < 1e-6 && Math.hypot(c2[0] - p[0], c2[1] - p[1]) < 1e-6;
    // A curve stays one cubic ("C"), so it comes back as one segment between its two points (not as quadratic pieces, each a point).
    if (straight) out.push(["L", p[0], p[1]]); else out.push(["C", c1[0], c1[1], c2[0], c2[1], p[0], p[1]]);
    at = p;
  }
  if ((close || sub.closed) && Math.hypot(at[0] - start[0], at[1] - start[1]) > 1e-6) out.push(["L", start[0], start[1]]);
  return out;
}

/** A CSS colour as Animate's solid fill (#rrggbb and its alpha). */
export function solidOf(colour: string, alpha = 1): Fill {
  const c = colour.trim();
  let hex = "#000000", a = alpha;
  if (/^#[0-9a-f]{3}$/i.test(c)) hex = `#${c[1]}${c[1]}${c[2]}${c[2]}${c[3]}${c[3]}`;
  else if (/^#[0-9a-f]{6}$/i.test(c)) hex = c;
  else if (/^#[0-9a-f]{8}$/i.test(c)) { hex = c.slice(0, 7); a *= parseInt(c.slice(7), 16) / 255; }
  else {
    const rgb = c.match(/rgba?\(\s*([\d.]+)[ ,]+([\d.]+)[ ,]+([\d.]+)(?:[ ,/]+([\d.]+%?))?\s*\)/i);
    if (rgb) {
      hex = `#${[rgb[1], rgb[2], rgb[3]].map((v) => Math.round(Number(v)).toString(16).padStart(2, "0")).join("")}`;
      if (rgb[4]) a *= rgb[4].endsWith("%") ? parseFloat(rgb[4]) / 100 : Number(rgb[4]);
    }
  }
  return { t: "solid", color: hex.toLowerCase(), alpha: Math.max(0, Math.min(1, a)) };
}

/**
 * A drawing made by CB's tools (its paths around its x, y; no scale or turn) as an Animate drawn shape at that place in the open
 * level: fills from its filled outlines (tapered lines, brushes and arrowheads are filled outlines too), strokes from its plain lines.
 * Dashes are not kept (Animate's strokes here are solid).
 */
export function shapeFromDrawing(object: EditorObject, tolerance = 0.05): ShapeElement | null {
  // A line with a dash pattern, a width shape or arrowheads stays a line (Stroke.line), so it can still be changed inside the pose.
  const extras: Stroke["line"] = {
    ...(object.strokeDash != null ? { dash: object.strokeDash, gap: object.strokeGap, dash2: object.strokeDash2, gap2: object.strokeGap2 } : {}),
    ...(object.strokeProfile && object.strokeProfile !== "uniform" ? { profile: object.strokeProfile } : {}),
    ...(object.arrowStart && object.arrowStart !== "none" ? { arrowStart: object.arrowStart } : {}),
    ...(object.arrowEnd && object.arrowEnd !== "none" ? { arrowEnd: object.arrowEnd } : {}),
  };
  if (Object.keys(extras).length && object.strokeColor && object.strokeColor !== "none" && (object.strokeWidth ?? 1) > 0 && !object.brushKind) {
    const filled = object.fillColor ? shapeFromDrawing({ ...object, strokeColor: undefined, strokeDash: undefined, strokeProfile: undefined, arrowStart: undefined, arrowEnd: undefined }, tolerance) : null;
    const cap = object.strokeCap ?? "round", join = object.strokeJoin ?? "round";
    const style: Stroke = { w: object.strokeWidth ?? 1, caps: cap === "butt" ? "none" : cap, joints: join, miter: join === "miter" ? MITER_LIMIT : 3, scale: "normal", fill: solidOf(object.strokeColor, 1), line: extras };
    const identity: Matrix = [1, 0, 0, 1, 0, 0];
    const lines = (object.paths || []).filter((path) => path.anchors.length >= 2).map((path) => cmdsOfDrawPath(path, identity, false, tolerance));
    if (!lines.length) return filled;
    return { k: "shape", m: [1, 0, 0, 1, Number(object.x || 0), Number(object.y || 0)], fills: filled?.fills || [], strokes: [{ style, paths: lines }], fillStyles: filled?.fillStyles || {}, strokeStyles: { 1: style } };
  }
  const { shapes } = drawingShapes(object, object.paths || []);
  const fills: ShapeElement["fills"] = [];
  const strokes: ShapeElement["strokes"] = [];
  const identity: Matrix = [1, 0, 0, 1, 0, 0];
  for (const shape of shapes) {
    const subs = parsePathData(shape.d);
    if (!subs.length) continue;
    const alpha = shape.opacity ?? 1;
    if (shape.fill && shape.fill !== "none") fills.push({ style: solidOf(shape.fill, alpha), paths: subs.map((sub) => subToCmds(sub, identity, true, tolerance)) });
    if (shape.stroke && shape.stroke !== "none" && (shape.strokeWidth || 0) > 0) {
      const style: Stroke = { w: shape.strokeWidth || 1, caps: shape.cap === "butt" ? "none" : shape.cap || "round", joints: shape.join || "round", miter: shape.join === "miter" ? MITER_LIMIT : 3, scale: "normal", fill: solidOf(shape.stroke, alpha) };
      strokes.push({ style, paths: subs.map((sub) => subToCmds(sub, identity, false, tolerance)) });
    }
  }
  if (!fills.length && !strokes.length) return null;
  const fillStyles: Record<number, Fill> = {}, strokeStyles: Record<number, Stroke> = {};
  fills.forEach((f, i) => { fillStyles[i + 1] = f.style; });
  strokes.forEach((s, i) => { strokeStyles[i + 1] = s.style; });
  return { k: "shape", m: [1, 0, 0, 1, Number(object.x || 0), Number(object.y || 0)], fills, strokes, fillStyles, strokeStyles };
}

const corner = (x: number, y: number): DrawAnchor => ({ x, y, inX: x, inY: y, outX: x, outY: y });
const NEAR = 1e-4;

/** Animate's curves of a shape (ShapeElement.cubics) by their two end points, for drawPathOf. */
const runIndex = new WeakMap<CubicRun[], Map<string, CubicRun[]>>();
const spot = (x: number, y: number) => `${Math.round(x * 100)},${Math.round(y * 100)}`;
function runsAt(runs: CubicRun[]): Map<string, CubicRun[]> {
  let index = runIndex.get(runs);
  if (index) return index;
  index = new Map();
  for (const run of runs) for (const key of [spot(run[0], run[1]), spot(run[6], run[7])]) (index.get(key) || index.set(key, []).get(key)!).push(run);
  runIndex.set(runs, index);
  return index;
}

type Piece = { from: P; to: P; cmd: Cmd };
/** One sub-path's pieces (null when the path holds several sub-paths: those are left as they are). */
function piecesOf(cmds: Path): { pieces: Piece[]; closed: boolean } | null {
  const pieces: Piece[] = [];
  let at: P = [0, 0], start: P = [0, 0];
  for (const cmd of cmds) {
    if (cmd[0] === "M") { if (pieces.length) return null; at = start = [cmd[1], cmd[2]]; continue; }
    const to: P = cmd[0] === "C" ? [cmd[5], cmd[6]] : cmd[0] === "Q" ? [cmd[3], cmd[4]] : [cmd[1], cmd[2]];
    pieces.push({ from: at, to, cmd });
    at = to;
  }
  return { pieces, closed: pieces.length > 1 && spot(at[0], at[1]) === spot(start[0], start[1]) };
}

/**
 * Where a point of the shape's outlines must stay a point: where three or more edges meet (the outlines through it do not all go on to
 * the same two neighbours). An edge two fills share then gets the same points in both outlines, so editing one keeps them together.
 */
const junctionsOf = new WeakMap<ShapeElement, Set<string>>();
function junctions(shape: ShapeElement): Set<string> {
  let out = junctionsOf.get(shape);
  if (out) return out;
  const around = new Map<string, Set<string>>();
  for (const cmds of [...shape.fills.flatMap((f) => f.paths), ...shape.strokes.flatMap((st) => st.paths)]) {
    const made = piecesOf(cmds);
    if (!made) continue;
    const { pieces, closed } = made, n = pieces.length;
    for (let k = 0; k < n; k += 1) {
      if (!closed && k === 0) continue;
      const before = pieces[(k - 1 + n) % n].from, here = pieces[k].from, after = pieces[k].to;
      const pair = [spot(before[0], before[1]), spot(after[0], after[1])].sort().join("|");
      const key = spot(here[0], here[1]);
      (around.get(key) || around.set(key, new Set()).get(key)!).add(pair);
    }
  }
  out = new Set([...around].filter(([, pairs]) => pairs.size > 1).map(([key]) => key));
  junctionsOf.set(shape, out);
  return out;
}

const sub = (a: P, b: P): P => [a[0] - b[0], a[1] - b[1]];
const len = (a: P) => Math.hypot(a[0], a[1]);
const unit = (a: P): P => { const l = len(a); return l > 1e-9 ? [a[0] / l, a[1] / l] : [0, 0]; };
const bez = (p0: P, p1: P, p2: P, p3: P, u: number): P => {
  const v = 1 - u, a = v * v * v, b = 3 * v * v * u, c = 3 * v * u * u, d = u * u * u;
  return [a * p0[0] + b * p1[0] + c * p2[0] + d * p3[0], a * p0[1] + b * p1[1] + c * p2[1] + d * p3[1]];
};
const quadAt = (p: Piece, t: number): P => {
  const c = p.cmd as ["Q", number, number, number, number], v = 1 - t;
  return [v * v * p.from[0] + 2 * v * t * c[1] + t * t * p.to[0], v * v * p.from[1] + 2 * v * t * c[2] + t * t * p.to[1]];
};
const ctrlOf = (p: Piece): P => [(p.cmd as ["Q", number, number, number, number])[1], (p.cmd as ["Q", number, number, number, number])[2]];

/**
 * A run of quadratic pieces between two points that must stay (corners, junctions, lines) as Animate shows it: as few cubics as follow
 * the pieces to within a fraction of a pixel, each with the run's own end directions; where one cubic does not fit, the run is cut at
 * the piece end it misses most and each side tried again (the same cut from either end, so a shared edge comes out the same both ways).
 */
function fitRun(run: Piece[], out: Cmd[]) {
  if (run.length === 1) { out.push(run[0].cmd); return; }
  const p0 = run[0].from, p3 = run[run.length - 1].to;
  const t0 = unit(sub(ctrlOf(run[0]), p0)), t3 = unit(sub(ctrlOf(run[run.length - 1]), p3));
  // Samples along the pieces (their ends inside the run, and three spots on each), placed by length along them.
  const samples: P[] = [p0], ends: number[] = [];
  run.forEach((piece, k) => { for (const t of [0.25, 0.5, 0.75]) samples.push(quadAt(piece, t)); if (k < run.length - 1) { ends.push(samples.length); samples.push(piece.to); } });
  samples.push(p3);
  const along = [0];
  for (let i = 1; i < samples.length; i += 1) along.push(along[i - 1] + len(sub(samples[i], samples[i - 1])));
  const total = along[along.length - 1] || 1;
  let us = along.map((d) => d / total);
  const chord = len(sub(p3, p0));
  let a = chord / 3, b = chord / 3;
  for (let pass = 0; pass < 3; pass += 1) {
    // Least squares for the two handle lengths (Schneider), then each sample's spot on the curve found again.
    let c11 = 0, c12 = 0, c22 = 0, x1 = 0, x2 = 0;
    samples.forEach((d, i) => {
      const u = us[i], v = 1 - u, b0 = v * v * v, b1 = 3 * v * v * u, b2 = 3 * v * u * u, b3 = u * u * u;
      const A1: P = [t0[0] * b1, t0[1] * b1], A2: P = [t3[0] * b2, t3[1] * b2];
      const r: P = [d[0] - (b0 + b1) * p0[0] - (b2 + b3) * p3[0], d[1] - (b0 + b1) * p0[1] - (b2 + b3) * p3[1]];
      c11 += A1[0] * A1[0] + A1[1] * A1[1]; c12 += A1[0] * A2[0] + A1[1] * A2[1]; c22 += A2[0] * A2[0] + A2[1] * A2[1];
      x1 += A1[0] * r[0] + A1[1] * r[1]; x2 += A2[0] * r[0] + A2[1] * r[1];
    });
    const det = c11 * c22 - c12 * c12;
    const na = Math.abs(det) > 1e-12 ? (x1 * c22 - x2 * c12) / det : chord / 3, nb = Math.abs(det) > 1e-12 ? (c11 * x2 - c12 * x1) / det : chord / 3;
    a = na > 1e-6 && na < chord * 3 + 1 ? na : chord / 3; b = nb > 1e-6 && nb < chord * 3 + 1 ? nb : chord / 3;
    const p1: P = [p0[0] + t0[0] * a, p0[1] + t0[1] * a], p2: P = [p3[0] + t3[0] * b, p3[1] + t3[1] * b];
    us = us.map((u, i) => {
      if (i === 0 || i === us.length - 1) return u;
      // One Newton step towards the curve's nearest spot.
      const q = bez(p0, p1, p2, p3, u), h = 1e-4, q1 = bez(p0, p1, p2, p3, Math.min(1, u + h)), q0 = bez(p0, p1, p2, p3, Math.max(0, u - h));
      const d1: P = [(q1[0] - q0[0]) / (2 * h), (q1[1] - q0[1]) / (2 * h)], d2: P = [(q1[0] - 2 * q[0] + q0[0]) / (h * h), (q1[1] - 2 * q[1] + q0[1]) / (h * h)];
      const diff = sub(q, samples[i]), num = diff[0] * d1[0] + diff[1] * d1[1], den = d1[0] * d1[0] + d1[1] * d1[1] + diff[0] * d2[0] + diff[1] * d2[1];
      return Math.abs(den) > 1e-12 ? Math.max(0, Math.min(1, u - num / den)) : u;
    });
  }
  const p1: P = [p0[0] + t0[0] * a, p0[1] + t0[1] * a], p2: P = [p3[0] + t3[0] * b, p3[1] + t3[1] * b];
  const misses = samples.map((d, i) => len(sub(bez(p0, p1, p2, p3, us[i]), d)));
  const tolerance = Math.max(0.45, total * 0.009);
  if (Math.max(...misses) <= tolerance) { out.push(["C", p1[0], p1[1], p2[0], p2[1], p3[0], p3[1]]); return; }
  // Cut at the piece end the curve misses most (inner ends only).
  let cut = 1, worst = -1;
  ends.forEach((sampleIndex, k) => { if (misses[sampleIndex] > worst + 1e-9) { worst = misses[sampleIndex]; cut = k + 1; } });
  fitRun(run.slice(0, cut), out);
  fitRun(run.slice(cut), out);
}

/**
 * A path as Direct Selection shows it, Animate's way: the runs of pieces that stand for one of Animate's saved curves become that curve
 * (ShapeElement.cubics), and the other smooth runs of quadratic pieces become as few cubics as follow them (fitRun). Corners, lines,
 * junctions and cubics already there stay points. What is drawn is not changed by this (only what Direct Selection shows and edits).
 */
const shownAs = new WeakMap<Path, Path>();
function asAnimateShows(cmds: Path, shape: ShapeElement): Path {
  const had = shownAs.get(cmds);
  if (had) return had;
  const made = piecesOf(cmds);
  if (!made || made.pieces.length < 2) return cmds;
  let { pieces } = made;
  const { closed } = made;
  const index = shape.cubics?.length ? runsAt(shape.cubics) : null;
  const keepAt = junctions(shape);
  // 1. Animate's saved curves.
  const fits = (list: Piece[], i: number): { run: CubicRun; reversed: boolean } | null => {
    if (!index) return null;
    const from = list[i].from;
    for (const run of index.get(spot(from[0], from[1])) || []) {
      const n = run[8];
      if (i + n > list.length) continue;
      const forward = spot(run[0], run[1]) === spot(from[0], from[1]);
      const end = list[i + n - 1].to, want = forward ? [run[6], run[7]] : [run[0], run[1]];
      if (spot(end[0], end[1]) !== spot(want[0], want[1])) continue;
      if (list.slice(i, i + n).some((p) => p.cmd[0] === "C")) continue;
      return { run, reversed: !forward };
    }
    return null;
  };
  if (index) {
    let order = pieces;
    if (closed) {
      const k = pieces.findIndex((_, i) => fits(pieces, i) != null);
      if (k > 0) order = [...pieces.slice(k), ...pieces.slice(0, k)];
    }
    const merged: Piece[] = [];
    for (let i = 0; i < order.length;) {
      const hit = fits(order, i);
      if (!hit) { merged.push(order[i]); i += 1; continue; }
      const r = hit.run, n = r[8];
      const cmd: Cmd = hit.reversed ? ["C", r[4], r[5], r[2], r[3], r[0], r[1]] : ["C", r[2], r[3], r[4], r[5], r[6], r[7]];
      merged.push({ from: order[i].from, to: order[i + n - 1].to, cmd });
      i += n;
    }
    pieces = merged;
  }
  // 2. The other smooth quadratic runs, between the points that must stay.
  /** Whether the point between piece k - 1 and piece k of `list` stays a point: next to a line or cubic, at a junction, or at a corner. */
  const keeps = (list: Piece[], k: number) => {
    const a = list[(k - 1 + list.length) % list.length], b = list[k];
    if (a.cmd[0] !== "Q" || b.cmd[0] !== "Q") return true;
    if (keepAt.has(spot(b.from[0], b.from[1]))) return true;
    const tin = unit(sub(a.to, ctrlOf(a))), tout = unit(sub(ctrlOf(b), b.from));
    if (!len(tin) || !len(tout)) return true;
    return tin[0] * tout[0] + tin[1] * tout[1] < Math.cos((12 * Math.PI) / 180);
  };
  let order = pieces;
  if (closed) { const k = pieces.findIndex((_, i) => keeps(pieces, i)); if (k > 0) order = [...pieces.slice(k), ...pieces.slice(0, k)]; }
  const keepFlags = order.map((_, i) => i === 0 || keeps(order, i));
  const out: Cmd[] = [["M", order[0].from[0], order[0].from[1]]];
  let run: Piece[] = [];
  const flush = () => { if (run.length) fitRun(run, out); run = []; };
  order.forEach((piece, i) => {
    if (keepFlags[i]) flush();
    if (piece.cmd[0] === "Q") run.push(piece); else { flush(); out.push(piece.cmd); }
  });
  flush();
  shownAs.set(cmds, out);
  return out;
}

/**
 * An Animate path (in its shape's space) as a CB path in the level (through the shape's matrix); its quadratics become exact cubics.
 * With its shape, the path is read as Animate's Direct Selection shows it (asAnimateShows: Animate's points, not every quadratic piece).
 */
export function drawPathOf(source: Path, m: Matrix, shape?: ShapeElement): DrawPath {
  const cmds = shape ? asAnimateShows(source, shape) : source;
  const anchors: DrawAnchor[] = [];
  let at: P = [0, 0];
  for (const cmd of cmds) {
    if (cmd[0] === "M") { at = [cmd[1], cmd[2]]; const p = applyM(m, at); anchors.push(corner(p[0], p[1])); continue; }
    if (cmd[0] === "L") { at = [cmd[1], cmd[2]]; const p = applyM(m, at); anchors.push(corner(p[0], p[1])); continue; }
    if (cmd[0] === "C") {
      const c1 = applyM(m, [cmd[1], cmd[2]]), c2 = applyM(m, [cmd[3], cmd[4]]), p = applyM(m, [cmd[5], cmd[6]]);
      const prev = anchors[anchors.length - 1];
      if (prev) { prev.outX = c1[0]; prev.outY = c1[1]; }
      anchors.push({ x: p[0], y: p[1], inX: c2[0], inY: c2[1], outX: p[0], outY: p[1] });
      at = [cmd[5], cmd[6]];
      continue;
    }
    const q: P = [cmd[1], cmd[2]], to: P = [cmd[3], cmd[4]];
    const c1 = applyM(m, [at[0] + (2 / 3) * (q[0] - at[0]), at[1] + (2 / 3) * (q[1] - at[1])]);
    const c2 = applyM(m, [to[0] + (2 / 3) * (q[0] - to[0]), to[1] + (2 / 3) * (q[1] - to[1])]);
    const p = applyM(m, to);
    const last = anchors[anchors.length - 1];
    if (last) { last.outX = c1[0]; last.outY = c1[1]; }
    anchors.push({ x: p[0], y: p[1], inX: c2[0], inY: c2[1], outX: p[0], outY: p[1] });
    at = to;
  }
  // A path that comes back to where it began is closed: its last point is its first.
  const first = anchors[0], last = anchors[anchors.length - 1];
  if (anchors.length > 2 && Math.abs(first.x - last.x) < NEAR && Math.abs(first.y - last.y) < NEAR) {
    anchors[0] = { ...first, inX: last.inX, inY: last.inY };
    anchors.pop();
    return { anchors, closed: true };
  }
  return { anchors, closed: false };
}

/** A CB path in the level back as Animate path commands in its shape's space (`back`: level -> shape). */
export function cmdsOfDrawPath(path: DrawPath, back: Matrix, close: boolean, tolerance = 0.05): Path {
  if (!path.anchors.length) return [];
  const a0 = path.anchors[0];
  const segs: Seg[] = [];
  const count = path.closed ? path.anchors.length : path.anchors.length - 1;
  for (let i = 0; i < count; i += 1) {
    const a = path.anchors[i], b = path.anchors[(i + 1) % path.anchors.length];
    const straight = a.outX === a.x && a.outY === a.y && b.inX === b.x && b.inY === b.y;
    segs.push(straight ? ["L", b.x, b.y] : ["C", a.outX, a.outY, b.inX, b.inY, b.x, b.y]);
  }
  return subToCmds({ start: [a0.x, a0.y], segs, closed: path.closed }, back, close, tolerance);
}

/** A pose line with extras (Stroke.line: dashes, a width shape, arrowheads) in the scene's terms (lib/drawStroke). */
export const lineStyleOf = (s: Stroke): StrokeStyle => ({
  strokeColor: "#000000", strokeWidth: s.w, strokeCap: s.caps === "none" ? "butt" : s.caps === "square" ? "square" : "round",
  strokeJoin: s.joints === "miter" ? "miter" : s.joints === "bevel" ? "bevel" : "round",
  strokeDash: s.line?.dash, strokeGap: s.line?.gap, strokeDash2: s.line?.dash2, strokeGap2: s.line?.gap2,
  strokeProfile: (s.line?.profile || undefined) as StrokeStyle["strokeProfile"],
  arrowStart: (s.line?.arrowStart || undefined) as StrokeStyle["arrowStart"], arrowEnd: (s.line?.arrowEnd || undefined) as StrokeStyle["arrowEnd"],
});
// The native renderer draws such lines with the scene's own line code: lines with their dash pattern, outlines and arrowheads filled.
setLineShapes((style, cmds) => drawingShapes(lineStyleOf(style), [drawPathOf(cmds, [1, 0, 0, 1, 0, 0])]).shapes.map((shape) => (shape.stroke
  ? { d: shape.d, width: shape.strokeWidth, dash: shape.dash ? shape.dash.split(/[\s,]+/).map(Number).filter((n) => Number.isFinite(n)) : undefined }
  : { d: shape.d })));
