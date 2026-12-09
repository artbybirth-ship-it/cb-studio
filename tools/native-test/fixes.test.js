// A character's fixes (frontend/lib/native/fixes.ts): Move up keeps the motion and the player's names. Run by run-ops-test.sh.
const assert = require("assert");
const path = require("path");
const fs = require("fs");
const find = (name) => { const hits = []; const walk = (d) => { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) walk(p); else if (f === name) hits.push(p); } }; walk(__dirname); return hits[0]; };
const fixes = require(find("fixes.js"));
const names = require(find("names.js"));

const inst = (item, x = 0) => ({ k: "instance", item, symbolType: "graphic", m: [1, 0, 0, 1, x, 0], pivot: [0, 0], loop: "loop", first: 0 });
const key = (i, d, elements, extra = {}) => ({ i, d, elements, ...extra });
const layer = (name, frames, extra = {}) => ({ name, type: "normal", parent: null, hidden: false, frames, ...extra });
// The pose: head above the torso; the torso tweens. The torso: a collar on top, the shirt (Symbol 31) in the middle, the jacket below.
const symbols = new Map(Object.entries({
  Pose: { name: "Pose", length: 30, layers: [layer("Head", [key(0, 30, [inst("Head")])]), layer("Torso", [key(0, 10, [inst("Torso", 5)], { tween: "motion", ease: { intensity: -100 } }), key(10, 20, [inst("Torso", 25)])]), layer("Legs", [key(0, 30, [inst("Legs")])])] },
  Torso: { name: "Torso", length: 40, layers: [layer("Collar", [key(0, 40, [inst("Collar")])]), layer("Layer_2", [key(0, 20, [inst("Shirt", 3)], { tween: "motion" }), key(20, 20, [inst("Shirt", 9)])]), layer("Jacket", [key(0, 40, [inst("Jacket")])])] },
  Head: { name: "Head", length: 1, layers: [] }, Legs: { name: "Legs", length: 1, layers: [] }, Collar: { name: "Collar", length: 1, layers: [] }, Shirt: { name: "Shirt", length: 1, layers: [] }, Jacket: { name: "Jacket", length: 1, layers: [] },
}).map(([n, t]) => [n, { name: n, type: "graphic", warnings: [], timeline: t }]));
const doc = { symbols };
const before = { pose: [...names.autoNames(symbols.get("Pose").timeline)], torso: [...names.autoNames(symbols.get("Torso").timeline)] };
const fix = { id: "f1", kind: "moveUp", symbol: "Torso", place: "Layer_2|0|0", item: "Shirt", name: "Neck", where: "above", parents: ["Pose"] };
assert.equal(fixes.cannotMoveUp(symbols.get("Torso").timeline, fix), null);
const changed = fixes.fixDocument(doc, [fix]);
assert.deepEqual(changed.sort(), ["Moved up/Shirt", "Pose", "Torso"]);
const pose = symbols.get("Pose").timeline, torso = symbols.get("Torso").timeline, holder = symbols.get("Moved up/Shirt").timeline;
// In the torso: kept, marked (not drawn there).
assert.equal(torso.layers[1].frames[0].elements[0].movedUp, "f1");
assert.equal(torso.layers[1].frames[1].elements[0].movedUp, "f1");
// The holder: the torso's length, the shirt's own keyframes and tween.
assert.equal(holder.length, 40);
assert.deepEqual(holder.layers[0].frames.map((k) => [k.i, k.d, k.tween, k.elements[0].item, k.elements[0].m[4]]), [[0, 20, "motion", "Shirt", 3], [20, 20, undefined, "Shirt", 9]]);
// In the pose: a "Neck" layer just above the torso's, with the torso's keyframes, tween and ease, holding the holder.
assert.deepEqual(pose.layers.map((l) => l.name), ["Head", "Neck", "Torso", "Legs"]);
const neck = pose.layers[1], was = pose.layers[2];
assert.equal(neck.moved, "f1"); assert.equal(neck.fileName, "");
assert.deepEqual(neck.frames.map((k) => [k.i, k.d, k.tween, JSON.stringify(k.ease), k.elements[0].item, k.elements[0].m.join(), k.elements[0].loop]),
  was.frames.map((k) => [k.i, k.d, k.tween, JSON.stringify(k.ease), "Moved up/Shirt", k.elements[0].m.join(), k.elements[0].loop]));
// What the player calls the parts does not change.
assert.deepEqual([...names.autoNames(pose)], before.pose);
assert.deepEqual([...names.autoNames(torso)], before.torso);
// Once only.
assert.deepEqual(fixes.fixDocument(doc, [fix]), []);
// A scene saved before the fix (its own pose and torso): brought in line; the holder stays the document's.
const saved = new Map([["Pose", { ...pose, layers: pose.layers.filter((l) => !l.moved) }], ["Torso", fixes.withoutFixes(torso, new Set())]]);
const settled = fixes.settleFixes(saved, [fix], (n) => symbols.get(n)?.timeline);
assert.deepEqual(settled.sort(), ["Pose", "Torso"]);
assert.deepEqual(saved.get("Pose").layers.map((l) => l.name), ["Head", "Neck", "Torso", "Legs"]);
assert.equal(saved.get("Torso").layers[1].frames[0].elements[0].movedUp, "f1");
assert.ok(!saved.has("Moved up/Shirt"));
assert.deepEqual(fixes.settleFixes(saved, [fix], (n) => symbols.get(n)?.timeline), [], "settled already");
// Behind instead of in front.
const behind = fixes.withoutFixes(pose, new Set());
assert.deepEqual(behind.layers.map((l) => l.name), ["Head", "Torso", "Legs"]);
const doc2 = { symbols: new Map([...symbols].map(([n, s]) => [n, { ...s, timeline: fixes.withoutFixes(s.timeline, new Set()) }])) };
doc2.symbols.delete("Moved up/Shirt");
fixes.fixDocument(doc2, [{ ...fix, where: "below" }]);
assert.deepEqual(doc2.symbols.get("Pose").timeline.layers.map((l) => l.name), ["Head", "Torso", "Neck", "Legs"]);
// Taken back: as it was.
fixes.unfixDocument(doc, []);
assert.deepEqual(symbols.get("Pose").timeline.layers.map((l) => l.name), ["Head", "Torso", "Legs"]);
assert.ok(!symbols.get("Torso").timeline.layers[1].frames[0].elements[0].movedUp);
assert.ok(!symbols.has("Moved up/Shirt"));
// Not under a mask.
const masked = { name: "T", length: 1, layers: [layer("M", [key(0, 1, [])], { type: "mask" }), layer("L", [key(0, 1, [inst("X")])], { parent: 0 })] };
assert.ok(fixes.cannotMoveUp(masked, { place: "L|0|0", item: "X" }));
console.log("fixes ok");
