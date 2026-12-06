import type { DrawAnchor, DrawPath, EditorObject } from "@/types";
import { cornerAnchor, pathsBounds, type Pt } from "./drawing";
import { MITER_LIMIT, drawingShapes } from "./drawStroke";

/**
 * Object › Expand (Illustrator): a drawing's line becomes filled shapes that look exactly as the line did (its weight,
 * corners, ends, dashes, width shape, Round edge, arrowheads and brush), and its fill becomes a shape of its own. Pure
 * geometry: paths in, paths out, in the drawing's own units. The shapes are filled with the non-zero rule (as drawings
 * are), so every piece's outer edge runs one way and its holes the other way.
 */

// ---- Bezier pieces: a path as cubic segments (a straight one keeps its handles on its ends).
type Cubic = [Pt, Pt, Pt, Pt];
const P = (x: number, y: number): Pt => ({ x, y });
const add = (a: Pt, b: Pt) => P(a.x + b.x, a.y + b.y);
const sub = (a: Pt, b: Pt) => P(a.x - b.x, a.y - b.y);
const mul = (a: Pt, k: number) => P(a.x * k, a.y * k);
const dot = (a: Pt, b: Pt) => a.x * b.x + a.y * b.y;
const cross = (a: Pt, b: Pt) => a.x * b.y - a.y * b.x;
const len = (a: Pt) => Math.hypot(a.x, a.y);
const unit = (a: Pt) => { const l = len(a); return l < 1e-12 ? P(0, 0) : P(a.x / l, a.y / l); };
const near = (a: Pt, b: Pt, eps = 1e-9) => Math.abs(a.x - b.x) <= eps && Math.abs(a.y - b.y) <= eps;
const isLine = (c: Cubic) => near(c[0], c[1]) && near(c[2], c[3]);
const lineCubic = (a: Pt, b: Pt): Cubic => [a, a, b, b];

const at = (c: Cubic, t: number): Pt => {
  if (isLine(c)) return P(c[0].x + (c[3].x - c[0].x) * t, c[0].y + (c[3].y - c[0].y) * t); // a straight piece runs evenly
  const u = 1 - t;
  return P(u * u * u * c[0].x + 3 * u * u * t * c[1].x + 3 * u * t * t * c[2].x + t * t * t * c[3].x,
    u * u * u * c[0].y + 3 * u * u * t * c[1].y + 3 * u * t * t * c[2].y + t * t * t * c[3].y);
};
/** The direction of travel at t (a handle sitting on its point falls back to the next control point along). */
const tangent = (c: Cubic, t: number): Pt => {
  const u = 1 - t;
  const d = P(3 * u * u * (c[1].x - c[0].x) + 6 * u * t * (c[2].x - c[1].x) + 3 * t * t * (c[3].x - c[2].x),
    3 * u * u * (c[1].y - c[0].y) + 6 * u * t * (c[2].y - c[1].y) + 3 * t * t * (c[3].y - c[2].y));
  if (len(d) > 1e-9) return unit(d);
  if (t < 0.5) return unit(sub(near(c[2], c[0]) ? c[3] : c[2], c[0]));
  return unit(sub(c[3], near(c[1], c[3]) ? c[0] : c[1]));
};
const split = (c: Cubic, t: number): [Cubic, Cubic] => {
  const l = (a: Pt, b: Pt) => add(a, mul(sub(b, a), t));
  const a = l(c[0], c[1]), b = l(c[1], c[2]), d = l(c[2], c[3]), e = l(a, b), f = l(b, d), g = l(e, f);
  return [[c[0], a, e, g], [g, f, d, c[3]]];
};
/** A part of a cubic, t0..t1. */
const part = (c: Cubic, t0: number, t1: number): Cubic => {
  if (t0 <= 0 && t1 >= 1) return c;
  if (isLine(c)) return lineCubic(at(c, t0), at(c, t1));
  const right = t0 > 0 ? split(c, t0)[1] : c;
  return t1 >= 1 ? right : split(right, (t1 - t0) / (1 - t0))[0];
};
/** Arc length table (t, s) of a cubic. */
const lengths = (c: Cubic, n = isLine(c) ? 1 : 48) => {
  const table: Array<[number, number]> = [[0, 0]];
  let s = 0, prev = c[0];
  for (let i = 1; i <= n; i += 1) { const p = at(c, i / n); s += len(sub(p, prev)); prev = p; table.push([i / n, s]); }
  return table;
};
const tAtLength = (table: Array<[number, number]>, s: number) => {
  if (s <= 0) return 0;
  const total = table[table.length - 1][1];
  if (s >= total) return 1;
  for (let i = 1; i < table.length; i += 1) {
    if (table[i][1] >= s) { const [t0, s0] = table[i - 1], [t1, s1] = table[i]; return t0 + ((s - s0) / Math.max(1e-12, s1 - s0)) * (t1 - t0); }
  }
  return 1;
};

const segmentsOf = (path: DrawPath): Cubic[] => {
  const list = path.anchors, out: Cubic[] = [];
  const count = path.closed ? list.length : list.length - 1;
  for (let i = 0; i < count; i += 1) {
    const a = list[i], b = list[(i + 1) % list.length];
    const c: Cubic = [P(a.x, a.y), P(a.outX, a.outY), P(b.inX, b.inY), P(b.x, b.y)];
    if (near(c[0], c[3], 1e-7) && near(c[1], c[0], 1e-7) && near(c[2], c[3], 1e-7)) continue; // nothing to draw
    out.push(c);
  }
  return out;
};

/** A closed run of cubics as a closed path (each joint an anchor with the two handles either side). */
const loopPath = (run: Cubic[]): DrawPath => {
  // Tidy first (Illustrator gives a square's ring 4 + 4 points): no zero-length pieces, and a straight piece that carries
  // straight on from the one before is one piece.
  let list = run.filter((c) => !(near(c[0], c[3], 1e-7) && near(c[1], c[0], 1e-7) && near(c[2], c[3], 1e-7)));
  if (!list.length) list = run.slice(0, 1);
  for (let changed = true; changed && list.length > 2;) {
    changed = false;
    for (let i = 0; i < list.length && list.length > 2; i += 1) {
      const a = list[i], b = list[(i + 1) % list.length];
      if (!isLine(a) || !isLine(b)) continue;
      const u = sub(a[3], a[0]), v = sub(b[3], b[0]);
      if (Math.abs(cross(unit(u), unit(v))) > 1e-7 || dot(u, v) <= 0) continue;
      const merged = lineCubic(a[0], b[3]);
      if (i + 1 < list.length) list.splice(i, 2, merged); else { list.splice(i, 1, merged); list.shift(); }
      changed = true;
    }
  }
  const anchors: DrawAnchor[] = list.map((c, i) => {
    const prev = list[(i - 1 + list.length) % list.length];
    return { x: c[0].x, y: c[0].y, inX: prev[2].x, inY: prev[2].y, outX: c[1].x, outY: c[1].y };
  });
  return { anchors, closed: true };
};

// ---- SVG path data (the shapes lib/drawStroke draws) back into paths: M L H V C S Q T A Z.
const arcCubics = (p0: Pt, rx: number, ry: number, angle: number, large: boolean, sweep: boolean, p1: Pt): Cubic[] => {
  if (near(p0, p1)) return [];
  rx = Math.abs(rx); ry = Math.abs(ry);
  if (rx < 1e-9 || ry < 1e-9) return [lineCubic(p0, p1)];
  const phi = (angle * Math.PI) / 180, cosP = Math.cos(phi), sinP = Math.sin(phi);
  const dx = (p0.x - p1.x) / 2, dy = (p0.y - p1.y) / 2;
  const x1 = cosP * dx + sinP * dy, y1 = -sinP * dx + cosP * dy;
  const lambda = (x1 * x1) / (rx * rx) + (y1 * y1) / (ry * ry);
  if (lambda > 1) { const k = Math.sqrt(lambda); rx *= k; ry *= k; }
  const num = rx * rx * ry * ry - rx * rx * y1 * y1 - ry * ry * x1 * x1;
  const den = rx * rx * y1 * y1 + ry * ry * x1 * x1;
  let co = Math.sqrt(Math.max(0, num / den));
  if (large === sweep) co = -co;
  const cx1 = (co * rx * y1) / ry, cy1 = (-co * ry * x1) / rx;
  const cx = cosP * cx1 - sinP * cy1 + (p0.x + p1.x) / 2, cy = sinP * cx1 + cosP * cy1 + (p0.y + p1.y) / 2;
  const ang = (ux: number, uy: number, vx: number, vy: number) => Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
  const t1 = ang(1, 0, (x1 - cx1) / rx, (y1 - cy1) / ry);
  let dt = ang((x1 - cx1) / rx, (y1 - cy1) / ry, (-x1 - cx1) / rx, (-y1 - cy1) / ry);
  if (!sweep && dt > 0) dt -= 2 * Math.PI; else if (sweep && dt < 0) dt += 2 * Math.PI;
  const n = Math.max(1, Math.ceil(Math.abs(dt) / (Math.PI / 2) - 1e-9));
  const step = dt / n, k = (4 / 3) * Math.tan(step / 4);
  const point = (t: number) => P(cx + rx * Math.cos(t) * cosP - ry * Math.sin(t) * sinP, cy + rx * Math.cos(t) * sinP + ry * Math.sin(t) * cosP);
  const deriv = (t: number) => P(-rx * Math.sin(t) * cosP - ry * Math.cos(t) * sinP, -rx * Math.sin(t) * sinP + ry * Math.cos(t) * cosP);
  const out: Cubic[] = [];
  for (let i = 0; i < n; i += 1) {
    const a = t1 + i * step, b = a + step;
    const pa = i === 0 ? p0 : point(a), pb = i === n - 1 ? p1 : point(b);
    out.push([pa, add(pa, mul(deriv(a), k)), sub(pb, mul(deriv(b), k)), pb]);
  }
  return out;
};

/** Paths of SVG path data (each subpath; a subpath that is not closed with Z is open). */
export function pathsFromD(d: string): DrawPath[] {
  const tokens = d.match(/[a-zA-Z]|-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/g) || [];
  const out: DrawPath[] = [];
  let i = 0, cmd = "", cur = P(0, 0), start = P(0, 0), lastCtrl: Pt | null = null, lastQ: Pt | null = null;
  let run: Cubic[] = [];
  const flush = (closed: boolean) => {
    if (!run.length) return;
    if (closed && !near(run[run.length - 1][3], run[0][0], 1e-6)) run.push(lineCubic(run[run.length - 1][3], run[0][0]));
    if (closed) {
      // the run now goes all the way round (Z's line back to the start included): one anchor per segment start
      out.push(run.length === 1 && isLine(run[0]) ? { anchors: [cornerAnchor(run[0][0].x, run[0][0].y), cornerAnchor(run[0][3].x, run[0][3].y)], closed: true } : loopPath(run));
    } else {
      const anchors: DrawAnchor[] = [{ x: run[0][0].x, y: run[0][0].y, inX: run[0][0].x, inY: run[0][0].y, outX: run[0][1].x, outY: run[0][1].y }];
      run.forEach((c, k) => { const next = run[k + 1]; anchors.push({ x: c[3].x, y: c[3].y, inX: c[2].x, inY: c[2].y, outX: next ? next[1].x : c[3].x, outY: next ? next[1].y : c[3].y }); });
      out.push({ anchors, closed: false });
    }
    run = [];
  };
  const n = () => Number(tokens[i++]);
  while (i < tokens.length) {
    if (/[a-zA-Z]/.test(tokens[i])) cmd = tokens[i++];
    const rel = cmd === cmd.toLowerCase(), C = cmd.toUpperCase();
    const pt = (x: number, y: number) => (rel ? P(cur.x + x, cur.y + y) : P(x, y));
    if (C === "Z") { flush(true); cur = start; lastCtrl = lastQ = null; continue; }
    if (C === "M") { flush(false); cur = start = pt(n(), n()); cmd = rel ? "l" : "L"; lastCtrl = lastQ = null; continue; }
    if (C === "L") { const p = pt(n(), n()); run.push(lineCubic(cur, p)); cur = p; lastCtrl = lastQ = null; continue; }
    if (C === "H") { const x = n(); const p = P(rel ? cur.x + x : x, cur.y); run.push(lineCubic(cur, p)); cur = p; lastCtrl = lastQ = null; continue; }
    if (C === "V") { const y = n(); const p = P(cur.x, rel ? cur.y + y : y); run.push(lineCubic(cur, p)); cur = p; lastCtrl = lastQ = null; continue; }
    if (C === "C" || C === "S") {
      const c1 = C === "C" ? pt(n(), n()) : lastCtrl ? sub(mul(cur, 2), lastCtrl) : cur;
      const c2 = pt(n(), n()), p = pt(n(), n());
      run.push([cur, c1, c2, p]); lastCtrl = c2; lastQ = null; cur = p; continue;
    }
    if (C === "Q" || C === "T") {
      const q: Pt = C === "Q" ? pt(n(), n()) : lastQ ? sub(mul(cur, 2), lastQ) : cur;
      const p = pt(n(), n());
      run.push([cur, add(cur, mul(sub(q, cur), 2 / 3)), add(p, mul(sub(q, p), 2 / 3)), p]); lastQ = q; lastCtrl = null; cur = p; continue;
    }
    if (C === "A") {
      const rx = n(), ry = n(), angle = n(), large = n() !== 0, sweep = n() !== 0, p = pt(n(), n());
      run.push(...arcCubics(cur, rx, ry, angle, large, sweep, p)); cur = p; lastCtrl = lastQ = null; continue;
    }
    i += 1; // unknown: skip
  }
  flush(false);
  return out;
}

// ---- Offsetting a cubic: pieces whose ends sit at the right distance and whose middle and quarters match the true offset.
const offsetPoint = (c: Cubic, t: number, d: number) => { const tg = tangent(c, t); return add(at(c, t), P(-tg.y * d, tg.x * d)); };
function offsetCubic(c: Cubic, d: number, tol: number, depth = 0): Cubic[] {
  if (isLine(c)) { const tg = unit(sub(c[3], c[0])), n = P(-tg.y * d, tg.x * d); return [lineCubic(add(c[0], n), add(c[3], n))]; }
  const q0 = offsetPoint(c, 0, d), q3 = offsetPoint(c, 1, d);
  const u = sub(c[1], c[0]), v = sub(c[2], c[3]);
  const uu = len(u) > 1e-9 ? u : mul(tangent(c, 0), len(sub(c[3], c[0])) / 3), vv = len(v) > 1e-9 ? v : mul(tangent(c, 1), -len(sub(c[3], c[0])) / 3);
  // B(½) = (q0 + 3q1 + 3q2 + q3) / 8 = target, with q1 = q0 + a·u and q2 = q3 + b·v.
  const target = offsetPoint(c, 0.5, d);
  const r = mul(sub(sub(mul(target, 8), mul(q0, 4)), mul(q3, 4)), 1 / 3);
  const det = cross(uu, vv);
  let a = 1, b = 1;
  if (Math.abs(det) > 1e-9 * len(uu) * len(vv)) { a = cross(r, vv) / det; b = cross(uu, r) / det; }
  else { const k = dot(r, add(uu, vv)) / Math.max(1e-12, dot(add(uu, vv), add(uu, vv))); a = b = k; }
  const fitted: Cubic = [q0, add(q0, mul(uu, a)), add(q3, mul(vv, b)), q3];
  const err = Math.max(len(sub(at(fitted, 0.25), offsetPoint(c, 0.25, d))), len(sub(at(fitted, 0.75), offsetPoint(c, 0.75, d))));
  if ((err <= tol && a > -0.05 && b > -0.05) || depth >= 7) return [fitted];
  const [l, rr] = split(c, 0.5);
  return [...offsetCubic(l, d, tol, depth + 1), ...offsetCubic(rr, d, tol, depth + 1)];
}

/** A quarter-or-less circular arc about `centre` from a to b (radius h), as cubics. */
const arcAround = (centre: Pt, a: Pt, b: Pt, h: number, turnSign: number): Cubic[] => {
  const a0 = Math.atan2(a.y - centre.y, a.x - centre.x);
  let a1 = Math.atan2(b.y - centre.y, b.x - centre.x);
  let dt = a1 - a0;
  if (turnSign > 0) { while (dt < 0) dt += 2 * Math.PI; } else { while (dt > 0) dt -= 2 * Math.PI; }
  if (Math.abs(dt) < 1e-6) return [];
  a1 = a0 + dt;
  const n = Math.max(1, Math.ceil(Math.abs(dt) / (Math.PI / 2) - 1e-9)), step = dt / n, k = (4 / 3) * Math.tan(step / 4);
  const out: Cubic[] = [];
  for (let i = 0; i < n; i += 1) {
    const s = a0 + i * step, e = s + step;
    const ps = i === 0 ? a : P(centre.x + h * Math.cos(s), centre.y + h * Math.sin(s));
    const pe = i === n - 1 ? b : P(centre.x + h * Math.cos(e), centre.y + h * Math.sin(e));
    out.push([ps, P(ps.x - k * h * Math.sin(s), ps.y + k * h * Math.cos(s)), P(pe.x + k * h * Math.sin(e), pe.y - k * h * Math.cos(e)), pe]);
  }
  return out;
};

export type StrokeSpec = { width: number; cap: "butt" | "round" | "square"; join: "miter" | "round" | "bevel"; miterLimit?: number; dashes?: number[] | null };

/**
 * One side of a run of segments, offset by d (left of travel for d > 0), with its corners joined: the outside of a
 * corner by the join (miter, cut square past the miter limit, round or bevel), the inside where the two edges cross
 * (straight edges) or through the corner point (curves; the fill rule covers the overlap).
 */
function side(run: Cubic[], d: number, spec: StrokeSpec, closed: boolean, tol: number): Cubic[] {
  const h = Math.abs(d);
  const pieces = run.map((c) => offsetCubic(c, d, tol));
  const out: Cubic[] = [];
  const limit = spec.miterLimit ?? MITER_LIMIT;
  const joinAt = (i: number) => {
    // corner between run[i] and run[i + 1] (wrapping when closed)
    const c1 = run[i], c2 = run[(i + 1) % run.length];
    const p1 = pieces[i], p2 = pieces[(i + 1) % run.length];
    const t1 = tangent(c1, 1), t2 = tangent(c2, 0);
    const turn = cross(t1, t2), cos = Math.max(-1, Math.min(1, dot(t1, t2)));
    if (Math.abs(turn) < 1e-9 && cos > 0) return [] as Cubic[];
    const A = p1[p1.length - 1][3], B = p2[0][0], V = c1[3];
    if (near(A, B, 1e-9)) return [];
    const outer = dot(sub(B, A), t1) > 0 || (cos < -0.9999);
    if (!outer) {
      if (isLine(c1) && isLine(c2)) {
        // the two straight edges cross: trim both to the crossing
        const e1 = p1[p1.length - 1], e2 = p2[0];
        const r = sub(e1[3], e1[0]), s = sub(e2[3], e2[0]), den = cross(r, s);
        if (Math.abs(den) > 1e-12) {
          const t = cross(sub(e2[0], e1[0]), s) / den, u = cross(sub(e2[0], e1[0]), r) / den;
          if (t > 0 && t < 1 && u > 0 && u < 1) {
            const X = add(e1[0], mul(r, t));
            p1[p1.length - 1] = lineCubic(e1[0], X); p2[0] = lineCubic(X, e2[3]);
            return [];
          }
        }
      }
      return [lineCubic(A, V), lineCubic(V, B)];
    }
    if (spec.join === "round") return arcAround(V, A, B, h, Math.sign(cross(sub(A, V), sub(B, V))) || 1);
    if (spec.join === "miter") {
      const half = Math.acos(cos) / 2; // half the turn
      const ratio = 1 / Math.max(1e-9, Math.cos(half)); // miter length / width
      if (ratio <= limit) {
        const M = add(A, mul(t1, h * Math.tan(half)));
        return [lineCubic(A, M), lineCubic(M, B)];
      }
    }
    return [lineCubic(A, B)];
  };
  const joins = run.map((_, i) => (closed || i < run.length - 1 ? joinAt(i) : []));
  pieces.forEach((list, i) => { out.push(...list, ...joins[i]); });
  return out;
}

const reverseCubics = (list: Cubic[]): Cubic[] => list.slice().reverse().map((c) => [c[3], c[2], c[1], c[0]] as Cubic);

/** The end of an open run: from the left edge round the end to the right edge (butt, round or square). */
function cap(p: Pt, t: Pt, h: number, kind: StrokeSpec["cap"], from: Pt, to: Pt): Cubic[] {
  if (kind === "round") {
    const tip = add(p, mul(t, h));
    return [...arcAround(p, from, tip, h, Math.sign(cross(sub(from, p), sub(tip, p))) || 1), ...arcAround(p, tip, to, h, Math.sign(cross(sub(tip, p), sub(to, p))) || 1)];
  }
  if (kind === "square") { const a = add(from, mul(t, h)), b = add(to, mul(t, h)); return [lineCubic(from, a), lineCubic(a, b), lineCubic(b, to)]; }
  return [lineCubic(from, to)];
}

/** A run of segments (open or closed) as filled outline loops. */
function strokeRun(run: Cubic[], closed: boolean, spec: StrokeSpec, tol: number): DrawPath[] {
  const h = spec.width / 2;
  if (!run.length || h <= 0) return [];
  const left = side(run, h, spec, closed, tol);
  const right = side(run, -h, spec, closed, tol);
  if (closed) return [loopPath(left), loopPath(reverseCubics(right))];
  const first = run[0], last = run[run.length - 1];
  const back = reverseCubics(right);
  const endCap = cap(last[3], tangent(last, 1), h, spec.cap, left[left.length - 1][3], back[0][0]);
  const startCap = cap(first[0], mul(tangent(first, 0), -1), h, spec.cap, back[back.length - 1][3], left[0][0]);
  return [loopPath([...left, ...endCap, ...back, ...startCap])];
}

/** A dot: a round end on a dash of no length (or a single point with round ends) is a disc. */
const disc = (p: Pt, h: number): DrawPath => {
  const a = P(p.x + h, p.y);
  return loopPath([...arcAround(p, a, P(p.x - h, p.y), h, 1), ...arcAround(p, P(p.x - h, p.y), a, h, 1)]);
};

/** A path's line as filled outlines: each dash (or the whole line) a piece of its own (holes in a ring stay holes). */
export function strokeOutline(path: DrawPath, spec: StrokeSpec, tol = 0.05): DrawPath[][] {
  const segs = segmentsOf(path);
  const h = spec.width / 2;
  if (!segs.length) return path.anchors.length && spec.cap === "round" && h > 0 ? [[disc(P(path.anchors[0].x, path.anchors[0].y), h)]] : [];
  const dashes = spec.dashes && spec.dashes.length && spec.dashes.some((v) => v > 0) ? spec.dashes : null;
  if (!dashes) return [strokeRun(segs, path.closed, spec, tol)];
  // Dashes along the whole length, from the start (SVG): each dash an open run of the parts of segments it covers.
  const tables = segs.map((c) => lengths(c));
  const segLen = tables.map((t) => t[t.length - 1][1]);
  const total = segLen.reduce((a, b) => a + b, 0);
  const pattern = dashes.length % 2 ? [...dashes, ...dashes] : dashes;
  const pieces: DrawPath[][] = [];
  const cutRun = (a: number, b: number): Cubic[] => {
    const out: Cubic[] = [];
    let s0 = 0;
    segs.forEach((c, k) => {
      const s1 = s0 + segLen[k];
      if (b > s0 && a < s1) {
        const t0 = tAtLength(tables[k], Math.max(0, a - s0)), t1 = tAtLength(tables[k], Math.min(segLen[k], b - s0));
        if (t1 - t0 > 1e-9) out.push(part(c, t0, t1));
      }
      s0 = s1;
    });
    return out;
  };
  const pointAt = (s: number): Pt => {
    let s0 = 0;
    for (let k = 0; k < segs.length; k += 1) { if (s <= s0 + segLen[k] || k === segs.length - 1) return at(segs[k], tAtLength(tables[k], s - s0)); s0 += segLen[k]; }
    return segs[0][0];
  };
  for (let s = 0, k = 0; s < total + 1e-9 && pieces.length < 5000; k += 1) {
    const length = pattern[k % pattern.length];
    if (k % 2 === 0) {
      const e = Math.min(total, s + length);
      if (e - s > 1e-6) pieces.push(strokeRun(cutRun(s, e), false, spec, tol));
      else if (spec.cap === "round" && h > 0) pieces.push([disc(pointAt(s), h)]);
    }
    s += length;
    if (length <= 0 && pattern.every((v) => v <= 0)) break;
  }
  return pieces;
}

// ---- Winding: outer edges one way, holes the other, so pieces laid over each other add up under the non-zero rule.
const flatten = (path: DrawPath, n = 8): Pt[] => {
  const pts: Pt[] = [];
  for (const c of segmentsOf(path)) for (let i = 0; i < (isLine(c) ? 1 : n); i += 1) pts.push(at(c, i / (isLine(c) ? 1 : n)));
  return pts;
};
const area = (pts: Pt[]) => { let a = 0; for (let i = 0; i < pts.length; i += 1) { const p = pts[i], q = pts[(i + 1) % pts.length]; a += p.x * q.y - q.x * p.y; } return a / 2; };
const inside = (pts: Pt[], p: Pt) => {
  let hit = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i, i += 1) {
    const a = pts[i], b = pts[j];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) hit = !hit;
  }
  return hit;
};
const reverseLoop = (path: DrawPath): DrawPath => {
  const list = path.anchors.slice().reverse().map((a) => ({ x: a.x, y: a.y, inX: a.outX, inY: a.outY, outX: a.inX, outY: a.inY }));
  return { anchors: list, closed: true };
};
/** One piece's loops turned so its outer edges run one way (positive area) and each hole the other. */
export function orientPiece(loops: DrawPath[]): DrawPath[] {
  const flat = loops.map((loop) => flatten(loop));
  return loops.map((loop, i) => {
    if (flat[i].length < 3) return loop;
    const probe = flat[i][0];
    const depth = flat.reduce((n, other, j) => n + (j !== i && other.length >= 3 && Math.abs(area(other)) > Math.abs(area(flat[i])) && inside(other, probe) ? 1 : 0), 0);
    const want = depth % 2 === 0 ? 1 : -1;
    return Math.sign(area(flat[i])) === want || Math.abs(area(flat[i])) < 1e-12 ? loop : reverseLoop(loop);
  });
}

// ---- A layer's transform (as the stage draws it: rotate, skew, scale × stretch, flip), to keep shapes where they were.
export function layerMatrix(object: EditorObject): [number, number, number, number] {
  const r = (Number(object.rotation || 0) * Math.PI) / 180;
  const kx = Math.tan((Number(object.skewX || 0) * Math.PI) / 180), ky = Math.tan((Number(object.skewY || 0) * Math.PI) / 180);
  const s = Number(object.scale || 1);
  const sx = s * Number(object.stretchX ?? 1) * (object.flipX ? -1 : 1), sy = s * Number(object.stretchY ?? 1);
  // R · K · S, K = [[1, kx], [ky, 1]]
  const a = Math.cos(r), b = Math.sin(r);
  const k = [1 * sx, kx * sy, ky * sx, 1 * sy]; // K·S as [m11, m12, m21, m22]
  return [a * k[0] - b * k[2], a * k[1] - b * k[3], b * k[0] + a * k[2], b * k[1] + a * k[3]];
}
/** Paths in a layer's own units moved so their box is centred on the layer's origin, and the layer moved to match. */
export function centred(object: EditorObject, paths: DrawPath[]): { x: number; y: number; paths: DrawPath[] } {
  const box = pathsBounds(paths);
  const cx = box.minX + box.width / 2, cy = box.minY + box.height / 2;
  const m = layerMatrix(object);
  const shift = (a: DrawAnchor): DrawAnchor => ({ x: a.x - cx, y: a.y - cy, inX: a.inX - cx, inY: a.inY - cy, outX: a.outX - cx, outY: a.outY - cy });
  return { x: Number(object.x || 0) + m[0] * cx + m[1] * cy, y: Number(object.y || 0) + m[2] * cx + m[3] * cy, paths: paths.map((p) => ({ ...p, anchors: p.anchors.map(shift) })) };
}

// ---- A drawing expanded: its fill as one shape, its line as filled shapes (one per colour and see-through amount).
export type ExpandedPart = { kind: "fill" | "stroke"; color: string; opacity: number; paths: DrawPath[] };

/** What a drawing's line turns into (in its own units): pieces grouped by colour and opacity, in drawing order. */
export function strokeParts(object: EditorObject): ExpandedPart[] {
  const paths = object.paths || [];
  const { shapes } = drawingShapes({ ...object, fillColor: undefined }, paths);
  const parts: ExpandedPart[] = [];
  const into = (color: string, opacity: number, loops: DrawPath[]) => {
    if (!loops.length) return;
    let target = parts.find((p) => p.color === color && p.opacity === opacity);
    if (!target) { target = { kind: "stroke", color, opacity, paths: [] }; parts.push(target); }
    target.paths.push(...loops);
  };
  for (const shape of shapes) {
    const opacity = shape.opacity ?? 1;
    if (shape.stroke && shape.stroke !== "none" && (shape.strokeWidth ?? 0) > 0) {
      const spec: StrokeSpec = { width: shape.strokeWidth as number, cap: shape.cap || "butt", join: shape.join || "round",
        dashes: shape.dash ? shape.dash.split(/[ ,]+/).map(Number).filter((v) => Number.isFinite(v)) : null };
      for (const line of pathsFromD(shape.d)) for (const piece of strokeOutline(line, spec)) into(shape.stroke, opacity, orientPiece(piece));
    }
    if (shape.fill && shape.fill !== "none") {
      // a filled outline (width shape, Round edge, dashes as drawn, arrowheads, brush bands): each subpath closed
      const loops = pathsFromD(shape.d).filter((p) => p.anchors.length >= 2).map((p) => ({ ...p, closed: true }));
      into(shape.fill, opacity, orientPiece(loops));
    }
  }
  return parts;
}
