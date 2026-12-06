/** Illustrator's selection colour (its first layer's Light Blue). */
export const AI_BLUE = "#4f80ff";

// ---- Illustrator's tool cursors, drawn from its screenshots: the pen nib (tip = the hot spot) with a sign beside it,
// the pencil, and the black arrow shown over a point or handle that a drag moves.
export type CursorKind = "direct" | "direct-point" | "direct-path" | "pen" | "pen-new" | "pen-close" | "pen-add" | "pen-delete" | "pen-convert" | "pen-continue" | "pencil-new" | "pencil" | "smooth" | "arrow" | "crosshair";
const halo = `stroke="#fff" stroke-width="1.2" paint-order="stroke" stroke-linejoin="round"`;
const SIGNS: Record<string, string> = {
  new: `<g stroke="#fff" stroke-width="3.2" stroke-linecap="round"><path d="M0 -3.3V3.3M-2.9 -1.65L2.9 1.65M-2.9 1.65L2.9 -1.65"/></g><g stroke="#000" stroke-width="1.5" stroke-linecap="round"><path d="M0 -3.3V3.3M-2.9 -1.65L2.9 1.65M-2.9 1.65L2.9 -1.65"/></g>`,
  close: `<circle r="2.6" fill="none" stroke="#fff" stroke-width="3.4"/><circle r="2.6" fill="none" stroke="#000" stroke-width="1.4"/>`,
  add: `<path d="M-3.2 0H3.2M0 -3.2V3.2" stroke="#fff" stroke-width="3.4"/><path d="M-3.2 0H3.2M0 -3.2V3.2" stroke="#000" stroke-width="1.4"/>`,
  delete: `<path d="M-3.2 0H3.2" stroke="#fff" stroke-width="3.4"/><path d="M-3.2 0H3.2" stroke="#000" stroke-width="1.4"/>`,
  convert: `<path d="M-3.2 2.4L0 -2.4L3.2 2.4" fill="none" stroke="#fff" stroke-width="3.4" stroke-linejoin="round"/><path d="M-3.2 2.4L0 -2.4L3.2 2.4" fill="none" stroke="#000" stroke-width="1.4"/>`,
  continue: `<path d="M-2.2 3.2L2.2 -3.2" stroke="#fff" stroke-width="3.4" stroke-linecap="round"/><path d="M-2.2 3.2L2.2 -3.2" stroke="#000" stroke-width="1.4"/>`,
};
const NIB = `<g transform="translate(1.6 1.6) rotate(-28)" fill="#000" ${halo}><path d="M0 0L1.6 4H-1.6Z"/><path d="M-1.8 5.2H1.8L4.2 12H-4.2Z"/><path d="M-4.6 13.2H4.6V18H-4.6Z"/></g>`;
const PENCIL = `<g transform="translate(2 22) rotate(-135)" ${halo}><path d="M0 0L2.1 4.6H-2.1Z" fill="#fff" stroke="#000" stroke-width="1"/><path d="M0 0L.8 1.8H-.8Z" fill="#000"/><path d="M-2.1 4.6H2.1V15H-2.1Z" fill="#fff" stroke="#000" stroke-width="1"/><path d="M-2.1 15H2.1V18.4H-2.1Z" fill="#000"/></g>`;
const ARROW = `<path transform="translate(1 1)" d="M0 0L1.2 13.8L3.8 9.3L11 8.8Z" fill="#000" ${halo}/>`;
const svgCursor = (body: string, x: number, y: number) =>
  `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="28" height="26" viewBox="0 0 28 26">${body}</svg>`)}") ${x} ${y}, crosshair`;
const withSign = (base: string, sign?: keyof typeof SIGNS, at = "20 18") => base + (sign ? `<g transform="translate(${at})">${SIGNS[sign]}</g>` : "");
// Direct Selection (A): the arrow, with a small hollow square over a point and a small filled one over a path (Illustrator).
const POINT_MARK = `<rect x="11.5" y="15.5" width="4.5" height="4.5" fill="#fff" stroke="#000" stroke-width="1"/>`;
const PATH_MARK = `<rect x="11.5" y="15.5" width="4.5" height="4.5" fill="#000" stroke="#fff" stroke-width=".8"/>`;
export const CURSORS: Record<CursorKind, string> = {
  direct: svgCursor(ARROW, 1, 1),
  "direct-point": svgCursor(ARROW + POINT_MARK, 1, 1),
  "direct-path": svgCursor(ARROW + PATH_MARK, 1, 1),
  pen: svgCursor(NIB, 2, 2),
  "pen-new": svgCursor(withSign(NIB, "new"), 2, 2),
  "pen-close": svgCursor(withSign(NIB, "close"), 2, 2),
  "pen-add": svgCursor(withSign(NIB, "add"), 2, 2),
  "pen-delete": svgCursor(withSign(NIB, "delete"), 2, 2),
  "pen-convert": svgCursor(withSign(NIB, "convert"), 2, 2),
  "pen-continue": svgCursor(withSign(NIB, "continue"), 2, 2),
  "pencil-new": svgCursor(withSign(PENCIL, "new", "21 20"), 2, 22),
  pencil: svgCursor(PENCIL, 2, 22),
  // Illustrator's Smooth tool (Alt with the Pencil or the Brush): the pencil with a small wave beside it.
  smooth: svgCursor(PENCIL + `<g transform="translate(19 18)"><path d="M-4.5 0.5C-3 -2.5 -1.5 -2.5 0 0.5S3 3.5 4.5 0.5" fill="none" stroke="#fff" stroke-width="3.2" stroke-linecap="round"/><path d="M-4.5 0.5C-3 -2.5 -1.5 -2.5 0 0.5S3 3.5 4.5 0.5" fill="none" stroke="#000" stroke-width="1.4" stroke-linecap="round"/></g>`, 2, 22),
  arrow: svgCursor(ARROW, 1, 1),
  crosshair: "crosshair",
};

/**
 * A drawing tool layer fed from outside (inside a pose: the pose canvas takes every press first, decides pan / zoom / menus once,
 * then hands the rest here). The layer then only draws its guides and never catches the pointer itself.
 */
export type OverlayInput = {
  press: (event: React.PointerEvent<Element>) => void;
  move: (event: React.PointerEvent<Element>) => void;
  release: (event: React.PointerEvent<Element>) => void;
  /** True when the tool used the double-click (Pen: finish the path being drawn). */
  doubleClick: (event: React.MouseEvent<Element>) => boolean;
  leave: () => void;
};
