/**
 * Stage C4a: a character's keyframes on the scene timeline follow Animate (frontend/lib/scene/edit.ts): F6 adds a motion key where the
 * character is drawn, F7 shows nothing up to the next keyframe and the character carries on from there (its body animation going on),
 * Shift+F6 takes keys away, and the pieces of one character that meet again become one character, so F7 then Shift+F6 gives back what
 * was there. Checked on small made-up scenes.
 *
 * usage: node tools/stage-c/c4a_character_keys.js
 */
const fs = require("fs"), path = require("path");
const root = path.resolve(__dirname, "../../frontend");
const ts = require(path.join(root, "node_modules/typescript"));
const cache = new Map();
function load(id) {
  if (cache.has(id)) return cache.get(id).exports;
  const file = path.join(root, id + ".ts");
  const js = ts.transpileModule(fs.readFileSync(file, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 }, fileName: file }).outputText;
  const mod = { exports: {} };
  cache.set(id, mod);
  new Function("module", "exports", "require", js)(mod, mod.exports, (req) => (req.startsWith(".") ? load(path.posix.normalize(path.posix.join(path.posix.dirname(id), req))) : req.startsWith("@/") ? load(req.slice(2)) : require(req)));
  return mod.exports;
}
const doc = load("lib/scene/document");
const edit = load("lib/scene/edit");
const { resolveSourceSeekMs } = load("lib/partKeyframes");
const { resolveCharacterTransformAtTime } = load("lib/keyframes");

let passed = 0, failed = 0;
const check = (name, cond, detail) => { if (cond) passed++; else { failed++; console.log("FAIL", name, detail === undefined ? "" : JSON.stringify(detail)); } };
const FPS = 30;
const key = (id, f, x, tween) => ({ id, time: f / FPS, x, y: 50, scale: 1, rotation: 0, ...(tween === undefined ? {} : { tween }) });
const character = (extra = {}) => ({ id: "C", type: "character", name: "Hero", x: 0, y: 50, scale: 0.3, assetUrl: "/a/player.html", assetKind: "animate-createjs", startTime: 0, actionDurationMs: 1000, ...extra });
let n = 0;
const newId = () => `copy-${++n}`;
function run(data, act) {
  const scene = doc.toScene(JSON.parse(JSON.stringify(data)), 1);
  const result = act(scene.layers[0], newId);
  return { result, data: doc.fromScene(scene) };
}
const spans = (data) => data.objects.map((o) => { const s = doc.spanOf(o); return [o.type, s.i, s.i + s.d - 1]; });
const frames = (o) => (o.keyframes || []).map((k) => Math.round(k.time * FPS));
const at = (data, f) => data.objects.find((o) => { const s = doc.spanOf(o); return f >= s.i && f < s.i + s.d; });

// 1. F6 on a character without keys: a key there (and one at its first frame keeping the frames before), one character still.
{
  const { result, data } = run({ background: "#fff", objects: [character()] }, (layer, id) => edit.keyframe(layer, 10, id));
  check("F6 done", result.done, result);
  check("F6 one character", data.objects.length === 1, spans(data));
  check("F6 keys at 0 and 10", JSON.stringify(frames(data.objects[0])) === "[0,10]", frames(data.objects[0]));
  check("F6 span kept", JSON.stringify(spans(data)) === JSON.stringify([["character", 0, 29]]), spans(data));
}
// 2. F6 on a keyframe (its first frame or a motion key) does nothing.
{
  const data = { background: "#fff", objects: [character({ keyframes: [key("a", 0, 0, { easeIn: 0, easeOut: 0 }), key("b", 20, 200)] })] };
  check("F6 on first frame refused", !run(data, (layer, id) => edit.keyframe(layer, 0, id)).result.done);
  check("F6 on a motion key refused", !run(data, (layer, id) => edit.keyframe(layer, 20, id)).result.done);
  // 3. F6 inside a tween: the key sits where the character is drawn, the tween goes on on both sides.
  const { data: out } = run(data, (layer, id) => edit.keyframe(layer, 10, id));
  const k = out.objects[0].keyframes.find((item) => Math.round(item.time * FPS) === 10);
  check("F6 in tween key", k && Math.abs(k.x - 100) < 1e-6 && k.tween && k.tween.easeIn === 0, k);
  check("F6 in tween keeps drawing", [0, 5, 10, 15, 20, 25].every((f) => Math.abs(resolveCharacterTransformAtTime(out.objects[0], f / FPS).x - resolveCharacterTransformAtTime(data.objects[0], f / FPS).x) < 1e-6));
}
// 4. F6 past the end: held up to it, a key there.
{
  const { data } = run({ background: "#fff", objects: [character({ actionDurationMs: (10 / FPS) * 1000 }), { id: "X", type: "drawing", name: "x", x: 0, y: 0, startTime: 0, actionDurationMs: 2000, paths: [] }] }, (layer, id) => edit.keyframe(layer, 20, id));
  const c = data.objects.find((o) => o.id === "C");
  check("F6 past end span", JSON.stringify(doc.spanOf(c)) === JSON.stringify({ i: 0, d: 21, open: false }), doc.spanOf(c));
  check("F6 past end key", frames(c).includes(20), frames(c));
}
// 5. F7 inside a tween: blank up to the next key, the character carries on from it (where it was, its body animation going on).
const tweened = { background: "#fff", objects: [character({ keyframes: [key("a", 0, 0, { easeIn: 0, easeOut: 0 }), key("b", 20, 200)] })] };
{
  const { result, data } = run(tweened, (layer, id) => edit.blankKeyframe(layer, 5, id));
  check("F7 done", result.done, result);
  check("F7 spans", JSON.stringify(spans(data).sort((a, b) => a[1] - b[1])) === JSON.stringify([["character", 0, 4], ["empty", 5, 19], ["character", 20, 29]]), spans(data));
  const first = at(data, 0), later = at(data, 20);
  check("F7 first keys", JSON.stringify(frames(first)) === "[0]", frames(first));
  check("F7 later keys", JSON.stringify(frames(later)) === "[20]" && later.x === 200 && later.id !== "C", later);
  check("F7 body animation goes on", [20, 25, 29].every((f) => Math.abs(resolveSourceSeekMs(later, f / FPS) - resolveSourceSeekMs(tweened.objects[0], f / FPS)) < 1e-6), [20, 25].map((f) => [resolveSourceSeekMs(later, f / FPS), resolveSourceSeekMs(tweened.objects[0], f / FPS)]));
  check("F7 drawn where it was", [20, 25].every((f) => resolveCharacterTransformAtTime(later, f / FPS).x === resolveCharacterTransformAtTime(tweened.objects[0], f / FPS).x));
  check("F7 on a motion key refused", !run(tweened, (layer, id) => edit.blankKeyframe(layer, 20, id)).result.done);
  // 6. Shift+F6 on the blank keyframe: one character again, as it was.
  const again = run(data, (layer) => edit.clearKeyframe(layer, 5, 5));
  const back = again.data.objects;
  check("F7 + Shift+F6 one character", back.length === 1 && back[0].id === "C", back.map((o) => o.id));
  const strip = (o) => JSON.stringify({ ...o, keyframes: (o.keyframes || []).map(({ id, ...rest }) => rest) });
  check("F7 + Shift+F6 as before", strip(back[0]) === strip(tweened.objects[0]), [back[0], tweened.objects[0]]);
}
// 7. F7 on a character without keys: blank to its end; Shift+F6 gives it back.
{
  const plain = { background: "#fff", objects: [character()] };
  const { data } = run(plain, (layer, id) => edit.blankKeyframe(layer, 12, id));
  check("F7 no keys spans", JSON.stringify(spans(data).sort((a, b) => a[1] - b[1])) === JSON.stringify([["character", 0, 11], ["empty", 12, 29]]), spans(data));
  const back = run(data, (layer) => edit.clearKeyframe(layer, 12, 12)).data;
  check("F7 no keys + Shift+F6 as before", JSON.stringify(back.objects) === JSON.stringify(plain.objects), back.objects);
}
// 8. Shift+F6 on a motion key takes it away; on the layer's first frame it is refused.
{
  const data = { background: "#fff", objects: [character({ keyframes: [key("a", 0, 0, { easeIn: 0, easeOut: 0 }), key("m", 10, 80, { easeIn: 0, easeOut: 0 }), key("b", 20, 200)] })] };
  const { result, data: out } = run(data, (layer) => edit.clearKeyframe(layer, 10, 10));
  check("Shift+F6 key done", result.done && JSON.stringify(frames(out.objects[0])) === "[0,20]", frames(out.objects[0]));
  check("Shift+F6 first refused", !run(data, (layer) => edit.clearKeyframe(layer, 0, 0)).result.done);
}
// 9. F6 then F7 then F6 inside the blank: a blank keyframe copy (nothing drawn).
{
  const { data } = run(tweened, (layer, id) => edit.blankKeyframe(layer, 5, id));
  const { result, data: out } = run(data, (layer, id) => edit.keyframe(layer, 10, id));
  check("F6 in blank", result.done && out.objects.filter((o) => o.type === "empty").length === 2, spans(out));
}
// 10. A character talking in windows (sourceAnimationClips): the piece after a blank keeps the windows where they were.
{
  const talking = { background: "#fff", objects: [character({ sourceAnimationClips: [{ id: "t", mode: "talk", start: 0.5, duration: 0.4 }], keyframes: [key("a", 0, 0), key("b", 20, 200)] })] };
  const { data } = run(talking, (layer, id) => edit.blankKeyframe(layer, 5, id));
  const later = at(data, 20);
  check("clips go on", [20, 24, 26, 29].every((f) => Math.abs(resolveSourceSeekMs(later, f / FPS) - resolveSourceSeekMs(talking.objects[0], f / FPS)) < 1e-6), later.sourceAnimationClips);
  const back = run(data, (layer) => edit.clearKeyframe(layer, 5, 5)).data;
  check("clips join back", back.objects.length === 1 && JSON.stringify(back.objects[0].sourceAnimationClips) === JSON.stringify(talking.objects[0].sourceAnimationClips), back.objects.map((o) => o.sourceAnimationClips));
}

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
