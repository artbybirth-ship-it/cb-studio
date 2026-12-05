/**
 * Where a character's Animate player places its pose in the player's box, worked out without starting the player: the player page
 * (cb-isolated-symbols/…/player.html) fits the pose's bounds into its W × H box at 92 % (its fit()), and those bounds are the ones
 * Animate wrote into the export script (nominal bounds: `getMCSymbolPrototype(lib.X, new cjs.Rectangle(…))` or
 * `p.nominalBounds = new cjs.Rectangle(…)`).
 *
 * A pose holding pictures is measured as the player measures it (pictureBounds). Checked against the running players of the library.
 */
import type { Fit } from "./character";
import type { FlaDocument, Matrix } from "../fla/xfl";
import { resolveElements } from "./ops";

type Rect = { x: number; y: number; width: number; height: number };
const mul = (p: Matrix, q: Matrix): Matrix => [
  p[0] * q[0] + p[2] * q[1], p[1] * q[0] + p[3] * q[1], p[0] * q[2] + p[2] * q[3], p[1] * q[2] + p[3] * q[3],
  p[0] * q[4] + p[2] * q[5] + p[4], p[1] * q[4] + p[3] * q[5] + p[5],
];
/**
 * What the player's root.getBounds() answers (CreateJS): shapes report no bounds, pictures report their own size, and a clip
 * reports the union of what its children report (each transformed into it) — so a pose's bounds are its pictures' at frame 0, or
 * none (then the player uses the nominal bounds). Graphics start at their first frame, movie clips at 0. Null: no pictures.
 */
export function pictureBounds(doc: FlaDocument, item: string): Rect | null {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const visit = (name: string, frame: number, m: Matrix, depth: number) => {
    const timeline = doc.symbols.get(name)?.timeline;
    if (!timeline || depth > 30) return;
    for (const layer of timeline.layers) {
      if (layer.type === "guide" || layer.type === "folder") continue;
      for (const el of resolveElements(layer, frame)) {
        if (el.k === "bitmap") {
          const size = doc.bitmaps.get(el.item);
          if (!size) continue;
          const t = mul(m, el.m);
          for (const [px, py] of [[0, 0], [size.width, 0], [0, size.height], [size.width, size.height]]) {
            const x = t[0] * px + t[2] * py + t[4], y = t[1] * px + t[3] * py + t[5];
            x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
          }
        } else if (el.k === "instance") visit(el.item, el.symbolType === "graphic" ? el.first || 0 : 0, mul(m, el.m), depth + 1);
      }
    }
  };
  visit(item, 0, [1, 0, 0, 1, 0, 0], 0);
  return Number.isFinite(x0) ? { x: x0, y: y0, width: x1 - x0, height: y1 - y0 } : null;
}

const cache = new Map<string, Promise<Fit | null>>();

async function find(assetUrl: string, picture?: { doc: FlaDocument; item: string }): Promise<Fit | null> {
  const page = await fetch(assetUrl);
  if (!page.ok) return null;
  const html = await page.text();
  const symbol = html.match(/SYMBOL="([^"]+)"/)?.[1];
  const W = Number(html.match(/data-width="(\d+)"/)?.[1]), H = Number(html.match(/data-height="(\d+)"/)?.[1]);
  const script = [...html.matchAll(/<script[^>]+src="([^"]+\.js)(?:\?[^"]*)?"/gi)].map((m) => m[1]).find((src) => !/\/vendor\/|cb-animate-bridge/.test(src));
  if (!symbol || !script || !W || !H) return null;
  const js = await (await fetch(new URL(script, new URL(assetUrl, location.origin)).toString())).text();
  const esc = symbol.replace(/[$]/g, "\\$");
  let rect = js.match(new RegExp(`getMCSymbolPrototype\\(lib\\.${esc},\\s*new cjs\\.Rectangle\\(([^)]*)\\)`))?.[1];
  if (!rect) {
    const start = js.indexOf(`(lib.${symbol} = function`);
    if (start >= 0) {
      const next = js.indexOf("(lib.", start + 5);
      rect = js.slice(start, next > 0 ? next : undefined).match(/p\.nominalBounds\s*=\s*new cjs\.Rectangle\(([^)]*)\)/)?.[1];
    }
  }
  if (!rect) return null;
  let [x, y, w, h] = rect.split(",").map(Number);
  if (![x, y, w, h].every(Number.isFinite) || w <= 0 || h <= 0) return null;
  // The player takes its measured bounds (the pictures') unless they are over five times the nominal ones (its fit()).
  const measured = picture ? pictureBounds(picture.doc, picture.item) : null;
  if (measured && measured.width > 0 && measured.height > 0 && !(measured.width > w * 5 || measured.height > h * 5)) ({ x, y, width: w, height: h } = measured);
  const s = Math.min((W * 0.92) / w, (H * 0.92) / h);
  return { s, tx: (W - w * s) / 2 - x * s, ty: (H - h * s) / 2 - y * s };
}

/** `picture`: the character's document and the pose's library item, so a pose holding pictures is measured as its player measures it. */
export function exportFitOf(assetUrl: string, picture?: { doc: FlaDocument; item: string }): Promise<Fit | null> {
  const key = `${assetUrl.split("?")[0]}|${picture ? "p" : ""}`;
  let found = cache.get(key);
  if (!found) { found = find(assetUrl.split("?")[0], picture).catch(() => null); cache.set(key, found); }
  return found;
}
