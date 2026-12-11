/**
 * Adobe Animate .fla (XFL) reader for the browser importer: the document, its library symbols
 * and their timelines, as plain data the CreateJS writer turns into an HTML5 Canvas export.
 *
 * Shapes become closed fill contours and stroke paths in px. Kept per keyframe: classic tweens
 * (XFL tweenType "motion") with their eases and rotation, shape tweens (Animate's own matched
 * curves, <MorphShape>), masks, Graphic loop modes, alpha, art brushes and bitmaps. What is not
 * imported yet (text, sound, filters, colour effects other than alpha) is listed in warnings.
 * Checked against Animate's own HTML5 publish (tools/fla-spike).
 */
import { readZip } from "./zip";

export type Matrix = [number, number, number, number, number, number];
/**
 * Path commands. Animate's own curves are quadratics (Q); "C" (a cubic: two handles, then the end) is CB's own, written where a curve
 * was reshaped with Direct Selection, so it stays one segment between its two points (Illustrator) instead of breaking into many
 * quadratic pieces, each of which would come back as a point. Code that only knows Animate's curves reads paths through asQuads.
 */
export type Cmd = ["M", number, number] | ["L", number, number] | ["Q", number, number, number, number] | ["C", number, number, number, number, number, number];
export type Path = Cmd[];
type Pt2 = [number, number];
/** One cubic as quadratic pieces (Animate's curves), split until each is within `tolerance` of the cubic. */
export function cubicToQuads(p0: Pt2, p1: Pt2, p2: Pt2, p3: Pt2, tolerance: number, out: Cmd[], depth = 0) {
  // How far the best single quadratic can stray from this cubic: √3/36 · |p3 − 3p2 + 3p1 − p0|.
  const ex = p3[0] - 3 * p2[0] + 3 * p1[0] - p0[0], ey = p3[1] - 3 * p2[1] + 3 * p1[1] - p0[1];
  if (depth >= 8 || (Math.sqrt(3) / 36) * Math.hypot(ex, ey) <= tolerance) {
    out.push(["Q", (3 * (p1[0] + p2[0]) - p0[0] - p3[0]) / 4, (3 * (p1[1] + p2[1]) - p0[1] - p3[1]) / 4, p3[0], p3[1]]);
    return;
  }
  const mid = (a: Pt2, b: Pt2): Pt2 => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const a = mid(p0, p1), b = mid(p1, p2), c = mid(p2, p3), ab = mid(a, b), bc = mid(b, c), m = mid(ab, bc);
  cubicToQuads(p0, a, ab, m, tolerance, out, depth + 1);
  cubicToQuads(m, bc, c, p3, tolerance, out, depth + 1);
}
/** A path with only Animate's commands (M, L, Q): its cubics as quadratic pieces. The same path when it has none. */
export function asQuads(path: Path, tolerance = 0.05): Path {
  if (!path.some((c) => c[0] === "C")) return path;
  const out: Cmd[] = [];
  let at: Pt2 = [0, 0];
  for (const c of path) {
    if (c[0] === "C") { cubicToQuads(at, [c[1], c[2]], [c[3], c[4]], [c[5], c[6]], tolerance, out); at = [c[5], c[6]]; continue; }
    out.push(c);
    at = c[0] === "Q" ? [c[3], c[4]] : [c[1], c[2]];
  }
  return out;
}
/** A shape with only Animate's commands in its paths (asQuads); the same shape when it has no cubics. */
export function quadShape<T extends { fills: Array<{ paths: Path[] }>; strokes: Array<{ paths: Path[] }> }>(el: T): T {
  const has = (list: Array<{ paths: Path[] }>) => list.some((entry) => entry.paths.some((path) => path.some((c) => c[0] === "C")));
  if (!has(el.fills) && !has(el.strokes)) return el;
  return { ...el, fills: el.fills.map((f) => ({ ...f, paths: f.paths.map((p) => asQuads(p)) })), strokes: el.strokes.map((st) => ({ ...st, paths: st.paths.map((p) => asQuads(p)) })) };
}
export type Fill =
  | { t: "solid"; color: string; alpha: number }
  | { t: "linear" | "radial"; m: Matrix; stops: Array<[number, string, number]>; focal: number };
/**
 * A line's extras beyond a plain solid line, as the scene's drawings have them (lib/drawStroke): a dash pattern (dash, gap[, dash, gap];
 * Animate's dashed and dotted lines read into it), a width shape and arrowheads. Width shapes and arrowheads are CB's own (kept in
 * CB's save of the pose; Animate has neither).
 */
export type LineExtras = { dash?: number; gap?: number; dash2?: number; gap2?: number; profile?: string; arrowStart?: string; arrowEnd?: string };
export type Stroke = { w: number; caps: string; joints: string; miter: number; scale: string; fill: Fill; brush?: string; line?: LineExtras };
export type ShapeElement = {
  k: "shape"; m: Matrix;
  fills: Array<{ style: Fill; paths: Path[] }>;
  strokes: Array<{ style: Stroke; paths: Path[] }>;
  fillStyles: Record<number, Fill>;
  strokeStyles: Record<number, Stroke>;
  /**
   * Animate's own curves (the Edge "cubics" Animate saves beside the quadratic pieces it draws with): each is [start x, y, handle 1 x, y,
   * handle 2 x, y, end x, y, how many pieces], in shape px. The pieces are still what is drawn; Direct Selection reads a run of them as the
   * one curve they stand for, so it shows Animate's points (lib/native/drawShape drawPathOf). Matched by place, so edits never misalign them.
   */
  cubics?: CubicRun[];
};
export type InstanceElement = {
  k: "instance"; item: string; symbolType: string; m: Matrix; pivot: [number, number];
  loop: string; first: number; alpha?: number; name?: string;
  /** A movie clip carried on from the keyframe before (an F6 in the middle of its span): the frame of its own timeline it had reached.
   *  Animate files can hold a firstFrame on movie clips too, which the player ignores, so this is kept apart from `first`. */
  carried?: number;
  /** Moved up out of this symbol by the character's fix of that id (lib/native/fixes): kept here, so what the player calls the parts
   *  does not change, but not drawn or picked here (its own layer in the symbol above draws it). */
  movedUp?: string;
};
export type BitmapElement = { k: "bitmap"; item: string; m: Matrix; /** Set on pictures the old editor placed as layers: what its saved values call them. */ name?: string; /** A picture placed as a layer sits centred in a container the old editor's values move: this is the picture's place inside it (m = container · local). */ local?: Matrix };
/** An Illustrator group inside one keyframe (CB: ⌘G on parts of one layer): a click on one picks them all. Not in Animate files. */
export type FlaElement = (ShapeElement | InstanceElement | BitmapElement) & { group?: string };
/** One shape-tween segment: start points A/B, then curves [isLine, cA.x, cA.y, aA.x, aA.y, cB.x, cB.y, aB.x, aB.y]. */
export type MorphSegment = { a: [number, number]; b: [number, number]; curves: number[][]; f1: number; f2: number; s1: number; s2: number };
export type Ease = { custom?: Array<[number, number]>; intensity?: number; method?: string };
export type Keyframe = {
  i: number; d: number; elements: FlaElement[];
  tween?: "motion" | "shape" | "motion object"; ease?: Ease; rotate?: [string, number];
  morph?: MorphSegment[]; label?: string;
  /** The sound the file plays from this keyframe (its library name): shown on the timeline, not played by the native drawing. */
  sound?: string;
};
/** off: switched off in the editor (not drawn, not picked); `hidden` is the file's own visibility flag, which the Animate publish ignores. */
export type Layer = {
  name: string; type: string; parent: number | null; hidden: boolean; off?: boolean; frames: Keyframe[];
  /** Locked in the editor: its parts cannot be picked or changed on the stage (Animate's padlock). */
  locked?: boolean;
  /** Made by the character's fix of that id (lib/native/fixes): it draws a part moved up out of the symbol on the layer next to it. */
  moved?: string;
  /** The layer's colour in Animate (its outline colour), shown on the timeline. */
  color?: string;
  /** The layer's name in the Animate file, kept when it is renamed (the player's instance names are worked out by it); "" for a layer the
   *  file does not have (pasted, added from the library, duplicated). Unset: `name` is the file's name. */
  fileName?: string;
};
export type Timeline = { name: string; layers: Layer[]; length: number };
/** warnings: what this symbol's own timeline uses that is not imported (see FlaDocument). */
export type LibrarySymbol = { name: string; type: string; timeline: Timeline; warnings: string[] };
export type Brush = { svg: string; diameter: number };
export type BitmapItem = { name: string; data?: Uint8Array; width: number; height: number };
export type FlaDocument = {
  name: string; width: number; height: number; fps: number; background: string;
  stage: Timeline; symbols: Map<string, LibrarySymbol>; brushes: Record<string, Brush>;
  bitmaps: Map<string, BitmapItem>;
  /** bin/M <n> ….dat by <n>: pictures whose library item is missing from the document. */
  binData: Map<string, Uint8Array>;
  /** Not imported yet and used on the stage's own timeline (symbols carry their own). */
  warnings: string[];
  /** The library symbols in the document's own order (DOMDocument's Include list): Animate names their export classes by it. */
  libraryOrder?: string[];
  /** Symbols given a class name of their own in Animate (Linkage: "Sardar_01"), by symbol. */
  linkage?: Record<string, string>;
};

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

// ---------- XML helpers (namespaced XFL: match on local names)
type Element_ = globalThis.Element;
const kids = (el: Element_ | null | undefined, name?: string): Element_[] =>
  el ? Array.from(el.children).filter((child) => !name || child.localName === name) : [];
const child = (el: Element_ | null | undefined, name: string): Element_ | null => kids(el, name)[0] || null;
const path_ = (el: Element_ | null | undefined, ...names: string[]): Element_ | null => names.reduce<Element_ | null>((node, name) => child(node, name), el || null);
const num = (value: string | null, fallback = 0) => { const n = Number(value); return value != null && Number.isFinite(n) ? n : fallback; };

/** Library names of items imported from Illustrator arrive escaped twice ("&#060Path&#062"). */
export const displayName = (value: string) => value
  .replace(/&#[xX]([0-9a-fA-F]+);?/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
  .replace(/&#(\d+);?/g, (_, dec) => String.fromCodePoint(Number(dec)))
  .replace(/&(amp|lt|gt|quot|apos);/g, (_, name) => ({ amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'" })[name as "amp"]);

/** XFL number: decimal, or "#hex.frac" whose integer part is two's complement. */
export function xflNumber(text: string): number {
  const s = text.trim();
  if (!s.startsWith("#")) return Number(s);
  const [whole, frac = ""] = s.slice(1).split(".");
  let value = parseInt(whole || "0", 16);
  const bits = 4 * whole.length;
  if (bits >= 24 && value >= 2 ** (bits - 1)) value -= 2 ** bits;
  return value + (frac ? parseInt(frac, 16) / 16 ** frac.length : 0);
}

function matrixOf(el: Element_ | null): Matrix {
  const m = path_(el, "matrix", "Matrix");
  if (!m) return [...IDENTITY];
  return [num(m.getAttribute("a"), 1), num(m.getAttribute("b")), num(m.getAttribute("c")), num(m.getAttribute("d"), 1), num(m.getAttribute("tx")), num(m.getAttribute("ty"))];
}

// ---------- edges → contours
type Point = [number, number];
type Piece = ["L", Point, Point] | ["Q", Point, Point, Point];
export type CubicRun = [number, number, number, number, number, number, number, number, number];
/** An Edge's "cubics" text → its curves of two or more pieces (one piece shows one segment already): "!x y (;c1 c2 end q… Q… q…);". */
function parseCubics(text: string, out: CubicRun[]) {
  for (const group of text.matchAll(/!\s*(\S+)\s+(\S+)\s*\(([^)]*)\)/g)) {
    const start: Point = [xflNumber(group[1]), xflNumber(group[2])];
    for (const part of group[3].split(";")) {
      const head = part.match(/^\s*(\S+),(\S+)\s+(\S+),(\S+)\s+([^\s,]+),([^\sqQ]+)/);
      if (!head) continue;
      const [c1, c2, end] = [[head[1], head[2]], [head[3], head[4]], [head[5], head[6]]].map(([x, y]) => [xflNumber(x), xflNumber(y)] as Point);
      // The pieces it stands for: their points follow "q" (Q marks their control points).
      let mode = "", anchors = 0;
      const rest = part.slice(head[0].length).match(/[qQ]|#[0-9A-Fa-f]+(?:\.[0-9A-Fa-f]+)?|-?\d+(?:\.\d+)?/g) || [];
      for (let i = 0; i < rest.length;) {
        if (rest[i] === "q" || rest[i] === "Q") { mode = rest[i]; i += 1; continue; }
        if (mode === "q") anchors += 1;
        i += 2;
      }
      if (anchors - 1 >= 2) out.push([px(start[0]), px(start[1]), px(c1[0]), px(c1[1]), px(c2[0]), px(c2[1]), px(end[0]), px(end[1]), anchors - 1]);
    }
  }
}
const TOKEN = /[!|/[\]]|S\d+|#[0-9A-Fa-f]+(?:\.[0-9A-Fa-f]+)?|-?\d+(?:\.\d+)?/g;

/** An edge string → one piece per segment, in twips. */
function parseEdges(text: string): Piece[] {
  const tokens = text.match(TOKEN) || [];
  const pieces: Piece[] = [];
  let current: Point = [0, 0];
  for (let i = 0; i < tokens.length;) {
    const t = tokens[i];
    if (t === "!") { current = [xflNumber(tokens[i + 1]), xflNumber(tokens[i + 2])]; i += 3; }
    else if (t === "|" || t === "/") { const p: Point = [xflNumber(tokens[i + 1]), xflNumber(tokens[i + 2])]; pieces.push(["L", current, p]); current = p; i += 3; }
    else if (t === "[" || t === "]") {
      const c: Point = [xflNumber(tokens[i + 1]), xflNumber(tokens[i + 2])];
      const p: Point = [xflNumber(tokens[i + 3]), xflNumber(tokens[i + 4])];
      pieces.push(["Q", current, c, p]); current = p; i += 5;
    } else i += 1; // style markers (S1…)
  }
  return pieces;
}
const reversePiece = (p: Piece): Piece => (p[0] === "L" ? ["L", p[2], p[1]] : ["Q", p[3], p[2], p[1]]);
const endOf = (p: Piece): Point => (p[0] === "L" ? p[2] : p[3]);
const keyOf = (p: Point) => `${Math.round(p[0] * 4)},${Math.round(p[1] * 4)}`;
const px = (v: number) => Math.round(v * 50) / 1000; // twips → px, 3 decimals

function toPath(chain: Piece[]): Path {
  const out: Path = [["M", px(chain[0][1][0]), px(chain[0][1][1])]];
  for (const p of chain) {
    if (p[0] === "L") out.push(["L", px(p[2][0]), px(p[2][1])]);
    else out.push(["Q", px(p[2][0]), px(p[2][1]), px(p[3][0]), px(p[3][1])]);
  }
  return out;
}

/** Oriented pieces joined end to start into closed loops (open leftovers kept as they are). */
function contours(pieces: Piece[]): Path[] {
  const starts = new Map<string, number[]>();
  pieces.forEach((p, index) => { const k = keyOf(p[1]); (starts.get(k) || starts.set(k, []).get(k)!).push(index); });
  const used = new Array(pieces.length).fill(false);
  const loops: Path[] = [];
  for (let index = 0; index < pieces.length; index += 1) {
    if (used[index]) continue;
    used[index] = true;
    const chain = [pieces[index]];
    const first = keyOf(pieces[index][1]);
    while (keyOf(endOf(chain[chain.length - 1])) !== first) {
      const next = (starts.get(keyOf(endOf(chain[chain.length - 1]))) || []).find((j) => !used[j]);
      if (next == null) break;
      used[next] = true;
      chain.push(pieces[next]);
    }
    loops.push(toPath(chain));
  }
  return loops;
}

/** Touching pieces in order become one polyline (fewer joins than piece by piece). */
function strokePaths(pieces: Piece[]): Path[] {
  const out: Path[] = [];
  let chain: Piece[] = [];
  for (const p of pieces) {
    if (chain.length && keyOf(endOf(chain[chain.length - 1])) === keyOf(p[1])) chain.push(p);
    else { if (chain.length) out.push(toPath(chain)); chain = [p]; }
  }
  if (chain.length) out.push(toPath(chain));
  return out;
}

// ---------- styles
function fillOf(el: Element_ | null): Fill {
  const solid = child(el, "SolidColor");
  if (solid) return { t: "solid", color: (solid.getAttribute("color") || "#000000").toUpperCase(), alpha: num(solid.getAttribute("alpha"), 1) };
  for (const kind of ["LinearGradient", "RadialGradient"] as const) {
    const g = child(el, kind);
    if (!g) continue;
    const stops = kids(g, "GradientEntry").map((entry) => [num(entry.getAttribute("ratio")), (entry.getAttribute("color") || "#000000").toUpperCase(), num(entry.getAttribute("alpha"), 1)] as [number, string, number]);
    return { t: kind === "LinearGradient" ? "linear" : "radial", m: matrixOf(g), stops, focal: num(g.getAttribute("focalPointRatio")) };
  }
  // Bitmap fills: a neutral grey stands in (rare in character art).
  return { t: "solid", color: "#999999", alpha: child(el, "BitmapFill") ? 1 : 0 };
}

function strokeOf(el: Element_): Stroke | null {
  const s = el.firstElementChild;
  if (!s) return null;
  const fill = child(s, "fill");
  const out: Stroke = {
    w: num(s.getAttribute("weight"), 1), caps: s.getAttribute("caps") || "round", joints: s.getAttribute("joints") || "round",
    miter: num(s.getAttribute("miterLimit"), 3), scale: s.getAttribute("scaleMode") || "normal",
    fill: fill ? fillOf(fill) : { t: "solid", color: "#000000", alpha: 1 },
  };
  if (s.localName === "PaintBrushStroke" && s.getAttribute("paintBrushDefinition")) out.brush = s.getAttribute("paintBrushDefinition")!;
  // Animate's dashed line (dash1 long, dash2 apart) and dotted line (round dots the line's weight across, dotSpace apart).
  if (s.localName === "DashedStroke") out.line = { dash: num(s.getAttribute("dash1"), 6), gap: num(s.getAttribute("dash2"), 6) };
  if (s.localName === "DottedStroke") { out.caps = "round"; out.line = { dash: 0, gap: num(s.getAttribute("dotSpace"), 3) + out.w }; }
  return out;
}

function shapeOf(el: Element_): ShapeElement {
  const fillStyles: Record<number, Fill> = {};
  for (const f of kids(child(el, "fills"), "FillStyle")) fillStyles[num(f.getAttribute("index"))] = fillOf(f);
  const strokeStyles: Record<number, Stroke> = {};
  for (const s of kids(child(el, "strokes"), "StrokeStyle")) { const style = strokeOf(s); if (style) strokeStyles[num(s.getAttribute("index"))] = style; }
  const byFill = new Map<number, Piece[]>();
  const byStroke = new Map<number, Piece[]>();
  const cubics: CubicRun[] = [];
  for (const edge of kids(child(el, "edges"), "Edge")) {
    const curves = edge.getAttribute("cubics");
    if (curves) parseCubics(curves, cubics);
    const text = edge.getAttribute("edges");
    if (!text) continue;
    const pieces = parseEdges(text);
    const f0 = num(edge.getAttribute("fillStyle0")), f1 = num(edge.getAttribute("fillStyle1")), s = num(edge.getAttribute("strokeStyle"));
    // Fill on the right as drawn; a fill on the left runs the edge backwards.
    if (f1) (byFill.get(f1) || byFill.set(f1, []).get(f1)!).push(...pieces);
    if (f0) (byFill.get(f0) || byFill.set(f0, []).get(f0)!).push(...pieces.slice().reverse().map(reversePiece));
    if (s) (byStroke.get(s) || byStroke.set(s, []).get(s)!).push(...pieces);
  }
  const sorted = <T,>(map: Map<number, T>) => [...map.entries()].sort((a, b) => a[0] - b[0]);
  return {
    k: "shape", m: matrixOf(el),
    fills: sorted(byFill).map(([index, pieces]) => ({ style: fillStyles[index] || { t: "solid", color: "#000000", alpha: 0 }, paths: contours(pieces) })),
    strokes: sorted(byStroke).filter(([index]) => strokeStyles[index]).map(([index, pieces]) => ({ style: strokeStyles[index], paths: strokePaths(pieces) })),
    fillStyles, strokeStyles,
    ...(cubics.length ? { cubics } : {}),
  };
}

function instanceOf(el: Element_, warnings: Set<string>): InstanceElement {
  const pivot = path_(el, "transformationPoint", "Point");
  const color = path_(el, "color", "Color");
  const out: InstanceElement = {
    k: "instance", item: el.getAttribute("libraryItemName") || "", symbolType: el.getAttribute("symbolType") || "movie clip", m: matrixOf(el),
    pivot: [num(pivot?.getAttribute("x") ?? null), num(pivot?.getAttribute("y") ?? null)],
    loop: el.getAttribute("loop") || "loop", first: num(el.getAttribute("firstFrame")),
  };
  if (color) {
    if (color.hasAttribute("alphaMultiplier")) out.alpha = num(color.getAttribute("alphaMultiplier"), 1);
    if ([...color.getAttributeNames()].some((name) => name !== "alphaMultiplier")) warnings.add("colour effects other than alpha (tint, brightness)");
  }
  if (child(el, "filters")) warnings.add("filters (shadow, glow, blur)");
  const name = el.getAttribute("name");
  if (name) out.name = name;
  return out;
}

function elementsOf(container: Element_ | null, warnings: Set<string>): FlaElement[] {
  const out: FlaElement[] = [];
  for (const el of kids(container)) {
    switch (el.localName) {
      case "DOMShape": out.push(shapeOf(el)); break;
      case "DOMSymbolInstance": out.push(instanceOf(el, warnings)); break;
      case "DOMGroup": out.push(...elementsOf(child(el, "members"), warnings)); break; // members carry timeline-space matrices
      case "DOMBitmapInstance": out.push({ k: "bitmap", item: el.getAttribute("libraryItemName") || "", m: matrixOf(el) }); break;
      case "DOMStaticText": case "DOMDynamicText": case "DOMInputText": warnings.add("text"); break;
      default: break;
    }
  }
  return out;
}

const pair = (value: string | null): [number, number] => {
  const [x = "0", y = "0"] = (value || "").split(",");
  return [xflNumber(x) * 12.8, xflNumber(y) * 12.8]; // twips ÷ 256 → px
};
function morphOf(el: Element_): MorphSegment[] {
  return Array.from(el.getElementsByTagNameNS("*", "MorphSegment")).map((segment) => ({
    a: pair(segment.getAttribute("startPointA")), b: pair(segment.getAttribute("startPointB")),
    curves: kids(segment, "MorphCurves").map((c) => [
      c.getAttribute("isLine") === "true" ? 1 : 0,
      ...pair(c.getAttribute("controlPointA")), ...pair(c.getAttribute("anchorPointA")),
      ...pair(c.getAttribute("controlPointB")), ...pair(c.getAttribute("anchorPointB")),
    ]),
    f1: num(segment.getAttribute("fillIndex1"), -1), f2: num(segment.getAttribute("fillIndex2"), -1),
    s1: num(segment.getAttribute("strokeIndex1"), -1), s2: num(segment.getAttribute("strokeIndex2"), -1),
  }));
}

function easeOf(frame: Element_): Ease {
  const tweens = child(frame, "tweens");
  const custom = child(tweens, "CustomEase");
  if (custom) return { custom: kids(custom, "Point").map((p) => [num(p.getAttribute("x")), num(p.getAttribute("y"))]) };
  const ease = child(tweens, "Ease");
  if (ease) return { intensity: num(ease.getAttribute("intensity")), method: ease.getAttribute("method") || undefined };
  if (frame.getAttribute("easeMethodName")) return { method: frame.getAttribute("easeMethodName")! };
  return { intensity: num(frame.getAttribute("acceleration")) };
}

function timelineOf(el: Element_ | null, warnings: Set<string>): Timeline {
  const layers: Layer[] = kids(child(el, "layers"), "DOMLayer").map((layer) => ({
    name: layer.getAttribute("name") || "",
    type: layer.getAttribute("layerType") || "normal",
    parent: layer.hasAttribute("parentLayerIndex") ? num(layer.getAttribute("parentLayerIndex")) : null,
    hidden: layer.getAttribute("visible") === "false",
    ...(layer.getAttribute("color") ? { color: layer.getAttribute("color")! } : {}),
    frames: kids(child(layer, "frames"), "DOMFrame").map((frame) => {
      const out: Keyframe = { i: num(frame.getAttribute("index")), d: num(frame.getAttribute("duration"), 1), elements: elementsOf(child(frame, "elements"), warnings) };
      const tween = frame.getAttribute("tweenType");
      if (tween === "motion" || tween === "shape" || tween === "motion object") {
        out.tween = tween;
        out.ease = easeOf(frame);
        if (frame.getAttribute("motionTweenRotate")) out.rotate = [frame.getAttribute("motionTweenRotate")!, num(frame.getAttribute("motionTweenRotateTimes"))];
        const morph = child(frame, "MorphShape");
        if (morph) out.morph = morphOf(morph);
        if (tween === "motion object") warnings.add("Motion Tweens (the newer kind) — shown without their motion");
      }
      if (frame.getAttribute("name")) out.label = frame.getAttribute("name")!;
      if (frame.getAttribute("soundName")) { warnings.add("sound"); out.sound = frame.getAttribute("soundName")!; }
      return out;
    }),
  }));
  const length = Math.max(1, ...layers.flatMap((layer) => layer.frames.map((frame) => frame.i + frame.d)));
  return { name: el?.getAttribute("name") || "", layers, length };
}

function brushesOf(xml: string | undefined): Record<string, Brush> {
  const out: Record<string, Brush> = {};
  if (!xml) return out;
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  for (const def of Array.from(doc.documentElement?.children || [])) {
    try {
      const param = JSON.parse(def.getAttribute("brushParam") || "{}");
      if (param.svgData) out[def.getAttribute("index") || ""] = { svg: String(param.svgData), diameter: Number(param.diameter) || 64 };
    } catch { /* an unreadable brush only loses that brush */ }
  }
  return out;
}

const text = (bytes: Uint8Array | undefined) => (bytes ? new TextDecoder().decode(bytes) : "");

/**
 * A document's library symbols, each read from its XML the first time it is asked for: a character's pose draws a few dozen of a
 * library's hundreds, and reading them all took most of a .fla's load (Sardar.fla: ~540 of ~600 ms). Names, kinds and order are
 * known at once (has, keys, size); get reads the one symbol; whatever walks the symbols themselves (values, entries, for…of, a copy)
 * reads the rest first, so every use sees the same symbols as a library read whole.
 */
export class LibrarySymbols extends Map<string, LibrarySymbol> {
  private unread = new Map<string, () => LibrarySymbol>();
  /** A symbol to be read by `read` when it is first asked for. */
  later(name: string, read: () => LibrarySymbol) { super.set(name, undefined as never); this.unread.set(name, read); }
  get(name: string) {
    const read = this.unread.get(name);
    if (read) { this.unread.delete(name); super.set(name, read()); }
    return super.get(name);
  }
  set(name: string, symbol: LibrarySymbol) { this.unread?.delete(name); return super.set(name, symbol); }
  delete(name: string) { this.unread.delete(name); return super.delete(name); }
  clear() { this.unread.clear(); super.clear(); }
  /** How many symbols are not read yet. */
  get unreadCount() { return this.unread.size; }
  /** Reads symbols not read yet while `more()` says so (all of them when no `more`); true when none is left. */
  readMore(more: () => boolean = () => true) {
    for (const name of this.unread.keys()) { if (!more()) break; this.get(name); }
    return this.unread.size === 0;
  }
  values() { this.readMore(); return super.values(); }
  entries() { this.readMore(); return super.entries(); }
  [Symbol.iterator]() { return this.entries(); }
  forEach(each: (symbol: LibrarySymbol, name: string, map: Map<string, LibrarySymbol>) => void, self?: unknown) { this.readMore(); super.forEach(each, self); }
}

const XML_ENTITY: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
/** An attribute of a tag's text as the XML parser gives it (white space as spaces, entities replaced). */
function attributeOf(tag: string, name: string): string | null {
  const found = tag.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`));
  if (!found) return null;
  return (found[1] ?? found[2]).replace(/[\t\n\r]/g, " ").replace(/&(#x[0-9a-fA-F]+|#\d+|[a-z]+);/g, (whole, code: string) =>
    code[0] === "#" ? String.fromCodePoint(parseInt(code[1] === "x" ? code.slice(2) : code.slice(1), code[1] === "x" ? 16 : 10)) : XML_ENTITY[code] ?? whole);
}
/** A library file's first tag (its root element): its name and text, from the start of the file only; null when it can't be found. */
function rootTagOf(bytes: Uint8Array): { name: string; tag: string } | null {
  for (const length of [4096, bytes.length]) {
    const head = new TextDecoder().decode(bytes.subarray(0, length)).replace(/<!--[\s\S]*?-->/g, "");
    const found = head.match(/<([A-Za-z_][\w.:-]*)(?=[\s/>])[^>]*>/);
    if (found) return { name: found[1].split(":").pop()!, tag: found[0] };
    if (length >= bytes.length) break;
  }
  return null;
}

/** Reads an .fla file. onProgress(0…1) is called as it is read. Library symbols are read when first used (LibrarySymbols). */
export async function readFla(file: Blob, name: string, onProgress?: (fraction: number) => void): Promise<FlaDocument> {
  const entries = await readZip(new Uint8Array(await file.arrayBuffer()));
  const documentXml = text(entries.get("DOMDocument.xml"));
  if (!documentXml) throw new Error("This file has no Animate document in it (it may be an old Flash CS4 or earlier .fla — open and save it in Animate first).");
  const parser = new DOMParser();
  const doc = parser.parseFromString(documentXml, "application/xml").documentElement;
  if (!doc || doc.localName !== "DOMDocument") throw new Error("The Animate document could not be read.");
  const symbols = new LibrarySymbols();
  const libraryFiles = [...entries.keys()].filter((key) => key.startsWith("LIBRARY/") && key.endsWith(".xml"));
  const nameOfFile = new Map<string, string>(), linkage: Record<string, string> = {};
  for (const file of libraryFiles) {
    const bytes = entries.get(file)!;
    const readRoot = () => parser.parseFromString(text(bytes), "application/xml").documentElement;
    const symbolOf = (root: Element_, symbolName: string): LibrarySymbol => {
      const warnings = new Set<string>();
      const timeline = timelineOf(path_(root, "timeline", "DOMTimeline"), warnings);
      return { name: symbolName, type: root.getAttribute("symbolType") || "movie clip", timeline, warnings: [...warnings] };
    };
    const head = rootTagOf(bytes);
    const named = head && attributeOf(head.tag, "name");
    if (head && head.name !== "DOMSymbolItem") continue;
    if (head && named !== "") {
      // The name and kind from the first tag; the timeline when the symbol is first used.
      const symbolName = named || file.slice(8, -4);
      symbols.later(symbolName, () => symbolOf(readRoot(), symbolName));
      nameOfFile.set(file.slice(8, -4), symbolName);
      const linked = attributeOf(head.tag, "linkageClassName");
      if (linked) linkage[symbolName] = linked;
      continue;
    }
    // A first tag this can't read: the whole file, now (as before).
    const root = readRoot();
    if (root?.localName === "DOMSymbolItem") {
      const symbolName = root.getAttribute("name") || file.slice(8, -4);
      symbols.set(symbolName, symbolOf(root, symbolName));
      nameOfFile.set(file.slice(8, -4), symbolName);
      const linked = root.getAttribute("linkageClassName");
      if (linked) linkage[symbolName] = linked;
    }
  }
  const libraryOrder = kids(child(doc, "symbols"), "Include").map((include) => (include.getAttribute("href") || "").replace(/\.xml$/i, "")).map((href) => nameOfFile.get(href) ?? href);

  const bitmaps = new Map<string, BitmapItem>();
  for (const item of kids(child(doc, "media"), "DOMBitmapItem")) {
    const itemName = item.getAttribute("name") || "";
    const href = item.getAttribute("bitmapDataHRef");
    bitmaps.set(itemName, {
      name: itemName, data: href ? entries.get(`bin/${href}`) : undefined,
      width: num(item.getAttribute("frameRight")) / 20, height: num(item.getAttribute("frameBottom")) / 20,
    });
  }
  const binData = new Map<string, Uint8Array>();
  for (const [key, value] of entries) { const n = key.match(/^bin\/M (\d+) [^/]*\.dat$/)?.[1]; if (n) binData.set(n, value); }

  const warnings = new Set<string>();
  const stage = timelineOf(path_(doc, "timelines", "DOMTimeline"), warnings);
  onProgress?.(1);
  return {
    name: name.replace(/\.fla$/i, ""), width: num(doc.getAttribute("width"), 550), height: num(doc.getAttribute("height"), 400),
    fps: num(doc.getAttribute("frameRate"), 24), background: (doc.getAttribute("backgroundColor") || "#FFFFFF").toUpperCase(),
    stage, symbols, brushes: brushesOf(text(entries.get("PaintBrushDefinitions.xml")) || undefined), bitmaps, binData, warnings: [...warnings], libraryOrder, linkage,
  };
}

/**
 * A stamp of the code that reads a .fla into a FlaDocument (this file and the zip reader). lib/native/loadDoc keeps read documents in
 * the browser; one read by other code (an older version of these functions) is never used, it is read again.
 */
export const FLA_READER_STAMP = (() => {
  const source = [kids, child, path_, num, displayName, xflNumber, matrixOf, parseEdges, parseCubics, reversePiece, endOf, keyOf, px, toPath, contours, strokePaths,
    fillOf, strokeOf, shapeOf, instanceOf, elementsOf, pair, morphOf, easeOf, timelineOf, brushesOf, text, LibrarySymbols, attributeOf, rootTagOf, readFla, readZip].map(String).join("\n") + TOKEN.source;
  let hash = 0x811c9dc5;
  for (let index = 0; index < source.length; index += 1) hash = Math.imul(hash ^ source.charCodeAt(index), 0x01000193) >>> 0;
  return `${hash.toString(36)}-${source.length.toString(36)}`;
})();
