import type { DrawPath, EditorObject } from "@/types";
import { textCss } from "@/lib/textStyle";
import { googleFaceCssUrl, parseStyleName } from "@/lib/fonts";
import { pathsFromD } from "@/lib/expand";

/**
 * Type › Create Outlines (Illustrator): a text layer's letters as filled shapes, exactly where the stage draws them.
 * The lines, their start and their baseline are measured from the browser's own layout of the text (same font, size,
 * leading, tracking and alignment); the letter shapes come from the font file itself (fontkit, public/vendor/fontkit.js,
 * loaded the first time): the file the text was given (an uploaded font), the built-in Google font's file for each
 * alphabet, or the font on this computer (Local Font Access, as the Text panel's System font).
 */

type FkPath = { commands: Array<{ command: string; args: number[] }> };
type FkGlyph = { id: number; path: FkPath; advanceWidth: number; codePoints: number[] };
type FkRun = { glyphs: FkGlyph[]; positions: Array<{ xAdvance: number; yAdvance: number; xOffset: number; yOffset: number }> };
type FkFont = { unitsPerEm: number; layout: (text: string) => FkRun; hasGlyphForCodePoint: (cp: number) => boolean; fonts?: FkFont[]; postscriptName?: string; getFont?: (name: string) => FkFont };
type FontkitWindow = Window & { CBFontkit?: { create: (bytes: Uint8Array, postscriptName?: string) => FkFont } };

let fontkitLoad: Promise<NonNullable<FontkitWindow["CBFontkit"]>> | null = null;
const loadFontkit = () => {
  const w = window as FontkitWindow;
  if (w.CBFontkit) return Promise.resolve(w.CBFontkit);
  fontkitLoad ??= new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "/vendor/fontkit.js";
    script.onload = () => (w.CBFontkit ? resolve(w.CBFontkit) : reject(new Error("The font reader did not load")));
    script.onerror = () => { fontkitLoad = null; reject(new Error("The font reader could not be loaded")); };
    document.head.appendChild(script);
  });
  return fontkitLoad;
};

/** A font file, with the characters it is used for (a Google font comes as one file per alphabet). */
type Source = { font: FkFont; covers: (cp: number) => boolean };
const fileCache = new Map<string, Promise<Uint8Array>>();
const fetchBytes = (url: string) => {
  let hit = fileCache.get(url);
  if (!hit) {
    hit = fetch(url).then((response) => { if (!response.ok) throw new Error(`The font file could not be read (${response.status})`); return response.arrayBuffer(); }).then((buffer) => new Uint8Array(buffer));
    hit.catch(() => fileCache.delete(url));
    fileCache.set(url, hit);
  }
  return hit;
};
const pickFont = (font: FkFont, postscriptName?: string): FkFont => {
  if (!font.fonts) return font; // a single font, not a .ttc collection
  return (postscriptName && font.fonts.find((item) => item.postscriptName === postscriptName)) || font.fonts[0];
};

const parseRanges = (text: string) => text.split(",").map((part) => {
  const m = part.trim().replace(/^U\+/i, "").split("-");
  if (m[0].includes("?")) return [parseInt(m[0].replace(/\?/g, "0"), 16), parseInt(m[0].replace(/\?/g, "F"), 16)] as const;
  const a = parseInt(m[0], 16); return [a, m[1] ? parseInt(m[1], 16) : a] as const;
});

type LocalFont = { family: string; fullName: string; postscriptName: string; style: string; blob: () => Promise<Blob> };
let localList: Promise<LocalFont[]> | null = null;
/** The fonts on this computer (asks for permission the first time; call it while the click is still fresh). */
export const prepareLocalFonts = () => {
  const query = (window as Window & { queryLocalFonts?: () => Promise<LocalFont[]> }).queryLocalFonts;
  if (!query) return null;
  localList ??= query.call(window).catch((error) => { localList = null; throw error; });
  return localList;
};

async function sourcesFor(object: EditorObject): Promise<Source[]> {
  const fk = await loadFontkit();
  const family = object.fontFamily || "Arial", weight = Number(object.fontWeight ?? 800), italic = object.fontStyle === "italic";
  if (object.fontUrl) {
    const font = fk.create(await fetchBytes(object.fontUrl));
    return [{ font: pickFont(font), covers: () => true }];
  }
  const css = googleFaceCssUrl(family, weight, italic);
  if (css) {
    const text = await (await fetch(css)).text();
    const out: Source[] = [];
    for (const block of text.split("@font-face").slice(1)) {
      const url = /url\(([^)]+)\)/.exec(block)?.[1]?.replace(/["']/g, "");
      const ranges = /unicode-range:\s*([^;]+);/.exec(block)?.[1];
      if (!url) continue;
      const spans = ranges ? parseRanges(ranges) : null;
      out.push({ font: pickFont(fk.create(await fetchBytes(url))), covers: (cp) => !spans || spans.some(([a, b]) => cp >= a && cp <= b) });
    }
    if (out.length) return out;
  }
  // A font on this computer (Arial, Georgia, …, or one picked by name)
  const list = prepareLocalFonts();
  if (!list) throw new Error(`“${family}” is a font on this computer, and this browser can't read it (use Chrome, Edge or the desktop app)`);
  const fonts = (await list).filter((item) => item.family === family);
  if (!fonts.length) throw new Error(`The font “${family}” was not found on this computer`);
  const best = fonts.map((item) => ({ item, style: parseStyleName(item.style) }))
    .sort((a, b) => (Number(a.style.italic !== italic) * 1000 + Math.abs(a.style.weight - weight)) - (Number(b.style.italic !== italic) * 1000 + Math.abs(b.style.weight - weight)))[0].item;
  const font = fk.create(new Uint8Array(await (await best.blob()).arrayBuffer()));
  return [{ font: pickFont(font, best.postscriptName), covers: () => true }];
}

/** React style → the element's style (camelCase keys; the text outline goes through setProperty). */
const applyCss = (element: HTMLElement, css: Record<string, unknown>) => {
  for (const [key, value] of Object.entries(css)) {
    if (value == null) continue;
    if (key === "WebkitTextStroke") element.style.setProperty("-webkit-text-stroke", String(value));
    else (element.style as unknown as Record<string, string>)[key] = String(value);
  }
};

export type TextOutlines = {
  /** The letters, in the text layer's own units (its box centred on 0, 0), before its turn / size / skew. */
  paths: DrawPath[];
  /** Letters no font file had (the browser drew them from another font): left out. */
  missing: string[];
};

/** The text layer's letters as closed paths (non-zero fill, as the font draws them). */
export async function textOutlines(object: EditorObject): Promise<TextOutlines> {
  const sources = await sourcesFor(object);
  if (document.fonts?.ready) await document.fonts.ready;
  const text = String(object.text ?? object.name ?? "");
  const size = Number(object.fontSize || 52);
  const spacing = (Number(object.letterSpacing || 0) / 1000) * size;
  // The text as the stage lays it out, unturned, out of sight: a marker at the start of each line gives the line's start and baseline.
  const host = document.createElement("div");
  host.className = "cb-stage-text";
  applyCss(host, textCss(object) as Record<string, unknown>);
  Object.assign(host.style, { position: "fixed", left: "-100000px", top: "0px", transform: "none", visibility: "hidden", textShadow: "none" });
  const lines = text.split("\n");
  const rows: Array<{ marker: HTMLSpanElement; node: Text; text: string }> = [];
  lines.forEach((line, index) => {
    if (index) host.appendChild(document.createTextNode("\n"));
    const marker = document.createElement("span");
    Object.assign(marker.style, { display: "inline-block", width: "0px", height: "0px", verticalAlign: "baseline" });
    const node = document.createTextNode(line);
    host.append(marker, node);
    rows.push({ marker, node, text: line });
  });
  document.body.appendChild(host);
  try {
    const box = host.getBoundingClientRect();
    const w = host.offsetWidth, h = host.offsetHeight;
    const range = document.createRange();
    let d = "";
    const missing = new Set<string>();
    const num = (v: number) => String(Math.round(v * 1000) / 1000);
    for (const row of rows) {
      if (!row.text) continue;
      const m = row.marker.getBoundingClientRect();
      const baseline = m.bottom - box.top;
      // Runs of characters drawn from one font file.
      const chars: Array<{ ch: string; at: number; source: number }> = [];
      for (let at = 0; at < row.text.length;) {
        const cp = row.text.codePointAt(at) as number, ch = String.fromCodePoint(cp);
        let source = sources.findIndex((s) => s.covers(cp) && s.font.hasGlyphForCodePoint(cp));
        if (source < 0) { if (!/\s/.test(ch) && cp !== 0x200c && cp !== 0x200d) missing.add(ch); source = Math.max(0, sources.findIndex((s) => s.covers(cp))); }
        chars.push({ ch, at, source });
        at += ch.length;
      }
      for (let i = 0; i < chars.length;) {
        let j = i;
        while (j + 1 < chars.length && chars[j + 1].source === chars[i].source) j += 1;
        const runText = chars.slice(i, j + 1).map((c) => c.ch).join("");
        const font = sources[chars[i].source].font;
        const scale = size / font.unitsPerEm;
        const run = font.layout(runText);
        range.setStart(row.node, chars[i].at);
        range.setEnd(row.node, chars[i].at + chars[i].ch.length);
        const first = range.getBoundingClientRect();
        // Where each character starts on the stage (the browser's kerning and tracking), used when the run maps one glyph per character.
        const starts = run.glyphs.length === j - i + 1 ? chars.slice(i, j + 1).map((c) => {
          range.setStart(row.node, c.at); range.setEnd(row.node, c.at + c.ch.length);
          return range.getBoundingClientRect().left - box.left;
        }) : null;
        let x = first.left - box.left;
        run.glyphs.forEach((glyph, k) => {
          const pos = run.positions[k];
          const gx = (starts ? starts[k] : x) + pos.xOffset * scale, gy = baseline - pos.yOffset * scale;
          if (glyph.id !== 0) {
            for (const c of glyph.path.commands) {
              const a = c.args;
              const p = (ix: number) => `${num(gx + a[ix] * scale - w / 2)} ${num(gy - a[ix + 1] * scale - h / 2)}`;
              if (c.command === "moveTo") d += `M${p(0)} `;
              else if (c.command === "lineTo") d += `L${p(0)} `;
              else if (c.command === "quadraticCurveTo") d += `Q${p(0)} ${p(2)} `;
              else if (c.command === "bezierCurveTo") d += `C${p(0)} ${p(2)} ${p(4)} `;
              else if (c.command === "closePath") d += "Z ";
            }
          }
          x += pos.xAdvance * scale + (pos.xAdvance > 0 ? spacing : 0);
        });
        i = j + 1;
      }
    }
    // Every glyph contour is closed (a font's contours always are).
    const paths = pathsFromD(d).filter((p) => p.anchors.length >= 2).map((p) => ({ ...p, closed: true }));
    return { paths, missing: [...missing] };
  } finally {
    host.remove();
  }
}
