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
