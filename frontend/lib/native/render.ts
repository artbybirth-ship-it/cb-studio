/**
 * Native canvas renderer: draws a pose (a library symbol of an imported .fla) at any frame straight
 * from the document's own layers, keyframes, tweens and masks. No Animate player in between, so
 * what the editor shows is exactly what the editor holds. Ported from the tools/fla-spike renderer
 * (which matched Animate's own HTML5 publish to 0.44% of pixels, edges only).
 */
import type { Brush, Cmd, FlaDocument, FlaElement, Fill, InstanceElement, Keyframe, Layer, Matrix, Path, ShapeElement, Stroke, Timeline } from "../fla/xfl";
import { hexOf, mapColour, parseColour } from "./colour";
import { autoNameAt, autoNames, layerKey, type AutoNames } from "./names";
import { classOf, partNameOfClass, prepareRules, recolourFill, recolourStroke, rulesAt, scopeMatches, type ColourRule, type PreparedRule, type Trail } from "./colour";
import { frameStyles, innerFrame, layerStateAt, lerp, tweenMatrix, tweenProgress, type LayerState } from "./evaluate";
import { exportShownAt, type ExportShapes } from "./pieces";

export type NativeAssets = {
  /** Library bitmap name → decoded picture. */
  images: Map<string, CanvasImageSource & { width: number; height: number }>;
  /** Art-brush pictures by brush id, decoded by the page, for a frame worker (which cannot decode SVG); naturalWidth / naturalHeight as the page's. */
  brushes?: Map<string, CanvasImageSource & { naturalWidth: number; naturalHeight: number }>;
};

/**
 * What the editor's part tools (Move / Rotate / Scale / Flip / Skew / Stretch / Hide on a rig part such as Head or Left arm, outside a pose) hold
 * for one part at a time: the same numbers the Animate player is sent (cb-animate-bridge.js applyNode). 
 * the pivot is a fraction of the part's own unedited box (default: bottom centre). Offsets are in the Animate document's pixels.
 */
export type PartEdit = { offsetX?: number; offsetY?: number; rotation?: number; scale?: number; flipX?: boolean; skewX?: number; skewY?: number; stretchX?: number; stretchY?: number; pivotX?: number; pivotY?: number; visible?: boolean; swapSymbol?: string };
/** The box the player is shown in (lib/native/character.ts BOX_W / BOX_H). */
const BOX_W = 720, BOX_H = 960;
const stretchOf = (v: unknown) => Math.max(0.02, Number(v ?? 1) || 1);
export const isIdentity = (o: PartEdit) => !o.offsetX && !o.offsetY && !o.rotation && (o.scale == null || Number(o.scale) === 1) && !o.flipX && !o.skewX && !o.skewY && stretchOf(o.stretchX) === 1 && stretchOf(o.stretchY) === 1;

export type RenderStats = { shapes: number; instances: number; masks: number; morphs: number; tweens: number; missing: Set<string> };

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
/** A shape found under a point: its original colour, whether it was an outline, and the instances it sits inside. */
export type ShapeHit = { color: string; stroke: boolean; trail: Trail; part?: string };
/** A top-level rig part (the player's discoverNamed): its key, label, library symbol and the instance names leading to it. */
export type RigPart = { key: string; label: string; item: string; path: string };
/**
 * What a part key names in the drawing (cb-animate-bridge.js resolvePart): a top-level part ("head"), a named piece inside one
 * ("head/hair"), or drawn shapes inside one by the export's own names ("head/lips/shape_3", "head/instance_2.shape", several joined by
 * "+"). `paths` are the instance names (and, last, the shape name) leading to each drawn thing; `item`/`path` when it is one instance
 * (it can be gone into); `parentPath` for shapes: the instance they are inside.
 */
export type PartTarget = { key: string; label: string; paths: string[]; item?: string; path?: string; parentPath?: string };
type NamedPiece = { path: string[]; name: string; item: string };
type ProbeState = {
  x: number; y: number; scope: string; hit: ShapeHit | null; partsOnly?: boolean;
  /** Picking inside a part (cbSubPartAt): only what is drawn under this path counts; the top-most named piece and drawn shape hit. */
  within?: string; pieces?: Array<{ id: string; path: string }>; subPiece?: string | null; subShape?: string | null;
};
const labelOfName = (name: string) => { const label = name.replace(/([a-z])([A-Z])/g, "$1 $2"); return label.charAt(0).toUpperCase() + label.slice(1); };
/** The colour a fill stands for when picking it: the colour of a solid, the first stop of a gradient; nothing when it is see-through. */
export const styleColour = (style: Fill): string | null => (style.t === "solid" ? (style.alpha >= 0.05 ? style.color : null) : (style.stops.find((s) => s[2] >= 0.05)?.[1] ?? null));
const GRADIENT_HALF = 819.2;
const CAPS: Record<string, CanvasLineCap> = { none: "butt", round: "round", square: "square" };

const rgba = (color: string, alpha: number) => {
  const h = color.replace("#", "");
  return `rgba(${parseInt(h.slice(0, 2), 16)},${parseInt(h.slice(2, 4), 16)},${parseInt(h.slice(4, 6), 16)},${alpha})`;
};
/** A solid fill's colour as the canvas takes it, worked out once per fill (fills are drawn every frame). */
const solidCss = new WeakMap<Fill, string>();
const cssOf = (style: Fill & { t: "solid" }) => {
  let css = solidCss.get(style);
  if (css === undefined) solidCss.set(style, css = rgba(style.color, style.alpha));
  return css;
};
function mixFill(a: Fill, b: Fill, t: number): Fill {
  if (a.t !== "solid" || b.t !== "solid") return a;
  const c = (s: string, i: number) => parseInt(s.replace("#", "").slice(i, i + 2), 16);
  const color = "#" + [0, 2, 4].map((i) => Math.round(lerp(c(a.color, i), c(b.color, i), t)).toString(16).padStart(2, "0")).join("");
  return { t: "solid", color, alpha: lerp(a.alpha, b.alpha, t) };
}

function pathOf(cmds: Cmd[]): Path2D {
  const p = new Path2D();
  for (const c of cmds) {
    if (c[0] === "M") p.moveTo(c[1], c[2]);
    else if (c[0] === "L") p.lineTo(c[1], c[2]);
    else if (c[0] === "C") p.bezierCurveTo(c[1], c[2], c[3], c[4], c[5], c[6]);
    else p.quadraticCurveTo(c[1], c[2], c[3], c[4]);
  }
  return p;
}
// ---- SVG (Distribute as Still): the drawing written out as paths, in the coordinates the canvas would have drawn it at.
type SvgOut = { body: string[]; defs: string[]; ids: number; clipping: number; skipped: Record<string, number>; box: { x0: number; y0: number; x1: number; y1: number } };
const svgNum = (v: number) => String(Math.round(v * 100) / 100);
const svgMatrix = (m: DOMMatrix) => `matrix(${[m.a, m.b, m.c, m.d, m.e, m.f].map((v) => Math.round(v * 10000) / 10000).join(" ")})`;
const svgD = (cmds: Cmd[]) => cmds.map((c) => (c[0] === "C" ? `C${c.slice(1).map((v) => svgNum(v as number)).join(" ")}` : c[0] === "Q" ? `Q${svgNum(c[1])} ${svgNum(c[2])} ${svgNum(c[3])} ${svgNum(c[4])}` : `${c[0]}${svgNum(c[1])} ${svgNum(c[2])}`)).join("");
const svgAlpha = (name: string, a: number) => (a < 0.999 ? ` ${name}="${svgNum(Math.max(0, a))}"` : "");

function paint(ctx: Ctx, style: Fill, path: Path2D, rule: CanvasFillRule | null, stroke = false) {
  if (style.t === "solid") {
    const colour = cssOf(style);
    if (stroke) { ctx.strokeStyle = colour; ctx.stroke(path); } else { ctx.fillStyle = colour; ctx.fill(path, rule || "nonzero"); }
    return;
  }
  const R = GRADIENT_HALF;
  const g = style.t === "linear" ? ctx.createLinearGradient(-R, 0, R, 0) : ctx.createRadialGradient(style.focal * R, 0, 0, 0, 0, R);
  for (const [ratio, colour, alpha] of style.stops) g.addColorStop(Math.max(0, Math.min(1, ratio)), rgba(colour, alpha));
  if (stroke) {
    const first = style.stops[0];
    ctx.strokeStyle = first ? rgba(first[1], first[2]) : "#000";
    ctx.stroke(path);
    return;
  }
  ctx.save();
  ctx.clip(path, rule || "nonzero");
  ctx.transform(...style.m);
  ctx.fillStyle = g;
  ctx.fillRect(-R * 50, -R * 50, R * 100, R * 100);
  ctx.restore();
}
const isPlainMatrix = (m: readonly number[]) => m[0] === 1 && m[1] === 0 && m[2] === 0 && m[3] === 1 && m[4] === 0 && m[5] === 0;
function strokeSetup(ctx: Ctx, s: Stroke, width = s.w) {
  ctx.lineWidth = Math.max(width, 0.05);
  ctx.lineCap = CAPS[s.caps] || "round";
  ctx.lineJoin = s.joints === "miter" ? "miter" : s.joints === "bevel" ? "bevel" : "round";
  ctx.miterLimit = s.miter || 3;
}
/**
 * A line with extras (dashes, a width shape, arrowheads: Stroke.line) is drawn as the scene draws its lines (lib/drawStroke). That
 * code is handed in by lib/native/drawShape (loaded with the character engine and the pose editor), so this file stays free of it;
 * until then such a line is drawn plain.
 */
export type LineShape = { d: string; width?: number; dash?: number[] };
let lineShapes: ((style: Stroke, cmds: Path) => LineShape[]) | null = null;
export function setLineShapes(make: (style: Stroke, cmds: Path) => LineShape[]) { lineShapes = make; }
type LinePiece = { path: Path2D; width?: number; dash?: number[] };
const linePieces = new WeakMap<object, LinePiece[]>();
function piecesOfLine(entry: { style: Stroke; paths: Path[] }): LinePiece[] | null {
  if (!lineShapes) return null;
  const had = linePieces.get(entry);
  if (had) return had;
  const make = lineShapes;
  const pieces = entry.paths.flatMap((cmds) => make(entry.style, cmds).map((shape): LinePiece => ({ path: new Path2D(shape.d), width: shape.width, dash: shape.dash })));
  linePieces.set(entry, pieces);
  return pieces;
}
const lastPoint = (cmds: Cmd[]): [number, number] => { const c = cmds[cmds.length - 1]; return [c[c.length - 2] as number, c[c.length - 1] as number]; };

export class NativeRenderer {
  readonly stats: RenderStats = { shapes: 0, instances: 0, masks: 0, morphs: 0, tweens: 0, missing: new Set() };
  /** Edited timelines by library name, laid over the document's own (the editor's working copy). */
  readonly overrides = new Map<string, Timeline>();
  private brushImages = new Map<string, HTMLImageElement>();
  private pathCache = new WeakMap<ShapeElement, { fills: Path2D[]; strokes: Path2D[] }>();
  private styleCache = new WeakMap<Keyframe, ReturnType<typeof frameStyles>>();

  /** The character's colour rules, applied to every shape as it is drawn (originals are never changed, so rules never chain). */
  private rules: PreparedRule[] = [];
  /** The instances being drawn, outermost first, and the symbols they sit in: what part-scoped colour rules are matched against. */
  private trail: Trail = [];
  private inside: string[] = [];
  private originalNames = new Map<string, AutoNames>();
  /** The names the player gives the unnamed instances of a library symbol, from the file's own timeline. */
  private namesOf(item: string): AutoNames | undefined {
    let names = this.originalNames.get(item);
    if (!names) { const original = this.doc.symbols.get(item)?.timeline; if (!original) return undefined; names = autoNames(original); this.originalNames.set(item, names); }
    return names;
  }

  constructor(readonly doc: FlaDocument, readonly assets: NativeAssets) {}

  /** While set, drawing tests shapes against one point instead of painting (see hitAt). */
  private probe: ProbeState | null = null;
  /** The export's name of the shape being drawn now ("" for pictures, shape tweens, or when shapes are not named). */
  private drawingName = "";
  private probeTest(ctx: Ctx, path: Path2D, style: Fill, stroke: boolean, rule?: CanvasFillRule) {
    const probe = this.probe;
    if (!probe) return;
    const color = styleColour(style);
    if (!color) return;
    const inside = stroke ? ctx.isPointInStroke(path, probe.x, probe.y) : ctx.isPointInPath(path, probe.x, probe.y, rule || "nonzero");
    if (probe.within != null) {
      // Inside a part: the piece the pixel belongs to (a named piece, else the drawn shape), as the bridge's cbSubPartAt.
      if (!inside) return;
      const names = this.trail.map((t) => t.name);
      if (this.drawingName) names.push(this.drawingName);
      const at = names.join("/");
      if (!at.startsWith(probe.within)) return;
      probe.hit = { color, stroke, trail: this.trail.map((t) => ({ ...t })) };
      const piece = probe.pieces?.find((p) => at === p.path || at.startsWith(`${p.path}/`));
      if (piece) probe.subPiece = piece.id;
      if (this.drawingName) probe.subShape = at.slice(probe.within.length).split("/").join(".");
      return;
    }
    const part = this.partOf(this.inside[0], this.trail);
    if (inside && (!probe.partsOnly || part) && scopeMatches(probe.scope, this.trail, part)) probe.hit = { color, stroke, trail: this.trail.map((t) => ({ ...t })), part };
  }
  /**
   * The top-most shape under one point, as the Animate player's colour picker finds it: its original
   * colour (the file's, before any colour rule), whether it was an outline, and where in the pose it
   * sits. (x, y) is a device point of `ctx`, whose transform places the pose. Masks are not applied.
   */
  hitAt(ctx: Ctx, item: string, frame: number, x: number, y: number, scope: string, partsOnly = false): ShapeHit | null {
    this.probe = { x, y, scope, hit: null, partsOnly };
    try { this.drawSymbol(ctx, item, frame); return this.probe.hit; } finally { this.probe = null; this.trail = []; this.inside = []; }
  }
  /**
   * Inside part `parentKey` (cbSubPartAt): the named piece drawn top-most at device point (x, y), else the drawn shape there (`add`:
   * shapes only — Shift+click adds or removes it in the shape selection `current`). { key: "" } when nothing of the part is there;
   * null when the part cannot be looked into.
   */
  subPartAt(ctx: Ctx, root: string, frame: number, x: number, y: number, parentKey: string, current: string, add: boolean): { key: string; label?: string } | null {
    const parent = this.target(root, parentKey);
    if (!parent?.item || parent.path == null) return null;
    const pieces = add ? [] : this.childPieces(parent.item, parent.path);
    const probe: ProbeState = { x, y, scope: "", hit: null, within: `${parent.path}/`, pieces, subPiece: null, subShape: null };
    this.probe = probe;
    try { this.drawSymbol(ctx, root, frame); } finally { this.probe = null; this.trail = []; this.inside = []; }
    const prefix = `${parentKey}/`;
    let key = "";
    if (!add && probe.subPiece) key = prefix + probe.subPiece;
    else if (probe.subShape) {
      key = prefix + probe.subShape;
      const rest = current.startsWith(prefix) ? current.slice(prefix.length) : "";
      if (add && rest && !rest.includes("/") && !this.childPieces(parent.item, parent.path).some((c) => c.id === rest)) {
        const ids = rest.split("+"), at = ids.indexOf(probe.subShape);
        if (at >= 0) ids.splice(at, 1); else ids.push(probe.subShape);
        if (!ids.length) return { key: "" };
        ids.sort();
        key = prefix + ids.join("+");
      }
    }
    if (!key) return { key: "" };
    const found = this.target(root, key);
    return found ? { key, label: found.label } : null;
  }
  /** The drawn shapes inside part `parentKey` at `frame` (what a drag box picks in a part without named pieces), by their keys. */
  shapesUnder(root: string, frame: number, parentKey: string): string[] {
    const parent = this.target(root, parentKey);
    if (!parent?.item || parent.path == null || !this.shapeOrder) return [];
    const found = new Set<string>(), within = `${parent.path}/`;
    this.collecting = (at) => { if (at.startsWith(within)) found.add(`${parentKey}/${at.slice(within.length).split("/").join(".")}`); };
    // Drawn as a probe far from everything (nothing is painted or hit), just to walk what shows at this frame.
    this.probe = { x: -1e9, y: -1e9, scope: "", hit: null, within: "\u0000" };
    try { this.withOnly([parentKey], () => this.drawSymbol(new OffscreenCanvas(1, 1).getContext("2d")!, root, frame)); } finally { this.probe = null; this.collecting = null; this.trail = []; this.inside = []; }
    return [...found];
  }
  private collecting: ((at: string) => void) | null = null;
  /** Every shape of the pose (all frames, every symbol inside it), once each, with where it sits when `scope` names a part; the whole character when scope is empty. */
  eachShape(item: string, scope: string, fn: (shape: ShapeElement, trail: Trail, owner: string, part?: string) => void) {
    if (!scope) {
      const seenItems = new Set<string>(), seenShapes = new Set<ShapeElement>();
      const visit = (name: string) => {
        if (seenItems.has(name)) return;
        seenItems.add(name);
        for (const layer of this.timelineOf(name)?.layers ?? []) for (const key of layer.frames) for (const el of key.elements) {
          if (el.k === "shape") { if (!seenShapes.has(el)) { seenShapes.add(el); fn(el, [], name); } } else if (el.k === "instance") visit(el.item);
        }
      };
      visit(item);
      return;
    }
    let budget = 400000;
    const trail: Trail = [];
    const walk = (name: string, depth: number) => {
      const timeline = this.timelineOf(name);
      if (!timeline || depth > 14) return;
      const names = this.namesOf(name);
      timeline.layers.forEach((layer, li) => {
        if (layer.type === "folder" || layer.type === "guide") return;
        const lkey = layerKey(timeline.layers, li);
        for (const key of layer.frames) key.elements.forEach((el, e) => {
          if (budget-- < 0) return;
          if (el.k === "shape") { const part = this.partOf(item, trail);
            if (scopeMatches(scope, trail, part)) fn(el, trail, name, part);
            return;
          }
          if (el.k !== "instance") return;
          trail.push({ cls: this.classFor(name), name: this.nameAt(name, names, lkey, layer, li, key, e), item: el.item });
          walk(el.item, depth + 1);
          trail.pop();
        });
      });
    };
    walk(item, 0);
  }
  /** The colour shown for an original colour at a place in the pose (the colour rules applied). */
  shownColour(color: string, stroke: boolean, trail: Trail, part?: string): string {
    const parsed = parseColour(color);
    const out = parsed && this.rules.length ? mapColour(parsed, rulesAt(this.rules, trail, part), stroke) : null;
    return out ? hexOf(out) : color;
  }

  setColourRules(list: ColourRule[] | undefined) {
    this.rules = prepareRules(list);
    this.rulesWhole = this.rules.every((rule) => !rule.scope || rule.scope === "*");
    this.rulesSets = new Map();
  }
  /** Library items whose Animate class is not their own name (a pose called "Symbol 1" that the player knows as "Sardar_01"). */
  readonly classes = new Map<string, string>();
  private classFor(item: string) { return this.classes.get(item) ?? this.exportClassOf(item); }
  private exportClasses: Map<string, string> | null = null;
  /**
   * The class Animate's HTML5 export gives a library symbol: its Linkage class, else its name without spaces and signs. Symbols whose
   * names come out the same are told apart by "_1", "_2"… in the document's library order read from its end (checked against the
   * exports of the characters in use: "Right forehand" → "Rightforehand", "Duplicate Items Folder/Right forehand" → "Rightforehand_1").
   */
  private exportClassOf(item: string): string {
    if (!this.exportClasses) {
      const named = new Map<string, string>(), used = new Set<string>(), linkage = this.doc.linkage || {};
      for (const name of Object.values(linkage)) used.add(name);
      for (const name of [...(this.doc.libraryOrder || [])].reverse()) {
        if (named.has(name)) continue;
        if (linkage[name]) { named.set(name, linkage[name]); continue; }
        const base = classOf(name);
        let cls = base;
        for (let n = 1; used.has(cls); n += 1) cls = `${base}_${n}`;
        used.add(cls);
        named.set(name, cls);
      }
      this.exportClasses = named;
    }
    return this.exportClasses.get(item) ?? classOf(item);
  }
  /** The player class a library item goes by (stepping into a part from the timeline goes by it). */
  classOfItem(item: string) { return this.classFor(item); }
  /**
   * The colour scope of parts picked in `item` (the pose or a symbol stepped into): "@<class>/<name>+<name>", the instances by the
   * names the player knows them by, as the old pose view made it. Drawn shapes at that level have no name and are left out; null when
   * nothing picked has one (the colour tools then work on the whole character).
   */
  partScope(item: string, timeline: Timeline, picks: Array<{ layer: number; el: number }>, frame: number): string | null {
    const names = this.namesOf(item), out: string[] = [];
    for (const pick of picks) {
      const layer = timeline.layers[pick.layer];
      const state = layer && layerStateAt(layer, frame % Math.max(1, timeline.length));
      const el = state?.key.elements[pick.el];
      if (!state || el?.k !== "instance") continue;
      const name = el.name || autoNameAt(names, layerKey(timeline.layers, pick.layer), state.key.i, pick.el);
      if (name && !out.includes(name)) out.push(name);
    }
    return out.length ? `@${this.classFor(item)}/${out.join("+")}` : null;
  }
  /** The rules for the shape drawn now. When they all cover the whole character (the usual case) they are the same array every time;
   *  otherwise the same set of rules is the same array too, so what they make of each fill is kept (colour.ts recolourFill). */
  private rulesHere() {
    if (!this.rules.length || this.rulesWhole) return this.rules;
    const found = rulesAt(this.rules, this.trail, this.partOf(this.inside[0], this.trail));
    const key = found.map((rule) => this.rules.indexOf(rule)).join(",");
    let kept = this.rulesSets.get(key);
    if (!kept) this.rulesSets.set(key, kept = found);
    return kept;
  }
  private rulesWhole = false;
  private rulesSets = new Map<string, PreparedRule[]>();

  private partEdits = new Map<string, PartEdit>();
  private partBase: DOMMatrix | null = null;
  /** The player's stage size (the units part offsets are in); the box it is shown in is 720 × 960. */
  stage = { width: BOX_W, height: BOX_H };
  /** The part edits to draw with (by rig part key); only parts that change something are kept. */
  setPartEdits(edits: Record<string, PartEdit> | undefined | null) {
    this.partEdits = new Map(Object.entries(edits || {}).filter(([, o]) => o && (o.visible === false || o.swapSymbol || !isIdentity(o))));
  }
  /**
   * Part layers (Distribute to Layers, CHARACTER_EDITS.onlyParts): only these rig parts are drawn, as the player does it: along the way
   * from the pose to each kept part every other piece is left out; inside a kept part everything draws. Parts that are not found draw
   * the whole character (as the player).
   */
  private onlyKeys: string[] = [];
  private only: { keep: Set<string>; path: Set<string> } | null = null;
  private onlyRoot = "";
  private insideKept = 0;
  setOnlyParts(keys: string[] | undefined | null) { this.onlyKeys = (keys || []).map(String).filter(Boolean); this.onlyRoot = ""; this.only = null; }
  /** The kept parts' instance paths for the pose `root` (worked out once per pose). */
  private onlyFor(root: string) {
    if (!this.onlyKeys.length) return null;
    if (this.onlyRoot === root) return this.only;
    this.onlyRoot = root;
    const keep = new Set<string>(), path = new Set<string>();
    for (const key of this.onlyKeys) {
      for (const at of this.target(root, key)?.paths ?? []) {
        keep.add(at);
        const names = at.split("/");
        for (let k = 1; k < names.length; k += 1) path.add(names.slice(0, k).join("/"));
      }
    }
    this.only = keep.size ? { keep, path } : null;
    return this.only;
  }
  /** While a mask layer is drawn: masks always draw (they only cut what is under them), so a kept piece under one is not cut away. */
  private inMask = 0;
  /**
   * The canvases a masked group is drawn on (its content, and the mask), one pair for each depth of masks inside masks, kept from
   * draw to draw: made new for every mask, a frame of 20 characters at 4K made and threw away hundreds of 33 MB canvases, and the
   * desktop app's Chrome spent most of an export's time making and collecting them (some 1 s a frame instead of 17 ms).
   */
  private maskCanvases: Array<[OffscreenCanvas, OffscreenCanvas]> = [];
  private maskDepth = 0;
  private maskPair(width: number, height: number) {
    let pair = this.maskCanvases[this.maskDepth];
    if (!pair) pair = this.maskCanvases[this.maskDepth] = [new OffscreenCanvas(width, height), new OffscreenCanvas(width, height)];
    for (const canvas of pair) {
      if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; continue; } // cleared and reset
      const c = canvas.getContext("2d")!;
      c.reset?.();
      if (!c.reset) { c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 1; c.globalCompositeOperation = "source-over"; c.clearRect(0, 0, width, height); }
    }
    return pair;
  }
  /** Part layers: "draw" (a kept part, or nothing is filtered), "path" (a piece on the way to one: draw it, its other pieces are left out) or "skip". */
  private onlyState(el: FlaElement, autoName: string): "draw" | "path" | "skip" {
    if (this.insideKept || !this.onlyKeys.length || this.inMask) return "draw";
    const root = this.inside[0];
    const only = root ? this.onlyFor(root) : null;
    if (!only) return "draw";
    if (el.k === "shape") return autoName && only.keep.has([...this.trail.map((t) => t.name), autoName].join("/")) ? "draw" : "skip";
    if (el.k !== "instance") return "skip";
    const at = [...this.trail.map((t) => t.name), el.name || autoName].join("/");
    return only.keep.has(at) ? "draw" : only.path.has(at) ? "path" : "skip";
  }
  /** The library symbol drawn for a swapped variant (partOverrides[key].swapSymbol, the export's class name, e.g. "Headcopy5"). */
  private swapItemOf(symbol: string): string | undefined {
    if (this.doc.symbols.has(symbol)) return symbol;
    for (const item of this.doc.symbols.keys()) if (this.classFor(item) === symbol) return item;
    return undefined;
  }
  /** The transform that takes the 720 × 960 box to the canvas, for the next draw (part edits are made in the box's units). */
  setPartBase(boxToCanvas: DOMMatrix) { this.partBase = boxToCanvas; }

  /**
   * Where a part's unedited drawing lies in the box: the pixels it covers at this frame (as the player's own tight measure does), looked for on a
   * half-size drawing of just that part.
   */
  private boxOf(ctx: Ctx, el: FlaElement, offset: number, override: { m?: Matrix; alpha?: number } | undefined, autoName: string): { x0: number; y0: number; x1: number; y1: number } | null {
    return this.measure(ctx, (octx) => {
      const savedOnly = this.insideKept;
      this.insideKept = 1;
      try { this.drawElement(octx, el, offset, override, autoName); } finally { this.insideKept = savedOnly; }
    });
  }
  private measuring = 0;
  /** The box (in box units) around what `paint` draws from where `ctx` is now, drawn unedited (swapped variants kept) on a half-size scratch. */
  private measure(ctx: Ctx, paint: (octx: Ctx) => void): { x0: number; y0: number; x1: number; y1: number } | null {
    if (!this.partBase) return null;
    const Q = 0.5, W = Math.round(BOX_W * Q), H = Math.round(BOX_H * Q);
    const off = new OffscreenCanvas(W, H), octx = off.getContext("2d", { willReadFrequently: true })!;
    // The parent's place in the box, then at half size.
    octx.setTransform(new DOMMatrix().scale(Q).multiply(this.partBase.inverse()).multiply(ctx.getTransform()));
    const savedEdits = this.partEdits, savedProbe = this.probe, savedName = this.drawingName, savedCollect = this.collecting;
    // The part is measured as it is drawn, so a swapped variant is measured with its own artwork (as the player does).
    this.partEdits = new Map([...savedEdits].flatMap(([k, o]): Array<[string, PartEdit]> => (o.swapSymbol ? [[k, { swapSymbol: o.swapSymbol }]] : []))); this.probe = null; this.collecting = null;
    const savedSvg = this.svg; this.svg = null;
    this.measuring += 1;
    try { paint(octx); } finally { this.measuring -= 1; this.partEdits = savedEdits; this.probe = savedProbe; this.svg = savedSvg; this.drawingName = savedName; this.collecting = savedCollect; }
    const data = octx.getImageData(0, 0, W, H).data;
    let x0 = W, y0 = H, x1 = -1, y1 = -1;
    for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) if (data[(y * W + x) * 4 + 3] > 24) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (x1 < x0) return null;
    return { x0: x0 / Q, y0: y0 / Q, x1: (x1 + 1) / Q, y1: (y1 + 1) / Q };
  }
  /** Inside an instance being drawn: the edited shape groups that sit directly in it are measured together (one box, one pivot), as the bridge does. */
  private measureGroups(ctx: Ctx, timeline: Timeline, frame: number) {
    const root = this.inside[0];
    if (!root) return;
    const here = this.trail.map((t) => t.name).join("/");
    const groups = new Set<string>();
    for (const found of this.editsAt(root).values()) if (found.group && found.group.parentPath === here && !isIdentity(found.edit)) groups.add(found.key);
    for (const key of groups) {
      this.groupBoxes.set(key, this.measure(ctx, (octx) => {
        const saved = { keys: this.onlyKeys, only: this.only, root: this.onlyRoot, kept: this.insideKept };
        this.setOnlyParts([key]);
        this.insideKept = 0;
        try { this.drawTimeline(octx, timeline, frame); } finally { this.onlyKeys = saved.keys; this.only = saved.only; this.onlyRoot = saved.root; this.insideKept = saved.kept; }
      }));
    }
  }
  /** The part edits by the drawing path they apply to (a key naming several shapes puts its edit on each), for the pose `root`. */
  private editPaths: { root: string; from: Map<string, PartEdit>; map: Map<string, { key: string; edit: PartEdit; group: PartTarget | null }> } | null = null;
  private editsAt(root: string) {
    if (this.editPaths && this.editPaths.root === root && this.editPaths.from === this.partEdits) return this.editPaths.map;
    const map = new Map<string, { key: string; edit: PartEdit; group: PartTarget | null }>();
    for (const [key, edit] of this.partEdits) {
      const found = this.target(root, key);
      if (found) for (const at of found.paths) map.set(at, { key, edit, group: found.paths.length > 1 ? found : null });
    }
    this.editPaths = { root, from: this.partEdits, map };
    return map;
  }
  /** Boxes of edited shape groups ("head/lips/shape_3+shape_7"), measured when their part is reached in this draw (they turn about one pivot). */
  private groupBoxes = new Map<string, { x0: number; y0: number; x1: number; y1: number } | null>();
  /** The part edit that applies to this element (a rig part, a piece or a drawn shape inside one), as a canvas transform to lay over it. */
  private partEditFor(ctx: Ctx, el: FlaElement, offset: number, override: { m?: Matrix; alpha?: number } | undefined, autoName: string): { hide: boolean; m?: DOMMatrix; swap?: string } | undefined {
    const root = this.inside[0];
    if (!root || !this.partBase) return undefined;
    const names = [...this.trail.map((t) => t.name), (el.k === "instance" && el.name) || autoName];
    if (names.some((n) => !n)) return undefined;
    const found = this.editsAt(root).get(names.join("/"));
    const edit = found?.edit;
    if (!edit) return undefined;
    if (edit.visible === false) return { hide: true };
    // A same-character variant: the part keeps its place, motion and edit, and draws another library symbol's artwork in its own space.
    const swap = el.k === "instance" && edit.swapSymbol && !found.key.includes("/") ? this.swapItemOf(String(edit.swapSymbol)) : undefined;
    if (isIdentity(edit)) return swap ? { hide: false, swap } : undefined;
    const box = found.group ? this.groupBoxes.get(found.key) : this.boxOf(ctx, el, offset, override, autoName);
    if (!box) return swap ? { hide: false, swap } : undefined;
    const th = (Number(edit.rotation || 0) * Math.PI) / 180, c = Math.cos(th), sn = Math.sin(th);
    const sc = Math.max(0.02, Number(edit.scale == null ? 1 : edit.scale || 1)), sx = sc * stretchOf(edit.stretchX) * (edit.flipX ? -1 : 1), sy = sc * stretchOf(edit.stretchY);
    const tx = Math.tan((Number(edit.skewX || 0) * Math.PI) / 180), ty = Math.tan((Number(edit.skewY || 0) * Math.PI) / 180);
    const a11 = sx * (c - sn * ty), a12 = sy * (c * tx - sn), a21 = sx * (sn + c * ty), a22 = sy * (sn * tx + c);
    const fx = edit.pivotX == null || !isFinite(Number(edit.pivotX)) ? 0.5 : Number(edit.pivotX), fy = edit.pivotY == null || !isFinite(Number(edit.pivotY)) ? 1 : Number(edit.pivotY);
    const pivotX = box.x0 + fx * (box.x1 - box.x0), pivotY = box.y0 + fy * (box.y1 - box.y0);
    // Offsets are in the player's stage units (the Animate document's pixels), the box is 720 × 960.
    const kx = BOX_W / Math.max(1, this.stage.width), ky = BOX_H / Math.max(1, this.stage.height);
    const ex = Number(edit.offsetX || 0) * kx + pivotX - (a11 * pivotX + a12 * pivotY), ey = Number(edit.offsetY || 0) * ky + pivotY - (a21 * pivotX + a22 * pivotY);
    const inBox = new DOMMatrix([a11, a21, a12, a22, ex, ey]);
    return { hide: false, m: this.partBase.multiply(inBox).multiply(this.partBase.inverse()), swap };
  }

  private pieceCache = new Map<string, Map<string, string>>();
  /**
   * The rig's parts as the Animate player finds them (cb-animate-bridge.js discoverNamed): the pose's instances whose symbol has a
   * real name ("Head", "Leftarm"; copies and numbers dropped), looking through unnamed wrappers; one lone piece is opened up. Each gets
   * the key "head", "leftArm"… (a repeat gets a number). Worked out from the pose's first frame and the file's own timelines, by the
   * names of the instances leading to the piece. Plain colour-rule scopes ("symbol3") are matched against these.
   */
  private piecesOf(root: string): Map<string, string> {
    let found = this.pieceCache.get(root);
    if (found) return found;
    type Piece = NamedPiece;
    const collect = (item: string, path: string[], depth: number, out: Piece[]) => this.collectNamed(item, path, depth, out);
    let pieces: Piece[] = [];
    collect(root, [], 0, pieces);
    for (let i = 0; i < 3 && pieces.length === 1; i += 1) {
      const inner: Piece[] = [];
      collect(pieces[0].item, pieces[0].path, 0, inner);
      if (inner.length < 2) break;
      pieces = inner;
    }
    found = new Map();
    const list: RigPart[] = [];
    if (pieces.length >= 2) {
      const used = new Set<string>();
      for (const piece of pieces) {
        const lower = piece.name.charAt(0).toLowerCase() + piece.name.slice(1);
        let key = lower, n = 2;
        while (used.has(key)) key = lower + n++;
        used.add(key);
        found.set(piece.path.join("/"), key);
        const label = piece.name.replace(/([a-z])([A-Z])/g, "$1 $2");
        list.push({ key, label: label.charAt(0).toUpperCase() + label.slice(1), item: piece.item, path: piece.path.join("/") });
      }
    }
    this.pieceCache.set(root, found);
    this.pieceLists.set(root, list);
    return found;
  }
  private pieceLists = new Map<string, RigPart[]>();
  /** The rig's parts in display order (back to front), with the player's labels ("Left Arm") and the library symbol each is drawn from; empty when the pose has no named rig. */
  rigParts(root: string): RigPart[] { this.piecesOf(root); return this.pieceLists.get(root) || []; }
  /** The top-most named pieces under `item` (first frame, back to front), looking through unnamed wrappers (the bridge's namedPieces). */
  private collectNamed(item: string, path: string[], depth: number, out: NamedPiece[]) {
    const timeline = this.doc.symbols.get(item)?.timeline ?? this.timelineOf(item);
    if (!timeline) return;
    const names = this.namesOf(item);
    // Display order, back to front: the bottom layer first.
    for (let li = timeline.layers.length - 1; li >= 0; li -= 1) {
      const layer = timeline.layers[li];
      if (layer.type === "folder" || layer.type === "guide") continue;
      const state = layerStateAt(layer, 0);
      if (!state) continue;
      state.key.elements.forEach((el, e) => {
        if (el.k !== "instance") return;
        const at = [...path, this.nameAt(item, names, layerKey(timeline.layers, li), layer, li, state.key, e)];
        const name = partNameOfClass(this.classFor(el.item));
        if (name) out.push({ path: at, name, item: el.item });
        else if (depth < 6) this.collectNamed(el.item, at, depth + 1, out);
      });
    }
  }
  private childCache = new Map<string, Array<{ id: string; label: string; item: string; path: string }>>();
  /** The named pieces inside the instance at `path` (drawn from `item`), with the ids the bridge's childPieces gives them ("hair", "eyes2"). */
  childPieces(item: string, path: string): Array<{ id: string; label: string; item: string; path: string }> {
    const cacheKey = `${item}\u0000${path}`;
    let list = this.childCache.get(cacheKey);
    if (list) return list;
    const found: NamedPiece[] = [];
    this.collectNamed(item, path.split("/"), 0, found);
    const used = new Set<string>();
    list = found.map((piece) => {
      const lower = piece.name.charAt(0).toLowerCase() + piece.name.slice(1);
      let id = lower, n = 2;
      while (used.has(id)) id = lower + n++;
      used.add(id);
      return { id, label: labelOfName(piece.name), item: piece.item, path: piece.path.join("/") };
    });
    this.childCache.set(cacheKey, list);
    return list;
  }

  // ---- Shapes by the export's names (cb-animate-bridge.js shapesUnder: "shape", "shape_1"…), read from the export's script beside the .fla
  // (lib/native/pieces.ts exportShapes: which shapes each layer shows at each keyframe). Without it drawn shapes have no name, and parts can
  // only be looked into down to their named pieces.
  private shapeOrder: ExportShapes | null = null;
  private shapeNames = new Map<string, Map<string, string>>();
  setShapeNumbering(table: ExportShapes | null) {
    // Instance names can change with it (the export's own names win), so everything worked out from paths is worked out again.
    this.shapeOrder = table; this.shapeNames.clear(); this.targets.clear(); this.editPaths = null; this.onlyRoot = "";
    this.pieceCache.clear(); this.pieceLists.clear(); this.childCache.clear();
  }
  get namesShapes() { return Boolean(this.shapeOrder); }
  /** The library symbol a class names (what the export's script is about). */
  itemOfClass(cls: string): string | null {
    for (const item of this.doc.symbols.keys()) if (this.classFor(item) === cls) return item;
    return null;
  }
  private exportNameOf(item: string, layer: number, key: number, el: number): string {
    // Only the file's own timelines are named (an edited one is no longer what the export was made from).
    if (!this.shapeOrder || this.overrides.has(item)) return "";
    let names = this.shapeNames.get(item);
    if (!names) {
      names = new Map();
      const timeline = this.doc.symbols.get(item)?.timeline, blocks = this.shapeOrder.get(this.classFor(item));
      if (timeline && blocks) {
        // The export's layers in the file's order (top first), by name ("Layer 1" is written "Layer_1"); layers it left out are skipped.
        const plain = (name: string) => name.replace(/[^A-Za-z0-9]/g, "_");
        let next = 0;
        timeline.layers.forEach((l, li) => {
          if (l.type === "folder" || l.type === "guide") return;
          const wanted = plain(l.fileName ?? l.name);
          let j = next;
          while (j < blocks.length && plain(blocks[j].layer) !== wanted) j += 1;
          if (j >= blocks.length) return;
          next = j + 1;
          l.frames.forEach((k, ki) => {
            // Shapes and made-up instance names (unnamed instances and pictures) are matched kind by kind, in drawing order.
            const shapes = k.elements.flatMap((e, ei) => (e.k === "shape" ? [ei] : []));
            const unnamed = k.elements.flatMap((e, ei) => ((e.k === "instance" && !e.name) || e.k === "bitmap" ? [ei] : []));
            if (!shapes.length && !unnamed.length) return;
            const shown = exportShownAt(blocks[j], k.i);
            const shownShapes = shown.filter((n) => n.startsWith("shape")), shownInstances = shown.filter((n) => n.startsWith("instance"));
            if (shownShapes.length === shapes.length) shapes.forEach((ei, n) => names!.set(`${li}:${ki}:${ei}`, shownShapes[n]));
            if (shownInstances.length === unnamed.length) unnamed.forEach((ei, n) => names!.set(`${li}:${ki}:${ei}`, shownInstances[n]));
          });
        });
      }
      this.shapeNames.set(item, names);
    }
    return names.get(`${layer}:${key}:${el}`) ?? "";
  }

  /**
   * The name the player knows element `e` of keyframe `key` (layer `li` of `item`) by: its own instance name, else the export's made-up name
   * when the export's script has been read (lib/native/pieces.ts exportShapes), else names.ts's count (instances; shapes have none then).
   */
  private nameAt(item: string, names: AutoNames | undefined, lkey: string, layer: Layer, li: number, key: Keyframe, e: number): string {
    const el = key.elements[e];
    if (el?.k === "instance" && el.name) return el.name;
    if (this.shapeOrder && li >= 0) {
      const ki = layer.frames.indexOf(key), found = ki >= 0 ? this.exportNameOf(item, li, ki, e) : "";
      if (found) return found;
    }
    return el?.k === "instance" ? autoNameAt(names, lkey, key.i, e) : "";
  }

  private targets = new Map<string, PartTarget | null>();
  /** What part key `key` names in the pose `root` (cb-animate-bridge.js resolvePart); null when it names nothing this drawing can find. */
  target(root: string, key: string): PartTarget | null {
    const cacheKey = `${root}\u0000${key}`;
    if (this.targets.has(cacheKey)) return this.targets.get(cacheKey)!;
    let found: PartTarget | null = null;
    const cut = key.lastIndexOf("/");
    if (key.includes("|")) found = null;
    else if (cut < 0) {
      const part = this.rigParts(root).find((p) => p.key === key);
      if (part) found = { key, label: part.label, paths: [part.path], item: part.item, path: part.path };
    } else {
      const parent = this.target(root, key.slice(0, cut)), seg = key.slice(cut + 1);
      if (parent?.item && parent.path != null && seg) {
        const piece = this.childPieces(parent.item, parent.path).find((c) => c.id === seg);
        if (piece) found = { key, label: `${parent.label} › ${piece.label}`, paths: [piece.path], item: piece.item, path: piece.path };
        else if (this.shapeOrder) {
          const ids = seg.split("+").filter(Boolean);
          if (ids.length && ids.every((id) => /^\w+(\.\w+)*$/.test(id))) {
            found = { key, label: `${parent.label} › ${ids.length > 1 ? `${ids.length} shapes` : "Shape"}`, paths: ids.map((id) => `${parent.path}/${id.split(".").join("/")}`), parentPath: parent.path };
          }
        }
      }
    }
    this.targets.set(cacheKey, found);
    return found;
  }

  /** Runs `fn` drawing only the rig parts `keys` (as part layers do), then puts the part layers back. */
  private withOnly<T>(keys: string[], fn: () => T): T {
    const saved = { keys: this.onlyKeys, only: this.only, root: this.onlyRoot, kept: this.insideKept };
    this.setOnlyParts(keys);
    this.insideKept = 0;
    try { return fn(); } finally { this.onlyKeys = saved.keys; this.only = saved.only; this.onlyRoot = saved.root; this.insideKept = saved.kept; }
  }
  /** Draws only the parts (or pieces) `keys` of the pose at `frame`, with the part edits (the entered part over its washed-out character). */
  drawOnly(ctx: Ctx, root: string, frame: number, keys: string[]) {
    const known = keys.filter((key) => this.target(root, key));
    if (known.length) this.withOnly(known, () => this.drawSymbol(ctx, root, frame));
  }
  /**
   * The rig part drawn top-most at device point (x, y) of `ctx` (whose transform places the pose; partBase must be set for the same
   * canvas), with the part edits: what a click on the drawing picks. Only rig parts count (loose art drawn over a part does not hide
   * it, as in the player); with `only`, just that part is looked at. Null when no part is there.
   */
  partAt(ctx: Ctx, root: string, frame: number, x: number, y: number, only?: string): string | null {
    const look = () => this.hitAt(ctx, root, frame, x, y, "", true)?.part ?? null;
    if (!only) return look();
    if (!this.target(root, only)) return null;
    return this.withOnly([only], look);
  }
  /**
   * Where the rig part `key` is drawn unedited (its swapped symbol kept) at `frame`, in the units of `toPixels` (which places the pose
   * on a `width` × `height` scratch canvas, `scale` scratch pixels per unit): the box around its pixels. Null when it draws nothing.
   */
  partBox(root: string, frame: number, key: string, toPixels: DOMMatrix, partBase: DOMMatrix, width: number, height: number, scale: number): { x0: number; y0: number; x1: number; y1: number } | null {
    if (!this.target(root, key)) return null;
    const scratch = new OffscreenCanvas(Math.max(1, width), Math.max(1, height)), ctx = scratch.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;
    const savedEdits = this.partEdits, savedBase = this.partBase;
    // A top-level part is measured unedited; a piece inside one where its parents' edits put it (its own edit left out), as the bridge.
    this.partEdits = key.includes("/")
      ? new Map([...savedEdits].filter(([k]) => k !== key))
      : new Map([...savedEdits].flatMap(([k, o]): Array<[string, PartEdit]> => (o.swapSymbol ? [[k, { swapSymbol: o.swapSymbol }]] : [])));
    this.partBase = partBase;
    try {
      ctx.setTransform(toPixels);
      this.withOnly([key], () => this.drawSymbol(ctx, root, frame));
    } finally { this.partEdits = savedEdits; this.partBase = savedBase; }
    const data = ctx.getImageData(0, 0, scratch.width, scratch.height).data;
    let x0 = scratch.width, y0 = scratch.height, x1 = -1, y1 = -1;
    for (let y = 0; y < scratch.height; y += 1) for (let x = 0; x < scratch.width; x += 1) if (data[(y * scratch.width + x) * 4 + 3] > 12) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    return x1 < 0 ? null : { x0: x0 / scale, y0: y0 / scale, x1: (x1 + 1) / scale, y1: (y1 + 1) / scale };
  }

  private svg: SvgOut | null = null;
  private svgImages = new Map<string, string>();
  private svgSkip(what: string) { if (this.svg) this.svg.skipped[what] = (this.svg.skipped[what] || 0) + 1; }
  private svgGrow(m: DOMMatrix, x: number, y: number, pad = 0) {
    const box = this.svg!.box, px = m.a * x + m.c * y + m.e, py = m.b * x + m.d * y + m.f;
    box.x0 = Math.min(box.x0, px - pad); box.y0 = Math.min(box.y0, py - pad); box.x1 = Math.max(box.x1, px + pad); box.y1 = Math.max(box.y1, py + pad);
  }
  private svgPaint(style: Fill): string {
    if (style.t === "solid") return `"${style.color}"`;
    const out = this.svg!, id = `g${out.ids++}`, R = GRADIENT_HALF;
    const stops = style.stops.map(([ratio, colour, alpha]) => `<stop offset="${svgNum(Math.max(0, Math.min(1, ratio)))}" stop-color="${colour}"${svgAlpha("stop-opacity", alpha)}/>`).join("");
    const gt = `gradientTransform="${svgMatrix(new DOMMatrix([...style.m]))}"`;
    out.defs.push(style.t === "linear"
      ? `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${-R}" y1="0" x2="${R}" y2="0" ${gt}>${stops}</linearGradient>`
      : `<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="${R}" fx="${svgNum(style.focal * R)}" fy="0" ${gt}>${stops}</radialGradient>`);
    return `"url(#${id})"`;
  }
  /** One fill (or, with `stroke`, one outline) as an SVG path where `ctx` would draw it. Inside a mask only the fills' outlines are written (a clip path). */
  private svgPath(ctx: Ctx, paths: Path[], style: Fill, evenOdd: boolean, stroke?: Stroke) {
    const out = this.svg!;
    if (!paths.length) return;
    if (out.clipping) { if (!stroke) out.body.push(`<path transform="${svgMatrix(ctx.getTransform())}" d="${paths.map(svgD).join("")}"${evenOdd ? ' clip-rule="evenodd"' : ""}/>`); return; }
    const m = ctx.getTransform(), a = ctx.globalAlpha;
    if (a <= 0) return;
    const width = stroke ? Math.max(stroke.w, 0.05) : 0, half = (width * Math.sqrt(Math.abs(m.a * m.d - m.b * m.c))) / 2;
    for (const cmds of paths) for (const c of cmds) for (let i = 1; i + 1 < c.length; i += 2) this.svgGrow(m, c[i] as number, c[i + 1] as number, half);
    const head = `<path transform="${svgMatrix(m)}" d="${paths.map(svgD).join("")}"${svgAlpha("opacity", a)}`;
    if (!stroke) { out.body.push(`${head} fill=${this.svgPaint(style)}${style.t === "solid" ? svgAlpha("fill-opacity", style.alpha) : ""}${evenOdd ? ' fill-rule="evenodd"' : ""}/>`); return; }
    // An outline with a gradient is drawn in its first colour (as on the canvas).
    const solid: Fill = style.t === "solid" ? style : { t: "solid", color: style.stops[0]?.[1] || "#000000", alpha: style.stops[0]?.[2] ?? 1 };
    const join = stroke.joints === "miter" ? "miter" : stroke.joints === "bevel" ? "bevel" : "round";
    out.body.push(`${head} fill="none" stroke=${this.svgPaint(solid)}${svgAlpha("stroke-opacity", solid.t === "solid" ? solid.alpha : 1)} stroke-width="${svgNum(width)}" stroke-linecap="${CAPS[stroke.caps] || "round"}" stroke-linejoin="${join}" stroke-miterlimit="${svgNum(stroke.miter || 3)}"/>`);
  }
  private svgImage(ctx: Ctx, item: string, image: CanvasImageSource & { width: number; height: number }) {
    const out = this.svg!;
    if (out.clipping) return;
    let url = this.svgImages.get(item);
    if (url == null) {
      try { const c = document.createElement("canvas"); c.width = image.width; c.height = image.height; c.getContext("2d")!.drawImage(image, 0, 0); url = c.toDataURL("image/png"); } catch { url = ""; }
      this.svgImages.set(item, url);
    }
    if (!url) { this.svgSkip("bitmap"); return; }
    const m = ctx.getTransform();
    this.svgGrow(m, 0, 0); this.svgGrow(m, image.width, 0); this.svgGrow(m, 0, image.height); this.svgGrow(m, image.width, image.height);
    out.body.push(`<image transform="${svgMatrix(m)}" width="${image.width}" height="${image.height}" href="${url}"${svgAlpha("opacity", ctx.globalAlpha)}/>`);
  }
  /**
   * Distribute as Still: the rig parts `keys` of the pose at `frame` as vector SVG, exactly as drawn now (part edits and colour rules
   * included), in the units `toUnits` places the pose in (partBase: the box in the same units). Masks become clip paths; art brushes
   * are written as plain outlines (counted in `skipped`). Null when the parts draw nothing.
   */
  partsSvg(root: string, frame: number, keys: string[], toUnits: DOMMatrix, partBase: DOMMatrix): { svg: string; x: number; y: number; width: number; height: number; skipped: Record<string, number> } | null {
    const known = this.partKeys(root), wanted = keys.filter((k) => known.has(k));
    if (!wanted.length) return null;
    const ctx = new OffscreenCanvas(1, 1).getContext("2d")!;
    const out: SvgOut = { body: [], defs: [], ids: 0, clipping: 0, skipped: {}, box: { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity } };
    const savedBase = this.partBase;
    this.svg = out;
    this.partBase = partBase;
    try {
      ctx.setTransform(toUnits);
      this.withOnly(wanted, () => this.drawSymbol(ctx, root, frame));
    } finally { this.svg = null; this.partBase = savedBase; }
    const box = out.box;
    if (!isFinite(box.x0) || box.x1 <= box.x0 || box.y1 <= box.y0) return null;
    const pad = 2, x = Math.floor(box.x0 - pad), y = Math.floor(box.y0 - pad), w = Math.ceil(box.x1 + pad) - x, h = Math.ceil(box.y1 + pad) - y;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${[x, y, w, h].join(" ")}">${out.defs.length ? `<defs>${out.defs.join("")}</defs>` : ""}${out.body.join("")}</svg>`;
    return { svg, x, y, width: w, height: h, skipped: out.skipped };
  }
  /** The rig part keys the pose `root` has (what part edits and part layers can name). */
  partKeys(root: string): Set<string> { return new Set(this.piecesOf(root).values()); }
  /** The key of the rig part a shape drawn at `trail` is inside (the outermost one), or undefined. */
  partOf(root: string | undefined, trail: Trail): string | undefined {
    if (!root || !trail.length) return undefined;
    const pieces = this.piecesOf(root);
    if (!pieces.size) return undefined;
    const names = trail.map((t) => t.name);
    for (let k = 1; k <= names.length; k += 1) {
      if (names[k - 1] === "") break;
      const key = pieces.get(names.slice(0, k).join("/"));
      if (key) return key;
    }
    return undefined;
  }

  /** Art-brush pictures must be decoded before the first draw that uses them. */
  async loadBrushes(brushes: Record<string, Brush> = this.doc.brushes) {
    // A frame worker (lib/scene/frameWorker.ts): the page's own decoded pictures of the brushes.
    if (typeof Image === "undefined") {
      for (const id of Object.keys(brushes)) { const given = this.assets.brushes?.get(id); if (given) this.brushImages.set(id, given as unknown as HTMLImageElement); }
      return;
    }
    await Promise.all(Object.entries(brushes).map(([id, brush]) => new Promise<void>((done) => {
      if (!brush.svg) return done();
      const img = new Image();
      img.onload = () => { this.brushImages.set(id, img); done(); };
      img.onerror = () => done();
      img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(brush.svg);
    })));
  }

  timelineOf(item: string): Timeline | undefined { return this.overrides.get(item) ?? this.doc.symbols.get(item)?.timeline; }

  /** Draws the library symbol `item` at `frame` into ctx, in the symbol's own coordinates. */
  drawSymbol(ctx: Ctx, item: string, frame: number) {
    const timeline = this.timelineOf(item);
    if (!timeline) { this.stats.missing.add(item); return; }
    if (!this.inside.length && !this.measuring) this.groupBoxes.clear();
    this.inside.push(item);
    this.drawTimeline(ctx, timeline, frame);
    this.inside.pop();
  }

  private drawBrush(ctx: Ctx, style: Stroke, x0: number, y0: number, x1: number, y1: number) {
    const img = style.brush ? this.brushImages.get(style.brush) : undefined;
    if (!img || this.svg) return false;
    const length = Math.hypot(x1 - x0, y1 - y0);
    if (length < 0.01) return true;
    ctx.save();
    ctx.translate(x0, y0);
    ctx.rotate(Math.atan2(y1 - y0, x1 - x0));
    ctx.drawImage(img, 0, -(length * (img.naturalHeight / img.naturalWidth)) / 2, length, length * (img.naturalHeight / img.naturalWidth));
    ctx.restore();
    return true;
  }

  private drawShape(ctx: Ctx, el: ShapeElement) {
    let cached = this.pathCache.get(el);
    if (!cached) {
      const build = (list: Array<{ paths: Path[] }>) => list.map((entry) => { const p = new Path2D(); entry.paths.forEach((c) => p.addPath(pathOf(c))); return p; });
      cached = { fills: build(el.fills), strokes: build(el.strokes) };
      this.pathCache.set(el, cached);
    }
    if (this.svg) {
      const rules = this.rulesHere();
      ctx.save();
      ctx.transform(...el.m);
      el.fills.forEach((f) => this.svgPath(ctx, f.paths, recolourFill(f.style, rules, false), true));
      el.strokes.forEach((s0) => { const st = recolourStroke(s0.style, rules); if (st.brush) this.svgSkip("art brush"); this.svgPath(ctx, s0.paths, st.fill, false, st); });
      ctx.restore();
      return;
    }
    if (this.probe) {
      ctx.save();
      ctx.transform(...el.m);
      el.fills.forEach((f, i) => this.probeTest(ctx, cached!.fills[i], f.style, false, "evenodd"));
      el.strokes.forEach((s, i) => { strokeSetup(ctx, s.style); this.probeTest(ctx, cached!.strokes[i], s.style.fill, true); });
      ctx.restore();
      return;
    }
    const rules = this.rulesHere();
    // A shape with no transform of its own is drawn as it is: no save / restore of the whole canvas state for it (each paint sets the
    // colour and line it uses, so nothing it sets is relied on after it).
    const own = !isPlainMatrix(el.m);
    if (own) { ctx.save(); ctx.transform(...el.m); }
    for (let i = 0; i < el.fills.length; i += 1) paint(ctx, recolourFill(el.fills[i].style, rules, false), cached.fills[i], "evenodd");
    for (let i = 0; i < el.strokes.length; i += 1) {
      const s0 = el.strokes[i], style = recolourStroke(s0.style, rules);
      if (style.brush && s0.paths.every((c) => this.drawBrush(ctx, style, c[0][1] as number, c[0][2] as number, ...lastPoint(c)))) continue;
      const pieces = style.line && !style.brush ? piecesOfLine(s0) : null;
      if (pieces) {
        // Dashes, a width shape, arrowheads: drawn as the scene draws its lines.
        for (const piece of pieces) {
          if (piece.width == null) { paint(ctx, style.fill, piece.path, "nonzero"); continue; }
          strokeSetup(ctx, style, piece.width);
          if (piece.dash?.length) ctx.setLineDash(piece.dash);
          paint(ctx, style.fill, piece.path, null, true);
          if (piece.dash?.length) ctx.setLineDash([]);
        }
        continue;
      }
      strokeSetup(ctx, style);
      paint(ctx, style.fill, cached.strokes[i], null, true);
    }
    if (own) ctx.restore();
    this.stats.shapes += 1;
  }

  private stylesOf(key: Keyframe) {
    let styles = this.styleCache.get(key);
    if (!styles) { styles = frameStyles(key.elements); this.styleCache.set(key, styles); }
    return styles;
  }

  /** Shape tween: Animate's matched start/end curves (timeline space), blended at t. */
  private drawMorph(ctx: Ctx, key: Keyframe, next: Keyframe, t: number) {
    const A = this.stylesOf(key), B = this.stylesOf(next), rules = this.rulesHere();
    const groups = new Map<string, { seg: NonNullable<Keyframe["morph"]>[number]; path: Path2D; paths: Path[]; ends: Array<[number, number, number, number]> }>();
    for (const seg of key.morph || []) {
      const x0 = lerp(seg.a[0], seg.b[0], t), y0 = lerp(seg.a[1], seg.b[1], t);
      let x1 = x0, y1 = y0;
      const cmds: Cmd[] = [["M", x0, y0]];
      for (const c of seg.curves) {
        x1 = lerp(c[3], c[7], t); y1 = lerp(c[4], c[8], t);
        cmds.push(c[0] ? ["L", x1, y1] : ["Q", lerp(c[1], c[5], t), lerp(c[2], c[6], t), x1, y1]);
      }
      const k = `${seg.f1}|${seg.f2}|${seg.s1}|${seg.s2}`;
      const group = groups.get(k) || groups.set(k, { seg, path: new Path2D(), paths: [], ends: [] }).get(k)!;
      if (this.svg) group.paths.push(cmds); else group.path.addPath(pathOf(cmds));
      group.ends.push([x0, y0, x1, y1]);
    }
    for (const { seg, path, paths, ends } of groups.values()) {
      const fa = A.fills[seg.f1], fb = B.fills[seg.f2] || fa;
      if (this.svg) {
        if (fa) { this.svgPath(ctx, paths, recolourFill(mixFill(fa, fb, t), rules, false), true); continue; }
        const sa = A.strokes[seg.s1], sb = B.strokes[seg.s2] || sa;
        if (sa) this.svgPath(ctx, paths, recolourFill(mixFill(sa.fill, sb.fill, t), rules, true), false, { ...sa, w: lerp(sa.w, sb.w, t) });
        continue;
      }
      if (this.probe) {
        if (fa) this.probeTest(ctx, path, mixFill(fa, fb, t), false, "evenodd");
        else { const sa = A.strokes[seg.s1]; if (sa) { strokeSetup(ctx, sa); this.probeTest(ctx, path, sa.fill, true); } }
        continue;
      }
      if (fa) { paint(ctx, recolourFill(mixFill(fa, fb, t), rules, false), path, "evenodd"); continue; }
      const sa = A.strokes[seg.s1], sb = B.strokes[seg.s2] || sa;
      if (!sa) continue;
      if (sa.brush && ends.every((e) => this.drawBrush(ctx, sa, ...e))) continue;
      strokeSetup(ctx, sa, lerp(sa.w, sb.w, t));
      paint(ctx, recolourFill(mixFill(sa.fill, sb.fill, t), rules, true), path, null, true);
    }
    this.stats.morphs += 1;
  }

  private drawElement(ctx: Ctx, el: FlaElement, offset: number, override?: { m?: Matrix; alpha?: number }, autoName = "") {
    // Moved up out of here (lib/native/fixes): drawn by its own layer in the symbol above.
    if (el.k === "instance" && el.movedUp) return;
    const only = this.onlyState(el, autoName);
    if (only === "skip") return;
    if (el.k === "shape") {
      // A drawn shape edited on its own inside a part (its export name is its key's last step).
      const part = this.partEdits.size && autoName ? this.partEditFor(ctx, el, offset, override, autoName) : undefined;
      if (part?.hide) return;
      if (this.collecting && autoName) this.collecting([...this.trail.map((t) => t.name), autoName].join("/"));
      this.drawingName = autoName;
      try {
        if (!part?.m) { this.drawShape(ctx, el); return; }
        ctx.save();
        ctx.setTransform(part.m.multiply(ctx.getTransform()));
        this.drawShape(ctx, el);
        ctx.restore();
      } finally { this.drawingName = ""; }
      return;
    }
    if (el.k === "bitmap") {
      const image = this.assets.images.get(el.item);
      if (this.probe) {
        // Picking a part: a picture counts where it covers the point (the colour tools look at shapes only).
        if (!image || !this.probe.partsOnly) return;
        ctx.save();
        ctx.transform(...(override?.m || el.m));
        const r = new Path2D();
        r.rect(0, 0, image.width, image.height);
        this.probeTest(ctx, r, { t: "solid", color: "#000000", alpha: 1 }, false);
        ctx.restore();
        return;
      }
      if (!image) { this.stats.missing.add(el.item); return; }
      if (this.svg) {
        ctx.save();
        ctx.transform(...(override?.m || el.m));
        this.svgImage(ctx, el.item, image);
        ctx.restore();
        return;
      }
      ctx.save();
      ctx.transform(...(override?.m || el.m));
      ctx.drawImage(image, 0, 0);
      ctx.restore();
      return;
    }
    const part = this.partEdits.size ? this.partEditFor(ctx, el, offset, override, autoName) : undefined;
    if (part?.hide) return;
    const item = part?.swap || el.item;
    const timeline = this.timelineOf(item);
    if (!timeline) { this.stats.missing.add(item); return; }
    this.stats.instances += 1;
    ctx.save();
    if (part?.m) ctx.setTransform(part.m.multiply(ctx.getTransform()));
    ctx.transform(...(override?.m || el.m));
    const alpha = override?.alpha ?? el.alpha;
    if (alpha != null) ctx.globalAlpha *= alpha;
    if (this.probe && alpha === 0) { ctx.restore(); return; }
    this.trail.push({ cls: this.classFor(this.inside[this.inside.length - 1] || ""), name: el.name || autoName || "", item });
    this.inside.push(item);
    const innerAt = innerFrame(el, offset, timeline.length);
    if (this.partEdits.size && this.partBase && !this.measuring) this.measureGroups(ctx, timeline, innerAt);
    if (only === "draw" && this.onlyKeys.length) this.insideKept += 1;
    try { this.drawTimeline(ctx, timeline, innerAt); } finally { if (only === "draw" && this.onlyKeys.length) this.insideKept -= 1; }
    this.inside.pop();
    this.trail.pop();
    ctx.restore();
  }

  private drawLayer(ctx: Ctx, layer: Layer, frame: number, length: number, lkey = "", li = -1) {
    if (layer.off) return;
    // The playhead loops: past the end the layer shows frame % length. A keyframe that holds the
    // whole timeline is the same object after the wrap, so what runs inside it keeps its clock.
    const state: LayerState | null = layerStateAt(layer, frame % length);
    if (!state) return;
    const { key, next } = state;
    const offset = key.i === 0 && key.d >= length && !next ? frame - key.i : state.offset;
    const t = tweenProgress(state);
    // What the player calls each unnamed instance, for part-scoped colour rules (only worked out when there are rules).
    const owner = this.inside[this.inside.length - 1];
    const names = (this.rules.length || this.partEdits.size || this.onlyKeys.length || this.probe?.scope || this.probe?.partsOnly || this.probe?.within != null) && lkey ? this.namesOf(owner) : undefined;
    const auto = (e: number) => (names ? this.nameAt(owner, names, lkey, layer, li, key, e) : "");
    if (t != null && next) {
      if (key.tween === "shape" && key.morph) { if (!this.insideKept && this.onlyKeys.length && this.onlyFor(this.inside[0] || "")) return; this.drawMorph(ctx, key, next, t); return; }
      if (key.tween === "motion") {
        this.stats.tweens += 1;
        key.elements.forEach((el, i) => {
          const end = next.elements[i];
          if (el.k === "instance" && end?.k === "instance") {
            this.drawElement(ctx, el, offset, { m: tweenMatrix(el.m, end.m, (el as InstanceElement).pivot, t, key.rotate), alpha: lerp(el.alpha ?? 1, end.alpha ?? 1, t) }, auto(i));
          } else this.drawElement(ctx, el, offset, undefined, auto(i));
        });
        return;
      }
    }
    key.elements.forEach((el, e) => this.drawElement(ctx, el, offset, undefined, auto(e)));
  }

  drawTimeline(ctx: Ctx, timeline: Timeline, frame: number) {
    const layers = timeline.layers;
    const done = new Set<number>();
    for (let i = layers.length - 1; i >= 0; i -= 1) {
      const layer = layers[i];
      if (done.has(i) || layer.type === "folder" || layer.type === "guide") continue;
      // A layer inside a folder that is switched off is not drawn (the folder's eye hides everything in it).
      let folderOff = false;
      for (let up = layer.parent, guard = 0; up != null && guard < 30 && !folderOff; up = layers[up]?.parent ?? null, guard += 1) if (layers[up]?.type === "folder" && layers[up]?.off) folderOff = true;
      if (folderOff) continue;
      const maskIndex = layer.type === "mask" ? i : layer.parent != null && layers[layer.parent]?.type === "mask" ? layer.parent : null;
      if (maskIndex == null) { this.drawLayer(ctx, layer, frame, timeline.length, layerKey(layers, i), i); continue; }
      // Masked group: the content layers, then keep only what the mask layer covers.
      done.add(maskIndex);
      const kids: number[] = [];
      for (let j = layers.length - 1; j >= 0; j -= 1) if (layers[j].parent === maskIndex) { kids.push(j); done.add(j); }
      this.stats.masks += 1;
      if (this.svg) {
        // As SVG: the content layers inside a clip path made of the mask layer's shapes (the outer box grows by the content only).
        const out = this.svg, body = out.body;
        out.body = [];
        kids.forEach((j) => this.drawLayer(ctx, layers[j], frame, timeline.length, layerKey(layers, j), j));
        const content = out.body, box = { ...out.box };
        out.body = [];
        out.clipping += 1;
        this.inMask += 1;
        try { this.drawLayer(ctx, layers[maskIndex], frame, timeline.length, layerKey(layers, maskIndex), maskIndex); } finally { out.clipping -= 1; this.inMask -= 1; }
        const clip = out.body;
        out.body = body;
        out.box = box;
        if (content.length && clip.length) {
          const id = `c${out.ids++}`;
          out.defs.push(`<clipPath id="${id}" clipPathUnits="userSpaceOnUse">${clip.join("")}</clipPath>`);
          body.push(`<g clip-path="url(#${id})">${content.join("")}</g>`);
        }
        continue;
      }
      const { width, height } = ctx.canvas;
      const [content, mask] = this.maskPair(width, height);
      const cc = content.getContext("2d")!, mc = mask.getContext("2d")!;
      this.maskDepth += 1;
      try {
        cc.setTransform(ctx.getTransform());
        mc.setTransform(ctx.getTransform());
        cc.globalAlpha = ctx.globalAlpha;
        // Picking a colour: the top-most shape among the masked layers counts only where the mask covers the point.
        const outer = this.probe;
        const inner = outer ? { ...outer, hit: null as ShapeHit | null } : null;
        this.probe = inner;
        kids.forEach((j) => this.drawLayer(cc, layers[j], frame, timeline.length, layerKey(layers, j), j));
        const coverage: ProbeState | null = outer ? { x: outer.x, y: outer.y, scope: "", hit: null } : null;
        this.probe = coverage;
        this.inMask += 1;
        try { this.drawLayer(mc, layers[maskIndex], frame, timeline.length, layerKey(layers, maskIndex), maskIndex); } finally { this.inMask -= 1; }
        this.probe = outer;
        if (outer) { if (inner?.hit && coverage?.hit) { outer.hit = inner.hit; outer.subPiece = inner.subPiece; outer.subShape = inner.subShape; } continue; }
        cc.setTransform(1, 0, 0, 1, 0, 0);
        cc.globalAlpha = 1;
        cc.globalCompositeOperation = "destination-in";
        cc.drawImage(mask, 0, 0);
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalAlpha = 1;
        ctx.drawImage(content, 0, 0);
        ctx.restore();
      } finally { this.maskDepth -= 1; }
    }
  }
}
