/**
 * The selection box's look (Illustrator's, decided 2026-12-03 for the Selection tool everywhere): the scene's box on the stage
 * (StageCanvas, globals.css .cb-transform-box) and a part's box inside a pose (NativePoseEditor) share these colours, sizes and cursors.
 */
export const BOX_BLUE = "#4f80ff";
/** The scale squares' side on screen (CSS px), white with a hairline blue edge (2026-12-06: 20% smaller than the old 6). */
export const BOX_SQUARE = 5;
/** The box line: one real screen pixel (half a CSS px on Retina), at least 1 CSS px never wider. */
export function hairline(density = typeof window === "undefined" ? 1 : Number(window.devicePixelRatio || 1)) {
  return 1 / Math.max(1, density);
}
/** Adobe Animate's transformation (registration) point: a hollow ring, white with a dark edge inside and out (CSS px, outer size). */
export const PIVOT_RING = 10;
/** The invisible grab area round the transformation point (CSS px). */
export const PIVOT_GRAB = 16;
/** The ring's look, for an element PIVOT_RING across centred on the point (globals.css .cb-transform-center-point matches it). */
export function pivotRingStyle(density?: number): Record<string, string | number> {
  const hair = hairline(density);
  return { width: PIVOT_RING, height: PIVOT_RING, boxSizing: "border-box", borderRadius: "50%", border: "1px solid #1a1a1a", background: "transparent",
    boxShadow: `inset 0 0 0 1px #fff, inset 0 0 0 ${1 + hair}px #1a1a1a` };
}
/** The invisible rotate zone round each corner (CSS px). */
export const BOX_ROTATE_ZONE = 22;
/** The skew strip along each edge (CSS px). */
export const BOX_SKEW_STRIP = 10;
/** The centre point shown when several things are selected (CSS px). */
export const BOX_CENTRE_DOT = 5;
/** Rotate: a curved arrow (the scene's corner rotate zone), 14 px (2026-12-06: 40% smaller than the old 24). */
export const ROTATE_CURSOR = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='14' height='14' viewBox='0 0 24 24'%3E%3Cpath d='M18.5 9.5A7 7 0 1 0 19 15' fill='none' stroke='%23fff' stroke-width='4'/%3E%3Cpath d='M18.5 9.5A7 7 0 1 0 19 15' fill='none' stroke='%23000' stroke-width='1.6'/%3E%3Cpath d='M21 4v6h-6' fill='none' stroke='%23fff' stroke-width='4'/%3E%3Cpath d='M21 4v6h-6' fill='none' stroke='%23000' stroke-width='1.6'/%3E%3C/svg%3E") 7 7, crosshair`;
/** Skew: two opposite arrows, 16 px (2026-12-06: 40% smaller than the old 26). */
export const SKEW_CURSOR_H = `url("data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 26 26"><g stroke="#fff" stroke-width="3.2" stroke-linejoin="round"><path d="M5 9h12V5.5l6 4.5-6 4.5V11H5z"/><path d="M21 15H9v-3.5L3 16l6 4.5V17h12z"/></g><path d="M5 9h12V5.5l6 4.5-6 4.5V11H5z"/><path d="M21 15H9v-3.5L3 16l6 4.5V17h12z"/></svg>')}") 8 8, ew-resize`;
export const SKEW_CURSOR_V = `url("data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 26 26"><g stroke="#fff" stroke-width="3.2" stroke-linejoin="round"><path d="M9 21V9H5.5L10 3l4.5 6H11v12z"/><path d="M15 5v12h-3.5l4.5 6 4.5-6H17V5z"/></g><path d="M9 21V9H5.5L10 3l4.5 6H11v12z"/><path d="M15 5v12h-3.5l4.5 6 4.5-6H17V5z"/></svg>')}") 8 8, ns-resize`;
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
