/// <reference lib="webworker" />
/**
 * A frame worker (multi-core steps 2-4): draws whole frames of the scene on its own processor core, with the same engine the editor
 * draws with (lib/scene/render.ts), while the scene plays. The editor shows the finished pictures (lib/scene/framePool.ts).
 *
 * A worker has no page: what the engine asks of one is stood in for here. Canvases are OffscreenCanvases; fonts are the worker's own
 * (self.fonts, loaded from the same font files the page uses); pictures and the characters' Animate documents come from the page,
 * already read (a worker cannot read the .fla's XML), so both draw from the same data.
 */
import type { EditorData } from "@/types";
import { toScene } from "./document";
import { drawSceneWith, goneFromLibrary, prepareScene, type PreparedScene } from "./render";
import { inLayerSpan } from "../layerRows";
import { setSceneFps } from "../frameRate";
import { primeNativeDoc } from "../native/loadDoc";
import { NativeRenderer } from "../native/render";
import { GOOGLE_FONTS_HREF, fontCss } from "../fonts";
import { toPalette } from "../export/gif";
import type { FlaDocument } from "../fla/xfl";

type Scope = DedicatedWorkerGlobalScope & { fonts: FontFaceSet };
const scope = self as unknown as Scope;

// ---- What the engine asks of the page.
const makeCanvas = () => {
  const canvas = new OffscreenCanvas(1, 1) as OffscreenCanvas & { toBlob?: (done: (blob: Blob | null) => void, type?: string, quality?: number) => void; style?: object };
  canvas.toBlob = (done, type, quality) => { canvas.convertToBlob({ type, quality }).then(done, () => done(null)); };
  canvas.style = {};
  return canvas;
};
(globalThis as unknown as { document: unknown }).document = {
  createElement: (tag: string) => { if (tag === "canvas") return makeCanvas(); throw new Error(`frame worker: no <${tag}>`); },
  fonts: scope.fonts,
};


export type DocPayload = { url: string; doc: FlaDocument; images: Array<[string, ImageBitmap]>; brushes: Array<[string, ImageBitmap, number, number]> };
export type ToWorker =
  | ({ type: "doc" } & DocPayload)
  | { type: "scene"; version: number; data: EditorData; fps: number; pictures: Array<[string, ImageBitmap, number, number]>; duration?: number }
  | { type: "frame"; version: number; key: string; seconds: number; width: number; height: number; base: number[]; fillStage: boolean; stage: { width: number; height: number };
      /** An export's frame (lib/export/exportHere.ts): drawn as the export page draws it (scene-harness.html drawScene), not as the editor shows it. */
      exported?: boolean;
      /** Then shrunk (smoothly) into a picture of width × height, at x, y as w × h (the rest black), as the server's export fits it. */
      out?: { width: number; height: number; x: number; y: number; w: number; h: number };
      /** A GIF's frame (lib/export/gif.ts): its pixels handed back (RGBA), or with a palette, its palette indices (dithered). */
      gif?: { palette?: Uint8Array; colours: number } };
export type FromWorker =
  | { type: "ready"; version: number; ok: boolean; reason?: string }
  | { type: "frame"; version: number; key: string; bitmap: ImageBitmap | null; ms: number; reason?: string; data?: ArrayBuffer };

/** Pictures by address, from the page as it decoded them (lib/scene/render.ts loadImage takes these in a worker). */
const pictures = (globalThis as unknown as { __CBS_PICTURES__: Map<string, ImageBitmap> }).__CBS_PICTURES__ = new Map();

let prepared: PreparedScene | null = null;
let version = -1;
let canvas: OffscreenCanvas | null = null;
/** Each colour's palette match, kept for the GIF's palette (the same colours come back frame after frame). */
let matches: { palette: Uint8Array; cache: Map<number, number> } | null = null;
const paletteMatches = (palette: Uint8Array) => {
  if (!matches || matches.palette.length !== palette.length || matches.palette.some((v, i) => v !== palette[i])) matches = { palette, cache: new Map() };
  return matches.cache;
};
let small: OffscreenCanvas | null = null;
const warm = new WeakMap<PreparedScene, string>();

// ---- Fonts: the page's font list (lib/fonts GOOGLE_FONTS_HREF) read as @font-face rules, each family loaded when a text needs it.
let fontRules: Promise<Array<{ family: string; src: string; descriptors: FontFaceDescriptors }>> | null = null;
const loadedFaces = new Set<string>();
async function fontsFor(data: EditorData) {
  const texts = (data.objects || []).filter((o) => o.type === "text");
  if (!texts.length) return;
  fontRules ??= fetch(GOOGLE_FONTS_HREF).then((r) => (r.ok ? r.text() : "")).catch(() => "").then((css) => [...css.matchAll(/@font-face\s*{([^}]*)}/g)].flatMap((m) => {
    const block = m[1], get = (name: string) => block.match(new RegExp(`${name}\\s*:\\s*([^;]+);`))?.[1]?.trim();
    const family = get("font-family")?.replace(/^['"]|['"]$/g, ""), src = get("src");
    if (!family || !src) return [];
    const descriptors: FontFaceDescriptors = { style: get("font-style") || "normal", weight: get("font-weight") || "400" };
    const range = get("unicode-range");
    if (range) descriptors.unicodeRange = range;
    return [{ family, src, descriptors }];
  }));
  const rules = await fontRules;
  const jobs: Promise<unknown>[] = [];
  for (const o of texts) {
    // An uploaded font file.
    if (o.fontUrl && o.fontFamily && !loadedFaces.has(`url|${o.fontUrl}`)) {
      loadedFaces.add(`url|${o.fontUrl}`);
      const face = new FontFace(o.fontFamily, `url(${JSON.stringify(new URL(o.fontUrl, location.origin).toString())})`, { weight: String(o.fontWeight ?? 400), style: o.fontStyle || "normal" });
      scope.fonts.add(face);
      jobs.push(face.load().catch(() => undefined));
    }
    // The families the text asks for (its font list, as the page's CSS names them).
    const families = fontCss(o.fontFamily).split(",").map((f) => f.trim().replace(/^['"]|['"]$/g, ""));
    for (const rule of rules) {
      if (!families.includes(rule.family)) continue;
      const id = `${rule.family}|${rule.src}|${rule.descriptors.style}|${rule.descriptors.weight}`;
      if (loadedFaces.has(id)) continue;
      loadedFaces.add(id);
      scope.fonts.add(new FontFace(rule.family, rule.src, rule.descriptors));
    }
    const weight = o.fontWeight ?? 800, style = o.fontStyle || "normal";
    jobs.push(scope.fonts.load(`${style} ${weight} ${Number(o.fontSize || 52)}px ${fontCss(o.fontFamily)}`).catch(() => undefined));
  }
  await Promise.all(jobs);
}

/** A character's Animate document as the page read it, used as this worker's own (frames then draw it as the page does). */
async function setDoc(sent: Extract<ToWorker, { type: "doc" }>) {
  const images = new Map(sent.images);
  const brushes = new Map(sent.brushes.map(([id, bitmap, width, height]) => [id, Object.assign(bitmap, { naturalWidth: width, naturalHeight: height })] as const));
  const renderer = new NativeRenderer(sent.doc, { images: images as never, brushes: brushes as never });
  await renderer.loadBrushes();
  primeNativeDoc(sent.url, { doc: sent.doc, renderer });
}

async function setScene(message: Extract<ToWorker, { type: "scene" }>) {
  version = message.version;
  prepared = null;
  setSceneFps(message.fps);
  for (const [url, bitmap, width, height] of message.pictures) pictures.set(url, Object.assign(bitmap, { naturalWidth: width, naturalHeight: height }));
  await fontsFor(message.data);
  const made = await prepareScene(toScene(message.data, message.duration));
  if (message.version !== version) return; // a newer scene came meanwhile
  prepared = made;
  const missing = [...made.notDrawn.entries()].filter(([, why]) => !goneFromLibrary(why)).map(([id, why]) => `${id}: ${why}`);
  // A picture the worker could not get would be left out silently: the page draws such a scene itself.
  const scene = made.doc;
  const urls = [scene.backgroundImage, ...scene.layers.flatMap((layer) => layer.spans.flatMap((span) => span.elements))
    .filter((element) => element.k === "bitmap").map((element) => element.source.assetUrl)].filter((url): url is string => Boolean(url));
  for (const url of urls) if (!made.images.get(url)) missing.push(`picture ${url}`);
  scope.postMessage({ type: "ready", version, ok: !missing.length, reason: missing.join("; ") } satisfies FromWorker);
}

function drawFrame(message: Extract<ToWorker, { type: "frame" }>) {
  if (!prepared || message.version !== version) {
    scope.postMessage({ type: "frame", version: message.version, key: message.key, bitmap: null, ms: 0, reason: "not ready" } satisfies FromWorker);
    return;
  }
  canvas ??= new OffscreenCanvas(1, 1);
  if (canvas.width !== message.width || canvas.height !== message.height) { canvas.width = message.width; canvas.height = message.height; }
  // On the graphics processor, as the editor's own canvas (drawn on the processor's cores instead, a frame of the stage at screen
  // sharpness takes several times as long).
  const ctx = canvas.getContext("2d")! as unknown as CanvasRenderingContext2D;
  const seconds = message.seconds;
  // What the editor's canvas draws while the scene plays (StageCanvas engineDrawRef): the same options, nothing being edited.
  const draw = () => drawSceneWith(ctx, prepared!, message.stage, message.exported
    ? { seconds, base: new DOMMatrix(message.base), hideHidden: false }
    : { seconds, shows: (element) => inLayerSpan(element.source, seconds), base: new DOMMatrix(message.base), hideHidden: true, fillStage: message.fillStage });
  // The first frames a canvas draws (a new scene, a new size) are smoothed a little differently along some edges from the page's own
  // canvas (Chrome settles a canvas after a few frames): three frames are drawn and let go first, so every frame shown matches the page's.
  const warmKey = `${message.width}x${message.height}`;
  if (warm.get(prepared) !== warmKey) { warm.set(prepared, warmKey); for (let i = 0; i < 3; i += 1) { draw(); canvas.transferToImageBitmap().close(); } }
  const started = performance.now();
  draw();
  let bitmap: ImageBitmap;
  const out = message.out;
  if (message.gif) {
    // A GIF's frame: pixels (or palette indices) instead of a picture.
    let source: OffscreenCanvas = canvas;
    if (out) {
      small ??= new OffscreenCanvas(1, 1);
      if (small.width !== out.width || small.height !== out.height) { small.width = out.width; small.height = out.height; }
      const shrink = small.getContext("2d")! as unknown as CanvasRenderingContext2D;
      shrink.fillStyle = "#000000";
      shrink.fillRect(0, 0, out.width, out.height);
      shrink.imageSmoothingEnabled = true;
      shrink.imageSmoothingQuality = "high";
      shrink.drawImage(canvas, out.x, out.y, out.w, out.h);
      source = small;
    }
    const pixels = (source.getContext("2d")! as unknown as CanvasRenderingContext2D).getImageData(0, 0, source.width, source.height).data;
    const data = message.gif.palette ? toPalette(pixels, source.width, source.height, message.gif.palette, message.gif.colours, paletteMatches(message.gif.palette)).buffer : pixels.buffer;
    scope.postMessage({ type: "frame", version, key: message.key, bitmap: null, ms: performance.now() - started, data: data as ArrayBuffer } satisfies FromWorker, [data as ArrayBuffer]);
    return;
  }
  if (out) {
    small ??= new OffscreenCanvas(1, 1);
    if (small.width !== out.width || small.height !== out.height) { small.width = out.width; small.height = out.height; }
    const shrink = small.getContext("2d")! as unknown as CanvasRenderingContext2D;
    shrink.fillStyle = "#000000";
    shrink.fillRect(0, 0, out.width, out.height);
    shrink.imageSmoothingEnabled = true;
    shrink.imageSmoothingQuality = "high";
    shrink.drawImage(canvas, out.x, out.y, out.w, out.h);
    bitmap = small.transferToImageBitmap();
  } else bitmap = canvas.transferToImageBitmap();
  scope.postMessage({ type: "frame", version, key: message.key, bitmap, ms: performance.now() - started } satisfies FromWorker, [bitmap]);
}

// Documents and scenes in the order sent (a scene needs the documents sent before it); frames at once (for the scene ready now).
let queue: Promise<unknown> = Promise.resolve();
scope.onmessage = (event: MessageEvent<ToWorker>) => {
  const message = event.data;
  if (message.type === "doc") queue = queue.then(() => setDoc(message)).catch(() => undefined);
  else if (message.type === "scene") {
    version = message.version; // frames of older scenes are refused from now on
    prepared = null;
    queue = queue.then(() => setScene(message)).catch((error) => scope.postMessage({ type: "ready", version: message.version, ok: false, reason: String(error?.message || error) } satisfies FromWorker));
  } else if (message.type === "frame") {
    try { drawFrame(message); } catch (error) { scope.postMessage({ type: "frame", version: message.version, key: message.key, bitmap: null, ms: 0, reason: String((error as Error)?.message || error) } satisfies FromWorker); }
  }
};
