/**
 * The selection box's look (Illustrator's, decided 2026-12-03 for the Selection tool everywhere): the scene's box on the stage
 * (StageCanvas, globals.css .cb-transform-box) and a part's box inside a pose (NativePoseEditor) share these colours, sizes and cursors.
 */
export const BOX_BLUE = "#4f80ff";
/** The scale squares' side on screen (CSS px), white with a 1 px blue line. */
export const BOX_SQUARE = 6;
/** The invisible rotate zone round each corner (CSS px). */
export const BOX_ROTATE_ZONE = 22;
/** The skew strip along each edge (CSS px). */
export const BOX_SKEW_STRIP = 10;
/** The centre point shown when several things are selected (CSS px). */
export const BOX_CENTRE_DOT = 5;
/** Rotate: a curved arrow (the scene's corner rotate zone). */
export const ROTATE_CURSOR = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='24' height='24' viewBox='0 0 24 24'%3E%3Cpath d='M18.5 9.5A7 7 0 1 0 19 15' fill='none' stroke='%23fff' stroke-width='4'/%3E%3Cpath d='M18.5 9.5A7 7 0 1 0 19 15' fill='none' stroke='%23000' stroke-width='1.6'/%3E%3Cpath d='M21 4v6h-6' fill='none' stroke='%23fff' stroke-width='4'/%3E%3Cpath d='M21 4v6h-6' fill='none' stroke='%23000' stroke-width='1.6'/%3E%3C/svg%3E") 12 12, crosshair`;
export const SKEW_CURSOR_H = `url("data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="26" height="26" viewBox="0 0 26 26"><g stroke="#fff" stroke-width="3.2" stroke-linejoin="round"><path d="M5 9h12V5.5l6 4.5-6 4.5V11H5z"/><path d="M21 15H9v-3.5L3 16l6 4.5V17h12z"/></g><path d="M5 9h12V5.5l6 4.5-6 4.5V11H5z"/><path d="M21 15H9v-3.5L3 16l6 4.5V17h12z"/></svg>')}") 13 13, ew-resize`;
export const SKEW_CURSOR_V = `url("data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="26" height="26" viewBox="0 0 26 26"><g stroke="#fff" stroke-width="3.2" stroke-linejoin="round"><path d="M9 21V9H5.5L10 3l4.5 6H11v12z"/><path d="M15 5v12h-3.5l4.5 6 4.5-6H17V5z"/></g><path d="M9 21V9H5.5L10 3l4.5 6H11v12z"/><path d="M15 5v12h-3.5l4.5 6 4.5-6H17V5z"/></svg>')}") 13 13, ns-resize`;
/** The skew cursor for an edge running at `degrees` on screen: along a flat edge it points sideways, along an upright one up and down. */
export function skewCursorAlong(degrees: number) {
  const direction = ((degrees % 180) + 180) % 180;
  return direction < 45 || direction > 135 ? SKEW_CURSOR_H : SKEW_CURSOR_V;
}
/** The resize cursor for a handle lying at `degrees` from the box's centre on screen (0 = right, 90 = down). */
export function resizeCursorAt(degrees: number) {
  const step = Math.round((((degrees % 180) + 180) % 180) / 45) % 4;
  return ["ew-resize", "nwse-resize", "ns-resize", "nesw-resize"][step];
}
