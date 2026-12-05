#!/usr/bin/env node
/**
 * Stage C1 check: the scene timeline (frontend/lib/scene/document.ts) against every saved scene, read only through the API.
 *   node tools/stage-c/c1_roundtrip.js [base url]        (default http://localhost:3000)
 * 1. Round trip: fromScene(toScene(scene)) is exactly the saved scene (keys in any order).
 * 2. Frames: on every frame of every scene the timeline shows exactly the objects the editor shows (lib/layerRows inLayerSpan),
 *    in the same stacking order.
 * 3. Every object is one element, once.
 * 4. Edits come back: a moved / turned / scaled / skewed / flipped element and a retimed span write the right fields, and the
 *    matrix of the written object is the matrix that was set.
 */
const fs = require("fs"), path = require("path");
const root = path.resolve(__dirname, "../../frontend");
const ts = require(path.join(root, "node_modules/typescript"));

// Load lib/scene/document.ts and what it imports, compiled as CommonJS (as build-native-bundle does).
const cache = new Map();
function load(id) {
  if (cache.has(id)) return cache.get(id).exports;
  const file = path.join(root, id + ".ts");
  const js = ts.transpileModule(fs.readFileSync(file, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 }, fileName: file }).outputText;
  const mod = { exports: {} };
  cache.set(id, mod);
  new Function("module", "exports", "require", js)(mod, mod.exports, (req) => (req.startsWith(".") ? load(path.posix.normalize(path.posix.join(path.posix.dirname(id), req))) : require(req)));
  return mod.exports;
}
const doc = load("lib/scene/document");
const { inLayerSpan } = load("lib/layerRows");

const canon = (v) => (Array.isArray(v) ? v.map(canon) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canon(v[k])])) : v);
const same = (a, b) => JSON.stringify(canon(a)) === JSON.stringify(canon(b));
let failures = 0, checks = 0;
const fail = (what) => { failures += 1; if (failures <= 25) console.log("FAIL", what); };

(async () => {
  const base = process.argv[2] || "http://localhost:3000";
  const projects = await (await fetch(`${base}/api/projects`)).json();
  const scenes = projects.flatMap((p) => (p.scenes || []).map((s) => ({ project: p, scene: s })));
  // A made-up scene with what saved scenes do not use yet: a layer shared by objects with different frames, blank keyframes,
  // ⌘G groups with motion, Library instances, text, audio, a picture, a prop, hidden / locked / renamed layers, keys, odd
  // transforms, open-ended and zero-length spans, and an extra scene field.
  const A = (x, y) => ({ x, y, inX: x, inY: y, outX: x, outY: y });
  const path1 = [{ closed: true, anchors: [A(-10, -10), A(10, -10), A(10, 10)] }];
  scenes.push({ project: { title: "synthetic" }, scene: { id: "synthetic-0000", duration_seconds: 4, editor_data: {
    background: "#123456", backgroundImage: null, camera: { zoom: 1 },
    library: { symbols: [{ id: "sym1", name: "Star", children: [{ id: "c1", type: "drawing", name: "c", x: 0, y: 0, paths: path1 }] }], folders: ["F"] },
    objects: [
      { id: "bg", type: "background", name: "Sky", x: 960, y: 540, assetUrl: "/media/sky.png" },
      { id: "d1", type: "drawing", name: "A", x: 10, y: 20, layer: "L1", layerName: "Ink", startTime: 0, actionDurationMs: 1000, paths: path1, hidden: true, locked: true },
      { id: "e1", type: "empty", name: "blank", x: 0, y: 0, layer: "L1", layerName: "Ink", startTime: 1, actionDurationMs: 500 },
      { id: "d2", type: "drawing", name: "B", x: 30, y: 40, layer: "L1", layerName: "Ink", startTime: 1.5, paths: path1, hidden: true, locked: true, skewX: 20, stretchY: 2, flipX: true },
      { id: "g1", type: "drawing", name: "G1", x: 1, y: 2, group: "grp", groupName: "Pair", groupMotion: { pivotX: 5, pivotY: 6, keyframes: [{ id: "k", time: 0.5, x: 3, y: 4, rotation: 10, scale: 1.2 }] }, paths: path1 },
      { id: "g2", type: "drawing", name: "G2", x: 3, y: 4, group: "grp", groupName: "Pair", paths: path1, opacity: 0.4, rotation: 33.3 },
      { id: "i1", type: "drawing", name: "Star", x: 500, y: 300, symbolId: "sym1", symbolChild: "c1", symbolTf: { x: 500, y: 300, scale: 1.5, rotation: 10, flipX: false }, group: "inst1", paths: path1 },
      { id: "t1", type: "text", name: "Hello", text: "Hello", x: 800, y: 200, fontSize: 60, textStrokeWidth: 3, startTime: 0.5, actionDurationMs: 0 },
      { id: "a1", type: "audio", name: "Voice", x: 0, y: 0, assetUrl: "/media/v.mp3", startTime: 0.2, actionDurationMs: 2500, volume: 0.8 },
      { id: "p1", type: "prop", name: "Box", x: 300, y: 300, fillColor: "#17343a" },
      { id: "p2", type: "prop", name: "Pic", x: 400, y: 300, assetKind: "image", assetUrl: "/media/p.png", sourceWidth: 100, sourceHeight: 80, pivotX: 0, pivotY: 1 },
      { id: "c1x", type: "character", name: "Hero", x: 960, y: 600, scale: 0.34, startTime: 0.1, actionDurationMs: 3333.333, keyframes: [{ id: "k1", time: 0.5, x: 900, y: 600, tween: { easeIn: 20, easeOut: 0 } }, { id: "k2", time: 1.0333, x: 1000, y: 610, tween: false }], loopMode: "loop" },
    ],
  } } });
  const kinds = {}; let objects = 0, layersTotal = 0, multi = 0, frames = 0;
  for (const { project, scene } of scenes) {
    const data = scene.editor_data || { background: "#ffffff", objects: [] };
    const label = `${project.title} ${scene.id.slice(0, 8)}`;
    const timeline = doc.toScene(data, scene.duration_seconds);
    // 1. round trip
    checks += 1;
    if (!same(doc.fromScene(timeline), data)) fail(`round trip: ${label}`);
    // 3. each object once
    const ids = timeline.layers.flatMap((l) => l.spans.flatMap((s) => s.elements.map((e) => e.id)));
    checks += 1;
    if (ids.length !== (data.objects || []).length || new Set(ids).size !== ids.length) fail(`objects once: ${label}`);
    // 2. frames
    for (let f = 0; f < timeline.length; f += 1) {
      checks += 1; frames += 1;
      const want = (data.objects || []).filter((o) => inLayerSpan(o, f / doc.SCENE_FPS)).map((o) => o.id);
      const got = doc.elementsAt(timeline, f).map(({ element }) => element.id);
      if (want.join("|") !== got.join("|")) { fail(`frame ${f}: ${label}\n   editor ${want.join(",")}\n   timeline ${got.join(",")}`); break; }
    }
    objects += ids.length; layersTotal += timeline.layers.length;
    multi += timeline.layers.filter((l) => l.spans.reduce((n, s) => n + s.elements.length, 0) > 1).length;
    for (const l of timeline.layers) for (const s of l.spans) for (const e of s.elements) kinds[e.k] = (kinds[e.k] || 0) + 1;
  }
  // 4. edits come back
  const close = (p, q) => p.every((v, i) => Math.abs(v - q[i]) < 1e-6);
  const sample = { id: "t", type: "drawing", name: "T", x: 100, y: 50, scale: 2, rotation: 30, startTime: 1, actionDurationMs: 2000, paths: [] };
  const cases = [
    { rotation: 75 }, { x: -40, y: 900 }, { scale: 2, stretchX: 1.5, stretchY: 0.5 }, { skewX: 25 }, { flipX: true }, { flipX: true, rotation: -120, skewX: -30, stretchY: 3 },
  ];
  for (const change of cases) {
    checks += 1;
    const t = doc.toScene({ background: "#fff", objects: [sample] }, 5);
    const target = doc.composeMatrix(doc.transformOf({ ...sample, ...change }));
    t.layers[0].spans[0].elements[0].m = target;
    const back = doc.fromScene(t).objects[0];
    if (!close(doc.matrixOf(back), target)) fail(`edit ${JSON.stringify(change)} → ${JSON.stringify(back)}`);
  }
  for (let n = 0; n < 500; n += 1) {   // random matrices of every kind: compose(decompose(m)) = m
    checks += 1;
    const r = (lo, hi) => lo + Math.random() * (hi - lo);
    const t = { x: r(-2000, 2000), y: r(-2000, 2000), scale: r(0.1, 4), rotation: r(-180, 180), stretchX: r(0.1, 5), stretchY: r(0.1, 5), skewX: r(-70, 70), skewY: r(-30, 30), flipX: Math.random() < 0.5 };
    const m = doc.composeMatrix(t);
    if (!close(doc.composeMatrix(doc.decomposeMatrix(m, t.scale)), m)) fail(`decompose ${JSON.stringify(t)}`);
  }
  {
    checks += 1;
    const t = doc.toScene({ background: "#fff", objects: [sample] }, 5);
    Object.assign(t.layers[0].spans[0], { i: 45, d: 15 });
    const back = doc.fromScene(t).objects[0];
    if (back.startTime !== 1.5 || back.actionDurationMs !== 500) fail(`retime → ${back.startTime} ${back.actionDurationMs}`);
    checks += 1;
    if (!same(doc.fromScene(doc.toScene({ background: "#fff", objects: [sample] }, 5)).objects[0], sample)) fail("untouched sample changed");
  }
  console.log(`${scenes.length} scenes · ${objects} objects in ${layersTotal} layers (${multi} shared by several objects) · ${frames} frames compared · kinds ${JSON.stringify(kinds)}`);
  console.log(failures ? `${failures} of ${checks} checks FAILED` : `ALL ${checks} CHECKS PASSED`);
  process.exit(failures ? 1 : 0);
})();
