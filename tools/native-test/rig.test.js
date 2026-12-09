// Auto rig's names (frontend/lib/rig.ts): codes, endings, left and right, the parts' names. Run by run-ops-test.sh.
const assert = require("assert");
const rig = require("./rig.js");

assert.equal(rig.autoCode("Sardar", []), "SR");
assert.equal(rig.autoCode("Rajkumar (Yashvardhan)", []), "RJ");
assert.equal(rig.autoCode("Murali Character", []), "MR");
assert.notEqual(rig.autoCode("Sardar", ["SR"]), "SR");
assert.ok(rig.validCode(rig.autoCode("Sardar", ["SR", "SD"])));
assert.equal(rig.cleanCode("s#r1"), "SR");

const character = { id: "c", name: "Sardar", sourceFolder: "Sardar", actions: ["Sardar 01", "Sardar 02", "Sardar walk", "Sardar 04"].map((actionName, i) => ({ id: `a${i}`, actionName })) };
const change = rig.withCode(character, "SR");
assert.equal(change.name, "Sardar SR");
assert.deepEqual(change.poses.map((p) => p.name), ["Sardar 01SR", "Sardar 02SR", "Sardar Walk 03SR", "Sardar 04SR"]);
// Another code later: from the plain names, not "Sardar SR XY".
const coded = { ...character, name: change.name, actions: change.poses.map((p) => ({ id: p.id, actionName: p.name })), rig: { code: "SR", plainName: "Sardar", poses: Object.fromEntries(change.poses.map((p) => [p.id, { no: p.no, plain: p.plain, names: {} }])) } };
const again = rig.withCode(coded, "XY");
assert.equal(again.name, "Sardar XY");
assert.deepEqual(again.poses.map((p) => p.name), ["Sardar 01XY", "Sardar 02XY", "Sardar Walk 03XY", "Sardar 04XY"]);
assert.equal(rig.endingOf(coded.rig, "a2"), "03SR");

assert.equal(rig.withoutEnding("Left Shoulder 01SR"), "Left Shoulder");
assert.equal(rig.withoutEnding("Symbol 3"), "Symbol 3");
assert.equal(rig.oppositeName("Left Shoulder"), "Right Shoulder");
assert.equal(rig.oppositeName("upper RIGHT arm"), "upper LEFT arm");
assert.equal(rig.oppositeName("Head"), null);

// The other side: arms and legs facing the camera are sure; two legs over each other are asked about.
const box = (x, y, w, h) => ({ x0: x, y0: y, x1: x + w, y1: y + h });
const front = rig.pairsOf([box(0, 100, 20, 100), box(80, 100, 20, 100), box(30, 0, 40, 60), box(28, 200, 18, 150), box(54, 202, 18, 148)]);
assert.deepEqual(front.get(0), { other: 1, sure: true });
assert.equal(front.get(3).other, 4);
assert.ok(!front.has(2) || !front.get(2).sure);
const side = rig.pairsOf([box(40, 200, 20, 150), box(41, 200, 20, 150), box(20, 0, 60, 60)]);
assert.ok(!side.get(0)?.sure);

const inst = (item) => ({ k: "instance", item, m: [1, 0, 0, 1, 0, 0] });
const layer = (name, ...items) => ({ name, type: "normal", parent: null, frames: [{ i: 0, d: 10, elements: items.map(inst) }] });
const symbols = { Pose: { layers: [layer("Arm", "Symbol 3"), layer("Arm", "Symbol 3"), layer("Hand", "Symbol 3 copy 2")], length: 10 }, "Symbol 3": { layers: [layer("Nail", "Nail")], length: 1 }, "Symbol 3 copy 2": { layers: [], length: 1 }, Nail: { layers: [], length: 1 } };
const of = (item) => symbols[item];
const parts = rig.partsAt(symbols.Pose, 0);
assert.deepEqual(parts.map((p) => p.place), ["Arm|0|0", "Arm|1|0", "Hand|0|0"]);
const shown = (names) => { const n = rig.namesOfPose(of, "Pose", names); return parts.map((p) => n.part("Pose", p.place, p.item)); };
assert.equal(new Set(shown({})).size, 3, "no two parts share a name");
// One symbol on both sides has a name on each.
let names = rig.withName(rig.withName({}, "Pose", "Arm|0|0", "Left Arm"), "Pose", "Arm|1|0", "Right Arm");
assert.deepEqual(shown(names).slice(0, 2), ["Left Arm", "Right Arm"]);
const named = rig.namesOfPose(of, "Pose", names);
assert.equal(named.items.get("Symbol 3"), "Left Arm / Right Arm");
assert.ok(named.taken("right arm", "Pose", "Arm|0|0"));
assert.ok(!named.taken("Left Arm", "Pose", "Arm|0|0"));

// Step 2: what the pose uses (however deep), and parts named for the wrong side.
assert.deepEqual([...rig.usedByPose(of, "Pose")].sort(), ["Nail", "Pose", "Symbol 3", "Symbol 3 copy 2"]);
assert.deepEqual([...rig.usedByPose(of, "Symbol 3 copy 2")], ["Symbol 3 copy 2"]);
assert.equal(rig.sideOf("Upper LEFT arm"), "left");
assert.equal(rig.sideOf("Head"), null);
const arm = (x) => box(x, 100, 20, 100);
const part = (x, name, given = false, copy = false) => ({ box: arm(x), name, given, copy });
// The copy is the wrong one; else the one given by hand is kept; else by place (the character's left is on the viewer's right).
assert.deepEqual(rig.wrongSides([part(0, "Left Hand"), part(80, "Left Hand 2", false, true)]), [{ index: 1, name: "Right Hand" }]);
assert.deepEqual(rig.wrongSides([part(0, "Left Hand", true), part(80, "Left Hand 2")]), [{ index: 1, name: "Right Hand" }]);
assert.deepEqual(rig.wrongSides([part(0, "Right Arm"), part(80, "Right Arm 2")]), [{ index: 1, name: "Left Arm" }]);
assert.deepEqual(rig.wrongSides([part(0, "Left Arm"), part(80, "Left Arm 2")]), [{ index: 0, name: "Right Arm" }]);
assert.deepEqual(rig.wrongSides([part(0, "Left Arm"), part(80, "Right Arm")]), [], "a good pair");
assert.deepEqual(rig.wrongSides([part(0, "Left Arm"), part(80, "Left Leg")]), [], "not the same part");
assert.deepEqual(rig.wrongSides([part(0, "Left Arm", true), part(80, "Left Arm 2", true)]), [], "both named by hand: left alone");

// Auto name: the file's own names.
const nf = rig.nameFromFile;
assert.equal(nf("Left_hand"), "Left Hand");
assert.equal(nf("Lef_Calf"), "Left Leg");
assert.equal(nf("Nexk"), "Neck");
assert.equal(nf("Right_forehand"), "Right Wrist");
assert.equal(nf("Left_arm"), "Left Shoulder");
assert.equal(nf("Duplicate Items Folder/Right Hand copy 3"), "Right Hand");
assert.equal(nf("Shoulder_cloth_front"), "Shoulder Cloth Front");
assert.equal(nf("Lipsync"), "Mouth");
assert.equal(nf("Symbol 14"), null);
assert.equal(nf("Layer_2"), null);
assert.equal(nf("FlashAICB Assets_3/Isolation Mode/<Path>_1"), null);
assert.ok(rig.isPathItem("FlashAICB Assets_3/Isolation Mode/<Path> copy 2") && rig.isPathItem("<Clip Group>_0") && !rig.isPathItem("Symbol 3"));

// Wrappers (a symbol holding just one symbol) and Illustrator's paths are not parts.
const W = { Pose: { layers: [layer("Leg", "Wrap"), layer("Path", "Art/<Path>"), layer("Head", "Head")], length: 1 }, Wrap: { layers: [layer("L", "Shin")], length: 1 }, Shin: { layers: [layer("S", "<Path>_1")], length: 1 },
  Head: { layers: [layer("Eye", "Eye"), layer("Eye", "Eye"), layer("Nose", "Nose")], length: 1 }, Eye: { layers: [], length: 1 }, Nose: { layers: [], length: 1 }, "Art/<Path>": { layers: [], length: 1 }, "<Path>_1": { layers: [], length: 1 } };
const wof = (item) => W[item];
assert.equal(rig.wrappedOf(wof, "Wrap"), "Shin");
assert.equal(rig.wrappedOf(wof, "Head"), null);
assert.equal(rig.unwrap(wof, "Wrap"), "Shin");
assert.deepEqual(rig.partsAt(W.Pose, 0).map((p) => p.item), ["Wrap", "Head"]);
assert.equal(rig.microCount(wof, "Pose"), 3, "eye, eye, nose: not the shin inside the wrapper");

// Where the parts are: a standing body (front), and a face.
const BX = (x, y, w, h) => ({ x0: x, y0: y, x1: x + w, y1: y + h });
const body = [BX(40, 0, 20, 22) /*head*/, BX(30, 24, 40, 40) /*torso*/, BX(20, 26, 10, 18), BX(70, 26, 10, 18) /*shoulders*/, BX(18, 44, 10, 16), BX(72, 44, 10, 16) /*wrists*/,
  BX(17, 60, 9, 8), BX(74, 60, 9, 8) /*hands*/, BX(36, 64, 12, 30), BX(52, 64, 12, 30) /*thighs*/, BX(36, 94, 12, 40), BX(52, 94, 12, 40) /*legs*/, BX(32, 134, 16, 8), BX(52, 134, 16, 8) /*feet*/];
assert.deepEqual(rig.bodyByPlace(body), ["Head", "Torso", "Right Shoulder", "Left Shoulder", "Right Wrist", "Left Wrist", "Right Hand", "Left Hand", "Right Thigh", "Left Thigh", "Right Leg", "Left Leg", "Right Feet", "Left Feet"]);
const face = [BX(0, 0, 100, 30) /*hair*/, BX(25, 38, 14, 5), BX(61, 38, 14, 5) /*brows*/, BX(25, 46, 14, 8), BX(61, 46, 14, 8) /*eyes*/, BX(0, 45, 8, 20), BX(92, 45, 8, 20) /*ears*/, BX(45, 58, 10, 12) /*nose*/, BX(40, 76, 20, 6) /*mouth*/];
assert.deepEqual(rig.headByPlace(face), ["Hair", "Right Eyebrow", "Left Eyebrow", "Right Eye", "Left Eye", "Right Ear", "Left Ear", "Nose", "Mouth"]);

// The whole pose: other poses' names first, then the file's, then the place; hand-given names stay.
const A = { Pose: { layers: [layer("Symbol_1", "Symbol 14 copy"), layer("Symbol_2", "Symbol 14 copy"), layer("Right_Hand", "Symbol 9"), layer("Right_Hand", "Symbol 9")], length: 1 },
  Old: { layers: [layer("Symbol_1", "Symbol 14"), layer("Symbol_2", "Symbol 14")], length: 1 }, "Symbol 14 copy": { layers: [], length: 1 }, "Symbol 14": { layers: [], length: 1 }, "Symbol 9": { layers: [], length: 1 } };
const aof = (item) => A[item];
const learnedNames = { Old: { "Symbol_1|0|0": "Right Leg", "Symbol_2|0|0": "Left Leg" } };
const pl = rig.partsAt(A.Pose, 0).map((p) => p.place);
const levels = [{ symbol: "Pose", kind: null, parts: [{ place: pl[0], box: BX(0, 50, 10, 50) }, { place: pl[1], box: BX(40, 50, 10, 50) }, { place: pl[2], box: BX(-10, 20, 8, 8) }, { place: pl[3], box: BX(52, 20, 8, 8) }] }];
let done = rig.autoNamePose(aof, "Pose", {}, [learnedNames], levels);
assert.deepEqual(done.names.Pose, { [pl[0]]: "Right Leg", [pl[1]]: "Left Leg", [pl[2]]: "Right Hand", [pl[3]]: "Left Hand" });
assert.equal(done.named, 4); assert.equal(done.left, 0);
done = rig.autoNamePose(aof, "Pose", { Pose: { [pl[3]]: "Paw" } }, [], levels);
assert.equal(done.names.Pose[pl[3]], "Paw", "a name given by hand stays");
assert.equal(done.names.Pose[pl[2]], "Right Hand");
assert.equal(done.left, 2, "the legs: Symbol 14 copy, nothing to go by");

// A file with both "Calf" and "Leg": the leg keeps "Leg", the calf its own word.
const C = { Pose: { layers: [layer("Right_Calf", "Symbol 1"), layer("Right_Leg_", "Symbol 2")], length: 1 }, "Symbol 1": { layers: [], length: 1 }, "Symbol 2": { layers: [], length: 1 } };
const cpl = rig.partsAt(C.Pose, 0).map((p) => p.place);
done = rig.autoNamePose((item) => C[item], "Pose", {}, [], [{ symbol: "Pose", kind: null, parts: [{ place: cpl[0], box: BX(0, 0, 10, 10) }, { place: cpl[1], box: BX(0, 20, 10, 10) }] }]);
assert.deepEqual(done.names.Pose, { [cpl[0]]: "Right Calf", [cpl[1]]: "Right Leg" });

// Step 3: a character drawn in CB Studio — pieces in pieces, then names.
assert.equal(rig.bodyNameOf("left HAND"), "Left Hand");
assert.equal(rig.bodyNameOf("Brush"), null);
assert.equal(rig.bodyNameOf("Circle"), null);
const drawn = [...body, BX(42, 6, 5, 4), BX(53, 6, 5, 4), BX(46, 14, 8, 3)]; // + two eyes and a mouth drawn on the head
const tree = rig.drawnTree(drawn);
assert.deepEqual(tree.slice(14), [0, 0, 0]);
assert.ok(tree.slice(0, 14).every((p) => p === -1));
const dnamed = rig.nameDrawn(drawn.map((box, i) => ({ box, name: i === 3 ? "Shoulder" : "Drawing" })), tree);
assert.deepEqual(dnamed.slice(0, 4), ["Head", "Torso", "Right Shoulder", "Left Shoulder"]);
assert.deepEqual(dnamed.slice(14), ["Right Eye", "Left Eye", "Mouth"]);

// Scenes saved before the folders were renamed.
const H = "0".repeat(32), B = `/media/character_libraries/${H}/`;
const moved = [{ ...coded, packageId: H, rig: { ...coded.rig, moves: [[["p/sardar/001", "p/sardar SR/01SR"], ["p/sardar", "p/sardar SR"]], [["p/sardar SR/01SR", "p/sardar XY/01XY"]]] }, actions: [{ id: "a0", actionName: "Sardar 01XY", assetUrl: `${B}p/sardar%20XY/01XY/player.html`, thumbUrl: "t" }] }];
const scene = { objects: [{ id: "1", type: "character", assetUrl: `${B}p/sardar/001/player.html`, actionName: "Sardar 01" }, { id: "2", type: "text" }] };
const fixed = rig.withMovedPoses(scene, moved);
assert.equal(fixed.objects[0].assetUrl, `${B}p/sardar%20XY/01XY/player.html`);
assert.equal(fixed.objects[0].actionName, "Sardar 01XY");
assert.equal(fixed.objects[1], scene.objects[1]);
assert.equal(rig.withMovedPoses(fixed, moved), fixed, "nothing to change: the same scene");
console.log("rig ok");
