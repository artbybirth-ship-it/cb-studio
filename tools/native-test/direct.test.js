// lib/drawing.ts behind Direct Selection (A): lines found exactly at any zoom, the box's segments, cutting, and drawing <-> stage.
const assert = require("assert");
const d = require("./drawing.js");
const A = (x, y, ix, iy, ox, oy) => ({ x, y, inX: ix ?? x, inY: iy ?? y, outX: ox ?? x, outY: oy ?? y });
const bez = (a, b, t) => { const u = 1 - t, f = (p, q, r, s) => u*u*u*p + 3*u*u*t*q + 3*u*t*t*r + t*t*t*s; return { x: f(a.x, a.outX, b.inX, b.x), y: f(a.y, a.outY, b.inY, b.y) }; };
const shapes = { curve: [A(0, 0, 0, 0, 100, -80), A(300, 0, 200, -80)], s: [A(0, 0, 0, 0, 250, 200), A(300, 0, 50, -200)], loop: [A(0, 0, 0, 0, 400, 300), A(100, 0, -300, 300)], straight: [A(0, 0), A(300, 40)] };
for (const [name, anchors] of Object.entries(shapes)) for (const zoom of [1, 8, 64, 200]) for (let k = 1; k < 500; k += 1) {
  const t = k / 500, q = name === "straight" ? { x: 300 * t, y: 40 * t } : bez(...anchors, t);
  const hit = d.hitSegment({ anchors, closed: false }, q, 7 / zoom);
  assert(hit && hit.d < 0.01 / zoom + 1e-6, `${name} ${zoom}x t=${t} ${JSON.stringify(hit)}`);
}
const path = { anchors: shapes.curve, closed: false };
assert.equal(d.hitSegment(path, { x: 150, y: 0 }, 7), null, "far off the line: nothing");
// nearest point, not the first in reach
assert.equal(d.hitAnchor({ anchors: [A(0, 0), A(5, 0)], closed: false }, { x: 4, y: 0 }, 7), 1);
// the box: crossed anywhere, tiny, missed though inside the curve's bounds, holding it
const top = bez(...shapes.curve, 0.5);
const box = (x, y, r) => ({ x0: x - r, y0: y - r, x1: x + r, y1: y + r });
assert.deepEqual(d.segmentsInBox(path, box(top.x, top.y, 0.01)), [0]);
assert.deepEqual(d.segmentsInBox(path, box(150, -20, 10)), []);
assert.deepEqual(d.segmentsInBox(path, box(150, -30, 400)), [0]);
const square = { anchors: [A(0, 0), A(100, 0), A(100, 100), A(0, 100)], closed: true };
assert.deepEqual(d.segmentsInBox(square, { x0: 40, y0: -5, x1: 60, y1: 105 }), [0, 2]);
assert.deepEqual(d.segmentsInBox(square, { x0: -5, y0: 40, x1: 5, y1: 60 }), [3], "the closing segment");
// cutting
const xs = (paths) => paths.map((p) => p.anchors.map((a) => `${a.x},${a.y}`).join(" ") + (p.closed ? " z" : ""));
assert.deepEqual(xs(d.deleteSegment(square, 1)), ["100,100 0,100 0,0 100,0"]);
assert.deepEqual(xs(d.deleteSegment(square, 3)), ["0,0 100,0 100,100 0,100"]);
assert.deepEqual(xs(d.deleteAnchorsSplit(square, new Set(), new Set([0, 2]))), ["100,0 100,100", "0,100 0,0"]);
assert.deepEqual(xs(d.deleteAnchorsSplit(square, new Set([1]))), ["100,100 0,100 0,0"]);
assert.deepEqual(xs(d.deleteAnchorsSplit(square, new Set())), xs([square]));
// drawing <-> stage: there and back, and as the scene paints it (turn, skew, size and stretch, flip)
const o = { x: 40, y: 70, scale: 1.5, rotation: 25, stretchX: 2, stretchY: 0.4, skewX: 15, skewY: -8, flipX: true };
const w = d.drawingToWorld(o, { x: 12, y: -7 }), back = d.worldToDrawing(o, w);
assert(Math.hypot(back.x - 12, back.y + 7) < 1e-9);
const r = (g) => g * Math.PI / 180, fx = -12 * 1.5 * 2, fy = -7 * 1.5 * 0.4, kx = fx + Math.tan(r(15)) * fy, ky = Math.tan(r(-8)) * fx + fy;
assert(Math.abs(w.x - (40 + kx * Math.cos(r(25)) - ky * Math.sin(r(25)))) < 1e-9 && Math.abs(w.y - (70 + kx * Math.sin(r(25)) + ky * Math.cos(r(25)))) < 1e-9);
console.log("direct selection: all passed");

// Copy of a Direct Selection (Illustrator): a picked segment alone; a solid point bridges the two segments it joins; open points take nothing.
{
  const sq = { closed: true, anchors: [A(0, 0, -5, 0, 5, 0), A(10, 0, 10, -5, 10, 5), A(10, 10), A(0, 10)] };
  const none = () => false;
  assert.equal(d.copiedPieces([sq], none, none)[0].closed, true, "nothing picked inside it: the drawing whole");
  assert.equal(d.copiedPieces([sq], () => true, none)[0].closed, true, "all points solid: the closed shape whole");
  const one = d.copiedPieces([sq], none, (p, i) => i === 0);
  assert.equal(one.length, 1); assert.equal(one[0].closed, false); assert.equal(one[0].anchors.length, 2, "one segment: two points");
  assert.deepEqual([one[0].anchors[0].inX, one[0].anchors[0].outX, one[0].anchors[1].inY, one[0].anchors[1].outY], [0, 5, -5, 0], "end handles outside the run go");
  const wrap = d.copiedPieces([sq], none, (p, i) => i === 3 || i === 0);
  assert.equal(wrap.length, 1, "a run over the start of a closed path stays one piece"); assert.deepEqual(wrap[0].anchors.map((a) => [a.x, a.y]), [[0, 10], [0, 0], [10, 0]]);
  assert.deepEqual(d.copiedPieces([sq], (p, i) => i === 0, none)[0].anchors.map((a) => [a.x, a.y]), [[0, 10], [0, 0], [10, 0]], "a solid point of a closed path: both its segments, over the start");
  assert.equal(d.copiedPieces([sq], none, () => true)[0].closed, true, "every segment of a closed path: closed");
  // The user's three-point line: a click between the 1st and 2nd point copies 1st -> 2nd; Shift+click on the 2nd (solid) copies 1st -> 3rd.
  const three = { closed: false, anchors: [A(0, 0), A(0, 10), A(0, 20)] };
  assert.deepEqual(d.copiedPieces([three], none, (p, i) => i === 0)[0].anchors.map((a) => a.y), [0, 10], "segment 1st -> 2nd only");
  assert.deepEqual(d.copiedPieces([three], (p, i) => i === 1, (p, i) => i === 0)[0].anchors.map((a) => a.y), [0, 10, 20], "solid 2nd point: 1st -> 3rd");
  // Five points: 2nd and 3rd solid copy 1st -> 4th (4th -> 5th left out); 2nd, 3rd and 4th solid copy the whole line.
  const five = { closed: false, anchors: [A(0, 0), A(0, 10), A(0, 20), A(0, 30), A(0, 40)] };
  assert.deepEqual(d.copiedPieces([five], (p, i) => i === 1 || i === 2, none).map((q) => q.anchors.map((a) => a.y)), [[0, 10, 20, 30]], "1st -> 4th");
  assert.deepEqual(d.copiedPieces([five], (p, i) => i >= 1 && i <= 3, none).map((q) => q.anchors.map((a) => a.y)), [[0, 10, 20, 30, 40]], "the whole line");
  // Open points between solid ones do not join them: 2nd and 4th solid give 1st -> 3rd and 3rd -> 5th, which meet at the 3rd: one line.
  assert.deepEqual(d.copiedPieces([five], (p, i) => i === 1 || i === 3, none).map((q) => q.anchors.map((a) => a.y)), [[0, 10, 20, 30, 40]], "touching bridges make one line");
  const seven = { closed: false, anchors: [0, 10, 20, 30, 40, 50, 60].map((y) => A(0, y)) };
  assert.deepEqual(d.copiedPieces([seven], (p, i) => i === 1 || i === 5, none).map((q) => q.anchors.map((a) => a.y)), [[0, 10, 20], [40, 50, 60]], "apart: two pieces, the middle left out");
  assert.deepEqual(d.copiedPieces([seven], (p, i) => i === 0, none)[0].anchors.map((a) => a.y), [0, 10], "the first point solid: its one segment");
}
console.log("copied pieces ok");
