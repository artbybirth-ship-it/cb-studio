/**
 * The Paint Bucket (K) and the Scissors (C) on an Animate shape (lib/fla/xfl ShapeElement), in the shape's own units:
 *   fillRegion: the one area clicked (an outline and the holes in it) gets its own fill colour, the rest of its fill stays;
 *   lineColour: the one line clicked gets its own colour;
 *   addFill: a new fill (the outline of an empty area its lines close in, lib/fillRegion);
 *   cutLine: the line clicked is cut there: an open line becomes two, a closed one opens there.
 * Each answers a new shape (the input is never changed), or null when nothing was there.
 */
import type { Cmd, Fill, Path, ShapeElement, Stroke } from "../fla/xfl";

type P = { x: number; y: number };

function pathOf(cmds: Cmd[]): Path2D {
  const p = new Path2D();
  for (const c of cmds) {
    if (c[0] === "M") p.moveTo(c[1], c[2]);
    else if (c[0] === "L") p.lineTo(c[1], c[2]);
    else if (c[0] === "C") p.bezierCurveTo(c[1], c[2], c[3], c[4], c[5], c[6]);
    else p.quadraticCurveTo(c[1], c[2], c[3], c[4]);
  }
  return p;
}
let probe: OffscreenCanvasRenderingContext2D | null = null;
const ctx = () => (probe ??= new OffscreenCanvas(4, 4).getContext("2d"));
const inside = (cmds: Cmd[], at: P) => Boolean(ctx()?.isPointInPath(pathOf(cmds), at.x, at.y, "nonzero"));
const boxOf = (cmds: Cmd[]) => {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const c of cmds) for (let i = 1; i < c.length; i += 2) { const x = c[i] as number, y = c[i + 1] as number; x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  return { x0, y0, x1, y1, area: Math.max(0, x1 - x0) * Math.max(0, y1 - y0) };
};
const solid = (old: Fill | undefined, hex: string): Fill => ({ t: "solid", color: hex.toLowerCase(), alpha: old?.t === "solid" ? old.alpha : 1 });
const nextKey = (record: Record<number, unknown>) => Math.max(0, ...Object.keys(record).map(Number).filter(Number.isFinite)) + 1;

/** Which fill (index) and outlines of it hold `at`: the smallest outline round it, with the outlines inside that one (its holes). */
export function fillAt(shape: ShapeElement, at: P): { fill: number; paths: number[] } | null {
  for (let f = shape.fills.length - 1; f >= 0; f -= 1) {
    const paths = shape.fills[f].paths;
    const whole = new Path2D();
    paths.forEach((cmds) => whole.addPath(pathOf(cmds)));
    if (!ctx()?.isPointInPath(whole, at.x, at.y, "evenodd")) continue;
    const round = paths.map((cmds, i) => ({ i, box: boxOf(cmds) })).filter(({ i }) => inside(paths[i], at)).sort((a, b) => a.box.area - b.box.area);
    if (!round.length) return { fill: f, paths: paths.map((_, i) => i) };
    const outer = round[0];
    // Holes: outlines inside the clicked one that do not hold the click.
    const holes = paths.map((cmds, i) => i).filter((i) => i !== outer.i && !inside(paths[i], at) && (() => {
      const c = paths[i][0];
      return c && inside(paths[outer.i], { x: c[1] as number, y: c[2] as number });
    })());
    return { fill: f, paths: [outer.i, ...holes] };
  }
  return null;
}

/** The clicked area of fill `fill` (its outlines `paths`) in colour `hex`. */
export function fillRegion(shape: ShapeElement, fill: number, paths: number[], hex: string): ShapeElement {
  const entry = shape.fills[fill];
  const style = solid(entry.style, hex);
  if (paths.length >= entry.paths.length) {
    return { ...shape, fills: shape.fills.map((f, i) => (i === fill ? { ...f, style } : f)) };
  }
  const moved = paths.map((i) => entry.paths[i]), kept = entry.paths.filter((_, i) => !paths.includes(i));
  const fills = shape.fills.slice();
  fills.splice(fill, 1, { ...entry, paths: kept }, { style, paths: moved });
  return { ...shape, fills, fillStyles: { ...shape.fillStyles, [nextKey(shape.fillStyles)]: style } };
}

/** The line (stroke `stroke`, outline `path`) in colour `hex`. */
export function lineColour(shape: ShapeElement, stroke: number, path: number, hex: string): ShapeElement {
  const entry = shape.strokes[stroke];
  const style: Stroke = { ...entry.style, fill: solid(entry.style.fill, hex) };
  if (entry.paths.length === 1) return { ...shape, strokes: shape.strokes.map((s, i) => (i === stroke ? { ...s, style } : s)) };
  const strokes = shape.strokes.slice();
  strokes.splice(stroke, 1, { ...entry, paths: entry.paths.filter((_, i) => i !== path) }, { style, paths: [entry.paths[path]] });
  return { ...shape, strokes, strokeStyles: { ...shape.strokeStyles, [nextKey(shape.strokeStyles)]: style } };
}

/** A new fill of colour `hex` with this outline (shape units), drawn under the shape's lines. */
export function addFill(shape: ShapeElement, outline: P[], hex: string): ShapeElement {
  const cmds: Path = [["M", outline[0].x, outline[0].y], ...outline.slice(1).map((p): Cmd => ["L", p.x, p.y]), ["L", outline[0].x, outline[0].y]];
  const style = solid(undefined, hex);
  return { ...shape, fills: [...shape.fills, { style, paths: [cmds] }], fillStyles: { ...shape.fillStyles, [nextKey(shape.fillStyles)]: style } };
}

// ---- lines: where a point is on them, and cutting one there.
const lerp = (a: P, b: P, t: number): P => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
/** Point at t of command `c` starting from `from`. */
function pointOn(c: Cmd, from: P, t: number): P {
  if (c[0] === "L") return lerp(from, { x: c[1], y: c[2] }, t);
  if (c[0] === "Q") { const q = { x: c[1], y: c[2] }, e = { x: c[3], y: c[4] }; return lerp(lerp(from, q, t), lerp(q, e, t), t); }
  if (c[0] === "C") { const a = { x: c[1], y: c[2] }, b = { x: c[3], y: c[4] }, e = { x: c[5], y: c[6] }; const ab = lerp(lerp(from, a, t), lerp(a, b, t), t), bc = lerp(lerp(a, b, t), lerp(b, e, t), t); return lerp(ab, bc, t); }
  return { x: c[1], y: c[2] };
}
const endOf = (c: Cmd): P => (c[0] === "Q" ? { x: c[3], y: c[4] } : c[0] === "C" ? { x: c[5], y: c[6] } : { x: c[1], y: c[2] });

/** The nearest spot on a line (outline of commands) to `at`: which command, where on it (t) and how far. */
export function nearestOnLine(cmds: Cmd[], at: P): { index: number; t: number; d: number } | null {
  let best: { index: number; t: number; d: number } | null = null, from: P = { x: 0, y: 0 };
  cmds.forEach((c, index) => {
    if (c[0] === "M") { from = { x: c[1], y: c[2] }; return; }
    const steps = c[0] === "L" ? 1 : 24;
    let lo = 0, hi = 1;
    // Coarse look, then narrow down round the best sample.
    let bt = 0, bd = Infinity;
    for (let s = 0; s <= steps; s += 1) { const t = s / steps, p = pointOn(c, from, t), d = Math.hypot(p.x - at.x, p.y - at.y); if (d < bd) { bd = d; bt = t; } }
    if (c[0] === "L") {
      const e = endOf(c), dx = e.x - from.x, dy = e.y - from.y, len = dx * dx + dy * dy;
      bt = len ? Math.max(0, Math.min(1, ((at.x - from.x) * dx + (at.y - from.y) * dy) / len)) : 0;
      const p = pointOn(c, from, bt); bd = Math.hypot(p.x - at.x, p.y - at.y);
    } else {
      lo = Math.max(0, bt - 1 / steps); hi = Math.min(1, bt + 1 / steps);
      for (let k = 0; k < 30; k += 1) {
        const u = lo + (hi - lo) / 3, v = hi - (hi - lo) / 3;
        const du = Math.hypot(pointOn(c, from, u).x - at.x, pointOn(c, from, u).y - at.y), dv = Math.hypot(pointOn(c, from, v).x - at.x, pointOn(c, from, v).y - at.y);
        if (du <= dv) hi = v; else lo = u;
      }
      bt = (lo + hi) / 2; const p = pointOn(c, from, bt); bd = Math.hypot(p.x - at.x, p.y - at.y);
    }
    if (!best || bd < best.d) best = { index, t: bt, d: bd };
    from = endOf(c);
  });
  return best;
}

/** Command `c` (from `from`) split at t: the two halves. */
function splitCmd(c: Cmd, from: P, t: number): [Cmd, Cmd] {
  if (c[0] === "L") { const m = lerp(from, { x: c[1], y: c[2] }, t); return [["L", m.x, m.y], c]; }
  if (c[0] === "Q") {
    const q = { x: c[1], y: c[2] }, e = { x: c[3], y: c[4] }, a = lerp(from, q, t), b = lerp(q, e, t), m = lerp(a, b, t);
    return [["Q", a.x, a.y, m.x, m.y], ["Q", b.x, b.y, e.x, e.y]];
  }
  if (c[0] === "C") {
    const p1 = { x: c[1], y: c[2] }, p2 = { x: c[3], y: c[4] }, e = { x: c[5], y: c[6] };
    const a = lerp(from, p1, t), b = lerp(p1, p2, t), cc = lerp(p2, e, t), ab = lerp(a, b, t), bc = lerp(b, cc, t), m = lerp(ab, bc, t);
    return [["C", a.x, a.y, ab.x, ab.y, m.x, m.y], ["C", bc.x, bc.y, cc.x, cc.y, e.x, e.y]];
  }
  return [c, c];
}

/** Cut line `path` of stroke `stroke` at the spot nearest `at`: two lines (an open one), or the same line opened there (a closed one). */
export function cutLine(shape: ShapeElement, stroke: number, path: number, at: P): ShapeElement | null {
  const cmds = shape.strokes[stroke]?.paths[path];
  const spot = cmds && nearestOnLine(cmds, at);
  if (!cmds || !spot) return null;
  let from: P = { x: 0, y: 0 };
  for (let i = 0; i < spot.index; i += 1) from = cmds[i][0] === "M" ? { x: cmds[i][1] as number, y: cmds[i][2] as number } : endOf(cmds[i]);
  const [head, tail] = splitCmd(cmds[spot.index], from, spot.t);
  const cut = endOf(head);
  const before: Path = [...cmds.slice(0, spot.index), head], after: Path = [["M", cut.x, cut.y], tail, ...cmds.slice(spot.index + 1)];
  const start = cmds[0][0] === "M" ? { x: cmds[0][1], y: cmds[0][2] } : null, last = endOf(cmds[cmds.length - 1]);
  const closed = Boolean(start && Math.hypot(start.x - last.x, start.y - last.y) < 1e-3) && cmds.filter((c) => c[0] === "M").length === 1;
  // Too near an end of an open line: nothing to cut.
  const ends = (p: P) => start && (Math.hypot(p.x - start.x, p.y - start.y) < 0.5 || Math.hypot(p.x - last.x, p.y - last.y) < 0.5);
  if (!closed && ends(cut)) return null;
  const pieces: Path[] = closed ? [[...after, ...before.slice(1)]] : [before, after];
  const strokes = shape.strokes.map((s, i) => (i === stroke ? { ...s, paths: [...s.paths.slice(0, path), ...pieces, ...s.paths.slice(path + 1)] } : s));
  return { ...shape, strokes };
}

/** Which line (stroke, outline) is within `reach` of `at`, nearest first. */
export function lineAt(shape: ShapeElement, at: P, reach: number): { stroke: number; path: number; d: number } | null {
  let best: { stroke: number; path: number; d: number } | null = null;
  shape.strokes.forEach((s, si) => s.paths.forEach((cmds, pi) => {
    const spot = nearestOnLine(cmds, at), limit = Math.max(reach, s.style.w / 2);
    if (spot && spot.d <= limit && (!best || spot.d < best.d)) best = { stroke: si, path: pi, d: spot.d };
  }));
  return best;
}
