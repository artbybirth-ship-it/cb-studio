// lib/eyedropper.ts: the Colour Dropper copies a look like Illustrator's Eyedropper: everything it can, from the object itself, and
// never the target's shape, place, size, turn, points, name or words; Shift = one colour into one box; Shift+Option = only what is missing.
const assert = require("assert");
const e = require("./eyedropper.js");

const path = { anchors: [{ x: 0, y: 0, inX: 0, inY: 0, outX: 0, outY: 0 }, { x: 10, y: 0, inX: 10, inY: 0, outX: 10, outY: 0 }], closed: false };
const drawing = (over) => ({ id: "d", type: "drawing", name: "Shape 1", x: 5, y: 6, scale: 1, rotation: 30, paths: [path], strokeColor: "#000000", strokeWidth: 1, ...over });
const text = (over) => ({ id: "t", type: "text", name: "Title", text: "Hello", x: 1, y: 2, scale: 1, rotation: 0, ...over });
const clone = (o) => JSON.parse(JSON.stringify(o));
const GEOMETRY = ["id", "name", "x", "y", "scale", "rotation", "paths", "text", "rect", "oval", "layerId"];
const keepsGeometry = (before, after) => { for (const key of GEOMETRY) assert.deepStrictEqual(after[key], before[key], `${key} changed`); };
let n = 0;
const t = (name, fn) => { fn(); n += 1; };

const source = drawing({
  id: "s", name: "Source", x: 500, y: 400, rotation: 0, paths: [], fillColor: "#e8b84f", strokeColor: "#8a5a12", strokeWidth: 6,
  strokeCap: "round", strokeJoin: "round", strokeDash: 4, strokeGap: 2, strokeProfile: "taperBoth", strokeRound: 30,
  arrowStart: "arrow", arrowEnd: "circle", opacity: 0.5,
});

t("click: a drawing takes the whole look of another drawing, keeps its own geometry", () => {
  const target = drawing({ fillColor: "#6aa3e0", strokeColor: "#2a5ca8", strokeWidth: 2, rect: { box: { x0: 0, y0: 0, x1: 4, y1: 4 }, radii: [0, 0, 0, 0], locked: true } });
  const before = clone(target);
  assert.strictEqual(e.applyAppearance(target, e.readAppearance(source)), true);
  keepsGeometry(before, target);
  for (const key of ["fillColor", "strokeColor", "strokeWidth", "strokeCap", "strokeJoin", "strokeDash", "strokeGap", "strokeProfile", "strokeRound", "arrowStart", "arrowEnd", "opacity"])
    assert.deepStrictEqual(target[key], source[key], key);
});

t("no fill / no stroke / plain stroke on the source come over as none", () => {
  const plain = drawing({ fillColor: undefined, strokeColor: "none" });
  const target = drawing({ fillColor: "#ff0000", strokeColor: "#00ff00", strokeDash: 3, strokeProfile: "taperEnd", arrowEnd: "bar", brushKind: "ink", brushTip: "flat", opacity: 0.3 });
  e.applyAppearance(target, e.readAppearance(plain));
  assert.strictEqual(target.fillColor, undefined);
  assert.strictEqual(target.strokeColor, "none");
  assert.strictEqual(target.strokeDash, undefined);
  assert.strictEqual(target.strokeProfile, undefined);
  assert.strictEqual(target.arrowEnd, undefined);
  assert.strictEqual(target.brushKind, undefined);
  assert.strictEqual(target.opacity, undefined);
});

t("brush lines: brush and tip come over", () => {
  const target = drawing({});
  e.applyAppearance(target, e.readAppearance(drawing({ brushKind: "chalk", brushTip: "tapered", strokeWidth: 9 })));
  assert.strictEqual(target.brushKind, "chalk");
  assert.strictEqual(target.brushTip, "tapered");
  assert.strictEqual(target.strokeWidth, 9);
});

t("the source is never changed and nothing is shared", () => {
  const before = clone(source);
  const look = e.readAppearance(source);
  const a = drawing({ id: "a" }), b = drawing({ id: "b" });
  e.applyAppearance(a, look); e.applyAppearance(b, look);
  assert.deepStrictEqual(source, before);
  a.strokeColor = "#123456";
  assert.strictEqual(b.strokeColor, "#8a5a12");
  assert.strictEqual(look.stroke, "#8a5a12");
});

t("applying the same look again changes nothing (no undo step)", () => {
  const target = drawing({});
  const look = e.readAppearance(source);
  assert.strictEqual(e.applyAppearance(target, look), true);
  assert.strictEqual(e.applyAppearance(target, look), false);
});

t("Picks Up: an unticked part is not read", () => {
  const picks = { ...e.DROPPER_DEFAULTS.picks, strokeWeight: false, opacity: false };
  const look = e.readAppearance(source, picks);
  assert.ok(!("strokeWidth" in look) && !("opacity" in look));
  const target = drawing({ strokeWidth: 3 });
  e.applyAppearance(target, look);
  assert.strictEqual(target.strokeWidth, 3);
  assert.strictEqual(target.strokeColor, "#8a5a12");
});

t("Applies: an unticked part is not written (independent of Picks Up)", () => {
  const applies = { ...e.DROPPER_DEFAULTS.applies, fill: false, arrows: false };
  const target = drawing({ fillColor: "#111111" });
  e.applyAppearance(target, e.readAppearance(source), applies);
  assert.strictEqual(target.fillColor, "#111111");
  assert.strictEqual(target.arrowStart, undefined);
  assert.strictEqual(target.strokeColor, "#8a5a12");
});

t("text from text: colour, outline, shadow, font, size, tracking, leading, alignment; words stay", () => {
  const from = text({ id: "f", text: "Other", fillColor: "#ff8800", textStrokeColor: "#000000", textStrokeWidth: 3, textShadow: false,
    fontFamily: "Inter", fontUrl: "/f.woff2", fontWeight: 700, fontStyle: "italic", fontSize: 48, letterSpacing: 50, lineHeight: 60, textAlign: "center", opacity: 0.8 });
  const target = text({ fillColor: "#ffffff", fontSize: 12, textShadowColor: "#333333" });
  const before = clone(target);
  e.applyAppearance(target, e.readAppearance(from));
  keepsGeometry(before, target);
  for (const key of ["fillColor", "textStrokeColor", "textStrokeWidth", "textShadow", "fontFamily", "fontUrl", "fontWeight", "fontStyle", "fontSize", "letterSpacing", "lineHeight", "textAlign", "opacity"])
    assert.deepStrictEqual(target[key], from[key], key);
  assert.strictEqual(target.textShadowColor, undefined);
});

t("drawing onto text: fill becomes its colour, stroke its outline; type is left alone", () => {
  const target = text({ fontSize: 30, fontFamily: "Inter" });
  e.applyAppearance(target, e.readAppearance(source));
  assert.strictEqual(target.fillColor, "#e8b84f");
  assert.strictEqual(target.textStrokeColor, "#8a5a12");
  assert.strictEqual(target.textStrokeWidth, 6);
  assert.strictEqual(target.fontSize, 30);
  assert.strictEqual(target.fontFamily, "Inter");
});

t("text onto a drawing: its colour fills it, its outline strokes it", () => {
  const target = drawing({ fillColor: undefined });
  e.applyAppearance(target, e.readAppearance(text({ fillColor: "#00aa00", textStrokeColor: "#0000ff" })));
  assert.strictEqual(target.fillColor, "#00aa00");
  assert.strictEqual(target.strokeColor, "#0000ff");
  assert.strictEqual(target.strokeWidth, 2);
  const plain = drawing({});
  e.applyAppearance(plain, e.readAppearance(text({})));
  assert.strictEqual(plain.fillColor, "#ffffff", "unset text colour is white, as drawn");
  assert.strictEqual(plain.strokeColor, "none");
});

t("a picture or character source gives only its colour, as a fill", () => {
  const target = drawing({ strokeColor: "#222222", strokeWidth: 4 });
  e.applyAppearance(target, e.colourAppearance("#abcdef"));
  assert.strictEqual(target.fillColor, "#abcdef");
  assert.strictEqual(target.strokeColor, "#222222");
  assert.strictEqual(target.strokeWidth, 4);
  const prop = { id: "p", type: "prop", x: 0, y: 0 };
  assert.strictEqual(e.applyAppearance(prop, e.readAppearance(source)), true);
  assert.strictEqual(prop.fillColor, "#e8b84f");
  assert.strictEqual(prop.strokeColor, undefined);
});

t("the empty canvas: its colour as the fill and no stroke (text loses its outline, drawings their stroke)", () => {
  const canvas = { ...e.colourAppearance("#ffffff"), stroke: null };
  const words = text({ fillColor: "#ff0000", textStrokeColor: "#000000", textStrokeWidth: 4, fontSize: 30 });
  assert.strictEqual(e.applyAppearance(words, canvas), true);
  assert.deepStrictEqual([words.fillColor, words.textStrokeColor, words.textStrokeWidth, words.fontSize], ["#ffffff", undefined, undefined, 30]);
  const shape = drawing({ fillColor: "#ff0000", strokeColor: "#000000", strokeWidth: 5 });
  e.applyAppearance(shape, canvas);
  assert.deepStrictEqual([shape.fillColor, shape.strokeColor, shape.strokeWidth], ["#ffffff", "none", 5]);
});

t("a character colour with its outline gives text both; without one, the outline goes", () => {
  const words = text({});
  e.applyAppearance(words, { ...e.colourAppearance("#65755c"), stroke: "#384230" });
  assert.deepStrictEqual([words.fillColor, words.textStrokeColor], ["#65755c", "#384230"]);
  e.applyAppearance(words, { ...e.colourAppearance("#d9a07a"), stroke: null });
  assert.deepStrictEqual([words.fillColor, words.textStrokeColor], ["#d9a07a", undefined]);
});

t("characters and audio never take a look", () => {
  const character = { id: "c", type: "character", x: 0, y: 0 };
  assert.strictEqual(e.applyAppearance(character, e.readAppearance(source)), false);
  assert.deepStrictEqual(character, { id: "c", type: "character", x: 0, y: 0 });
});

t("Shift+click: only the colour, into the active box", () => {
  const target = drawing({ fillColor: "#6aa3e0", strokeColor: "#2a5ca8", strokeWidth: 3 });
  assert.strictEqual(e.applyColour(target, "#e8963a", "fill"), true);
  assert.deepStrictEqual([target.fillColor, target.strokeColor, target.strokeWidth], ["#e8963a", "#2a5ca8", 3]);
  e.applyColour(target, "#111111", "stroke");
  assert.deepStrictEqual([target.fillColor, target.strokeColor, target.strokeWidth], ["#e8963a", "#111111", 3]);
  const noStroke = drawing({ strokeColor: "none", strokeWidth: 0 });
  e.applyColour(noStroke, "#ff0000", "stroke");
  assert.deepStrictEqual([noStroke.strokeColor, noStroke.strokeWidth], ["#ff0000", 1]);
  const words = text({});
  e.applyColour(words, "#ff0000", "stroke");
  assert.strictEqual(words.textStrokeColor, "#ff0000");
  assert.strictEqual(e.applyColour(words, "#ff0000", "stroke"), false);
  assert.strictEqual(e.applyColour(drawing({}), "#ff0000", "fill", { ...e.DROPPER_DEFAULTS.applies, fill: false }), false);
});

t("Shift+Option+click: only what the target has none of", () => {
  const filledNoStroke = drawing({ fillColor: "#6aa3e0", strokeColor: "none", strokeWidth: 1 });
  e.applyAppearance(filledNoStroke, e.readAppearance(source), undefined, "add");
  assert.strictEqual(filledNoStroke.fillColor, "#6aa3e0", "own fill kept");
  assert.strictEqual(filledNoStroke.strokeColor, "#8a5a12", "stroke added");
  assert.strictEqual(filledNoStroke.strokeWidth, 6);
  assert.strictEqual(filledNoStroke.arrowStart, "arrow");
  assert.strictEqual(filledNoStroke.opacity, undefined, "opacity not added");

  const strokedNoFill = drawing({ fillColor: undefined, strokeColor: "#2a5ca8", strokeWidth: 2 });
  e.applyAppearance(strokedNoFill, e.readAppearance(source), undefined, "add");
  assert.strictEqual(strokedNoFill.fillColor, "#e8b84f", "fill added");
  assert.deepStrictEqual([strokedNoFill.strokeColor, strokedNoFill.strokeWidth, strokedNoFill.strokeDash], ["#2a5ca8", 2, undefined], "own stroke kept");

  const both = drawing({ fillColor: "#010101", strokeColor: "#020202" });
  assert.strictEqual(e.applyAppearance(both, e.readAppearance(source), undefined, "add"), false);

  const bare = drawing({ fillColor: undefined, strokeColor: "none" });
  assert.strictEqual(e.applyAppearance(bare, e.readAppearance(drawing({ fillColor: undefined, strokeColor: "none" })), undefined, "add"), false, "nothing to add");

  const words = text({ fillColor: "#ffffff", textShadow: false });
  e.applyAppearance(words, e.readAppearance(text({ fillColor: "#000000", textStrokeColor: "#ff0000", fontSize: 99 })), undefined, "add");
  assert.deepStrictEqual([words.fillColor, words.textStrokeColor, words.fontSize, words.textShadow], ["#ffffff", "#ff0000", undefined, undefined]);
});

t("preferences: defaults fill in anything missing", () => {
  const prefs = e.normalizeDropperPrefs({ picks: { fill: false }, sample: 5 });
  assert.strictEqual(prefs.picks.fill, false);
  assert.strictEqual(prefs.picks.strokeColour, true);
  assert.strictEqual(prefs.applies.fill, true);
  assert.strictEqual(prefs.sample, 5);
  assert.strictEqual(e.normalizeDropperPrefs("junk").sample, 1);
  const tree = new Set(e.DROPPER_TREE.flatMap((g) => g.children.flatMap((c) => [...(c.keys || []), ...(c.children || []).flatMap((x) => x.keys)])));
  for (const key of e.DROPPER_KEYS) assert.ok(tree.has(key), `${key} is in the dialog`);
});

console.log(`eyedropper: ${n} tests passed`);
