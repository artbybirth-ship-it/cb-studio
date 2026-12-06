// lib/drawing.ts fitCurve: the Pencil works like Illustrator's (recordings of 5 Dec 2026): the hand's wobble is ironed out,
// each stretch between corners is one clean curve, corners stay sharp even where the hand rounded them, and a flick where the
// pen lifted is cut off.
const assert = require("assert");
const d = require("./drawing.js");

let seed = 7;
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; };
const zoom = 2.91, unit = 1 / zoom, tolerance = (0.6 + 0.5 * 9) / zoom; // Smooth 50 at 291%, as in PenOverlay
const opts = { unit };

/** The clean shape (screen px): quadratic stretches, sampled every 0.5px. */
const clean = (stretches) => {
  const pts = [];
  for (const [a, c, b] of stretches) {
    const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.5);
    for (let i = pts.length ? 1 : 0; i <= n; i += 1) {
      const t = i / n, u = 1 - t;
      pts.push({ x: u * u * a[0] + 2 * u * t * c[0] + t * t * b[0], y: u * u * a[1] + 2 * u * t * c[1] + t * t * b[1] });
    }
  }
  return pts;
};
/**
 * As a hand draws it (screen px in, layer units out): corners rounded off over `round` px, a slow wobble of `wobble` px,
 * a little shake, a sample every ~2px; `hook` adds a flick of that many px at the end.
 */
const hand = (pts, { round = 6, wobble = 2, hook = 0 } = {}) => {
  const k = Math.round(round / 0.5);
  let soft = pts.map((p, i) => {
    const a = Math.max(0, i - k), b = Math.min(pts.length - 1, i + k), span = Math.min(i - a, b - i);
    let x = 0, y = 0;
    for (let j = i - span; j <= i + span; j += 1) { x += pts[j].x; y += pts[j].y; }
    return { x: x / (2 * span + 1), y: y / (2 * span + 1) };
  });
  let s = 0;
  const phase = rnd() * 6;
  soft = soft.map((p, i) => {
    if (i) s += Math.hypot(p.x - soft[i - 1].x, p.y - soft[i - 1].y);
    const q = soft[Math.min(soft.length - 1, i + 1)], o = soft[Math.max(0, i - 1)];
    const len = Math.hypot(q.x - o.x, q.y - o.y) || 1, nx = -(q.y - o.y) / len, ny = (q.x - o.x) / len;
    const w = wobble * Math.sin(s / 5 + phase) * Math.sin(s / 17 + phase * 2);
    return { x: p.x + nx * w, y: p.y + ny * w };
  });
  if (hook) {
    const e = soft[soft.length - 1], f = soft[soft.length - 9];
    const dx = e.x - f.x, dy = e.y - f.y, l = Math.hypot(dx, dy);
    const ang = Math.atan2(dy, dx) + (2.2 * Math.PI) / 3;
    for (let i = 1; i <= hook * 2; i += 1) soft.push({ x: e.x + Math.cos(ang) * i * 0.5, y: e.y + Math.sin(ang) * i * 0.5 });
  }
  const out = [];
  for (let i = 0; i < soft.length; i += 4) out.push({ x: (soft[i].x + rnd() * 0.6) / zoom, y: (soft[i].y + rnd() * 0.6) / zoom });
  const last = soft[soft.length - 1];
  out.push({ x: last.x / zoom, y: last.y / zoom });
  return out;
};

const angle = (ax, ay, bx, by) => (Math.acos(Math.max(-1, Math.min(1, (ax * bx + ay * by) / (Math.hypot(ax, ay) * Math.hypot(bx, by))))) * 180) / Math.PI;
/** How far the line turns at anchor i (0 = smooth point); a handle pulled in points at the neighbouring anchor. */
const kinkAt = (list, i) => {
  const a = list[i], p = list[i - 1], n = list[i + 1];
  const pin = a.inX === a.x && a.inY === a.y, pout = a.outX === a.x && a.outY === a.y;
  const from = pin ? (p.outX === p.x && p.outY === p.y ? p : { x: p.outX, y: p.outY }) : { x: a.inX, y: a.inY };
  const to = pout ? (n.inX === n.x && n.inY === n.y ? n : { x: n.inX, y: n.inY }) : { x: a.outX, y: a.outY };
  return angle(a.x - from.x, a.y - from.y, to.x - a.x, to.y - a.y);
};
const kinks = (list) => list.slice(1, -1).map((_, k) => kinkAt(list, k + 1));
const near = (a, p, eps) => Math.hypot(a.x - p[0] / zoom, a.y - p[1] / zoom) < eps / zoom;
const sampled = (anchors) => {
  const out = [];
  for (let i = 0; i + 1 < anchors.length; i += 1) {
    const a = anchors[i], b = anchors[i + 1];
    for (let k = 0; k <= 80; k += 1) {
      const t = k / 80, u = 1 - t;
      out.push({ x: u * u * u * a.x + 3 * u * u * t * a.outX + 3 * u * t * t * b.inX + t * t * t * b.x, y: u * u * u * a.y + 3 * u * u * t * a.outY + 3 * u * t * t * b.inY + t * t * t * b.y });
    }
  }
  return out;
};
/** Furthest the fitted line strays from the clean shape (screen px), leaving out `skip` px at each end and the tips the hand rounded off (`tips`). */
const strayFrom = (anchors, shape, skip = 0, tips = []) => {
  const line = sampled(anchors);
  let s = 0, worst = 0;
  const total = shape.reduce((sum, p, i) => sum + (i ? Math.hypot(p.x - shape[i - 1].x, p.y - shape[i - 1].y) : 0), 0);
  shape.forEach((p, i) => {
    if (i) s += Math.hypot(p.x - shape[i - 1].x, p.y - shape[i - 1].y);
    if (s < skip || total - s < skip || tips.some(([x, y]) => Math.hypot(p.x - x, p.y - y) < 10)) return;
    worst = Math.max(worst, Math.min(...line.map((q) => Math.hypot(p.x / zoom - q.x, p.y / zoom - q.y))) * zoom);
  });
  return worst;
};

// The W from the recordings: from the top right down to a corner, up to a corner, down-left to a corner, up to the end.
const W = [
  [[1085, 490], [1040, 560], [988, 590]],
  [[988, 590], [1000, 555], [1025, 505]],
  [[1025, 505], [950, 575], [845, 590]],
  [[845, 590], [905, 560], [945, 485]],
];
const corners = [[988, 590], [1025, 505], [845, 590]];
const wShape = clean(W);
for (const [name, look] of [["W", {}], ["W with rounder corners", { round: 9 }], ["W, shakier", { wobble: 3 }], ["W with a flick at the end", { hook: 10 }]]) {
  const fit = d.fitCurve(hand(wShape, look), tolerance, opts);
  const stray = strayFrom(fit, wShape, 14, corners);
  console.log(name, "anchors", fit.length, "kinks", kinks(fit).map(Math.round).join(","), "stray", stray.toFixed(2));
  assert.strictEqual(fit.length, 5, `${name}: ${fit.length} anchors (Illustrator: the two ends and the three corners)`);
  corners.forEach((corner, k) => {
    assert.ok(near(fit[k + 1], corner, look.round ? 8 : 6), `${name}: corner ${k + 1} at ${corner} (got ${(fit[k + 1].x * zoom).toFixed(0)},${(fit[k + 1].y * zoom).toFixed(0)})`);
    assert.ok(kinkAt(fit, k + 1) > 60, `${name}: corner ${corner} stays sharp (turns ${kinkAt(fit, k + 1).toFixed(0)}°)`);
  });
  assert.ok(stray < 3, `${name}: the line follows the intended shape, not the wobble (${stray.toFixed(2)}px)`);
  assert.ok(near(fit[fit.length - 1], [945, 485], look.hook ? 4 : 2), `${name}: ends where the line ended${look.hook ? " (the flick cut off)" : ""}`);
}

// Smooth bends (no corners), drawn shakily: smooth points only, very few.
const sShape = clean([[[100, 300], [200, 100], [300, 300]], [[300, 300], [400, 500], [500, 300]]]);
const sFit = d.fitCurve(hand(sShape, { wobble: 2.5 }), tolerance, opts);
console.log("S anchors", sFit.length, "kinks", kinks(sFit).map(Math.round).join(","), "stray", strayFrom(sFit, sShape, 10).toFixed(2));
assert.ok(sFit.length <= 5, `S uses ${sFit.length} anchors`);
kinks(sFit).forEach((k) => assert.ok(k < 15, "an S-bend has no corners"));

const loopShape = [];
for (let i = 0; i <= 1500; i += 1) { const t = (i / 1500) * Math.PI * 2; loopShape.push({ x: 400 + 120 * Math.cos(t), y: 400 + 120 * Math.sin(t) }); }
const circle = d.fitCurve(hand(loopShape, { wobble: 2 }), tolerance, opts);
console.log("circle anchors", circle.length, "kinks", kinks(circle).map(Math.round).join(","));
assert.ok(circle.length <= 6, `circle uses ${circle.length} anchors`);
kinks(circle).forEach((k) => assert.ok(k < 15, "a circle has no corners"));

// A C (5 Dec screenshot): one curve can't keep a C round, so it gets three or four, all smooth, close to the shape.
const arc = (cx, cy, rx, ry, a0, a1) => { const out = []; for (let i = 0; i <= 1200; i += 1) { const t = ((a0 + ((a1 - a0) * i) / 1200) * Math.PI) / 180; out.push({ x: cx + rx * Math.cos(t), y: cy + ry * Math.sin(t) }); } return out; };
for (const [name, shape] of [["C", arc(400, 400, 45, 70, -40, -320)], ["small C", arc(400, 400, 25, 40, -35, -320)]]) {
  const fit = d.fitCurve(hand(shape, { wobble: 1.5 }), tolerance, opts);
  const stray = strayFrom(fit, shape, 3);
  console.log(name, "anchors", fit.length, "kinks", kinks(fit).map(Math.round).join(","), "stray", stray.toFixed(2));
  assert.ok(fit.length >= 4 && fit.length <= 5, `${name}: ${fit.length} anchors`);
  kinks(fit).forEach((k) => assert.ok(k < 15, `${name} has no corners`));
  assert.ok(stray < 3, `${name} keeps its shape (${stray.toFixed(2)}px)`);
}
// A circle drawn round to where it began: closed, smooth all round (the closing point too), close to the circle.
const ring = arc(400, 400, 60, 60, -90, 270);
const ringRaw = hand(ring, { wobble: 1.5 });
ringRaw[ringRaw.length - 1] = ringRaw[0];
const closed = d.closeFitted(d.fitCurve(ringRaw, tolerance, { unit, hooks: false }));
const loopKinks = closed.map((_, i) => kinkAt([closed[closed.length - 1], ...closed, closed[0]], i + 1));
console.log("closed circle anchors", closed.length, "kinks", loopKinks.map(Math.round).join(","), "stray", strayFrom([...closed, closed[0]], ring, 0).toFixed(2));
assert.ok(closed.length >= 4 && closed.length <= 6, `closed circle: ${closed.length} anchors`);
loopKinks.forEach((k) => assert.ok(k < 2, `a closed circle is smooth all round (${loopKinks.map(Math.round)})`));
assert.ok(strayFrom([...closed, closed[0]], ring, 0) < 3, "the circle keeps its shape");

// A tight curl (radius 15px) is a bend, not a corner.
const curlShape = [];
for (let i = 0; i <= 600; i += 1) { const t = (i / 600) * Math.PI * 1.6; curlShape.push({ x: 300 + 15 * Math.cos(t) + i * 0.25, y: 300 + 15 * Math.sin(t) }); }
const curl = d.fitCurve(hand([{ x: 160, y: 300 }, ...curlShape.map((p) => p)].concat([]), { round: 1, wobble: 0.3 }), tolerance, opts);
kinks(curl).forEach((k, i) => assert.ok(k < 30 || i === 0, `a curl has no corners (${kinks(curl).map(Math.round)})`));

// A zig-zag of straight strokes: straight lines between corners.
const zigShape = clean([[[100, 100], [150, 200], [200, 300]], [[200, 300], [250, 200], [300, 100]], [[300, 100], [350, 200], [400, 300]]]);
const zz = d.fitCurve(hand(zigShape, { wobble: 0.4 }), tolerance, opts);
console.log("zig-zag anchors", zz.length);
assert.strictEqual(zz.length, 4, `zig-zag has ${zz.length} anchors`);

// A straight line: two points.
assert.strictEqual(d.fitCurve(hand(clean([[[100, 100], [200, 150], [300, 200]]]), { wobble: 0.3 }), tolerance, opts).length, 2);

// Smooth (corners: false) rounds a corner instead of keeping it.
const round = d.fitCurve(hand(wShape), tolerance, { unit, corners: false });
assert.ok(kinks(round).every((k) => k < 15), "corners: false makes only smooth points");

// hooks: false keeps both ends exactly (a stroke redrawing part of a path); "end" keeps the start (carrying a path on).
const hooked = hand(wShape, { hook: 10 });
const kept = d.fitCurve(hooked, tolerance, { unit, hooks: false });
const lastIn = hooked[hooked.length - 1];
assert.ok(Math.hypot(kept[kept.length - 1].x - lastIn.x, kept[kept.length - 1].y - lastIn.y) < 1e-9 && kept[0].x === hooked[0].x, "hooks: false keeps the ends");
const onward = d.continuePath({ anchors: [d.cornerAnchor(0, 0), d.cornerAnchor(hooked[0].x, hooked[0].y)], closed: false }, 1, hooked.slice(1), tolerance, unit);
assert.ok(onward.anchors[1].x === hooked[0].x && onward.anchors[1].y === hooked[0].y, "carrying a path on keeps its end anchor");

// Small drawings (5 Dec screenshot: the inner curl of an ear came out as straight pieces with a false corner, and lost
// its hook as a "flick"). Drawn at screen size (unit 1, Smooth 50): each keeps its shape, its real sharp turns and no others.
{
  const deg = Math.PI / 180;
  const arcPts = (cx, cy, r, a0, a1) => { const o = []; for (let i = 0; i <= 60; i += 1) { const a = (a0 + ((a1 - a0) * i) / 60) * deg; o.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); } return o; };
  const quad = (a, c, b) => { const o = []; for (let i = 0; i <= 40; i += 1) { const t = i / 40, u = 1 - t; o.push([u * u * a[0] + 2 * u * t * c[0] + t * t * b[0], u * u * a[1] + 2 * u * t * c[1] + t * t * b[1]]); } return o; };
  const ear = (() => {
    const o = arcPts(0.45, 0.45, 0.4, -150, 20), c = o[o.length - 1], hc = [0.52, 0.66], h0 = [hc[0] + 0.15 * Math.cos(-50 * deg), hc[1] + 0.15 * Math.sin(-50 * deg)];
    return [...o, ...quad(c, [h0[0] + 0.12 * 0.766, h0[1] + 0.12 * 0.643], h0).slice(1), ...arcPts(hc[0], hc[1], 0.15, -50, -250).slice(1)];
  })();
  const shapes = {
    "ear curl": [ear, 1],
    "small loop": [[[0, 0.75], [0.25, 0.72], ...arcPts(0.5, 0.45, 0.25, 110, -250).slice(1), [0.75, 0.72], [1, 0.75]], 0],
    "small spiral": [Array.from({ length: 121 }, (_, i) => { const t = i / 120, a = (-90 + 540 * t) * deg, r = 0.5 - 0.35 * t; return [0.5 + r * Math.cos(a), 0.5 + r * Math.sin(a)]; }), 0],
    "small s": [[...arcPts(0.5, 0.27, 0.23, 0, -270), ...arcPts(0.5, 0.73, 0.23, -90, 180).slice(1)], 0],
    "hair tip": [[...quad([0, 1], [0.1, 0.3], [0.5, 0]), ...quad([0.5, 0], [0.6, 0.4], [0.8, 1]).slice(1)], 1],
  };
  // the pen: a sample every 1-2.5px, a little shake
  const pen = (line) => {
    const dense = [];
    line.forEach((p, i) => { if (!i) { dense.push(p); return; } const q = line[i - 1], n = Math.max(1, Math.ceil(Math.hypot(p[0] - q[0], p[1] - q[1]) / 0.1)); for (let k = 1; k <= n; k += 1) dense.push([q[0] + ((p[0] - q[0]) * k) / n, q[1] + ((p[1] - q[1]) * k) / n]); });
    const out = []; let acc = 0, gap = 1;
    dense.forEach((p, i) => { if (i) acc += Math.hypot(p[0] - dense[i - 1][0], p[1] - dense[i - 1][1]); if (!i || acc >= gap || i === dense.length - 1) { out.push({ x: p[0] + rnd() * 0.8, y: p[1] + rnd() * 0.8 }); acc = 0; gap = 1.75 + rnd() * 1.5; } });
    return out;
  };
  const turnOf = (a) => { const u = [a.x - a.inX, a.y - a.inY], v = [a.outX - a.x, a.outY - a.y]; return Math.hypot(...u) && Math.hypot(...v) ? angle(u[0], u[1], v[0], v[1]) : 180; };
  const curve = (anchors) => sampled(anchors).map((p) => ({ x: p.x, y: p.y }));
  const dist = (p, list) => Math.min(...list.map((q) => Math.hypot(p.x - q.x, p.y - q.y)));
  for (const [name, [shape, want]] of Object.entries(shapes)) for (const size of [24, 36, 60]) {
    const line = [];
    shape.forEach(([x, y], i) => {
      const p = { x: x * size, y: y * size };
      if (i) { const q = line[line.length - 1], n = Math.max(1, Math.ceil(Math.hypot(p.x - q.x, p.y - q.y) / 0.5)); for (let k = 1; k < n; k += 1) line.push({ x: q.x + ((p.x - q.x) * k) / n, y: q.y + ((p.y - q.y) * k) / n }); }
      line.push(p);
    });
    const fit = d.fitCurve(pen(shape.map(([x, y]) => [x * size, y * size])), 5.1, { unit: 1 });
    const corners = fit.slice(1, -1).filter((a) => turnOf(a) > 15).length;
    const c = curve(fit), stray = Math.max(...line.map((p) => dist(p, c)), ...c.map((p) => dist(p, line)));
    console.log(`${name} ${size}px anchors ${fit.length} corners ${corners} stray ${stray.toFixed(2)}`);
    assert.strictEqual(corners, want, `${name} at ${size}px: ${corners} sharp points (wanted ${want})`);
    assert.ok(stray < Math.max(2, size * 0.05), `${name} at ${size}px keeps its shape (${stray.toFixed(2)}px)`);
    assert.ok(fit.length <= 7, `${name} at ${size}px: ${fit.length} anchors`);
  }
}

console.log("pencil tests passed");
