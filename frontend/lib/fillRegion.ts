/**
 * The Paint Bucket's empty area (Animate's bucket, Illustrator's Live Paint): the area round a click that lines close in, found by drawing
 * the lines onto a mask and flooding it from the click. Answers the area's outline as a polygon in the same units the lines were drawn in
 * (scene px, or a pose level's units), a little larger so the new fill tucks under the lines; null when the click is on a line or the area
 * is open (the flood reaches the edge of the lines' box, with room round it).
 */
export type RegionPt = { x: number; y: number };

export function enclosedRegion(
  /** Draws every line that may close the area in (stroked, any colour), in the caller's units, onto this context. */
  drawLines: (ctx: CanvasRenderingContext2D) => void,
  /** The lines' box in the caller's units. */
  box: { x0: number; y0: number; x1: number; y1: number },
  at: RegionPt,
  /** Caller units per screen pixel: gaps narrower than about a pixel on screen still close the area (Animate's "close small gaps"). */
  unitPerPixel = 1,
): RegionPt[] | null {
  const w = box.x1 - box.x0, h = box.y1 - box.y0;
  if (!(w > 0 && h > 0) || at.x <= box.x0 || at.x >= box.x1 || at.y <= box.y0 || at.y >= box.y1) return null;
  // At most 1200 mask pixels on the longer side, at most 2 per screen pixel; a pixel of room round the box, where the flood escapes.
  const k = Math.min(1200 / Math.max(w, h), 2 / Math.max(1e-6, unitPerPixel));
  const W = Math.ceil(w * k) + 2, H = Math.ceil(h * k) + 2;
  const canvas = typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(W, H) : Object.assign(document.createElement("canvas"), { width: W, height: H });
  const ctx = canvas.getContext("2d", { willReadFrequently: true }) as CanvasRenderingContext2D | null;
  if (!ctx) return null;
  ctx.setTransform(k, 0, 0, k, (1 - box.x0 * k), (1 - box.y0 * k));
  drawLines(ctx);
  const ink = ctx.getImageData(0, 0, W, H).data;
  const wall = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i += 1) if (ink[i * 4 + 3] > 40) wall[i] = 1;
  const sx = Math.floor((at.x - box.x0) * k + 1), sy = Math.floor((at.y - box.y0) * k + 1);
  if (sx < 0 || sy < 0 || sx >= W || sy >= H || wall[sy * W + sx]) return null;
  // Flood (4-way) from the click; reaching the outer pixel ring means the area is not closed.
  const filled = new Uint8Array(W * H), stack = [sy * W + sx];
  filled[sy * W + sx] = 1;
  let count = 0;
  while (stack.length) {
    const i = stack.pop()!, x = i % W, y = (i - x) / W;
    if (x === 0 || y === 0 || x === W - 1 || y === H - 1) return null;
    count += 1;
    for (const j of [i - 1, i + 1, i - W, i + W]) if (!wall[j] && !filled[j]) { filled[j] = 1; stack.push(j); }
  }
  if (count < 4) return null;
  // Grown by a pixel and a half into the lines, so no seam shows between the fill and the line round it.
  const grown = new Uint8Array(filled);
  for (let pass = 0; pass < 2; pass += 1) {
    const from = pass === 0 ? filled : grown.slice();
    for (let y = 1; y < H - 1; y += 1) for (let x = 1; x < W - 1; x += 1) {
      const i = y * W + x;
      if (from[i]) continue;
      if (from[i - 1] || from[i + 1] || from[i - W] || from[i + W]) grown[i] = 1;
    }
  }
  const outline = traceOutline(grown, W, H);
  if (!outline || outline.length < 3) return null;
  const simple = simplify(outline, 0.6);
  return simple.map((p) => ({ x: (p.x - 1) / k + box.x0, y: (p.y - 1) / k + box.y0 }));
}

/** The outer edge of the filled blob in a mask, along pixel corners (crack following, the blob kept on the right). */
function traceOutline(mask: Uint8Array, W: number, H: number): RegionPt[] | null {
  const on = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H && mask[y * W + x] === 1;
  let start = -1;
  for (let i = 0; i < W * H; i += 1) if (mask[i]) { start = i; break; }
  if (start < 0) return null;
  const x0 = start % W, y0 = (start - x0) / W;
  // Directions 0 east, 1 south, 2 west, 3 north; the pixels ahead-left and ahead-right of corner (x, y) when heading that way.
  const STEP = [[1, 0], [0, 1], [-1, 0], [0, -1]];
  const aheadOf = (x: number, y: number, d: number): [boolean, boolean] =>
    d === 0 ? [on(x, y - 1), on(x, y)] : d === 1 ? [on(x, y), on(x - 1, y)] : d === 2 ? [on(x - 1, y), on(x - 1, y - 1)] : [on(x - 1, y - 1), on(x, y - 1)];
  const out: RegionPt[] = [];
  let x = x0, y = y0, dir = 0;
  for (let guard = 0; guard < 4 * W * H + 8; guard += 1) {
    const [left, right] = aheadOf(x, y, dir);
    const turned = left ? (dir + 3) % 4 : right ? dir : (dir + 1) % 4;
    if (turned !== dir || !out.length) out.push({ x, y });
    dir = turned;
    x += STEP[dir][0]; y += STEP[dir][1];
    if (x === x0 && y === y0) break;
  }
  return out;
}

/** Ramer–Douglas–Peucker on a closed outline (tolerance in mask pixels). */
function simplify(points: RegionPt[], tolerance: number): RegionPt[] {
  if (points.length < 4) return points;
  const far = (a: RegionPt, b: RegionPt, list: RegionPt[]): RegionPt[] => {
    let index = -1, best = tolerance;
    const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1e-9;
    for (let i = 1; i < list.length - 1; i += 1) {
      const d = Math.abs((list[i].x - a.x) * dy - (list[i].y - a.y) * dx) / len;
      if (d > best) { best = d; index = i; }
    }
    if (index < 0) return [a, b];
    const left = far(a, list[index], list.slice(0, index + 1)), right = far(list[index], b, list.slice(index));
    return [...left.slice(0, -1), ...right];
  };
  // Split the ring at its two farthest-apart points (the first point and the one farthest from it).
  let split = 0, best = -1;
  points.forEach((p, i) => { const d = Math.hypot(p.x - points[0].x, p.y - points[0].y); if (d > best) { best = d; split = i; } });
  const one = far(points[0], points[split], points.slice(0, split + 1));
  const two = far(points[split], points[0], [...points.slice(split), points[0]]);
  return [...one.slice(0, -1), ...two.slice(0, -1)];
}
