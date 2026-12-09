/** Illustrator's selection colour (its first layer's Light Blue). */
export const AI_BLUE = "#4f80ff";

// ---- Illustrator's tool cursors, drawn from its screenshots: the pen nib (tip = the hot spot) with a sign beside it,
// the pencil, and the black arrow shown over a point or handle that a drag moves.
export type CursorKind = "direct" | "direct-point" | "direct-path" | "direct-fill" | "direct-copy" | "pen" | "pen-new" | "pen-close" | "pen-add" | "pen-delete" | "pen-convert" | "pen-continue" | "pencil-new" | "pencil" | "smooth" | "arrow" | "crosshair";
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
// Direct Selection (A), drawn from the user's artwork (20×20, shown at 24 px): the white arrow with a black line and a white edge;
// a small black box with a white line beside it over a fill, a small hollow square over a point; Option+drag (a copy) shows a
// black arrow over a grey one.
const WHITE_ARROW = `<path fill="#fff" d="M3.54,16.77c-.15,0-.3-.02-.46-.05-.93-.21-1.59-.98-1.65-1.93L.8,3.55c-.04-.84.41-1.62,1.17-1.99.75-.38,1.65-.27,2.29.28l8.56,7.31c.72.62.94,1.61.53,2.48-.4.86-1.3,1.34-2.24,1.18l-3.81-.63c-.16-.03-.29-.03-.37-.02l-1.51,3.42C5.02,16.34,4.31,16.77,3.54,16.77Z"/><path fill="#fff" stroke="#000" stroke-width=".5" stroke-miterlimit="10" d="M11.27,11.83l-3.81-.64c-.81-.17-1.14-.05-1.36.37l-1.6,3.62c-.52.98-2,.66-2.07-.45L1.8,3.5c-.05-.97,1.08-1.53,1.81-.9l8.56,7.31C13.01,10.63,12.37,12.01,11.27,11.83Z"/>`;
const FILL_MARK = `<rect x="13.38" y="14.19" width="4.11" height="4.11" fill="#000" stroke="#fff" stroke-width=".5" stroke-miterlimit="10"/>`;
const POINT_MARK = `<rect x="13.38" y="14.19" width="4.11" height="4.11" fill="#fff" stroke="#000" stroke-width=".5" stroke-miterlimit="10"/>`;
const COPY_ARROWS = `<path fill="#fff" d="M8.67,17.46c-.15,0-.31-.02-.46-.05-.93-.2-1.59-.98-1.65-1.93l-.63-11.24c-.05-.84.41-1.62,1.16-1.99.76-.38,1.66-.27,2.3.28l8.55,7.31c.73.62.95,1.61.54,2.48-.4.86-1.3,1.34-2.24,1.18l-3.82-.63c-.15-.03-.28-.03-.36-.02l-1.52,3.42C10.15,17.03,9.44,17.46,8.67,17.46Z"/><path fill="#d1d1d1" stroke="#000" stroke-width=".5" stroke-miterlimit="10" d="M16.4,12.52l-3.81-.64c-.93-.17-1.14-.05-1.36.37l-1.6,3.62c-.52.99-2.01.66-2.07-.45l-.63-11.23c-.05-.97,1.08-1.53,1.81-.9l8.55,7.31C18.14,11.32,17.5,12.7,16.4,12.52Z"/><path fill="#fff" d="M4.9,17.97c-.15,0-.3-.01-.46-.05-.93-.2-1.59-.98-1.64-1.93l-.63-11.23c-.05-.84.4-1.62,1.16-2,.75-.37,1.65-.26,2.29.29l8.56,7.3c.72.62.94,1.62.54,2.48-.41.87-1.31,1.34-2.25,1.19l-3.81-.64c-.16-.02-.29-.02-.37-.01l-1.51,3.42C6.38,17.55,5.67,17.97,4.9,17.97Z"/><path fill="#000" stroke="#000" stroke-width=".5" stroke-miterlimit="10" d="M12.63,13.03l-3.81-.63c-.92-.17-1.13-.05-1.36.36l-1.6,3.63c-.52.98-2,.66-2.07-.46l-.63-11.23c-.05-.96,1.08-1.52,1.81-.89l8.56,7.3C14.37,11.84,13.73,13.21,12.63,13.03Z"/>`;
const artCursor = (body: string, x: number, y: number) =>
  `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 20 20">${body}</svg>`)}") ${x} ${y}, default`;
export const CURSORS: Record<CursorKind, string> = {
  direct: artCursor(WHITE_ARROW, 2, 3),
  "direct-point": artCursor(WHITE_ARROW + POINT_MARK, 2, 3),
  "direct-path": artCursor(WHITE_ARROW, 2, 3),
  "direct-fill": artCursor(WHITE_ARROW + FILL_MARK, 2, 3),
  "direct-copy": artCursor(COPY_ARROWS, 4, 5),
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
