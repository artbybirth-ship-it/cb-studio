/**
 * Export made in the app itself (multi-core step 8): the desktop app has no render server, so its MP4, JPEG and PNG exports are made
 * on the user's own computer. Frames are drawn by frame workers (lib/scene/frameWorker.ts), several at once, exactly as the server's
 * export page draws them (public/scene-harness.html: the same sizes, the same supersampling, the same fit into the video's size);
 * the video is encoded by the computer's own H.264 encoder (the graphics chip's, where it has one: WebCodecs), the sound mixed as the
 * server mixes it (each sound from its start, for its length, at its volume) and encoded as AAC, and both written into one .mp4
 * (lib/export/mp4.ts).
 *
 * GIF as the server makes it (lib/export/gif.ts): 15 frames a second, at most 960 px, one palette for the whole animation.
 */
import { api } from "../api";
import { readNativeDoc, nativeDocUrls } from "../native/loadDoc";
import { goneFromLibrary, prepareScene } from "../scene/render";
import { toScene } from "../scene/document";
import { cleanFps, setSceneFps, sceneFps } from "../frameRate";
import { framePoolSize, payloadOf } from "../scene/framePool";
import type { FromWorker, ToWorker } from "../scene/frameWorker";
import { Mp4Writer } from "./mp4";
import { ColourCount, GifWriter } from "./gif";
import type { EditorData, Scene } from "@/types";

export type HereFormat = "mp4" | "gif" | "jpeg" | "png";
export type HereResolution = "hd" | "fullhd" | "4k";

/** Whether this app makes its exports itself: the desktop app (its own /api answers), or a browser told to ("cb-export" = "here"). */
export async function exportsHere(): Promise<boolean> {
  try { if (window.localStorage.getItem("cb-export") === "here") return true; } catch { /* storage closed */ }
  if (typeof VideoEncoder === "undefined" || typeof OffscreenCanvas === "undefined") return false;
  try {
    const response = await fetch("/api/export-mode", { cache: "no-store" });
    return response.ok && (await response.json())?.mode === "here";
  } catch { return false; }
}

// ---- Sizes, as the server's export (backend/projects/tasks.py) works them out.
const GIF_FPS = 15, GIF_MAX_EDGE = 960;
const VIDEO_SIZES: Record<HereResolution, [number, number]> = { hd: [1280, 720], fullhd: [1920, 1080], "4k": [3840, 2160] };
const even = (n: number) => n - (n % 2);
function sizesFor(project: { width: number; height: number }, format: HereFormat, resolution: HereResolution) {
  const width = even(Math.max(320, Math.round(Number(project.width) || 1920)));
  const height = even(Math.max(240, Math.round(Number(project.height) || 1080)));
  const [long, short] = VIDEO_SIZES[format === "mp4" ? resolution : "fullhd"] || VIDEO_SIZES.fullhd;
  let [finalWidth, finalHeight] = height > width ? [short, long] : [long, short];
  // GIF: at most 960 px on its longer side (_fit_within), drawn at the project's own size (no supersampling).
  if (format === "gif") {
    const k = Math.min(1, GIF_MAX_EDGE / Math.max(finalWidth, finalHeight));
    finalWidth = even(Math.max(2, Math.round(finalWidth * k))); finalHeight = even(Math.max(2, Math.round(finalHeight * k)));
  }
  const sharp = format === "jpeg" || format === "png" || (format === "mp4" && resolution !== "hd");
  // _capture_scale_for: at least the output size, supersampled up to 2× when sharp, at most about 4K pixels.
  const needed = Math.max(finalWidth / width, finalHeight / height);
  const requested = sharp ? 2 : 1;
  const memorySafe = Math.sqrt((3840 * 2160) / (width * height));
  let scale = Math.max(1, Math.min(Math.max(requested, needed), memorySafe));
  const captureWidth = even(Math.max(2, Math.round(width * scale))), captureHeight = even(Math.max(2, Math.round(height * scale)));
  scale = Math.min(captureWidth / width, captureHeight / height);
  // Fitted into the output size, the rest black (scale … force_original_aspect_ratio=decrease, pad … centred).
  const fit = Math.min(finalWidth / captureWidth, finalHeight / captureHeight);
  const w = Math.round(captureWidth * fit), h = Math.round(captureHeight * fit);
  const out = { width: finalWidth, height: finalHeight, x: Math.floor((finalWidth - w) / 2), y: Math.floor((finalHeight - h) / 2), w, h };
  return { width, height, scale, captureWidth, captureHeight, out };
}

/** The H.264 profile level for frames of this size at this frame rate (High profile). */
function avcCodec(width: number, height: number, fps: number) {
  const blocks = Math.ceil(width / 16) * Math.ceil(height / 16);
  const levels: Array<[string, number, number]> = [["1f", 108000, 3600], ["28", 245760, 8192], ["2a", 522240, 8704], ["33", 983040, 36864], ["34", 2073600, 36864]];
  const level = levels.find(([, perSecond, perFrame]) => blocks <= perFrame && blocks * fps <= perSecond) || levels[levels.length - 1];
  return `avc1.6400${level[0]}`;
}

type Job = { scenes: Scene[]; fps: number; sizes: ReturnType<typeof sizesFor> };

/** Frame workers for an export: every character's document and picture sent once, then each scene, then its frames, several at once. */
class ExportWorkers {
  private workers: Worker[] = [];
  private waiting = new Map<string, { resolve: (value: ImageBitmap | ArrayBuffer) => void; reject: (error: Error) => void }>();
  private ready: Array<(message: Extract<FromWorker, { type: "ready" }>) => void> = [];
  private sentPictures = new Set<string>();
  private version = 0;
  readonly size = framePoolSize();
  /** Time spent, for checks (window.__CBS_EXPORT_STATS__): the workers' drawing (summed over workers) and frames drawn. */
  readonly stats = { drawMs: 0, frames: 0 };

  constructor() {
    for (let index = 0; index < this.size; index += 1) {
      const worker = new Worker(new URL("../scene/frameWorker.ts", import.meta.url), { type: "module", name: `cb-export-${index + 1}` });
      worker.onmessage = (event: MessageEvent<FromWorker>) => this.heard(index, event.data);
      worker.onerror = (event) => { for (const wait of this.waiting.values()) wait.reject(new Error(event.message || "A frame worker stopped")); this.waiting.clear(); };
      this.workers.push(worker);
    }
  }
  private heard(index: number, message: FromWorker) {
    if (message.type === "ready") { this.ready[index]?.(message); return; }
    this.stats.drawMs += message.ms || 0; this.stats.frames += 1;
    const wait = this.waiting.get(message.key);
    if (!wait) { message.bitmap?.close(); return; }
    this.waiting.delete(message.key);
    if (message.bitmap) wait.resolve(message.bitmap);
    else if (message.data) wait.resolve(message.data);
    else wait.reject(new Error(message.reason || "A frame could not be drawn"));
  }
  /** The documents the page has read (all characters of the export: prepared on the page first). */
  async sendDocs() {
    for (const url of nativeDocUrls()) {
      const loaded = await readNativeDoc(url);
      if (!loaded) continue;
      const payload = await payloadOf(url, loaded);
      for (const worker of this.workers) worker.postMessage({ type: "doc", ...payload } satisfies ToWorker);
    }
  }
  /** A scene: every worker reads it; an error says what cannot be drawn. */
  async setScene(data: EditorData, duration: number, fps: number, pictures: ReadonlyMap<string, CanvasImageSource & { width: number; height: number; naturalWidth?: number; naturalHeight?: number }>) {
    const sent: Array<[string, ImageBitmap, number, number]> = [];
    for (const [url, img] of pictures) {
      if (!img || this.sentPictures.has(url)) continue;
      const bitmap = await createImageBitmap(img as ImageBitmapSource).catch(() => null);
      if (!bitmap) continue;
      this.sentPictures.add(url);
      sent.push([url, bitmap, img.naturalWidth || img.width, img.naturalHeight || img.height]);
    }
    this.version += 1;
    const version = this.version;
    const answers = await Promise.all(this.workers.map((worker, index) => new Promise<Extract<FromWorker, { type: "ready" }>>((resolve) => {
      this.ready[index] = (message) => { if (message.version === version) resolve(message); };
      worker.postMessage({ type: "scene", version, data, fps, duration, pictures: sent } satisfies ToWorker); // each worker its own copy
    })));
    const failed = answers.find((answer) => !answer.ok);
    if (failed) throw new Error(`Not drawn: ${failed.reason || "the scene could not be read"}`);
  }
  /** One frame, by worker `index`. */
  frame(index: number, message: Omit<Extract<ToWorker, { type: "frame" }>, "type" | "version" | "key">, key: string): Promise<ImageBitmap> {
    return new Promise((resolve, reject) => {
      this.waiting.set(key, { resolve: resolve as (value: ImageBitmap | ArrayBuffer) => void, reject });
      this.workers[index].postMessage({ type: "frame", version: this.version, key, ...message } satisfies ToWorker);
    });
  }
  /** One GIF frame's pixels (RGBA) or palette indices, by worker `index`. */
  frameData(index: number, message: Omit<Extract<ToWorker, { type: "frame" }>, "type" | "version" | "key">, key: string): Promise<ArrayBuffer> {
    return new Promise((resolve, reject) => {
      this.waiting.set(key, { resolve: resolve as (value: ImageBitmap | ArrayBuffer) => void, reject });
      this.workers[index].postMessage({ type: "frame", version: this.version, key, ...message } satisfies ToWorker);
    });
  }
  dispose() {
    for (const worker of this.workers) worker.terminate();
    for (const wait of this.waiting.values()) wait.reject(new Error("Export stopped"));
    this.waiting.clear();
  }
}

/** Every frame time of a scene, as the server lists them (at `fps`), and the scene frame the export page draws for each (at `drawFps`). */
function frameTimes(duration: number, fps: number, drawFps = fps) {
  const count = Math.max(1, Math.ceil(duration * fps - 0.05));
  return Array.from({ length: count }, (_, index) => {
    const time = Math.min(duration, index / fps);
    return { time, seconds: Math.floor(Math.max(0, time) * drawFps + 1e-4) / drawFps };
  });
}

/** The scene's sound, as the server mixes it: each sound from its start time, at most to the scene's end (or its own set length). */
async function mixSound(scenes: Scene[], total: number, onProgress: (fraction: number) => void): Promise<AudioBuffer> {
  const rate = 48000;
  const length = Math.max(1, Math.ceil(total * rate));
  const context = new OfflineAudioContext(2, length, rate);
  let offset = 0;
  const decoded = new Map<string, Promise<AudioBuffer | null>>();
  for (const scene of scenes) {
    const duration = Math.max(0.1, Number(scene.duration_seconds) || 0.1);
    for (const o of scene.editor_data?.objects || []) {
      if (o.type !== "audio" || !o.assetUrl) continue;
      let buffer = decoded.get(o.assetUrl);
      if (!buffer) {
        buffer = fetch(o.assetUrl).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status))))).then((bytes) => context.decodeAudioData(bytes)).catch(() => null);
        decoded.set(o.assetUrl, buffer);
      }
      const audio = await buffer;
      if (!audio) continue;
      const start = Math.max(0, Number(o.startTime) || 0);
      const volume = Math.max(0, Math.min(4, o.volume == null ? 1 : Number(o.volume)));
      let clip = Math.max(0.05, duration - start);
      if (o.actionDurationMs) clip = Math.min(clip, Math.max(0.05, Number(o.actionDurationMs) / 1000));
      const source = context.createBufferSource();
      source.buffer = audio;
      const gain = context.createGain();
      gain.gain.value = volume;
      source.connect(gain).connect(context.destination);
      source.start(offset + start, 0, clip);
    }
    offset += duration;
  }
  onProgress(0.5);
  const mixed = await context.startRendering();
  onProgress(1);
  return mixed; // silence when there is no sound, as the server's (its video always has a sound track)
}

/** Sound encoded as AAC: its chunks (times in µs, from 0) and the AudioSpecificConfig. */
async function aacOf(config: AudioEncoderConfig, left: Float32Array, right: Float32Array) {
  const chunks: Array<{ data: Uint8Array; time: number; duration: number }> = [];
  let description: Uint8Array | null = null;
  let failed: Error | null = null;
  const encoder = new AudioEncoder({
    output: (chunk, meta) => {
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      chunks.push({ data, time: chunk.timestamp, duration: chunk.duration || 0 });
      if (meta?.decoderConfig?.description && !description) description = new Uint8Array(meta.decoderConfig.description as ArrayBuffer);
    },
    error: (error) => { failed = error; },
  });
  encoder.configure(config);
  const block = 1024 * 8, rate = config.sampleRate;
  for (let at = 0; at < left.length; at += block) {
    const n = Math.min(block, left.length - at);
    const planar = new Float32Array(n * 2);
    planar.set(left.subarray(at, at + n), 0);
    planar.set(right.subarray(at, at + n), n);
    const data = new AudioData({ format: "f32-planar", sampleRate: rate, numberOfFrames: n, numberOfChannels: 2, timestamp: Math.round((at / rate) * 1e6), data: planar });
    encoder.encode(data);
    data.close();
    if (encoder.encodeQueueSize > 16) await new Promise((resolve) => encoder.addEventListener("dequeue", resolve, { once: true }));
  }
  await encoder.flush();
  encoder.close();
  if (failed) throw failed;
  if (!description || !chunks.length) return null;
  return { chunks, description: description as Uint8Array };
}

/**
 * How many samples the AAC encoder puts before the sound (its priming: 2112 with Apple's encoder; other systems' may differ): a short
 * tone is encoded and decoded again, and where it starts is found. The MP4's edit list skips them, so sound and picture line up.
 */
async function primingOf(config: AudioEncoderConfig): Promise<number> {
  const rate = config.sampleRate, at = 4096, length = at + 4096;
  const tone = new Float32Array(length);
  for (let i = at; i < length; i += 1) tone[i] = 0.5 * Math.sin((2 * Math.PI * 1000 * (i - at)) / rate);
  const encoded = await aacOf(config, tone, tone).catch(() => null);
  if (!encoded || typeof AudioDecoder === "undefined") return 0;
  const decoded: Float32Array[] = [];
  let failed = false;
  const decoder = new AudioDecoder({
    output: (data) => {
      const samples = new Float32Array(data.numberOfFrames);
      data.copyTo(samples, { planeIndex: 0, format: "f32-planar" });
      decoded.push(samples);
      data.close();
    },
    error: () => { failed = true; },
  });
  decoder.configure({ codec: config.codec, sampleRate: rate, numberOfChannels: 2, description: encoded.description });
  for (const chunk of encoded.chunks) decoder.decode(new EncodedAudioChunk({ type: "key", timestamp: chunk.time, duration: chunk.duration, data: chunk.data }));
  await decoder.flush().catch(() => { failed = true; });
  decoder.close();
  if (failed) return 0;
  // Where the tone itself first rises past the mark (its sine starts at 0), and where the decoded one does.
  let first = at;
  while (first < length && Math.abs(tone[first]) <= 0.05) first += 1;
  let index = 0;
  for (const part of decoded) {
    for (let i = 0; i < part.length; i += 1) if (Math.abs(part[i]) > 0.05) return Math.max(0, index + i - first);
    index += part.length;
  }
  return 0;
}

/** AAC of the mixed sound, and the samples at its start that only prime the decoder. */
async function encodeSound(mixed: AudioBuffer) {
  const config: AudioEncoderConfig = { codec: "mp4a.40.2", sampleRate: mixed.sampleRate, numberOfChannels: 2, bitrate: 192000 };
  if (typeof AudioEncoder === "undefined" || !(await AudioEncoder.isConfigSupported(config).catch(() => ({ supported: false }))).supported) return null;
  const left = mixed.getChannelData(0), right = mixed.getChannelData(mixed.numberOfChannels > 1 ? 1 : 0);
  const encoded = await aacOf(config, left, right);
  if (!encoded) return null;
  return { ...encoded, sampleRate: mixed.sampleRate, priming: await primingOf(config) };
}

/**
 * Makes the export: an MP4 of every scene (one after the other, as the server joins them), or a JPEG / PNG of the frame at `time` of
 * `sceneId`. `onProgress` hears 0-100.
 */
export async function exportHere(options: { projectId: string; format: HereFormat; resolution: HereResolution; time?: number; sceneId?: string; onProgress?: (percent: number) => void }): Promise<Blob> {
  const progress = (percent: number) => options.onProgress?.(Math.max(0, Math.min(100, Math.round(percent))));
  progress(1);
  const project = await api.getProject(options.projectId);
  let scenes = [...(project.scenes || [])].sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || String(a.created_at).localeCompare(String(b.created_at)));
  if (!scenes.length) throw new Error("Project has no scenes to render");
  const still = options.format === "jpeg" || options.format === "png";
  if (still) scenes = [scenes.find((s) => s.id === options.sceneId) || scenes[0]];
  const fps = cleanFps(project.fps);
  const sizes = sizesFor(project, options.format, options.resolution);
  const job: Job = { scenes, fps, sizes };
  const editorFps = sceneFps;
  setSceneFps(fps);
  // Every scene read on the page first: the characters' documents loaded (the workers get them from here), and a character the engine
  // cannot draw stops the export with the reason, as the server's does.
  const prepared = [];
  for (const scene of scenes) {
    const data = scene.editor_data || { background: "#ffffff", objects: [] };
    const made = await prepareScene(toScene(data, scene.duration_seconds));
    const missing = [...made.notDrawn.entries()].filter(([, why]) => !goneFromLibrary(why)).map(([id, why]) => `${id}: ${why}`);
    if (missing.length) { setSceneFps(editorFps); throw new Error(`Not drawn: ${missing.join("; ")}`); }
    prepared.push({ scene, data, images: made.images });
  }
  setSceneFps(editorFps);
  progress(3);
  const workers = new ExportWorkers();
  try {
    await workers.sendDocs();
    const made = still ? await makeStill(job, workers, prepared[0], options)
      : options.format === "gif" ? await makeGif(job, workers, prepared, progress) : await makeVideo(job, workers, prepared, progress);
    progress(100);
    return made;
  } finally {
    workers.dispose();
  }
}

type PreparedScene = { scene: Scene; data: EditorData; images: Map<string, HTMLImageElement> };

function frameMessage(job: Job, seconds: number) {
  const { sizes } = job;
  const shrink = sizes.out.width !== sizes.captureWidth || sizes.out.height !== sizes.captureHeight || sizes.out.w !== sizes.captureWidth;
  return {
    seconds, width: sizes.captureWidth, height: sizes.captureHeight, base: [sizes.scale, 0, 0, sizes.scale, 0, 0],
    fillStage: true, stage: { width: sizes.width, height: sizes.height }, exported: true, ...(shrink ? { out: sizes.out } : {}),
  };
}

async function makeStill(job: Job, workers: ExportWorkers, scene: PreparedScene, options: { format: HereFormat; time?: number }) {
  const duration = Math.max(0.1, Number(scene.scene.duration_seconds) || 0.1);
  await workers.setScene(scene.data, duration, job.fps, scene.images);
  const time = Math.min(duration, Math.max(0, Number(options.time) || 0));
  const bitmap = await workers.frame(0, frameMessage(job, Math.floor(time * job.fps + 1e-4) / job.fps), "still");
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0);
  bitmap.close();
  return canvas.convertToBlob(options.format === "png" ? { type: "image/png" } : { type: "image/jpeg", quality: 0.95 });
}

/**
 * The GIF, in two passes over every frame (frames are not kept: a minute at 960 px would be some 1.8 GB): first the colours are
 * counted and the palette made, then each frame is drawn again, mapped to it and written. Every scene, one after the other.
 */
async function makeGif(job: Job, workers: ExportWorkers, scenes: PreparedScene[], progress: (percent: number) => void) {
  const { sizes, fps } = job;
  const { width, height } = sizes.out;
  const COLOURS = 255;
  const lists = scenes.map((scene) => {
    const duration = Math.max(0.1, Number(scene.scene.duration_seconds) || 0.1);
    return { scene, duration, times: frameTimes(duration, GIF_FPS, fps) };
  });
  const total = lists.reduce((sum, l) => sum + l.times.length, 0) * 2;
  let done = 0;
  /** Every frame of every scene in order, `each` hearing its data; several drawn at once by the workers. */
  const pass = async (gif: { palette?: Uint8Array; colours: number }, each: (data: ArrayBuffer, list: (typeof lists)[number], i: number, start: number) => void) => {
    let start = 0;
    for (const list of lists) {
      await workers.setScene(list.scene.data, list.duration, fps, list.scene.images);
      const pending = new Map<number, Promise<ArrayBuffer>>();
      const ask = (i: number) => {
        if (i < list.times.length && !pending.has(i)) pending.set(i, workers.frameData(i % workers.size, { ...frameMessage(job, list.times[i].seconds), gif }, `gif|${gif.palette ? 2 : 1}|${start}|${i}`));
      };
      for (let i = 0; i < workers.size * 2; i += 1) ask(i);
      for (let i = 0; i < list.times.length; i += 1) {
        ask(i + workers.size * 2 - 1);
        const data = await pending.get(i)!;
        pending.delete(i);
        each(data, list, i, start);
        done += 1;
        progress(3 + (94 * done) / total);
      }
      start += list.duration;
    }
  };
  // Pass 1: the colours (the first frame whole, then what changes).
  const count = new ColourCount();
  await pass({ colours: COLOURS }, (data) => count.add(new Uint8ClampedArray(data)));
  const palette = count.palette(COLOURS);
  // Pass 2: each frame mapped to the palette, on screen until the next frame's time (in hundredths of a second, kept to the clock).
  const writer = new GifWriter(width, height, palette);
  await pass({ palette, colours: COLOURS }, (data, list, i, start) => {
    const from = start + list.times[i].time;
    const to = start + (i + 1 < list.times.length ? list.times[i + 1].time : list.duration);
    writer.add(new Uint8Array(data), Math.round(to * 100) - Math.round(from * 100));
  });
  return writer.finish();
}

async function makeVideo(job: Job, workers: ExportWorkers, scenes: PreparedScene[], progress: (percent: number) => void) {
  const { sizes, fps } = job;
  const { width, height } = sizes.out;
  const config: VideoEncoderConfig = {
    codec: avcCodec(width, height, fps), width, height, framerate: fps, avc: { format: "avc" },
    // About as sharp as the server's x264 (CRF 17) on drawn animation; flat colour costs little, so most frames use far less.
    bitrate: Math.min(80e6, Math.round(width * height * fps * 0.2)), bitrateMode: "variable", latencyMode: "quality",
    hardwareAcceleration: "prefer-hardware",
  };
  if (!(await VideoEncoder.isConfigSupported(config).catch(() => ({ supported: false }))).supported) {
    config.hardwareAcceleration = "no-preference";
    if (!(await VideoEncoder.isConfigSupported(config).catch(() => ({ supported: false }))).supported) throw new Error("This computer cannot encode H.264 video here");
  }
  const stats = Object.assign(workers.stats, { hardware: config.hardwareAcceleration, codec: config.codec, waitFramesMs: 0, encodeCallMs: 0, waitEncoderMs: 0, started: performance.now(), framesDoneMs: 0 });
  (globalThis as { __CBS_EXPORT_STATS__?: unknown }).__CBS_EXPORT_STATS__ = stats;
  const TIMESCALE = 90000;
  const units = (microseconds: number) => Math.round((microseconds * TIMESCALE) / 1e6);
  const samples: Array<{ data: Uint8Array; time: number; duration: number; key: boolean }> = [];
  let avcC: Uint8Array | null = null;
  let failed: Error | null = null;
  const encoder = new VideoEncoder({
    output: (chunk, meta) => {
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      samples.push({ data, time: units(chunk.timestamp), duration: units(chunk.duration || 1e6 / fps), key: chunk.type === "key" });
      if (meta?.decoderConfig?.description && !avcC) avcC = new Uint8Array(meta.decoderConfig.description as ArrayBuffer);
    },
    error: (error) => { failed = error; },
  });
  encoder.configure(config);

  const total = scenes.reduce((sum, s) => sum + frameTimes(Math.max(0.1, Number(s.scene.duration_seconds) || 0.1), fps).length, 0);
  let done = 0, start = 0;
  for (const scene of scenes) {
    const duration = Math.max(0.1, Number(scene.scene.duration_seconds) || 0.1);
    await workers.setScene(scene.data, duration, fps, scene.images);
    const times = frameTimes(duration, fps);
    // Each worker drawing one frame and with one more to go; frames go to the encoder in order.
    const pending = new Map<number, Promise<ImageBitmap>>();
    const ask = (i: number) => { if (i < times.length && !pending.has(i)) pending.set(i, workers.frame(i % workers.size, frameMessage(job, times[i].seconds), `${start}|${i}`)); };
    for (let i = 0; i < workers.size * 2; i += 1) ask(i);
    for (let i = 0; i < times.length; i += 1) {
      ask(i + workers.size * 2 - 1);
      let t = performance.now();
      const bitmap = await pending.get(i)!;
      stats.waitFramesMs += performance.now() - t;
      pending.delete(i);
      if (failed) throw failed;
      const from = start + times[i].time;
      const to = start + (i + 1 < times.length ? times[i + 1].time : duration);
      t = performance.now();
      const frame = new VideoFrame(bitmap, { timestamp: Math.round(from * 1e6), duration: Math.max(1, Math.round((to - from) * 1e6)) });
      bitmap.close();
      encoder.encode(frame, { keyFrame: (done % (fps * 2)) === 0 });
      frame.close();
      stats.encodeCallMs += performance.now() - t;
      done += 1;
      progress(3 + (85 * done) / total);
      t = performance.now();
      if (encoder.encodeQueueSize > 6) await new Promise((resolve) => encoder.addEventListener("dequeue", resolve, { once: true }));
      stats.waitEncoderMs += performance.now() - t;
    }
    start += duration;
  }
  await encoder.flush();
  encoder.close();
  stats.framesDoneMs = performance.now() - stats.started;
  lastSummary = exportSummary(stats, workers.size);
  console.info(`[CB export] ${width}x${height} ${lastSummary}`, stats);
  if (failed) throw failed;
  if (!avcC || !samples.length) throw new Error("The video encoder gave no frames");

  // Sound: every scene's, one after the other.
  const mixed = await mixSound(scenes.map((s) => s.scene), start, (fraction) => progress(88 + 6 * fraction));
  const sound = await encodeSound(mixed);
  // A video whose scenes have sound is never made without it: this computer's app cannot encode AAC (an app update fixes that).
  const hasSound = scenes.some((s) => (s.scene.editor_data?.objects || []).some((o) => o.type === "audio" && o.assetUrl));
  if (!sound && hasSound) throw new Error("This version of the app cannot encode the sound for MP4 on this Mac. Please update the app (CharacterBazaar Studio › Check for Updates…).");
  progress(97);

  const writer = new Mp4Writer();
  const video = writer.addVideoTrack(width, height, TIMESCALE, avcC);
  for (const s of samples) writer.addSample(video, s.data, s.time, s.duration, s.key);
  if (sound) {
    const first = sound.chunks[0].time;
    const track = writer.addAudioTrack(sound.sampleRate, 2, sound.description, sound.priming);
    for (const c of sound.chunks) writer.addSample(track, c.data, Math.round(((c.time - first) * sound.sampleRate) / 1e6), Math.round((c.duration * sound.sampleRate) / 1e6) || 1024);
  }
  progress(100);
  return writer.finish();
}

let lastSummary = "";
/** One line on where the last MP4's time went: waiting for drawn frames (drawing is slow) or for the encoder (encoding is slow). */
const exportSummary = (s: { frames: number; drawMs: number; waitFramesMs: number; encodeCallMs: number; waitEncoderMs: number; framesDoneMs: number; hardware?: string }, workers: number) => {
  const total = Math.max(1, s.framesDoneMs);
  const share = (ms: number) => `${Math.round((100 * ms) / total)}%`;
  const fps = s.frames / (total / 1000);
  return `${s.frames} frames in ${(total / 1000).toFixed(1)} s (${fps.toFixed(fps < 10 ? 1 : 0)} frames/s) · waiting for drawing ${share(s.waitFramesMs)} · waiting for encoder ${share(s.encodeCallMs + s.waitEncoderMs)} · ${s.hardware === "prefer-hardware" ? "hardware" : "system-chosen"} encoder · ${workers} drawing workers, ${(s.drawMs / Math.max(1, s.frames)).toFixed(0)} ms a frame`;
};
/** The last MP4 export's timing line (empty before the first). */
export const lastExportSummary = () => lastSummary;

// For checks (tools/stage-c): an export made here without the Save window.
if (typeof window !== "undefined") (window as unknown as { __CBS_EXPORT_HERE__?: typeof exportHere }).__CBS_EXPORT_HERE__ = exportHere;
