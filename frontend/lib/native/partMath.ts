/**
 * The part tools' maths for a character drawn natively (Stage C4b): the registration point and skew solvers the Animate player
 * answers in cb-animate-bridge.js (cbPartPivotAt / cbPartSkewAt), the same numbers. Points are 0..1 of the character's box,
 * `box` is the part's unedited box (0..1), `stage` the player's stage size (the units offsets are in), `o` the part's saved edit.
 */
import type { PartEdit } from "./render";

type Box = { x: number; y: number; width: number; height: number };
const stretchOf = (v: unknown) => Math.max(0.02, Number(v ?? 1) || 1);
const fraction = (v: unknown, fallback: number) => { const n = Number(v); return v == null || !Number.isFinite(n) ? fallback : n; };

/** The part edit's linear part (rotation, scale, stretch, flip, skew), as the player builds it. */
export function partMatrix(o: PartEdit) {
  const th = (Number(o.rotation || 0) * Math.PI) / 180, c = Math.cos(th), sn = Math.sin(th);
  const sc = Math.max(0.02, Number(o.scale == null ? 1 : o.scale || 1)), sx = sc * stretchOf(o.stretchX) * (o.flipX ? -1 : 1), sy = sc * stretchOf(o.stretchY);
  const tx = Math.tan((Number(o.skewX || 0) * Math.PI) / 180), ty = Math.tan((Number(o.skewY || 0) * Math.PI) / 180);
  return { a11: sx * (c - sn * ty), a12: sy * (c * tx - sn), a21: sx * (sn + c * ty), a22: sy * (sn * tx + c) };
}

/** The registration point dragged to (x, y), or reset to bottom-centre: the new point (a fraction of the part's box) and the offset that keeps the part still. */
export function pivotAt(b: Box, stage: { width: number; height: number }, o: PartEdit, x: number, y: number, reset: boolean) {
  const W = stage.width, H = stage.height;
  const px = fraction(o.pivotX, 0.5), py = fraction(o.pivotY, 1);
  const pvx = (b.x + px * b.width) * W, pvy = (b.y + py * b.height) * H, offx = Number(o.offsetX || 0), offy = Number(o.offsetY || 0);
  const { a11, a12, a21, a22 } = partMatrix(o), det = a11 * a22 - a12 * a21;
  let nx: number, ny: number;
  if (reset) { nx = (b.x + b.width / 2) * W; ny = (b.y + b.height) * H; }
  else { const qx = x * W - (offx + pvx), qy = y * H - (offy + pvy); nx = pvx + (a22 * qx - a12 * qy) / det; ny = pvy + (a11 * qy - a21 * qx) / det; }
  const clampF = (v: number) => Math.max(-3, Math.min(4, v));
  const fx = clampF((nx / W - b.x) / b.width), fy = clampF((ny / H - b.y) / b.height);
  nx = (b.x + fx * b.width) * W; ny = (b.y + fy * b.height) * H;
  const dx = pvx - nx, dy = pvy - ny;
  return { pivotX: fx, pivotY: fy, dx, dy, offsetX: offx + dx - (a11 * dx + a12 * dy), offsetY: offy + dy - (a21 * dx + a22 * dy) };
}

/** An edge of the part's box dragged from (x0, y0) to (x1, y1): the skew angles (about the registration point). */
export function skewAt(b: Box, stage: { width: number; height: number }, o: PartEdit, edge: string, x0: number, y0: number, x1: number, y1: number) {
  const W = stage.width, H = stage.height;
  const th = (Number(o.rotation || 0) * Math.PI) / 180, c = Math.cos(th), sn = Math.sin(th), sc = Math.max(0.02, Number(o.scale == null ? 1 : o.scale || 1));
  const dx = (x1 - x0) * W, dy = (y1 - y0) * H;
  const u = c * dx + sn * dy, v = -sn * dx + c * dy;
  const px = fraction(o.pivotX, 0.5), py = fraction(o.pivotY, 1), w = b.width * W * sc * stretchOf(o.stretchX), h = b.height * H * sc * stretchOf(o.stretchY);
  const clampDeg = (d: number) => Math.max(-80, Math.min(80, d));
  let tx = Math.tan((Number(o.skewX || 0) * Math.PI) / 180), ty = Math.tan((Number(o.skewY || 0) * Math.PI) / 180);
  if (edge === "top" || edge === "bottom") {
    const yEdge = ((edge === "top" ? 0 : 1) - py) * h, yOpp = ((edge === "top" ? 1 : 0) - py) * h;
    tx += Math.abs(yEdge) > h * 0.02 ? u / yEdge : Math.abs(yOpp) > 1e-6 ? -u / yOpp : 0;
  } else {
    const xEdge = ((edge === "left" ? 0 : 1) - px) * w, xOpp = ((edge === "left" ? 1 : 0) - px) * w;
    ty += Math.abs(xEdge) > w * 0.02 ? v / xEdge : Math.abs(xOpp) > 1e-6 ? -v / xOpp : 0;
  }
  return { skewX: clampDeg((Math.atan(tx) * 180) / Math.PI), skewY: clampDeg((Math.atan(ty) * 180) / Math.PI) };
}
