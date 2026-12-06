// lib/drawing.ts smoothStart / smoothAdd / smoothResult: Illustrator's Smooth tool (Alt with the Pencil or the Brush). Only the
// stretch the drag passes over gets smoother; the rest keeps its points exactly; a second drag smooths more; rings stay closed.
const assert = require("assert");
const d = require("./drawing.js");

let seed = 11;
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; };
const unit = 1;
/** A hand-wobbly line along y = 0 from x 0 to 400, fitted tightly so it keeps its wobble (many points). */
const pts = [];
for (let x = 0; x <= 400; x += 1) pts.push({ x, y: Math.sin(x / 2.5) * 2 + rnd() * 2.5 });
const line = { anchors: d.fitCurve(pts, 0.4, { unit, corners: false }), closed: false };
const bend = (a, b, t) => { const u = 1 - t; return { x: u*u*u*a.x + 3*u*u*t*a.outX + 3*u*t*t*b.inX + t*t*t*b.x, y: u*u*u*a.y + 3*u*u*t*a.outY + 3*u*t*t*b.inY + t*t*t*b.y }; };
/** How far the line strays from y = 0 between x0 and x1 (mean |y|, sampled). */
const wobble = (path, x0, x1) => {
  let sum = 0, n = 0;
  const list = path.anchors, count = path.closed ? list.length : list.length - 1;
  for (let i = 0; i < count; i += 1) for (let k = 0; k < 20; k += 1) { const p = bend(list[i], list[(i + 1) % list.length], k / 20); if (p.x >= x0 && p.x <= x1) { sum += Math.abs(p.y); n += 1; } }
  return sum / Math.max(1, n);
};
const pass = (path, from, to, level = 2, radius = 12) => {
  const drag = d.smoothStart(path, unit);
  const steps = 40;
  for (let i = 0; i < steps; i += 1) d.smoothAdd(drag, { x: from.x + (to.x - from.x) * i / steps, y: from.y + (to.y - from.y) * i / steps }, { x: from.x + (to.x - from.x) * (i + 1) / steps, y: from.y + (to.y - from.y) * (i + 1) / steps });
  return d.smoothResult(drag, radius, level);
};

// 1. Nothing near the line: the very same line back.
const far = pass(line, { x: 0, y: 200 }, { x: 400, y: 200 });
assert.strictEqual(far, line, "a drag away from the line leaves it alone");

// 2. A drag over the left half: the left half smooths, the right half keeps every point exactly.
const once = pass(line, { x: 20, y: 0 }, { x: 180, y: 0 });
const keptRight = line.anchors.filter((a) => a.x > 230);
for (const a of keptRight) assert.ok(once.anchors.some((b) => b.x === a.x && b.y === a.y && b.inX === a.inX && b.outX === a.outX), `point at x ${a.x.toFixed(1)} kept`);
const w0 = wobble(line, 40, 160), w1 = wobble(once, 40, 160);
assert.ok(w1 < w0 * 0.75, `left half smoother (${w0.toFixed(2)} -> ${w1.toFixed(2)})`);
assert.ok(Math.abs(wobble(once, 260, 380) - wobble(line, 260, 380)) < 1e-9, "right half unchanged");
const leftBefore = line.anchors.filter((a) => a.x > 40 && a.x < 160).length, leftAfter = once.anchors.filter((a) => a.x > 40 && a.x < 160).length;
assert.ok(leftAfter < leftBefore, `fewer points where smoothed (${leftBefore} -> ${leftAfter})`);
assert.strictEqual(once.anchors[0].x, line.anchors[0].x, "open line keeps its start");
assert.strictEqual(once.anchors[once.anchors.length - 1].x, line.anchors[line.anchors.length - 1].x, "open line keeps its end");

// 3. A second drag smooths more; a stronger level smooths more than a lighter one.
const twice = pass(once, { x: 20, y: 0 }, { x: 180, y: 0 });
const w2 = wobble(twice, 40, 160);
assert.ok(w2 < w1, `second pass smooths more (${w1.toFixed(2)} -> ${w2.toFixed(2)})`);
const light = pass(line, { x: 20, y: 0 }, { x: 180, y: 0 }, 0), strong = pass(line, { x: 20, y: 0 }, { x: 180, y: 0 }, 4);
assert.ok(wobble(strong, 40, 160) < wobble(light, 40, 160), "Fidelity Smooth smooths more than Accurate");

// 4. A wobbly ring, smoothed across its start point: still closed, the far side keeps its points.
const ringPts = [];
for (let k = 0; k <= 360; k += 1) { const t = (k / 360) * Math.PI * 2, r = 100 + Math.sin(t * 17) * 3 + rnd() * 2; ringPts.push({ x: Math.cos(t) * r, y: Math.sin(t) * r }); }
ringPts[ringPts.length - 1] = { ...ringPts[0] };
const fitted = d.fitCurve(ringPts, 0.4, { unit, corners: false });
const ring = { anchors: d.closeFitted(fitted), closed: true };
const smoothedRing = pass(ring, { x: 100, y: -60 }, { x: 100, y: 60 });
assert.ok(smoothedRing.closed, "ring stays closed");
const farSide = ring.anchors.filter((a) => a.x < -50);
for (const a of farSide) assert.ok(smoothedRing.anchors.some((b) => b.x === a.x && b.y === a.y), "far side of the ring kept");
assert.ok(smoothedRing.anchors.length < ring.anchors.length, `ring has fewer points where smoothed (${ring.anchors.length} -> ${smoothedRing.anchors.length})`);
// Every point of the result sits near the old ring (smoothing does not move the line far).
for (const a of smoothedRing.anchors) { const r = Math.hypot(a.x, a.y); assert.ok(r > 92 && r < 108, `ring point stays near (${r.toFixed(1)})`); }

// 5. The whole ring touched: smoothed all round, still closed.
const all = d.smoothStart(ring, unit);
for (let k = 0; k < 72; k += 1) { const a = (k / 72) * Math.PI * 2, b = ((k + 1) / 72) * Math.PI * 2; d.smoothAdd(all, { x: Math.cos(a) * 100, y: Math.sin(a) * 100 }, { x: Math.cos(b) * 100, y: Math.sin(b) * 100 }); }
const round = d.smoothResult(all, 12, 2);
assert.ok(round.closed && round.anchors.length >= 3 && round.anchors.length < ring.anchors.length, `whole ring smoothed (${ring.anchors.length} -> ${round.anchors.length})`);

console.log(`smooth: line ${line.anchors.length} pts, wobble ${w0.toFixed(2)} -> ${w1.toFixed(2)} -> ${w2.toFixed(2)}; ring ${ring.anchors.length} -> ${smoothedRing.anchors.length} (part), ${round.anchors.length} (all)`);
console.log("smooth tests passed");
