/**
 * Scene keyframes with their own size, turn and stretch (frontend/lib/keyframes.ts): a classic tween zooms and turns a character too
 * (Animate). Older keyframes (no `look`) keep reading size and turn from the character, so old scenes look the same.
 *
 * usage: node tools/stage-c/keyed_look.js
 */
const fs = require("fs"), path = require("path"), assert = require("assert");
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
const k = load("lib/keyframes");
const near = (a, b, what) => assert.ok(Math.abs(a - b) < 1e-6, `${what}: ${a} vs ${b}`);
const ch = (keyframes, extra = {}) => ({ id: "c", type: "character", x: 0, y: 0, scale: 0.5, rotation: 10, stretchX: 1, stretchY: 1, keyframes, ...extra });

// Old keyframes (stale scale / rotation saved on them, no look): size and turn are the character's, at every frame.
{
  const o = ch([{ id: "a", time: 0, x: 0, y: 0, scale: 2, rotation: 90 }, { id: "b", time: 1, x: 100, y: 0, scale: 3, rotation: 180 }]);
  const t = k.resolveCharacterTransformAtTime(o, 0.5);
  near(t.x, 50, "old: x tweens"); near(t.scale, 0.5, "old: scale is the character's"); near(t.rotation, 10, "old: rotation is the character's");
}
// Keys with their own look: a classic tween blends size, turn and stretch with the position.
{
  const o = ch([{ id: "a", time: 0, x: 0, y: 0, scale: 0.5, rotation: 0, stretchX: 1, stretchY: 1, look: true }, { id: "b", time: 1, x: 100, y: 0, scale: 1.5, rotation: 90, stretchX: 2, stretchY: 1, look: true }]);
  const t = k.resolveCharacterTransformAtTime(o, 0.5);
  near(t.x, 50, "x"); near(t.scale, 1, "zoom in half way"); near(t.rotation, 45, "turn half way"); near(t.stretchX, 1.5, "stretch half way");
  near(k.resolveCharacterTransformAtTime(o, 0).scale, 0.5, "first key"); near(k.resolveCharacterTransformAtTime(o, 2).scale, 1.5, "after the last key");
  // No tween: everything holds until the next keyframe.
  o.keyframes[0].tween = false;
  near(k.resolveCharacterTransformAtTime(o, 0.5).scale, 0.5, "no tween holds the size");
  // Ease: the same ease for size as for position.
  o.keyframes[0].tween = { easeIn: 100, easeOut: 0 };
  const e = k.resolveCharacterTransformAtTime(o, 0.5);
  near((e.scale - 0.5) / 1, e.x / 100, "size eases like position");
}
// One key with a look, one without: the one without shows the character's own.
{
  const o = ch([{ id: "a", time: 0, x: 0, y: 0 }, { id: "b", time: 1, x: 0, y: 0, scale: 1.5, rotation: 10, look: true }]);
  near(k.resolveCharacterTransformAtTime(o, 0.5).scale, 1, "0.5 (character) to 1.5 (key)");
}
// withKeyedLook: every key gets the look it shows now; nothing changes on screen.
{
  const o = ch([{ id: "a", time: 0, x: 0, y: 0, scale: 9 }, { id: "b", time: 1, x: 10, y: 0 }]);
  const before = [0, 0.3, 1].map((t) => k.resolveCharacterTransformAtTime(o, t));
  const keyed = { ...o, keyframes: k.withKeyedLook(o) };
  assert.ok(keyed.keyframes.every((key) => key.look), "all keyed");
  [0, 0.3, 1].forEach((t, i) => { const a = before[i], b = k.resolveCharacterTransformAtTime(keyed, t); near(a.x, b.x, "x same"); near(a.scale, b.scale, "scale same"); near(a.rotation, b.rotation, "rotation same"); });
}
// A new key on a character whose keys have looks takes the look shown there.
{
  const o = ch([{ id: "a", time: 0, x: 0, y: 0, scale: 0.5, rotation: 0, look: true }, { id: "b", time: 1, x: 100, y: 0, scale: 1.5, rotation: 0, look: true }]);
  const keys = k.upsertCharacterKeyframe(o, 0.5, k.resolveCharacterTransformAtTime(o, 0.5), "manual");
  const mid = keys.find((key) => Math.abs(key.time - 0.5) < 1e-6);
  assert.ok(mid.look, "new key has a look"); near(mid.scale, 1, "new key's size is the one shown");
  // Without looks a new key stays an old-style one.
  const old = ch([{ id: "a", time: 0, x: 0, y: 0 }, { id: "b", time: 1, x: 100, y: 0 }]);
  assert.ok(!k.upsertCharacterKeyframe(old, 0.5, k.resolveCharacterTransformAtTime(old, 0.5), "manual").some((key) => key.look), "old style stays");
}
console.log("keyed look ok");
