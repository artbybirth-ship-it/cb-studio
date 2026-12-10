/**
 * A small MP4 writer for exports made in the app itself (lib/export/exportHere.ts): H.264 video and AAC sound, as the browser's own
 * encoders hand them over (WebCodecs), written as one .mp4 with its index first (it plays while it is still downloading, like the
 * server's "+faststart"), the samples of both tracks a second at a time, colour tagged as standard HD video (BT.709, video range), as
 * the server's export is.
 */

type Sample = { data: Uint8Array; time: number; duration: number; key: boolean; offset?: number };
type Track = {
  id: number;
  kind: "video" | "audio";
  /** Units a second of this track's times. */
  timescale: number;
  samples: Sample[];
  /** avcC (video) or the AAC AudioSpecificConfig (sound). */
  description: Uint8Array;
  width?: number; height?: number;
  sampleRate?: number; channels?: number;
  /** Sound: samples at the start that only prime the decoder (an edit list skips them). */
  priming?: number;
};

const ascii = (text: string) => Uint8Array.from(text, (c) => c.charCodeAt(0));

/** Bytes written big-endian, as boxes nest. */
class Bytes {
  private parts: Uint8Array[] = [];
  size = 0;
  push(bytes: Uint8Array) { this.parts.push(bytes); this.size += bytes.length; return this; }
  u8(v: number) { return this.push(Uint8Array.of(v & 255)); }
  u16(v: number) { return this.push(Uint8Array.of((v >>> 8) & 255, v & 255)); }
  u24(v: number) { return this.push(Uint8Array.of((v >>> 16) & 255, (v >>> 8) & 255, v & 255)); }
  u32(v: number) { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, v >>> 0); return this.push(b); }
  i32(v: number) { const b = new Uint8Array(4); new DataView(b.buffer).setInt32(0, v | 0); return this.push(b); }
  u64(v: number) { const b = new Uint8Array(8); const d = new DataView(b.buffer); d.setUint32(0, Math.floor(v / 2 ** 32)); d.setUint32(4, v >>> 0); return this.push(b); }
  zeros(n: number) { return this.push(new Uint8Array(n)); }
  text(t: string) { return this.push(ascii(t)); }
  bytes() {
    const out = new Uint8Array(this.size);
    let at = 0;
    for (const part of this.parts) { out.set(part, at); at += part.length; }
    return out;
  }
}

/** A box: its size, its type, then what it holds. */
function box(type: string, ...content: Array<Uint8Array | Bytes>): Uint8Array {
  const inner = new Bytes();
  for (const c of content) inner.push(c instanceof Bytes ? c.bytes() : c);
  return new Bytes().u32(8 + inner.size).text(type).push(inner.bytes()).bytes();
}
/** A full box: a box with a version and flags first. */
const fullBox = (type: string, version: number, flags: number, ...content: Array<Uint8Array | Bytes>) =>
  box(type, new Bytes().u8(version).u24(flags), ...content);

const MATRIX = [0x00010000, 0, 0, 0, 0x00010000, 0, 0, 0, 0x40000000];
const matrix = () => { const b = new Bytes(); MATRIX.forEach((v) => b.u32(v)); return b; };

/** Runs of equal values ([count, value] pairs), for stts / ctts / stsc. */
function runs(values: number[]): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (const v of values) { const last = out[out.length - 1]; if (last && last[1] === v) last[0] += 1; else out.push([1, v]); }
  return out;
}

/** An MPEG-4 descriptor: its tag, its length (four bytes, as most writers do), what it holds. */
function descriptor(tag: number, content: Uint8Array) {
  const n = content.length;
  return new Bytes().u8(tag).u8(0x80 | ((n >>> 21) & 127)).u8(0x80 | ((n >>> 14) & 127)).u8(0x80 | ((n >>> 7) & 127)).u8(n & 127).push(content).bytes();
}

export class Mp4Writer {
  private tracks: Track[] = [];

  /** The video track: frames of `width` × `height`, times in 1/`timescale` seconds; `avcC` from the encoder (decoderConfig.description). */
  addVideoTrack(width: number, height: number, timescale: number, avcC: Uint8Array) {
    const track: Track = { id: this.tracks.length + 1, kind: "video", timescale, samples: [], description: avcC, width, height };
    this.tracks.push(track);
    return track.id;
  }
  /** The sound track: AAC at `sampleRate`, `config` the AudioSpecificConfig from the encoder; `priming` samples skipped at the start. */
  addAudioTrack(sampleRate: number, channels: number, config: Uint8Array, priming = 0) {
    const track: Track = { id: this.tracks.length + 1, kind: "audio", timescale: sampleRate, samples: [], description: config, sampleRate, channels, priming };
    this.tracks.push(track);
    return track.id;
  }
  /** A sample (in decoding order): its bytes, its time and length in the track's units, and whether it is a key frame. */
  addSample(trackId: number, data: Uint8Array, time: number, duration: number, key = true) {
    this.tracks[trackId - 1].samples.push({ data, time, duration, key });
  }

  /** The finished file. */
  finish(): Blob {
    const tracks = this.tracks.filter((t) => t.samples.length);
    // The samples a second at a time, track after track (players read both tracks along together).
    const chunks: Array<{ track: Track; samples: Sample[] }> = [];
    const cursor = new Map(tracks.map((t) => [t, 0]));
    for (let second = 0; [...cursor.entries()].some(([t, i]) => i < t.samples.length); second += 1) {
      for (const t of tracks) {
        let i = cursor.get(t)!;
        const samples: Sample[] = [];
        while (i < t.samples.length && t.samples[i].time < (second + 1) * t.timescale) samples.push(t.samples[i++]);
        cursor.set(t, i);
        if (samples.length) chunks.push({ track: t, samples });
      }
    }
    const dataSize = tracks.reduce((sum, t) => sum + t.samples.reduce((s, x) => s + x.data.length, 0), 0);
    const ftyp = box("ftyp", new Bytes().text("isom").u32(512).text("isomiso2avc1mp41"));
    // The index is written twice: once to know its size (where the samples start), then with their places.
    const large = dataSize + 1e6 > 2 ** 32 - 1;
    const place = (start: number) => {
      let at = start + (large ? 16 : 8);
      for (const chunk of chunks) { (chunk as { offset?: number }).offset = at; for (const s of chunk.samples) at += s.data.length; }
    };
    place(0);
    const sizeOf = this.moov(tracks, chunks, large).length;
    place(ftyp.length + sizeOf);
    const moov = this.moov(tracks, chunks, large);
    const mdatHead = large ? new Bytes().u32(1).text("mdat").u64(16 + dataSize).bytes() : new Bytes().u32(8 + dataSize).text("mdat").bytes();
    const parts: BlobPart[] = [ftyp as BlobPart, moov as BlobPart, mdatHead as BlobPart];
    for (const chunk of chunks) for (const s of chunk.samples) parts.push(s.data as BlobPart);
    return new Blob(parts, { type: "video/mp4" });
  }

  private moov(tracks: Track[], chunks: Array<{ track: Track; samples: Sample[]; offset?: number }>, large: boolean) {
    const MOVIE_SCALE = 1000;
    const lengthOf = (t: Track) => { const last = t.samples[t.samples.length - 1]; return last.time + last.duration - (t.priming || 0); };
    const movieLength = Math.max(...tracks.map((t) => Math.round((lengthOf(t) / t.timescale) * MOVIE_SCALE)));
    const mvhd = fullBox("mvhd", 0, 0, new Bytes().u32(0).u32(0).u32(MOVIE_SCALE).u32(movieLength).u32(0x00010000).u16(0x0100).zeros(10)
      .push(matrix().bytes()).zeros(24).u32(tracks.length + 1));
    const traks = tracks.map((t) => {
      const ownChunks = chunks.filter((c) => c.track === t);
      const video = t.kind === "video";
      const tkhd = fullBox("tkhd", 0, 3, new Bytes().u32(0).u32(0).u32(t.id).u32(0).u32(Math.round((lengthOf(t) / t.timescale) * MOVIE_SCALE)).zeros(8)
        .u16(0).u16(0).u16(video ? 0 : 0x0100).u16(0).push(matrix().bytes()).u32((t.width || 0) * 65536).u32((t.height || 0) * 65536));
      const mdhd = fullBox("mdhd", 0, 0, new Bytes().u32(0).u32(0).u32(t.timescale).u32(lengthOf(t) + (t.priming || 0)).u16(0x55c4).u16(0));
      const hdlr = fullBox("hdlr", 0, 0, new Bytes().u32(0).text(video ? "vide" : "soun").zeros(12).text(video ? "VideoHandler" : "SoundHandler").u8(0));
      const dinf = box("dinf", fullBox("dref", 0, 0, new Bytes().u32(1), fullBox("url ", 0, 1)));
      const header = video ? fullBox("vmhd", 0, 1, new Bytes().zeros(8)) : fullBox("smhd", 0, 0, new Bytes().zeros(4));
      let entry: Uint8Array;
      if (video) {
        // The frames' own colour: BT.709 primaries and matrix, video range, and the sRGB tone curve (13) of the canvas they were drawn
        // on, as the encoder itself writes in the stream. Labelled BT.709's curve (1) instead, QuickTime, Safari and the Finder
        // show every colour lighter and faded (#68745e as #737f6a); with 13 they show the editor's colours (±1).
        const colr = box("colr", new Bytes().text("nclx").u16(1).u16(13).u16(1).u8(0));
        entry = box("avc1", new Bytes().zeros(6).u16(1).zeros(16).u16(t.width!).u16(t.height!).u32(0x00480000).u32(0x00480000).u32(0).u16(1)
          .zeros(32).u16(0x0018).u16(0xffff), box("avcC", t.description), colr);
      } else {
        const decoderConfig = descriptor(0x04, new Bytes().u8(0x40).u8(0x15).u24(0).u32(0).u32(0).push(descriptor(0x05, t.description)).bytes());
        const es = descriptor(0x03, new Bytes().u16(1).u8(0).push(decoderConfig).push(descriptor(0x06, Uint8Array.of(2))).bytes());
        entry = box("mp4a", new Bytes().zeros(6).u16(1).zeros(8).u16(t.channels!).u16(16).u16(0).u16(0).u32(t.sampleRate! * 65536), fullBox("esds", 0, 0, es));
      }
      const stsd = fullBox("stsd", 0, 0, new Bytes().u32(1), entry);
      const sttsRuns = runs(t.samples.map((s) => s.duration));
      const stts = fullBox("stts", 0, 0, (() => { const b = new Bytes().u32(sttsRuns.length); sttsRuns.forEach(([n, d]) => b.u32(n).u32(d)); return b; })());
      // Decoding times run on from 0 by the samples' lengths; a sample shown at another time (reordered frames) says by how much.
      let decode = 0;
      const offsets = t.samples.map((s) => { const offset = s.time - decode; decode += s.duration; return offset; });
      const ctts = offsets.some((o) => o !== 0)
        ? fullBox("ctts", 1, 0, (() => { const r = runs(offsets); const b = new Bytes().u32(r.length); r.forEach(([n, o]) => b.u32(n).i32(o)); return b; })())
        : null;
      const keys = t.samples.map((s, i) => (s.key ? i + 1 : 0)).filter(Boolean);
      const stss = video && keys.length < t.samples.length ? fullBox("stss", 0, 0, (() => { const b = new Bytes().u32(keys.length); keys.forEach((k) => b.u32(k)); return b; })()) : null;
      const perChunk = runs(ownChunks.map((c) => c.samples.length));
      const stscEntries: Array<[number, number]> = [];
      let first = 1;
      for (const [count, samples] of perChunk) { stscEntries.push([first, samples]); first += count; }
      const stsc = fullBox("stsc", 0, 0, (() => { const b = new Bytes().u32(stscEntries.length); stscEntries.forEach(([f, n]) => b.u32(f).u32(n).u32(1)); return b; })());
      const stsz = fullBox("stsz", 0, 0, (() => { const b = new Bytes().u32(0).u32(t.samples.length); t.samples.forEach((s) => b.u32(s.data.length)); return b; })());
      const stco = large
        ? fullBox("co64", 0, 0, (() => { const b = new Bytes().u32(ownChunks.length); ownChunks.forEach((c) => b.u64(c.offset || 0)); return b; })())
        : fullBox("stco", 0, 0, (() => { const b = new Bytes().u32(ownChunks.length); ownChunks.forEach((c) => b.u32(c.offset || 0)); return b; })());
      const stbl = box("stbl", ...[stsd, stts, ctts, stss, stsc, stsz, stco].filter((b): b is Uint8Array => Boolean(b)));
      const mdia = box("mdia", mdhd, hdlr, box("minf", header, dinf, stbl));
      // Sound: the priming samples are skipped (the sound starts with the picture, as the server's export).
      const edts = t.priming
        ? box("edts", fullBox("elst", 0, 0, new Bytes().u32(1).u32(Math.round((lengthOf(t) / t.timescale) * MOVIE_SCALE)).u32(t.priming).u16(1).u16(0)))
        : null;
      return box("trak", ...[tkhd, edts, mdia].filter((b): b is Uint8Array => Boolean(b)));
    });
    return box("moov", mvhd, ...traks);
  }
}
