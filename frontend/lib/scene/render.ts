/**
 * Stage C2: one engine draws the whole scene, from the scene timeline (lib/scene/document.ts), onto one canvas.
 *
 * It uses the editor's own rules, not a copy of them: timing (lib/layerRows via elementsAt), keyframes and ⌘G group motion
 * (lib/groupMotion resolveObjectTransformAtTime), part edits and source time (lib/partKeyframes), drawing strokes
 * (lib/drawStroke drawingShapes) and the native character drawing (lib/native/character). Geometry follows what the editor canvas
 * and the MP4 page show today (StageCanvas, public/render-harness.html):
 * - pictures and drawings are boxes centred on (x, y) with the layer transform (translate · rotate · skew · scale × stretch · flip);
 * - backgrounds cover the stage;
 * - text is a block of lines centred on (x, y), styled as lib/textStyle textCss;
 * - a character is a sourceWidth × sourceHeight box × scale × stretch, centred, turned / skewed / flipped, its pose placed in it
 *   by its saved placement, or where its Animate player would put it (lib/native/exportFit).
 *
 * Not drawn (reported by prepareScene as notDrawn, never silently wrong): characters with no Animate file the engine can read (no
 * .fla, or a removed package) and old pose-view edits that do not convert.
 */
import type { EditorObject } from "@/types";
import { elementsAt, composeMatrix, transformOf, type SceneDocument, type SceneElement, type SceneSpan, type Transform } from "./document";
import { resolveObjectTransformAtTime } from "../groupMotion";
import { easeProgress } from "../keyframes";
import { resolvePartOverridesAtTime, resolveSourceSeekMs } from "../partKeyframes";
import { drawingShapes, MITER_LIMIT } from "../drawStroke";
import { pathsBounds } from "../drawing";
import { matchDrawings, morphDrawing } from "../drawTween";
import { backgroundBox } from "./backgroundBox";
import { fontCss } from "../fonts";
import { BOX_H, BOX_W, createNativeCharacter, hasNativePose, type CoverageSource, type Fit, type NativeCharacter } from "../native/character";
import { exportFitOf } from "../native/exportFit";
import type { PartEdit } from "../native/render";
import { legacyFieldsOf, convertLegacyEdits } from "../native/legacyConvert";
import { resolvePoseSource } from "../native/resolve";
import { loadNativeDoc } from "../native/loadDoc";

type Ctx = CanvasRenderingContext2D;
/** `canvas`: only for a see-through or colour-filtered character (it is laid on whole). `parts`: the part edits last set. */
export type CharacterEntry = { handle: NativeCharacter; fit: Fit | null; canvas: HTMLCanvasElement; parts?: string };
export type PreparedScene = {
  doc: SceneDocument;
  images: Map<string, HTMLImageElement>;
  characters: Map<string, CharacterEntry>;
  /** What this engine does not draw yet, by element id (shown in the side-by-side check). */
  notDrawn: Map<string, string>;
  /** Text layers' Path-free measure cache. */
  textBoxes: Map<string, { width: number; height: number }>;
};

const loadImage = (url: string) => new Promise<HTMLImageElement | null>((done) => {
  // A frame worker (lib/scene/frameWorker.ts) has no <img>: the page hands it the pictures it has (with their natural size).
  if (typeof Image === "undefined") {
    const given = (globalThis as unknown as { __CBS_PICTURES__?: Map<string, ImageBitmap> }).__CBS_PICTURES__?.get(url);
    if (given) { done(given as unknown as HTMLImageElement); return; }
    fetch(url).then((r) => (r.ok ? r.blob() : Promise.reject(new Error(String(r.status))))).then(createImageBitmap)
      .then((bitmap) => done(Object.assign(bitmap, { naturalWidth: bitmap.width, naturalHeight: bitmap.height }) as unknown as HTMLImageElement), () => done(null));
    return;
  }
  const img = new Image();
  img.crossOrigin = "anonymous";
  img.onload = () => done(img);
  img.onerror = () => done(null);
  img.src = url;
});

/** Loads what the scene's elements need: pictures, fonts and the native drawing of each character. */
export async function prepareScene(doc: SceneDocument): Promise<PreparedScene> {
  const prepared: PreparedScene = { doc, images: new Map(), characters: new Map(), notDrawn: new Map(), textBoxes: new Map() };
  const all = doc.layers.flatMap((layer) => layer.spans.flatMap((span) => span.elements));
  const jobs: Promise<unknown>[] = [];
  const picture = (url: string | null | undefined) => {
    if (!url || prepared.images.has(url)) return;
    prepared.images.set(url, null as unknown as HTMLImageElement);
    jobs.push(loadImage(url).then((img) => { if (img) prepared.images.set(url, img); else prepared.images.delete(url); }));
  };
  picture(doc.backgroundImage);
  for (const element of all) {
    const o = element.source;
    if (element.k === "bitmap") picture(o.assetUrl);
    else if (element.k === "text") {
      const weight = o.fontWeight ?? 800, style = o.fontStyle || "normal";
      jobs.push(document.fonts.load(`${style} ${weight} ${Number(o.fontSize || 52)}px ${fontCss(o.fontFamily)}`).catch(() => undefined));
      if (o.fontUrl && o.fontFamily && typeof FontFace !== "undefined") {
        const face = new FontFace(o.fontFamily, `url(${JSON.stringify(new URL(o.fontUrl, location.origin).toString())})`, { weight: String(o.fontWeight ?? 400), style });
        document.fonts.add(face);
        jobs.push(face.load().catch(() => undefined));
      }
    } else if (element.k === "character") {
      jobs.push(loadCharacter(o).then((made) => {
        if (typeof made === "string") prepared.notDrawn.set(element.id, made);
        else prepared.characters.set(element.id, made);
      }));
    }
  }
  await Promise.all(jobs);
  return prepared;
}

/** A character whose files were deleted from the library: exports leave it out (nothing is left to draw it from) instead of stopping. */
export const GONE_FROM_LIBRARY = "its character files are no longer in the library";
export const goneFromLibrary = (why: string) => why.includes(GONE_FROM_LIBRARY);

/** Loads one character's native drawing, with its placement; a string says why the engine cannot draw it. */
export async function loadCharacter(o: EditorObject): Promise<CharacterEntry | string> {
  if (o.assetKind !== "animate-createjs" || !o.assetUrl) return "not an Animate character";
  // Old pose-view edits are converted for drawing (nothing is saved: lib/native/legacyConvert).
  let drawn: EditorObject = o;
  const legacy = hasNativePose(o) ? undefined : legacyFieldsOf(o);
  if (legacy) {
    const source = await resolvePoseSource(o.assetUrl);
    if (source) {
      const made = await convertLegacyEdits(await loadNativeDoc(source.flaUrl), legacy, source.flaUrl, source.item, source.js).catch(() => null);
      if (made?.edits) drawn = { ...o, nativePose: { [source.js]: { ...made.edits, pose: source.item } } };
      else return `old pose-view edits that do not convert${made?.left.length ? `: ${made.left.join("; ")}` : ""}`;
    }
  }
  const handle = createNativeCharacter(drawn);
  const ok = await handle.load().catch(() => false);
  if (!ok) {
    const gone = await fetch(o.assetUrl, { method: "HEAD" }).then((r) => !r.ok).catch(() => true);
    return gone ? `"${o.name}": ${GONE_FROM_LIBRARY}` : `"${o.name}": no Animate file (.fla) the engine can read`;
  }
  if (!hasNativePose(drawn) && !handle.covers(drawn as CoverageSource)) return "edits only its Animate player can draw";
  handle.setColourRules(o.colorReplacements);
  handle.setOnlyParts(o.onlyParts);
  const source = o.nativePoseFit ? null : await resolvePoseSource(o.assetUrl);
  const fit = o.nativePoseFit ?? await exportFitOf(o.assetUrl, source ? { doc: (await loadNativeDoc(source.flaUrl)).doc, item: source.item } : undefined);
  return { handle, fit, canvas: document.createElement("canvas") };
}

const rad = (deg: number) => (deg * Math.PI) / 180;

/**
 * What an edit in progress shows (a drag, a handle, a Pen stroke), before it is saved: the editor's own previews
 * (StageCanvas) hand them in. `transform`: the values the object shows at the playhead, keys and group motion included.
 */
export type LivePatch = { transform?: Partial<Transform>; paths?: EditorObject["paths"]; /** A character's part edits while a part is dragged or turned (Stage C4b). */ partEdits?: Record<string, PartEdit>;
  /** The part gone into (Stage C4b part 2b; "head", "head|neck"): the rest of the character is washed out, the part drawn again on top (the bridge's applyFocus). Editor only. */
  focus?: string };

/** The element's layer transform at `seconds` (its keyframes and its group's motion, or an edit in progress). */
function transformAt(o: EditorObject, seconds: number, live?: LivePatch): Transform {
  const t = resolveObjectTransformAtTime(o, seconds);
  return { ...transformOf(o), x: t.x, y: t.y, scale: t.scale, rotation: t.rotation, ...(t.stretchX != null ? { stretchX: t.stretchX } : {}), ...(t.stretchY != null ? { stretchY: t.stretchY } : {}), ...(live?.transform || {}) };
}
const matrixAt = (o: EditorObject, seconds: number, live?: LivePatch) => composeMatrix(transformAt(o, seconds, live));
const apply = (ctx: Ctx, base: DOMMatrix, m: number[]) => ctx.setTransform(base.multiply(new DOMMatrix(m)));

function drawBitmap(ctx: Ctx, prepared: PreparedScene, element: SceneElement, base: DOMMatrix, seconds: number, stage: { width: number; height: number }, live?: LivePatch) {
  const o = element.source, img = o.assetUrl ? prepared.images.get(o.assetUrl) : null;
  if (!img) return;
  if (o.type === "background") {
    // The size that covers the stage (object-fit: cover); a placed background moves, scales, turns and tweens from there (lib/scene/backgroundBox).
    const { width: w, height: h } = backgroundBox(o, stage, { width: img.naturalWidth, height: img.naturalHeight });
    if (!o.placed) { ctx.setTransform(base); ctx.drawImage(img, (stage.width - w) / 2, (stage.height - h) / 2, w, h); return; }
    apply(ctx, base, matrixAt(o, seconds, live));
    ctx.drawImage(img, -w / 2, -h / 2, w, h);
    return;
  }
  // A picture layer: its own pixel size (sourceWidth × sourceHeight), the image fitted inside (object-fit: contain).
  const bw = Number(o.sourceWidth || 300), bh = Number(o.sourceHeight || 300);
  const s = Math.min(bw / img.naturalWidth, bh / img.naturalHeight), w = img.naturalWidth * s, h = img.naturalHeight * s;
  apply(ctx, base, matrixAt(o, seconds, live));
  ctx.drawImage(img, -w / 2, -h / 2, w, h);
}

/** Shape tweens (Create Shape Tween on a drawing layer): each tweening drawing's span and the drawing of the keyframe after it, per document. */
type ShapeTweenLink = { span: SceneSpan; next: SceneElement; nextSpan: SceneSpan; pairs?: ReturnType<typeof matchDrawings> };
const shapeLinks = new WeakMap<SceneDocument, Map<string, ShapeTweenLink | null>>();
function shapeTweenOf(doc: SceneDocument, element: SceneElement): ShapeTweenLink | null {
  if (!element.source.shapeTween) return null;
  let links = shapeLinks.get(doc);
  if (!links) { links = new Map(); shapeLinks.set(doc, links); }
  if (links.has(element.id)) return links.get(element.id)!;
  let found: ShapeTweenLink | null = null;
  for (const layer of doc.layers) {
    // By id: the hit test draws a copy of the element (lib/scene/render pickAt's opaque one).
    const at = layer.spans.findIndex((span) => span.elements.some((item) => item.id === element.id));
    if (at < 0) continue;
    const span = layer.spans[at], nextSpan = layer.spans.find((other) => other.i === span.i + span.d);
    const drawings = (list: SceneElement[]) => list.filter((item) => item.k === "drawing" && (item.source.paths || []).length);
    const mine = drawings(span.elements).findIndex((item) => item.id === element.id), theirs = nextSpan ? drawings(nextSpan.elements) : [];
    const next = theirs[Math.max(0, mine)] ?? theirs[0];
    if (nextSpan && next) found = { span, next, nextSpan };
    break;
  }
  links.set(element.id, found);
  return found;
}
/** How far into its shape tween a drawing is at `seconds` (0..1, eased as its tween's Ease box says), or null when it is not tweening. */
function shapeTweenAt(prepared: PreparedScene, element: SceneElement, seconds: number): { link: ShapeTweenLink; t: number } | null {
  const link = shapeTweenOf(prepared.doc, element);
  if (!link) return null;
  const linear = Math.max(0, Math.min(1, (seconds * prepared.doc.fps - link.span.i) / link.span.d));
  if (linear <= 0) return null;
  const ease = element.source.shapeEase;
  return { link, t: ease ? easeProgress(linear, ease.easeIn, ease.easeOut) : linear };
}
const mixTransform = (a: Transform, b: Transform, t: number): Transform => {
  const out = { ...a } as Record<string, unknown>;
  for (const [key, value] of Object.entries(b)) if (typeof value === "number" && typeof out[key] === "number") out[key] = (out[key] as number) + (value - (out[key] as number)) * t;
  return out as Transform;
};

function drawDrawing(ctx: Ctx, prepared: PreparedScene, element: SceneElement, base: DOMMatrix, seconds: number, live?: LivePatch) {
  let o = element.source, paths = live?.paths ?? o.paths ?? [];
  if (!paths.length) return;
  let matrix = matrixAt(o, seconds, live);
  let centred = false;
  // A shape tween: the drawing part of the way into the next keyframe's drawing (its outline, colours and place).
  const tween = live?.paths || live?.transform ? null : shapeTweenAt(prepared, element, seconds);
  if (tween) {
    const { link, t } = tween, fps = prepared.doc.fps;
    link.pairs ??= matchDrawings(o.paths || [], link.next.source.paths || []);
    o = morphDrawing(o, link.next.source, t, link.pairs);
    paths = o.paths || [];
    matrix = composeMatrix(mixTransform(transformAt(element.source, seconds), transformAt(link.next.source, link.nextSpan.i / fps), t));
    centred = true;
  }
  const box = pathsBounds(paths);
  const { shapes } = drawingShapes(o, paths);
  apply(ctx, base, matrix);
  // The editor centres the drawing's box on (x, y): the path's own origin is moved by the box's centre. Paths being drawn or
  // dragged (Pen, Direct Selection) are not recentred yet: the editor spreads their box evenly round the origin, so they stay put.
  if (!live?.paths && !centred) ctx.translate(-(box.minX + box.width / 2), -(box.minY + box.height / 2));
  for (const shape of shapes) {
    const path = new Path2D(shape.d);
    ctx.save();
    if (shape.opacity != null) ctx.globalAlpha *= shape.opacity;
    ctx.lineJoin = shape.join || "round";
    ctx.miterLimit = MITER_LIMIT;
    if (shape.fill && shape.fill !== "none") { ctx.fillStyle = shape.fill; ctx.fill(path); }
    if (shape.stroke && shape.stroke !== "none") {
      ctx.strokeStyle = shape.stroke;
      ctx.lineWidth = Number(shape.strokeWidth || 1);
      ctx.lineCap = shape.cap || "butt";
      ctx.setLineDash(shape.dash ? shape.dash.split(/[\s,]+/).map(Number).filter(Number.isFinite) : []);
      ctx.stroke(path);
    }
    ctx.restore();
  }
}

/** The placeholder prop of old projects (the MP4 page's .prop-layer): a 130 px rounded square with a ◇ and its name below. */
function drawProp(ctx: Ctx, element: SceneElement, base: DOMMatrix, seconds: number, live?: LivePatch) {
  const o = element.source;
  apply(ctx, base, matrixAt(o, seconds, live));
  const r = 22, size = 130, x = -size / 2, y = -size / 2;
  ctx.beginPath();
  ctx.roundRect(x + 2, y + 2, size - 4, size - 4, r - 2);
  ctx.fillStyle = o.fillColor || "#17343a"; ctx.fill();
  ctx.lineWidth = 4; ctx.strokeStyle = "#49c9c7"; ctx.stroke();
  ctx.fillStyle = "#dffafa"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.font = "48px Arial, sans-serif"; ctx.fillText("◇", 0, 0);
  ctx.font = "18px Arial, sans-serif"; ctx.textBaseline = "top"; ctx.fillText(o.name || "Prop", 0, y + 136);
}

function drawText(ctx: Ctx, element: SceneElement, base: DOMMatrix, seconds: number, live?: LivePatch) {
  const o = element.source;
  const text = o.text != null ? o.text : o.name || "";
  const size = Number(o.fontSize || 52), weight = o.fontWeight ?? 800, style = o.fontStyle || "normal";
  const lineHeight = o.lineHeight ? Number(o.lineHeight) : size * 1.2;
  const lines = String(text).split("\n");
  apply(ctx, base, matrixAt(o, seconds, live));
  ctx.font = `${style} ${weight} ${size}px ${fontCss(o.fontFamily)}`;
  (ctx as Ctx & { letterSpacing?: string }).letterSpacing = `${(Number(o.letterSpacing || 0) / 1000) * size}px`;
  const widths = lines.map((line) => ctx.measureText(line).width);
  const width = Math.max(0, ...widths), height = lines.length * lineHeight;
  const metrics = ctx.measureText("Hg");
  const ascent = metrics.fontBoundingBoxAscent, descent = metrics.fontBoundingBoxDescent;
  const align = o.textAlign || "center";
  ctx.textAlign = align === "left" ? "left" : align === "right" ? "right" : "center";
  ctx.textBaseline = "alphabetic";
  const x = align === "left" ? -width / 2 : align === "right" ? width / 2 : 0;
  const shadow = o.textShadowColor ? o.textShadowColor : o.textShadow === false ? null : "#000";
  const strokeWidth = o.textStrokeColor ? 2 * Math.max(0, Number(o.textStrokeWidth ?? 2)) : 0;
  // Shadows are given in canvas pixels, not in the drawing's units: scale them with the view so they look as the CSS one does.
  const px = Math.hypot(base.a, base.b) || 1;
  lines.forEach((line, i) => {
    // CSS centres the glyphs in each line box: half the leading above the font's ascent.
    const y = -height / 2 + i * lineHeight + (lineHeight - (ascent + descent)) / 2 + ascent;
    ctx.save();
    if (shadow) { ctx.shadowColor = shadow; ctx.shadowOffsetY = 2 * px; ctx.shadowBlur = 8 * px; }
    if (strokeWidth) {
      ctx.strokeStyle = o.textStrokeColor!; ctx.lineWidth = strokeWidth; ctx.lineJoin = "miter";
      ctx.strokeText(line, x, y);
      ctx.shadowColor = "transparent";
    }
    ctx.fillStyle = o.fillColor || "#fff";
    ctx.fillText(line, x, y);
    ctx.restore();
  });
}

/** A character's box (the pose's 720 × 960 box, lib/native/character BOX_W × BOX_H) on the stage: the box fills w × h, centred on (x, y),
 *  turned, skewed and flipped about its centre (StageCanvas / the MP4 page). */
function characterBoxToStage(element: SceneElement, seconds: number, live?: LivePatch) {
  const o = element.source;
  const t = transformAt(o, seconds, live);
  const sx = t.stretchX, sy = t.stretchY, kx = t.skewX, ky = t.skewY;
  const scale = t.scale || 0.28;
  const w = Number(o.sourceWidth || 1920) * scale * sx, h = Number(o.sourceHeight || 1920) * scale * sy;
  let m = new DOMMatrix().translate(t.x, t.y).rotate(t.rotation || 0);
  if (kx || ky) m = m.multiply(new DOMMatrix([1, Math.tan(rad(ky)), Math.tan(rad(kx)), 1, 0, 0]));
  if (t.flipX) m = m.scale(-1, 1);
  return m.translate(-w / 2, -h / 2).scale(w / BOX_W, h / BOX_H);
}

function drawCharacter(ctx: Ctx, entry: CharacterEntry, element: SceneElement, base: DOMMatrix, seconds: number, extra: { alpha: number; filter: string }, live?: LivePatch) {
  const o = element.source;
  const { handle, fit } = entry;
  const partEdits = live?.partEdits ?? (o.partOverrides || o.partKeyframes ? resolvePartOverridesAtTime(o, seconds) : null);
  const seekMs = resolveSourceSeekMs(o, seconds);
  // Part edits are set only when they change (setting them drops the drawing's cached measures).
  const parts = partEdits ? JSON.stringify(partEdits) : "";
  if (entry.parts !== parts) { handle.setPartEdits(partEdits); entry.parts = parts; }
  const boxToStage = characterBoxToStage(element, seconds, live);
  const filters = [o.characterHue ? `hue-rotate(${o.characterHue}deg)` : "", o.characterSaturation != null && o.characterSaturation !== 100 ? `saturate(${o.characterSaturation}%)` : "",
    o.characterBrightness != null && o.characterBrightness !== 100 ? `brightness(${o.characterBrightness}%)` : "", extra.filter].filter(Boolean).join(" ");
  const alpha = Number(o.opacity ?? 1) * extra.alpha;
  const focus = live?.focus ? live.focus.split("|").filter(Boolean) : [];
  if (!filters && alpha >= 1 && !focus.length) {
    // Straight onto the scene: no measuring, no extra canvas, the scene's own sharpness.
    handle.drawInto(ctx, base.multiply(boxToStage), seekMs, fit);
    return;
  }
  // See-through or colour-filtered: the whole character is drawn first (its own canvas, covering the scene), then laid on at once,
  // so its overlapping pieces do not show through each other.
  const layer = entry.canvas;
  if (layer.width !== ctx.canvas.width || layer.height !== ctx.canvas.height) { layer.width = ctx.canvas.width; layer.height = ctx.canvas.height; }
  const lctx = layer.getContext("2d")!;
  lctx.setTransform(1, 0, 0, 1, 0, 0);
  lctx.clearRect(0, 0, layer.width, layer.height);
  handle.drawInto(lctx, base.multiply(boxToStage), seekMs, fit);
  if (focus.length) {
    // As the player: a 60 % white wash over the character's own pixels, then the entered part at full strength over it.
    lctx.save();
    lctx.setTransform(1, 0, 0, 1, 0, 0);
    lctx.globalCompositeOperation = "source-atop";
    lctx.globalAlpha = 0.6;
    lctx.fillStyle = "#ffffff";
    lctx.fillRect(0, 0, layer.width, layer.height);
    lctx.restore();
    handle.drawOnlyInto(lctx, base.multiply(boxToStage), seekMs, fit, focus);
  }
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = alpha;
  if (filters) ctx.filter = filters;
  ctx.drawImage(layer, 0, 0);
  ctx.restore();
}

/** How the editor draws: everything the export draws, plus the view and the edits in progress (StageCanvas). */
export type DrawOptions = {
  /** The scene time drawn. */
  seconds: number;
  /** Which elements show (default: the frame grid's spans at `seconds`, as the export). */
  shows?: (element: SceneElement) => boolean;
  /** Stage px to canvas pixels (the view's zoom and pan, and the screen's sharpness). */
  base: DOMMatrix;
  /** Leave out layers hidden with the timeline's eye (the editor does; the export does not). */
  hideHidden?: boolean;
  /** Fill the stage with its colour (not under the transparency grid, which shows through instead). */
  fillStage?: boolean;
  /** Elements something else draws for now (text being typed, a pose open in place, a character only its player can draw). */
  skip?: ReadonlySet<string>;
  /** Faded around what is being edited (Illustrator's isolation mode): the editor's .cb-isolating look, 28 % and half colour. */
  faded?: (element: SceneElement | null) => boolean;
  live?: ReadonlyMap<string, LivePatch>;
  /** Only the layers' content: no stage colour, no backgrounds (an onion skin, lib/scene/onion.ts). */
  contentOnly?: boolean;
  /** Drawn over the backgrounds and under everything else, in canvas pixels (the onion skins). */
  under?: (ctx: Ctx) => void;
  /** Characters something else paints in their place in the stack (a pose open in place, Stage C4d-3): called with the character's
   *  box (BOX_W × BOX_H units) -> canvas pixels, where the character itself would have been drawn. */
  drawOver?: ReadonlyMap<string, (ctx: Ctx, boxToCanvas: DOMMatrix) => void>;
};

const FADE_ALPHA = 0.28, FADE_FILTER = "saturate(50%)";

/** The elements drawn at `options.seconds`, in the timeline's stacking order (Animate: a picture or background on a higher layer is
 *  drawn over the layers under it, a character included; it is not pushed to the bottom). */
function shownElements(prepared: PreparedScene, options: Pick<DrawOptions, "seconds" | "shows" | "hideHidden" | "skip">) {
  const { doc } = prepared;
  const frame = Math.floor(options.seconds * doc.fps + 1e-4);
  const all = options.shows
    ? doc.layers.flatMap((layer) => layer.spans.flatMap((span) => span.elements)).filter(options.shows).sort((a, b) => (a.z ?? Infinity) - (b.z ?? Infinity))
    : elementsAt(doc, frame).map(({ element }) => element);
  const shown = all.filter((element) => element.k !== "audio" && element.k !== "empty" && !(options.hideHidden && element.source.hidden) && !options.skip?.has(element.id));
  return shown;
}

let veil: HTMLCanvasElement | null = null;
/** A clear canvas of the same size, for one see-through object at a time (restore it when done). */
function veilFor(ctx: Ctx) {
  veil ??= document.createElement("canvas");
  if (veil.width !== ctx.canvas.width || veil.height !== ctx.canvas.height) { veil.width = ctx.canvas.width; veil.height = ctx.canvas.height; }
  const layer = veil.getContext("2d")!;
  layer.setTransform(1, 0, 0, 1, 0, 0);
  layer.clearRect(0, 0, veil.width, veil.height);
  layer.save();
  return layer;
}

function drawElement(ctx: Ctx, prepared: PreparedScene, element: SceneElement, base: DOMMatrix, seconds: number, stage: { width: number; height: number }, away: boolean, patch?: LivePatch) {
  ctx.save();
  if (element.k === "character") {
    const entry = prepared.characters.get(element.id);
    if (entry) drawCharacter(ctx, entry, element, base, seconds, { alpha: away ? FADE_ALPHA : 1, filter: away ? FADE_FILTER : "" }, patch);
  } else {
    // A drawing in a shape tween: its see-through blends into the next keyframe's too.
    const tween = element.k === "drawing" && !patch?.paths && !patch?.transform ? shapeTweenAt(prepared, element, seconds) : null;
    const own = Number(element.source.opacity ?? 1);
    const alpha = tween ? own + (Number(tween.link.next.source.opacity ?? 1) - own) * tween.t : own;
    const paint = (to: Ctx) => {
      if (element.k === "bitmap") drawBitmap(to, prepared, element, base, seconds, stage, patch);
      else if (element.k === "drawing") drawDrawing(to, prepared, element, base, seconds, patch);
      else if (element.k === "text") drawText(to, element, base, seconds, patch);
      else if (element.k === "prop") drawProp(to, element, base, seconds, patch);
    };
    // See-through: drawn whole first, then laid on at once, so a fill does not show through its own line (Illustrator).
    const whole = alpha < 1 && element.k !== "bitmap" ? veilFor(ctx) : null;
    if (whole) paint(whole);
    ctx.globalAlpha = alpha;
    if (away) { ctx.globalAlpha *= FADE_ALPHA; ctx.filter = FADE_FILTER; }
    if (whole) { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(whole.canvas, 0, 0); whole.restore(); } else paint(ctx);
  }
  ctx.restore();
}

/** The box an element is picked by, in its own units about its centre: text, pictures and props (Animate picks these by their box). */
function pickBox(ctx: Ctx, prepared: PreparedScene, element: SceneElement, stage: { width: number; height: number }): { w: number; h: number } | null {
  const o = element.source;
  if (o.type === "background") {
    const img = o.assetUrl ? prepared.images.get(o.assetUrl) : null;
    const box = backgroundBox(o, stage, img ? { width: img.naturalWidth, height: img.naturalHeight } : null);
    return { w: box.width, h: box.height };
  }
  if (element.k === "prop") return { w: 130, h: 130 };
  if (element.k === "bitmap") {
    const img = o.assetUrl ? prepared.images.get(o.assetUrl) : null;
    const bw = Number(o.sourceWidth || 300), bh = Number(o.sourceHeight || 300);
    if (!img) return { w: bw, h: bh };
    const s = Math.min(bw / img.naturalWidth, bh / img.naturalHeight);
    return { w: img.naturalWidth * s, h: img.naturalHeight * s };
  }
  if (element.k === "text") {
    const size = Number(o.fontSize || 52), weight = o.fontWeight ?? 800, style = o.fontStyle || "normal";
    const lineHeight = o.lineHeight ? Number(o.lineHeight) : size * 1.2;
    const lines = String(o.text != null ? o.text : o.name || "").split("\n");
    ctx.save();
    ctx.font = `${style} ${weight} ${size}px ${fontCss(o.fontFamily)}`;
    (ctx as Ctx & { letterSpacing?: string }).letterSpacing = `${(Number(o.letterSpacing || 0) / 1000) * size}px`;
    const w = Math.max(1, ...lines.map((line) => ctx.measureText(line).width));
    ctx.restore();
    return { w, h: lines.length * lineHeight };
  }
  return null;
}

let probe: CanvasRenderingContext2D | null = null;
/**
 * The top-most element painted at canvas pixel (x, y) of a canvas drawn with `options` (Animate / Illustrator: only what is painted
 * is picked). Drawings and characters: their own ink within `reach` canvas pixels; text, pictures and props: their box.
 * `can`: which elements may be picked at all (locked layers, isolation). `ink`: only what is really painted (half see-through or more)
 * in that one pixel counts, for text, pictures and props too: what hides the art behind it.
 */
export function pickAt(prepared: PreparedScene, stage: { width: number; height: number }, options: DrawOptions & { x: number; y: number; reach: number; can?: (element: SceneElement) => boolean; ink?: boolean }): SceneElement | null {
  const { seconds, base, live, x, y } = options;
  const reach = options.ink ? 0 : Math.max(1, Math.round(options.reach));
  const size = reach * 2 + 1;
  if (!probe) {
    const canvas = document.createElement("canvas");
    probe = canvas.getContext("2d", { willReadFrequently: true });
  }
  const ctx = probe!;
  if (ctx.canvas.width !== size || ctx.canvas.height !== size) { ctx.canvas.width = size; ctx.canvas.height = size; }
  // The probe's pixel (reach, reach) is the canvas pixel (x, y).
  const shifted = new DOMMatrix().translate(reach - x, reach - y).multiply(base);
  // Placed backgrounds are picked like pictures (by their box), in their layer's place in the stack.
  const shown = shownElements(prepared, options).filter((element) => (element.source.type !== "background" || element.source.placed) && (!options.can || options.can(element)));
  for (let i = shown.length - 1; i >= 0; i--) {
    const element = shown[i], patch = live?.get(element.id);
    const box = options.ink ? null : pickBox(ctx, prepared, element, stage);
    if (box) {
      const m = base.multiply(new DOMMatrix(matrixAt(element.source, seconds, patch)));
      const local = m.inverse().transformPoint(new DOMPoint(x, y));
      // The reach, in the element's own units (about the same along both axes for the boxes picked this way).
      const unit = Math.max(1e-6, Math.sqrt(Math.abs(m.a * m.d - m.b * m.c)));
      const r = reach / unit;
      if (Math.abs(local.x) <= box.w / 2 + r && Math.abs(local.y) <= box.h / 2 + r) return element;
      continue;
    }
    if (element.k === "character" && !prepared.characters.get(element.id)) continue;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, size, size);
    // Picked by its shape, not by how see-through it is.
    const opaque = { ...element, source: { ...element.source, opacity: 1, characterHue: 0, characterSaturation: 100, characterBrightness: 100 } } as SceneElement;
    drawElement(ctx, prepared, options.ink ? element : opaque, shifted, seconds, stage, false, patch);
    const data = ctx.getImageData(0, 0, size, size).data;
    for (let py = 0; py < size; py++) for (let px = 0; px < size; px++) {
      if ((px - reach) ** 2 + (py - reach) ** 2 > reach * reach) continue;
      if (data[(py * size + px) * 4 + 3] > (options.ink ? 127 : 8)) return element;
    }
  }
  return null;
}

/**
 * Whether the element `id` paints anything inside the canvas rectangle (x0, y0)-(x1, y1) of a canvas drawn with `options`: a
 * marquee takes a drawn line only where it touches its line or fill, not its box (Illustrator).
 */
export function paintsWithin(prepared: PreparedScene, stage: { width: number; height: number }, options: DrawOptions & { x0: number; y0: number; x1: number; y1: number }, id: string): boolean {
  const { seconds, base, live, x0, y0, x1, y1 } = options;
  const element = shownElements(prepared, options).find((item) => item.id === id);
  if (!element) return false;
  // A big marquee is looked at smaller (its longer side at most 1600 pixels).
  const k = Math.min(1, 1600 / Math.max(1, x1 - x0, y1 - y0));
  const w = Math.max(1, Math.ceil((x1 - x0) * k)), h = Math.max(1, Math.ceil((y1 - y0) * k));
  const canvas = document.createElement("canvas");
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  const shifted = new DOMMatrix().scale(k).translate(-x0, -y0).multiply(base);
  drawElement(ctx, prepared, { ...element, source: { ...element.source, opacity: 1 } } as SceneElement, shifted, seconds, stage, false, live?.get(id));
  const data = ctx.getImageData(0, 0, w, h).data;
  // Any ink at all: a thin line looked at small is faint.
  for (let i = 3; i < data.length; i += 4) if (data[i] > 0) return true;
  return false;
}

// ---- Multi-core step 5: the still bottom of the picture, kept. The stage colour, the backgrounds and every still element above them
// up to the first that moves (a drawing, text, picture or prop with no motion of its own or of its group; never a character) look the
// same on every frame: they are drawn once into a copy of the canvas, and each frame starts from that copy. Kept per canvas drawn on,
// for one view (size, zoom, pan) of the same objects; anything else (an edit, a picture or font arriving, a fade) draws them again.
// Pixel for pixel the same picture: the copy is the canvas itself, taken right after they were drawn. Off for checks: __CBS_STILL__ = false.
type StillCache = { key: unknown[]; copy: HTMLCanvasElement | null };
const stillCaches = new WeakMap<object, StillCache>();
/** Kept only when drawing the still part takes this long (ms); a light one is drawn every time. */
const STILL_WORTH_MS = 1;
let fontsEpoch = 0;
const fontSet = (globalThis as unknown as { document?: { fonts?: FontFaceSet } }).document?.fonts ?? (globalThis as unknown as { fonts?: FontFaceSet }).fonts;
fontSet?.addEventListener?.("loadingdone", () => { fontsEpoch += 1; });
const isStill = (element: SceneElement) => element.k !== "character" && !element.keys.length && !(element.source.group && element.source.groupMotion) && !element.source.shapeTween;
const sameKey = (a: unknown[], b: unknown[]) => a.length === b.length && a.every((value, i) => value === b[i]);

export function drawSceneWith(ctx: Ctx, prepared: PreparedScene, stage: { width: number; height: number }, options: DrawOptions) {
  const { doc } = prepared;
  const { seconds, base, live, faded } = options;
  const ordered = shownElements(prepared, options).filter((element) => !options.contentOnly || element.source.type !== "background");
  const legacy = doc.backgroundImage && !options.contentOnly ? prepared.images.get(doc.backgroundImage) : null;
  // The still bottom (none under onion skins or for an onion skin's own drawing).
  let still = 0;
  if (!options.under && !options.contentOnly && (globalThis as { __CBS_STILL__?: boolean }).__CBS_STILL__ !== false) while (still < ordered.length && isStill(ordered[still]) && !live?.get(ordered[still].id)) still += 1;
  const stillKey: unknown[] | null = still || legacy ? [
    ctx.canvas.width, ctx.canvas.height, base.a, base.b, base.c, base.d, base.e, base.f, stage.width, stage.height, options.fillStage !== false,
    doc.background, legacy, Boolean(faded?.(null)), fontsEpoch,
    ...ordered.slice(0, still).flatMap((element) => [element.source, element.k === "bitmap" && element.source.assetUrl ? prepared.images.get(element.source.assetUrl) : null, Boolean(faded?.(element))]),
  ] : null;
  const kept = stillKey ? stillCaches.get(ctx.canvas) : undefined;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  let from = 0;
  if (kept?.copy && stillKey && sameKey(kept.key, stillKey)) {
    ctx.globalCompositeOperation = "copy";
    ctx.drawImage(kept.copy, 0, 0);
    ctx.globalCompositeOperation = "source-over";
    ctx.setTransform(base);
    from = still;
  } else {
    const started = stillKey ? performance.now() : 0;
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    ctx.setTransform(base);
    if (options.fillStage !== false && !options.contentOnly) {
      ctx.fillStyle = doc.background || "#ffffff";
      ctx.fillRect(0, 0, stage.width, stage.height);
    }
    if (legacy) {
      ctx.save();
      if (faded?.(null)) { ctx.globalAlpha *= FADE_ALPHA; ctx.filter = FADE_FILTER; }
      drawBitmap(ctx, prepared, { id: "", k: "bitmap", name: "", m: [1, 0, 0, 1, 0, 0], pivot: [0.5, 0.5], alpha: 1, keys: [], source: { id: "", type: "background", name: "", x: 0, y: 0, assetUrl: doc.backgroundImage! } }, base, seconds, stage);
      ctx.restore();
    }
    if (stillKey) {
      for (; from < still; from += 1) drawElement(ctx, prepared, ordered[from], base, seconds, stage, Boolean(faded?.(ordered[from])), undefined);
      // Kept when it took a while to draw, and not while a font is still loading (its text would be kept in the stand-in font).
      const worth = performance.now() - started >= STILL_WORTH_MS && fontSet?.status !== "loading";
      let copy = worth ? (kept?.copy ?? null) : null;
      if (worth) {
        copy ??= document.createElement("canvas");
        if (copy.width !== ctx.canvas.width || copy.height !== ctx.canvas.height) { copy.width = ctx.canvas.width; copy.height = ctx.canvas.height; }
        const keep = copy.getContext("2d")!;
        keep.globalCompositeOperation = "copy";
        keep.drawImage(ctx.canvas, 0, 0);
      }
      stillCaches.set(ctx.canvas, { key: stillKey, copy });
    }
  }
  let underDrawn = !options.under;
  const drawUnder = () => {
    underDrawn = true;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    options.under!(ctx);
    ctx.restore();
  };
  for (const element of ordered.slice(from)) {
    if (!underDrawn && element.source.type !== "background") drawUnder();
    const over = element.k === "character" ? options.drawOver?.get(element.id) : undefined;
    if (over) {
      ctx.save();
      over(ctx, base.multiply(characterBoxToStage(element, seconds, live?.get(element.id))));
      ctx.restore();
      continue;
    }
    drawElement(ctx, prepared, element, base, seconds, stage, Boolean(faded?.(element)), live?.get(element.id));
  }
  if (!underDrawn) drawUnder();
  ctx.restore();
}

/**
 * Draws `frame` of the scene. `ctx` is cleared and drawn at `pixelScale` canvas pixels per stage px (the canvas is
 * stage width × pixelScale wide). `hideHidden`: leave out layers hidden with the timeline's eye (the editor does; the export does not).
 */
export function drawScene(ctx: Ctx, prepared: PreparedScene, frame: number, stage: { width: number; height: number }, pixelScale = 1, hideHidden = false) {
  drawSceneWith(ctx, prepared, stage, { seconds: frame / prepared.doc.fps, base: new DOMMatrix([pixelScale, 0, 0, pixelScale, 0, 0]), hideHidden });
}
