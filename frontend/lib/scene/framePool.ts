/**
 * Frame workers on the page's side (multi-core steps 2-4). While the scene plays, frames ahead of the playhead are drawn by workers
 * (lib/scene/frameWorker.ts), each on its own processor core, with the same engine and the same data the editor draws with; the editor
 * shows a finished picture when there is one for the frame and view on screen, and draws the frame itself when there is not. When the
 * editor is idle, the frames from the playhead on are drawn ahead, so playback starts on finished pictures.
 *
 * Nothing is drawn differently: a worker that cannot draw the scene as the page does (a character, a picture or a font it cannot get)
 * says so, and the editor then draws every frame itself, as before.
 */
import type { EditorData } from "@/types";
import { nativeDocUrls, readNativeDoc, type NativeLoaded } from "../native/loadDoc";
import type { PlaySpan } from "../playbackClock";
import type { DocPayload, FromWorker, ToWorker } from "./frameWorker";

/** What a frame is drawn for: the canvas's size and the stage's place on it (drawSceneWith's base), as StageCanvas draws it. */
export type FrameView = { width: number; height: number; base: number[]; fillStage: boolean; stage: { width: number; height: number } };

/** Workers: the processor's cores, less two kept for the editor itself and the browser (at most four, at least one). */
export const framePoolSize = () => Math.max(1, Math.min(4, (typeof navigator !== "undefined" ? navigator.hardwareConcurrency || 4 : 4) - 2));

type Picture = CanvasImageSource & { width: number; height: number; naturalWidth?: number; naturalHeight?: number };

/** A document's library as sent: whatever adds to it (an imported library, lib/native/library.ts) sends it again. */
const signatureOf = (loaded: NativeLoaded) => `${loaded.doc.symbols.size}|${loaded.doc.bitmaps.size}|${loaded.renderer.assets.images.size}|${Object.keys(loaded.doc.brushes).length}`;

/** A read document as a worker can take it: all symbols, pictures as decoded, art brushes as the page drew them (a worker cannot read SVG). */
export async function payloadOf(url: string, loaded: NativeLoaded): Promise<DocPayload> {
  const { doc, renderer } = loaded;
  const images: Array<[string, ImageBitmap]> = [];
  for (const [name, image] of renderer.assets.images) {
    images.push([name, image instanceof ImageBitmap ? image : await createImageBitmap(image as ImageBitmapSource)]);
  }
  const brushes: DocPayload["brushes"] = [];
  const brushImages = (renderer as unknown as { brushImages: Map<string, HTMLImageElement> }).brushImages;
  for (const [id, img] of brushImages) {
    const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
    if (!w || !h) continue;
    // Four times its own size: a brush is drawn stretched along a line, sharp at any zoom the editor is used at.
    const canvas = document.createElement("canvas");
    canvas.width = Math.min(4096, Math.ceil(w * 4)); canvas.height = Math.min(4096, Math.ceil(h * 4));
    canvas.getContext("2d")?.drawImage(img, 0, 0, canvas.width, canvas.height);
    brushes.push([id, await createImageBitmap(canvas), w, h]);
  }
  const bitmaps = new Map([...doc.bitmaps].map(([name, item]) => [name, { ...item, data: undefined }]));
  return { url, doc: { ...doc, symbols: new Map(doc.symbols), bitmaps, binData: new Map() }, images, brushes };
}

export class FramePool {
  private workers: Worker[] = [];
  private inFlight: number[] = [];
  private sentDocs = new Map<string, string>();
  private sentPictures = new Set<string>();
  private version = 0;
  private ready = new Set<number>();
  private failed = "";
  private frames = new Map<string, ImageBitmap>();
  private asked = new Map<string, number>();
  private shown: { key: string; bitmap: ImageBitmap } | null = null;
  private view = "";
  private syncing = false;
  private again = false;
  private lastData: EditorData | null = null;
  private lastFps = 0;
  private want: { data: EditorData; fps: number; pictures: ReadonlyMap<string, Picture> } | null = null;
  private wanted: { from: number; view: FrameView; span: PlaySpan; fps: number; playing: boolean } | null = null;
  /** While playing: when playback started, and when each frame asked for came back (the workers' pace). */
  private playStart = 0;
  private arrivals: number[] = [];
  private gaveUp = false;
  /** A worker's time per frame (a running average, from its last few) and how many frames it is from. */
  private frameMs = 0;
  private frameMsCount = 0;
  private disposed = false;
  /** For checks: frames shown from workers, frames the page drew itself, the workers' drawing time, frames shown late or waited for. */
  readonly stats = { fromWorkers: 0, drawnHere: 0, workerMs: 0, workerFrames: 0, late: 0, waited: 0 };

  constructor(readonly size = framePoolSize()) {}

  /** Whether every worker has the scene as it is now and can draw it. */
  get usable() { return !this.disposed && this.workers.length > 0 && !this.failed && this.ready.size === this.workers.length; }
  /**
   * Whether the workers fall behind playback: canvases are drawn by the browser's one graphics thread, so a scene that keeps it busy
   * all the time (some 40 characters at screen sharpness on an M1 Max) gains nothing from more canvases, and the editor's own canvas waits
   * behind theirs. Known from the workers' time per frame, or over the first second and a bit of playback (fewer than three in four of
   * the frames played came back).
   */
  get struggling() { return this.gaveUp; }
  /** Why the workers cannot draw the scene ("" when they can or are getting it). */
  get reason() { return this.failed; }

  private start() {
    if (this.workers.length || this.disposed) return;
    for (let index = 0; index < this.size; index += 1) {
      const worker = new Worker(new URL("./frameWorker.ts", import.meta.url), { type: "module", name: `cb-frames-${index + 1}` });
      worker.onmessage = (event: MessageEvent<FromWorker>) => this.heard(index, event.data);
      worker.onerror = (event) => { this.failed ||= `frame worker: ${event.message || "failed"}`; };
      this.workers.push(worker);
      this.inFlight.push(0);
    }
  }

  /** The scene as it is now (after every edit): workers get what changed. Pictures: the page's decoded pictures by address. */
  sync(data: EditorData, fps: number, pictures: ReadonlyMap<string, Picture>) {
    if (data === this.lastData && fps === this.lastFps) return;
    this.want = { data, fps, pictures };
    if (this.syncing) { this.again = true; return; }
    this.syncing = true;
    void this.send().catch((error) => { this.failed = String(error?.message || error); }).finally(() => {
      this.syncing = false;
      if (this.again && this.want) { this.again = false; const { data: d, fps: f, pictures: p } = this.want; this.sync(d, f, p); }
    });
  }

  private async send() {
    this.start();
    const want = this.want!;
    for (const url of nativeDocUrls()) {
      const loaded = await readNativeDoc(url);
      if (!loaded || this.disposed) continue;
      const signature = signatureOf(loaded);
      if (this.sentDocs.get(url) === signature) continue;
      const payload = await payloadOf(url, loaded);
      this.sentDocs.set(url, signature);
      for (const worker of this.workers) worker.postMessage({ type: "doc", ...payload } satisfies ToWorker);
    }
    const pictures: Array<[string, ImageBitmap, number, number]> = [];
    for (const [url, img] of want.pictures) {
      if (!img || this.sentPictures.has(url)) continue;
      const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
      const bitmap = await createImageBitmap(img as ImageBitmapSource).catch(() => null);
      if (!bitmap) continue;
      this.sentPictures.add(url);
      pictures.push([url, bitmap, w, h]);
    }
    if (this.disposed) return;
    this.version += 1;
    this.ready.clear();
    this.failed = "";
    this.dropFrames();
    this.lastData = want.data;
    this.lastFps = want.fps;
    for (const worker of this.workers) worker.postMessage({ type: "scene", version: this.version, data: want.data, fps: want.fps, pictures } satisfies ToWorker);
  }

  private heard(index: number, message: FromWorker) {
    if (message.type === "ready") {
      if (message.version !== this.version) return;
      if (message.ok) this.ready.add(index); else this.failed = message.reason || "the worker cannot draw this scene";
      this.pump();
      return;
    }
    this.inFlight[index] = Math.max(0, this.inFlight[index] - 1);
    const wanted = this.asked.get(message.key) === index;
    if (wanted) this.asked.delete(message.key);
    if (message.bitmap) {
      if (wanted && this.wanted?.playing) this.arrivals.push(performance.now());
      this.frameMs = this.frameMsCount ? this.frameMs * 0.75 + message.ms * 0.25 : message.ms;
      this.frameMsCount += 1;
      if (wanted && message.version === this.version) {
        this.frames.set(message.key, message.bitmap);
        this.stats.workerMs += message.ms;
        this.stats.workerFrames += 1;
      } else message.bitmap.close();
    }
    this.pump();
  }

  private keyOf(frame: number) { return `${this.version}|${this.view}|${frame}`; }
  private setView(view: FrameView) {
    const key = JSON.stringify(view);
    if (key !== this.view) { this.view = key; this.dropFrames(); }
  }
  private dropFrames() {
    for (const bitmap of this.frames.values()) bitmap.close();
    this.frames.clear();
    this.asked.clear();
  }

  /**
   * The finished picture of `frame` for this view of the scene `data` (as last synced). While playing, when a worker is still drawing it:
   * the latest finished frame before it (a scene too heavy for the workers to keep up with plays on at the frames they finish, never
   * holding the editor up), or "wait" (the picture on screen stays; the next one comes from a worker). Null: the page draws the frame
   * itself. The picture given stays the caller's to draw until the next.
   */
  take(frame: number, view: FrameView, data: EditorData, playing: boolean): ImageBitmap | "wait" | null {
    if (!this.usable || this.gaveUp || data !== this.lastData) return null;
    this.setView(view);
    const key = this.keyOf(frame);
    if (this.shown?.key === key) return this.shown.bitmap;
    let found = this.frames.get(key) ? key : "";
    if (!found && playing && this.asked.has(key)) {
      let best = -1;
      for (const other of this.frames.keys()) {
        const at = Number(other.slice(other.lastIndexOf("|") + 1));
        if (at < frame && at > best && frame - at <= 12) { best = at; found = other; }
      }
      if (!found) return "wait";
      this.stats.late += 1;
    }
    if (!found) return null;
    const bitmap = this.frames.get(found)!;
    this.frames.delete(found);
    this.shown?.bitmap.close();
    this.shown = { key: found, bitmap };
    return bitmap;
  }

  /** Workers draw the frames from `from` on (as many as they keep ahead), in playback order; frames no longer ahead are let go. */
  ahead(from: number, view: FrameView, span: PlaySpan, fps: number, playing: boolean) {
    const now = performance.now();
    // Measured from when playback starts with the workers ready (while they get the scene, the page draws it).
    if (playing && (!this.wanted?.playing || !this.usable)) { this.playStart = now; this.arrivals = []; }
    this.wanted = { from, view, span, fps, playing };
    // All the workers together draw fewer frames a second than the scene plays (four frames' times known, also from drawing ahead
    // while the editor rests): the page draws, before playback is held up.
    if (this.frameMsCount >= 4 && this.frameMs / this.size > 0.8 * (1000 / fps)) this.gaveUp = true;
    if (playing && !this.gaveUp && now - this.playStart > 1300) {
      const window = 1200;
      this.arrivals = this.arrivals.filter((at) => now - at <= window);
      if (this.arrivals.length < 0.75 * fps * (window / 1000)) this.gaveUp = true;
    }
    this.pump();
  }

  private pump() {
    const wanted = this.wanted;
    if (!wanted || !this.usable || this.gaveUp) return;
    this.setView(wanted.view);
    const { from, view, span, fps } = wanted;
    const count = this.size * 2; // each worker drawing one and with one to go
    const order: number[] = [];
    for (let i = 0; i < count; i += 1) {
      let frame = from + i;
      if (frame > span.last) { if (!span.loop || span.last <= 0) break; frame %= span.last + 1; }
      if (!order.includes(frame)) order.push(frame);
    }
    const keep = new Set(order.map((frame) => this.keyOf(frame)));
    for (const [key, bitmap] of this.frames) if (!keep.has(key)) { bitmap.close(); this.frames.delete(key); }
    for (const frame of order) {
      const key = this.keyOf(frame);
      if (this.frames.has(key) || this.asked.has(key)) continue;
      let index = 0;
      for (let i = 1; i < this.workers.length; i += 1) if (this.inFlight[i] < this.inFlight[index]) index = i;
      if (this.inFlight[index] >= 2) break;
      this.inFlight[index] += 1;
      this.asked.set(key, index);
      this.workers[index].postMessage({ type: "frame", version: this.version, key, seconds: frame / fps, ...view } satisfies ToWorker);
    }
  }

  dispose() {
    this.disposed = true;
    this.dropFrames();
    this.shown?.bitmap.close();
    this.shown = null;
    for (const worker of this.workers) worker.terminate();
    this.workers = [];
  }
}
