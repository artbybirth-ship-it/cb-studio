/**
 * The Library's preview of a symbol, and its Play button. A symbol with movement of its own (lips that talk, a blink) plays that. Most
 * parts of a character are one still picture that only moves in the pose (an arm): those play the pose, the part as it is and the rest of
 * the character faded, so a left arm can be told from a right one.
 */
import type { Timeline } from "../fla/xfl";
import type { NativeRenderer } from "./render";

export type SymbolPlayer = {
  /** 1: nothing moves. */
  frames: number;
  fps: number;
  /** "self": its own movement; "pose": how it moves in what holds it; "still". */
  kind: "self" | "pose" | "still";
  draw: (canvas: HTMLCanvasElement, frame: number) => void;
};
type Box = { x0: number; y0: number; x1: number; y1: number };

const drawnLayers = (timeline: Timeline) => timeline.layers.filter((layer) => layer.type !== "folder" && layer.type !== "guide");
const layerMoves = (layer: Timeline["layers"][number]) => layer.frames.length > 1 || layer.frames.some((key) => Boolean(key.tween));
const layerHolds = (layer: Timeline["layers"][number], item: string) => layer.frames.some((key) => key.elements.some((el) => el.k === "instance" && el.item === item));

/** Whether anything inside the symbol moves while its own timeline plays. */
export function movesItself(timelineOf: (item: string) => Timeline | undefined, item: string, seen: ReadonlySet<string> = new Set()): boolean {
  const timeline = timelineOf(item);
  if (!timeline || timeline.length < 2 || seen.has(item)) return false;
  const inside = new Set(seen).add(item);
  return drawnLayers(timeline).some((layer) => layerMoves(layer)
    || layer.frames.some((key) => key.elements.some((el) => el.k === "instance" && el.loop !== "single frame" && movesItself(timelineOf, el.item, inside))));
}

/** The symbols from `from` down to `item` (the shortest way; both included), or null when it is not in there. */
export function wayTo(timelineOf: (item: string) => Timeline | undefined, from: string, item: string): string[] | null {
  if (from === item) return [item];
  const cameFrom = new Map<string, string>([[from, ""]]), queue = [from];
  for (let at = queue.shift(); at != null; at = queue.shift()) {
    for (const layer of timelineOf(at)?.layers ?? []) for (const key of layer.frames) for (const el of key.elements) {
      if (el.k !== "instance" || cameFrom.has(el.item)) continue;
      cameFrom.set(el.item, at);
      if (el.item !== item) { queue.push(el.item); continue; }
      const way = [item];
      for (let up = cameFrom.get(item); up; up = cameFrom.get(up)) way.unshift(up);
      return way;
    }
  }
  return null;
}

/** What to play for a part that does not move by itself: the nearest symbol on the way down to it in which it (or what holds it) moves, and the symbols from
 * there down to the part. */
export function movesIn(timelineOf: (item: string) => Timeline | undefined, way: readonly string[]): string[] | null {
  for (let k = way.length - 1; k > 0; k -= 1) {
    const timeline = timelineOf(way[k - 1]);
    if (timeline && timeline.length > 1 && drawnLayers(timeline).some((layer) => layerHolds(layer, way[k]) && layerMoves(layer))) return way.slice(k - 1);
  }
  return null;
}

/** The timeline with only the layers that hold `part` (and the masks over them) drawn. */
function onlyPart(timeline: Timeline, part: string): Timeline {
  const kept = new Set<number>();
  timeline.layers.forEach((layer, i) => {
    if (!layerHolds(layer, part)) return;
    for (let at: number | null = i, guard = 0; at != null && guard < 30; at = timeline.layers[at]?.parent ?? null, guard += 1) kept.add(at);
  });
  // On its own layer, without what else is drawn there.
  const only = (layer: Timeline["layers"][number]) => ({ ...layer, frames: layer.frames.map((key) => ({ ...key, elements: key.elements.filter((el) => el.k === "instance" && el.item === part) })) });
  return { ...timeline, layers: timeline.layers.map((layer, i) => (!kept.has(i) ? { ...layer, off: true } : layerHolds(layer, part) && layer.type !== "mask" ? only(layer) : layer)) };
}

const SCRATCH = 700, SCALE = 0.2;
let scratch: OffscreenCanvas | null = null;
/** Where the ink lies over a few of the frames, so the preview stays still while it plays. */
function inkOver(frames: number, draw: (ctx: CanvasRenderingContext2D, frame: number) => void): Box | null {
  scratch ??= new OffscreenCanvas(SCRATCH, SCRATCH);
  const ctx = scratch.getContext("2d", { willReadFrequently: true })!;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, SCRATCH, SCRATCH);
  const steps = Math.min(8, frames);
  // All on one canvas: the box of everything drawn.
  for (let k = 0; k < steps; k += 1) {
    ctx.setTransform(SCALE, 0, 0, SCALE, SCRATCH / 2, SCRATCH / 2);
    draw(ctx as unknown as CanvasRenderingContext2D, Math.floor((k * frames) / steps));
  }
  const data = ctx.getImageData(0, 0, SCRATCH, SCRATCH).data;
  let x0 = SCRATCH, y0 = SCRATCH, x1 = -1, y1 = -1;
  for (let y = 0; y < SCRATCH; y += 1) for (let x = 0; x < SCRATCH; x += 1) if (data[(y * SCRATCH + x) * 4 + 3] > 8) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  const at = (v: number) => (v - SCRATCH / 2) / SCALE;
  return x1 < 0 ? null : { x0: at(x0), y0: at(y0), x1: at(x1 + 1), y1: at(y1 + 1) };
}
/** Round the part, with enough of the character about it to tell where it is. */
function around(part: Box, all: Box): Box {
  const grow = (a: number, b: number, lo: number, hi: number): [number, number] => {
    const size = Math.min(hi - lo, Math.max((b - a) * 1.9, (hi - lo) * 0.5)), from = Math.max(lo, Math.min(hi - size, (a + b) / 2 - size / 2));
    return [from, from + size];
  };
  const [x0, x1] = grow(part.x0, part.x1, all.x0, all.x1), [y0, y1] = grow(part.y0, part.y1, all.y0, all.y1);
  return { x0, y0, x1, y1 };
}
const FADED = 0.2;

/**
 * `levels`: the open pose and the symbols stepped into (outermost first), for a part that moves only there. `prepare`: sets the renderer to
 * the timelines as they now are, before each drawing.
 */
export function symbolPlayer(renderer: NativeRenderer, item: string, options: { levels?: readonly string[]; prepare?: () => void } = {}): SymbolPlayer {
  const prepare = options.prepare ?? (() => undefined), fps = renderer.doc.fps || 30;
  prepare();
  const timelineOf = (name: string) => renderer.timelineOf(name);
  const self = movesItself(timelineOf, item);
  let place: string[] | null = null;
  if (!self) {
    const levels = options.levels ?? [];
    for (let k = levels.length - 1; k >= 0 && !place; k -= 1) {
      const way = levels[k] === item ? null : wayTo(timelineOf, levels[k], item);
      if (way) place = movesIn(timelineOf, [...levels.slice(0, k), ...way]);
    }
  }
  const root = place?.[0] ?? item, frames = self || place ? Math.max(1, timelineOf(root)?.length ?? 1) : 1;
  /** Draws with only the part's layers, at each level down to it, then puts the renderer back. */
  const alone = (draw: () => void) => {
    const had: Array<[string, Timeline | undefined]> = [];
    place?.slice(0, -1).forEach((holder, k) => {
      const now = timelineOf(holder);
      if (!now) return;
      had.push([holder, renderer.overrides.get(holder)]);
      renderer.overrides.set(holder, onlyPart(now, place![k + 1]));
    });
    try { draw(); } finally { for (const [holder, timeline] of had) { if (timeline) renderer.overrides.set(holder, timeline); else renderer.overrides.delete(holder); } }
  };
  let box: Box | null | undefined;
  let rest: OffscreenCanvas | null = null;
  return {
    frames, fps, kind: self ? "self" : place ? "pose" : "still",
    draw: (canvas, frame) => {
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      prepare();
      const symbol = (to: CanvasRenderingContext2D, at: number) => renderer.drawSymbol(to, root, at);
      if (box === undefined) {
        box = inkOver(frames, symbol);
        if (box && place) { const all = box; let part: Box | null = null; alone(() => { part = inkOver(frames, symbol); }); if (part) box = around(part, all); }
      }
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      if (!box) return;
      const w = Math.max(1, box.x1 - box.x0), h = Math.max(1, box.y1 - box.y0), s = Math.min(canvas.width / w, canvas.height / h) * 0.9;
      const view = [s, 0, 0, s, canvas.width / 2 - (box.x0 + w / 2) * s, canvas.height / 2 - (box.y0 + h / 2) * s] as const;
      if (place) {
        // The whole first, faded at once (its pieces do not show through each other).
        if (!rest || rest.width !== canvas.width || rest.height !== canvas.height) rest = new OffscreenCanvas(canvas.width, canvas.height);
        const faded = rest.getContext("2d")!;
        faded.setTransform(1, 0, 0, 1, 0, 0);
        faded.clearRect(0, 0, rest.width, rest.height);
        faded.setTransform(...view);
        symbol(faded as unknown as CanvasRenderingContext2D, frame);
        ctx.globalAlpha = FADED;
        ctx.drawImage(rest, 0, 0);
        ctx.globalAlpha = 1;
      }
      ctx.setTransform(...view);
      alone(() => symbol(ctx, frame));
    },
  };
}
