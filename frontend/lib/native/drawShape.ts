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
import type { Cmd, Fill, Matrix, Path, ShapeElement, Stroke } from "../fla/xfl";
import type { DrawAnchor, DrawPath, EditorObject } from "@/types";
import { drawingShapes, MITER_LIMIT } from "../drawStroke";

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

/** One cubic as quadratic pieces (Animate's curves), split until each is within `tolerance` of the cubic. */
function cubicToQuads(p0: P, p1: P, p2: P, p3: P, tolerance: number, out: Cmd[], depth = 0) {
  // How far the best single quadratic can stray from this cubic: √3/36 · |p3 − 3p2 + 3p1 − p0|.
  const ex = p3[0] - 3 * p2[0] + 3 * p1[0] - p0[0], ey = p3[1] - 3 * p2[1] + 3 * p1[1] - p0[1];
  if (depth >= 8 || (Math.sqrt(3) / 36) * Math.hypot(ex, ey) <= tolerance) {
    const q: P = [(3 * (p1[0] + p2[0]) - p0[0] - p3[0]) / 4, (3 * (p1[1] + p2[1]) - p0[1] - p3[1]) / 4];
    out.push(["Q", q[0], q[1], p3[0], p3[1]]);
    return;
  }
  const mid = (a: P, b: P): P => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const a = mid(p0, p1), b = mid(p1, p2), c = mid(p2, p3), ab = mid(a, b), bc = mid(b, c), m = mid(ab, bc);
  cubicToQuads(p0, a, ab, m, tolerance, out, depth + 1);
  cubicToQuads(m, bc, c, p3, tolerance, out, depth + 1);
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
    if (straight) out.push(["L", p[0], p[1]]); else cubicToQuads(at, c1, c2, p, tolerance, out);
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
      const style: Stroke = { w: shape.strokeWidth || 1, caps: shape.cap === "butt" ? "none" : "round", joints: shape.join === "miter" ? "miter" : "round", miter: shape.join === "miter" ? MITER_LIMIT : 3, scale: "normal", fill: solidOf(shape.stroke, alpha) };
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

/** An Animate path (in its shape's space) as a CB path in the level (through the shape's matrix); its quadratics become exact cubics. */
export function drawPathOf(cmds: Path, m: Matrix): DrawPath {
  const anchors: DrawAnchor[] = [];
  let at: P = [0, 0];
  for (const cmd of cmds) {
    if (cmd[0] === "M") { at = [cmd[1], cmd[2]]; const p = applyM(m, at); anchors.push(corner(p[0], p[1])); continue; }
    if (cmd[0] === "L") { at = [cmd[1], cmd[2]]; const p = applyM(m, at); anchors.push(corner(p[0], p[1])); continue; }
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
