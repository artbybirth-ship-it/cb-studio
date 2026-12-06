// lib/expand.ts: Object › Expand (Illustrator). A drawing's line as filled shapes covering exactly what the line painted.
// Checked by area: the expanded shapes are rasterised (non-zero fill, as drawings are) and compared with the stroke's own
// coverage worked out point by point (distance to the line ≤ half the weight, with its corners and ends).
const assert = require("assert");
const x = require("./expand.js");

const c = (px, py) => ({ x: px, y: py, inX: px, inY: py, outX: px, outY: py });
/** Sample points of a path's segments (for distance tests). */
const bez = (a, b, t) => { const u = 1 - t; return { x: u*u*u*a.x + 3*u*u*t*a.outX + 3*u*t*t*b.inX + t*t*t*b.x, y: u*u*u*a.y + 3*u*u*t*a.outY + 3*u*t*t*b.inY + t*t*t*b.y }; };
const flat = (path, n = 64) => {
  const out = [], list = path.anchors, count = path.closed ? list.length : list.length - 1;
  for (let i = 0; i < count; i += 1) { const a = list[i], b = list[(i + 1) % list.length]; const straight = a.outX === a.x && a.outY === a.y && b.inX === b.x && b.inY === b.y; const m = straight ? 1 : n; for (let k = 0; k < m; k += 1) out.push(bez(a, b, k / m)); }
  if (!path.closed && list.length) out.push({ x: list[list.length - 1].x, y: list[list.length - 1].y });
  return out;
};
/** Non-zero winding of point p over closed paths. */
const winding = (paths, p) => {
  let w = 0;
  for (const path of paths) {
    const pts = flat({ ...path, closed: true }, 48);
    for (let i = 0; i < pts.length; i += 1) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      if (a.y <= p.y) { if (b.y > p.y && (b.x - a.x) * (p.y - a.y) - (p.x - a.x) * (b.y - a.y) > 0) w += 1; }
      else if (b.y <= p.y && (b.x - a.x) * (p.y - a.y) - (p.x - a.x) * (b.y - a.y) < 0) w -= 1;
    }
  }
  return w;
};
const segDist = (p, a, b) => { const dx = b.x - a.x, dy = b.y - a.y, l = dx * dx + dy * dy; const t = l ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l)) : 0; return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy); };
const distTo = (pts, closed, p) => { let d = Infinity; const n = closed ? pts.length : pts.length - 1; for (let i = 0; i < n; i += 1) d = Math.min(d, segDist(p, pts[i], pts[(i + 1) % pts.length])); return d; };
/** Share of grid points where the expanded fill and the expected coverage disagree (points within `skip` of an edge are not judged). */
const mismatch = (paths, inStroke, box, step = 0.5) => {
  let bad = 0, n = 0;
  for (let py = box[1]; py <= box[3]; py += step) for (let px = box[0]; px <= box[2]; px += step) {
    const p = { x: px + 0.013, y: py + 0.017 };
    const want = inStroke(p);
    if (want === null) continue;
    const got = winding(paths, p) !== 0;
    n += 1; if (got !== want) bad += 1;
  }
  return bad / n;
};
const band = (h, d) => (Math.abs(d - h) < 0.3 ? null : d < h); // within 0.3 of the edge: not judged

// 1. A round-ended, round-cornered open zigzag: the outline covers exactly the points within half the weight of the line.
const zig = { anchors: [c(0, 0), c(60, 40), c(120, 0), c(180, 50)], closed: false };
const zigPts = flat(zig);
{
  const pieces = x.strokeOutline(zig, { width: 16, cap: "round", join: "round" });
  const paths = pieces.flatMap((p) => x.orientPiece(p));
  const m = mismatch(paths, (p) => band(8, distTo(zigPts, false, p)), [-12, -12, 192, 62], 1);
  assert(m < 0.002, `round zigzag coverage off by ${(m * 100).toFixed(2)}%`);
  console.log("expand: round zigzag ok", (m * 100).toFixed(3) + "%");
}

// 2. A closed rectangle with miter corners: a square ring, the middle empty, the inner corners clean (four points on the inner loop).
const rect = { anchors: [c(0, 0), c(100, 0), c(100, 60), c(0, 60)], closed: true };
{
  const pieces = x.strokeOutline(rect, { width: 10, cap: "butt", join: "miter" });
  assert.strictEqual(pieces.length, 1);
  const paths = x.orientPiece(pieces[0]);
  assert.strictEqual(paths.length, 2, "a closed line expands to an outer and an inner edge");
  const counts = paths.map((p) => p.anchors.length).sort((a, b) => a - b);
  assert.deepStrictEqual(counts, [4, 4], `rectangle ring has 4 + 4 points (got ${counts})`);
  const inRing = (p) => { const inside = (b) => p.x > b[0] && p.x < b[2] && p.y > b[1] && p.y < b[3]; const e = 0.3; if (Math.abs(Math.abs(p.x - 50) - 55) < e || Math.abs(Math.abs(p.x - 50) - 45) < e || Math.abs(Math.abs(p.y - 30) - 35) < e || Math.abs(Math.abs(p.y - 30) - 25) < e) return null; return inside([-5, -5, 105, 65]) && !inside([5, 5, 95, 55]); };
  const m = mismatch(paths, inRing, [-8, -8, 108, 68], 1);
  assert(m === 0, `rectangle ring coverage off by ${(m * 100).toFixed(2)}%`);
  console.log("expand: miter rectangle ring ok (4 + 4 points)");
}

// 3. A circle (four curves): the ring between radius 45 and 55, smooth (few points).
const k = 0.5523 * 50;
const circle = { anchors: [
  { x: 50, y: 0, inX: 50 - k, inY: 0, outX: 50 + k, outY: 0 }, { x: 100, y: 50, inX: 100, inY: 50 - k, outX: 100, outY: 50 + k },
  { x: 50, y: 100, inX: 50 + k, inY: 100, outX: 50 - k, outY: 100 }, { x: 0, y: 50, inX: 0, inY: 50 + k, outX: 0, outY: 50 - k }], closed: true };
{
  const paths = x.orientPiece(x.strokeOutline(circle, { width: 10, cap: "butt", join: "round" })[0]);
  const m = mismatch(paths, (p) => { const r = Math.hypot(p.x - 50, p.y - 50); return Math.abs(r - 55) < 0.4 || Math.abs(r - 45) < 0.4 ? null : r < 55 && r > 45; }, [-8, -8, 108, 108], 1);
  assert(m < 0.002, `circle ring coverage off by ${(m * 100).toFixed(2)}%`);
  const points = paths.reduce((n, p) => n + p.anchors.length, 0);
  assert(points <= 48, `circle ring stays light (${points} points)`);
  console.log("expand: circle ring ok", points, "points");
}

// 4. Dashes: one piece per dash, each the dash's length (butt ends).
{
  const line = { anchors: [c(0, 0), c(100, 0)], closed: false };
  const pieces = x.strokeOutline(line, { width: 4, cap: "butt", join: "miter", dashes: [10, 5] });
  assert.strictEqual(pieces.length, 7, `100 / (10 + 5) → 7 dashes (got ${pieces.length})`);
  const paths = pieces.flatMap((p) => x.orientPiece(p));
  const m = mismatch(paths, (p) => {
    if (Math.abs(Math.abs(p.y) - 2) < 0.3) return null;
    const s = ((p.x % 15) + 15) % 15;
    if (s < 0.3 || s > 14.7 || Math.abs(s - 10) < 0.3 || Math.abs(p.x - 100) < 0.3) return null;
    return Math.abs(p.y) < 2 && p.x >= 0 && p.x <= 100 && s < 10;
  }, [-5, -5, 105, 5], 0.5);
  assert(m < 0.002, `dash coverage off by ${(m * 100).toFixed(2)}%`);
  console.log("expand: dashes ok");
}

// 5. A whole drawing: Pen-style line with an arrowhead → one stroke part in the line's colour, covering line and arrow.
{
  const drawing = { id: "d", type: "drawing", name: "D", x: 0, y: 0, scale: 1, rotation: 0, opacity: 1, startTime: 0,
    paths: [{ anchors: [c(0, 0), c(100, 0)], closed: false }], strokeColor: "#ff0000", strokeWidth: 4, arrowEnd: "arrow", strokeRound: 0 };
  const parts = x.strokeParts(drawing);
  assert.strictEqual(parts.length, 1);
  assert.strictEqual(parts[0].color, "#ff0000");
  assert(winding(parts[0].paths, { x: 50, y: 0 }) !== 0, "the line is covered");
  assert(winding(parts[0].paths, { x: 108, y: 0 }) !== 0, "the arrowhead is covered");
  assert(winding(parts[0].paths, { x: 50, y: 5 }) === 0, "nothing outside the line");
  console.log("expand: drawing with arrowhead ok");
}

// 6. A tapered line (width shape) and a dashed rounded line come back as filled outlines too.
{
  const base = { id: "d", type: "drawing", name: "D", x: 0, y: 0, scale: 1, rotation: 0, opacity: 1, startTime: 0, paths: [zig], strokeColor: "#000", strokeWidth: 10 };
  const tapered = x.strokeParts({ ...base, strokeProfile: "taperBoth" });
  assert(tapered.length === 1 && tapered[0].paths.length >= 1, "taper expands");
  assert(winding(tapered[0].paths, zigPts[Math.floor(zigPts.length / 2)]) !== 0, "the middle of the tapered line is covered");
  const dashed = x.strokeParts({ ...base, strokeDash: 12, strokeGap: 8, strokeRound: 50 });
  assert(dashed.length === 1 && dashed[0].paths.length > 5, `dashes expand (${dashed[0] && dashed[0].paths.length})`);
  console.log("expand: taper and dashed ok");
}

// 7. Path data back into paths: arcs become curves on the circle.
{
  const [p] = x.pathsFromD("M10 0 A10 10 0 1 0 -10 0 A10 10 0 1 0 10 0Z");
  assert(p.closed && p.anchors.length >= 4);
  for (const pt of flat(p, 16)) assert(Math.abs(Math.hypot(pt.x, pt.y) - 10) < 0.02, "arc stays on its circle");
  console.log("expand: arcs ok");
}

// 8. The layer's place: shapes off-centre move the layer so they stay where they were drawn (turned and scaled).
{
  const layer = { x: 100, y: 50, scale: 2, rotation: 90 };
  const out = x.centred(layer, [{ anchors: [c(10, 0), c(30, 0), c(30, 20), c(10, 20)], closed: true }]);
  // the box centre (20, 10) in the layer is at 100 + R90·2·(20, 10) = (100 - 20, 50 + 40)
  assert(Math.abs(out.x - 80) < 1e-9 && Math.abs(out.y - 90) < 1e-9, `centre moved to ${out.x}, ${out.y}`);
  assert.deepStrictEqual(out.paths[0].anchors[0], c(-10, -10));
  console.log("expand: layer place kept");
}
// 9. A closed drawing's line (read back from the drawn path data): all four sides covered, the middle and the outside not.
{
  const drawing = { id: "r", type: "drawing", name: "R", x: 0, y: 0, scale: 1, rotation: 0, opacity: 1, startTime: 0,
    paths: [{ anchors: [c(-80, -60), c(80, -60), c(80, 60), c(-80, 60)], closed: true }], strokeColor: "#2a5ca8", strokeWidth: 3 };
  const [part] = x.strokeParts(drawing);
  for (const p of [{ x: 0, y: -60 }, { x: 80, y: 0 }, { x: 0, y: 60 }, { x: -80, y: 0 }]) assert(winding(part.paths, p) !== 0, `side at ${p.x}, ${p.y} covered`);
  for (const p of [{ x: 0, y: 0 }, { x: -60, y: 40 }, { x: 0, y: 70 }, { x: -90, y: 0 }]) assert(winding(part.paths, p) === 0, `${p.x}, ${p.y} left empty`);
  assert.deepStrictEqual(x.pathsFromD("M-80 -60 L80 -60 L80 60 L-80 60Z")[0].anchors.map((a) => [a.x, a.y, a.inX, a.inY]), [[-80, -60, -80, -60], [80, -60, 80, -60], [80, 60, 80, 60], [-80, 60, -80, 60]]);
  console.log("expand: closed drawing line ok");
}
console.log("expand tests passed");
