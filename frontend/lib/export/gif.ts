/**
 * Animated GIF made in the app itself (lib/export/exportHere.ts), as the server's export makes it (backend/projects/tasks.py
 * _encode_gif: ffmpeg palettegen=stats_mode=diff, paletteuse=dither=bayer:bayer_scale=4, loop 0):
 *
 *  - one palette for the whole animation: 255 colours (ffmpeg keeps the 256th for see-through), chosen by median cut from the colours
 *    of the first frame and, after it, of the pixels that changed from one frame to the next (what moves is what the eye follows);
 *  - each frame mapped to it with the same 8 × 8 ordered (Bayer) dither at the same strength;
 *  - written frame by frame, each only as the rectangle that changed since the frame before (the rest stays on screen), compressed
 *    with GIF's own LZW, timed in hundredths of a second so the frames keep to the scene's clock.
 */

// ---- The palette.

/** Colours counted on a 6-bit-per-channel grid, each cell keeping the sum of its exact colours (so a flat colour stays exact). */
export class ColourCount {
  readonly count = new Float64Array(1 << 18);
  readonly r = new Float64Array(1 << 18);
  readonly g = new Float64Array(1 << 18);
  readonly b = new Float64Array(1 << 18);
  private previous: Uint8ClampedArray | null = null;

  /** One frame's pixels (RGBA): all of the first, after it only those that changed (palettegen stats_mode=diff). */
  add(pixels: Uint8ClampedArray) {
    const before = this.previous && this.previous.length === pixels.length ? this.previous : null;
    for (let i = 0; i < pixels.length; i += 4) {
      const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2];
      if (before && before[i] === r && before[i + 1] === g && before[i + 2] === b) continue;
      const cell = ((r >> 2) << 12) | ((g >> 2) << 6) | (b >> 2);
      this.count[cell] += 1; this.r[cell] += r; this.g[cell] += g; this.b[cell] += b;
    }
    this.previous = pixels.slice();
  }

  /** The palette: up to `colours` colours by median cut, as RGB bytes (256 entries, the unused ones black). */
  palette(colours = 255): Uint8Array {
    type Box = { cells: number[]; weight: number; range: number; axis: 0 | 1 | 2 };
    const mean = (cell: number, axis: number) => (axis === 0 ? this.r : axis === 1 ? this.g : this.b)[cell] / this.count[cell];
    const measure = (cells: number[]): Box => {
      let weight = 0;
      const lo = [255, 255, 255], hi = [0, 0, 0];
      for (const cell of cells) {
        weight += this.count[cell];
        for (let axis = 0; axis < 3; axis += 1) { const v = mean(cell, axis); if (v < lo[axis]) lo[axis] = v; if (v > hi[axis]) hi[axis] = v; }
      }
      const ranges = [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]];
      const axis = (ranges[0] >= ranges[1] && ranges[0] >= ranges[2] ? 0 : ranges[1] >= ranges[2] ? 1 : 2) as 0 | 1 | 2;
      return { cells, weight, range: ranges[axis], axis };
    };
    const all: number[] = [];
    for (let cell = 0; cell < this.count.length; cell += 1) if (this.count[cell] > 0) all.push(cell);
    const boxes: Box[] = all.length ? [measure(all)] : [];
    while (boxes.length < colours) {
      // The box to cut: the most pixels over the widest spread of colour.
      let best = -1, score = 0;
      boxes.forEach((box, i) => { const s = box.cells.length > 1 ? box.range * Math.sqrt(box.weight) : 0; if (s > score) { score = s; best = i; } });
      if (best < 0) break;
      const box = boxes[best];
      box.cells.sort((a, b) => mean(a, box.axis) - mean(b, box.axis));
      let half = 0, cut = 1;
      for (let i = 0; i < box.cells.length - 1; i += 1) { half += this.count[box.cells[i]]; cut = i + 1; if (half >= box.weight / 2) break; }
      boxes.splice(best, 1, measure(box.cells.slice(0, cut)), measure(box.cells.slice(cut)));
    }
    const out = new Uint8Array(256 * 3);
    boxes.forEach((box, i) => {
      let r = 0, g = 0, b = 0, n = 0;
      for (const cell of box.cells) { r += this.r[cell]; g += this.g[cell]; b += this.b[cell]; n += this.count[cell]; }
      out[i * 3] = Math.round(r / n); out[i * 3 + 1] = Math.round(g / n); out[i * 3 + 2] = Math.round(b / n);
    });
    return out;
  }
}

// ---- Mapping a frame to the palette (in a frame worker).

/** ffmpeg's 8 × 8 Bayer value of position p (vf_paletteuse.c dither_value). */
function ditherValue(p: number) {
  const q = p ^ (p >> 3);
  return ((p & 4) >> 2) | ((q & 4) >> 1) | ((p & 2) << 1) | ((q & 2) << 2) | ((p & 1) << 4) | ((q & 1) << 5);
}
/** The offsets added before matching, as paletteuse dither=bayer:bayer_scale=4 adds them (-2 … 1). */
const BAYER_SCALE = 4;
const ORDERED = Int8Array.from({ length: 64 }, (_, i) => (ditherValue(i) >> BAYER_SCALE) - (1 << (5 - BAYER_SCALE)));

/** Maps RGBA pixels (width × height) to palette indices, dithered; `cache` keeps each colour's match (reused frame after frame). */
export function toPalette(pixels: Uint8ClampedArray, width: number, height: number, palette: Uint8Array, colours: number, cache: Map<number, number>): Uint8Array {
  const out = new Uint8Array(width * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = y * width + x, p = i * 4, d = ORDERED[((y & 7) << 3) | (x & 7)];
      const r = Math.min(255, Math.max(0, pixels[p] + d)), g = Math.min(255, Math.max(0, pixels[p + 1] + d)), b = Math.min(255, Math.max(0, pixels[p + 2] + d));
      const key = (r << 16) | (g << 8) | b;
      let index = cache.get(key);
      if (index === undefined) {
        let best = 0, bestDistance = Infinity;
        for (let c = 0; c < colours; c += 1) {
          const dr = r - palette[c * 3], dg = g - palette[c * 3 + 1], db = b - palette[c * 3 + 2];
          const distance = dr * dr + dg * dg + db * db;
          if (distance < bestDistance) { bestDistance = distance; best = c; if (!distance) break; }
        }
        index = best;
        cache.set(key, index);
      }
      out[i] = index;
    }
  }
  return out;
}

// ---- Writing the file.

class ByteOut {
  private chunks: Uint8Array[] = [];
  private buffer = new Uint8Array(1 << 16);
  private at = 0;
  byte(v: number) { if (this.at === this.buffer.length) this.flush(); this.buffer[this.at++] = v & 255; }
  word(v: number) { this.byte(v); this.byte(v >> 8); }
  bytes(list: ArrayLike<number>) { for (let i = 0; i < list.length; i += 1) this.byte(list[i]); }
  text(t: string) { for (let i = 0; i < t.length; i += 1) this.byte(t.charCodeAt(i)); }
  flush() { if (this.at) { this.chunks.push(this.buffer.slice(0, this.at)); this.at = 0; } }
  parts() { this.flush(); return this.chunks; }
}

/** GIF's LZW (8-bit pixels): the codes as data sub-blocks of at most 255 bytes, ending with an empty one. */
function lzw(out: ByteOut, indices: Uint8Array) {
  const MIN = 8, CLEAR = 1 << MIN, END = CLEAR + 1;
  out.byte(MIN);
  let size = MIN + 1, next = END + 1;
  const table = new Map<number, number>();
  const block = new Uint8Array(255);
  let blockLength = 0, bits = 0, bitCount = 0;
  const emit = (code: number) => {
    bits |= code << bitCount;
    bitCount += size;
    while (bitCount >= 8) {
      block[blockLength++] = bits & 255;
      bits >>>= 8;
      bitCount -= 8;
      if (blockLength === 255) { out.byte(255); out.bytes(block); blockLength = 0; }
    }
  };
  emit(CLEAR);
  let prefix = indices[0];
  for (let i = 1; i < indices.length; i += 1) {
    const k = indices[i], key = (prefix << 8) | k;
    const found = table.get(key);
    if (found !== undefined) { prefix = found; continue; }
    emit(prefix);
    if (next < 4096) {
      table.set(key, next);
      if (next === 1 << size && size < 12) size += 1;
      next += 1;
    } else {
      // The table is full: start again.
      emit(CLEAR);
      table.clear();
      size = MIN + 1;
      next = END + 1;
    }
    prefix = k;
  }
  emit(prefix);
  emit(END);
  if (bitCount > 0) { block[blockLength++] = bits & 255; }
  if (blockLength) { out.byte(blockLength); out.bytes(block.subarray(0, blockLength)); }
  out.byte(0);
}

/** An animated GIF of width × height with one palette: frames added in order, each with how long it stays on screen. */
export class GifWriter {
  private out = new ByteOut();
  private previous: Uint8Array | null = null;
  private pending: { x: number; y: number; w: number; h: number; pixels: Uint8Array; delay: number } | null = null;

  constructor(readonly width: number, readonly height: number, palette: Uint8Array) {
    const o = this.out;
    o.text("GIF89a");
    o.word(width); o.word(height);
    o.byte(0xf7); // a global palette of 256 colours, 8 bits a colour
    o.byte(0); o.byte(0);
    o.bytes(palette);
    // Loops for ever (NETSCAPE2.0, loop 0).
    o.byte(0x21); o.byte(0xff); o.byte(11); o.text("NETSCAPE2.0"); o.byte(3); o.byte(1); o.word(0); o.byte(0);
  }

  /** A frame's palette indices (width × height) shown for `delay` hundredths of a second. */
  add(indices: Uint8Array, delay: number) {
    const { width, height } = this;
    const before = this.previous;
    let x0 = 0, y0 = 0, x1 = width - 1, y1 = height - 1;
    if (before) {
      // Only the rectangle that changed is written (the rest of the frame before stays).
      x0 = width; y0 = height; x1 = -1; y1 = -1;
      for (let y = 0; y < height; y += 1) {
        const row = y * width;
        for (let x = 0; x < width; x += 1) {
          if (indices[row + x] !== before[row + x]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
        }
      }
      if (x1 < 0) { if (this.pending) this.pending.delay += delay; return; } // nothing changed: the frame before stays longer
    }
    const w = x1 - x0 + 1, h = y1 - y0 + 1;
    const pixels = w === width && h === height ? indices : new Uint8Array(w * h);
    if (pixels !== indices) for (let y = 0; y < h; y += 1) pixels.set(indices.subarray((y0 + y) * width + x0, (y0 + y) * width + x0 + w), y * w);
    this.writePending();
    this.pending = { x: x0, y: y0, w, h, pixels, delay };
    this.previous = indices;
  }

  private writePending() {
    const f = this.pending;
    if (!f) return;
    const o = this.out;
    // Graphic control: left in place (disposal 1), its time on screen; no see-through colour.
    o.byte(0x21); o.byte(0xf9); o.byte(4); o.byte(1 << 2); o.word(Math.max(2, Math.min(65535, Math.round(f.delay)))); o.byte(0); o.byte(0);
    o.byte(0x2c); o.word(f.x); o.word(f.y); o.word(f.w); o.word(f.h); o.byte(0);
    lzw(o, f.pixels);
    this.pending = null;
  }

  finish(): Blob {
    this.writePending();
    this.out.byte(0x3b);
    return new Blob(this.out.parts() as BlobPart[], { type: "image/gif" });
  }
}
