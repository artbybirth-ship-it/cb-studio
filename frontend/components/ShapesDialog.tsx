"use client";

import { useEffect, useRef, type ReactNode } from "react";
import PanelClose from "@/components/PanelClose";

/** The Shapes tools: Circle, Rectangle, Polygon, Line, Rectangle Grid and Star. */
export type ShapeTool = "circle" | "rect" | "polygon" | "line" | "grid" | "star";

/** A tile's icon, drawn from "Shapes.svg" (6 Dec 2026) in that file's own units, on a 31.6 square about its centre. */
const tileIcon = (cx: number, cy: number, body: ReactNode) => (
  <svg viewBox={`${cx - 15.8} ${cy - 15.8} 31.6 31.6`} aria-hidden="true">{body}</svg>
);

const TILES: { id: ShapeTool; label: string; title: string; icon: ReactNode }[] = [
  { id: "circle", label: "Circle (L)", title: "Circle (L): drag to draw an oval (Shift: a circle, Option: from the centre); click to type its size",
    icon: tileIcon(85.33, 84.78, <circle cx="85.33" cy="84.78" r="8.91" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" />) },
  { id: "rect", label: "Rectangle (M)", title: "Rectangle (M): drag to draw a rectangle (Shift: a square, Option: from the centre); click to type its size",
    icon: tileIcon(151.27, 84.78, <rect x="140.97" y="77.38" width="20.6" height="14.81" fill="none" stroke="currentColor" strokeMiterlimit="10" />) },
  { id: "polygon", label: "Polygon", title: "Polygon: drag to draw a polygon (Shift: a regular one, Option: from the centre); click to type its radius and sides",
    icon: tileIcon(215.17, 84.74, <polygon points="220.1 76.2 210.24 76.2 205.31 84.74 210.24 93.28 220.1 93.28 225.03 84.74 220.1 76.2" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" />) },
  { id: "line", label: "Line (\\)", title: "Line (\\): drag to draw a straight line (Shift: in 45° steps, Option: out from the centre); click to type its length and angle",
    icon: tileIcon(85.57, 142.73, <line x1="94.27" y1="133.82" x2="76.87" y2="151.64" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" />) },
  { id: "grid", label: "Rectangle Grid", title: "Rectangle Grid: drag to draw a grid (Shift: square, Option: from the centre); click to type its size and dividers",
    icon: tileIcon(151.27, 142.74, <g fill="none" stroke="currentColor" strokeWidth=".5" strokeMiterlimit="10">
      <rect x="140.97" y="135.34" width="20.6" height="14.81" />
      <line x1="161.58" y1="145.21" x2="140.97" y2="145.21" /><line x1="161.58" y1="140.27" x2="140.97" y2="140.27" />
      <line x1="156.43" y1="135.34" x2="156.43" y2="150.15" /><line x1="151.27" y1="135.34" x2="151.27" y2="150.15" /><line x1="146.12" y1="135.34" x2="146.12" y2="150.15" />
    </g>) },
  { id: "star", label: "Star", title: "Star: drag to draw a star (Shift: a regular one, Option: from the centre); click to type its radii and points",
    icon: tileIcon(214.52, 141.72, <polygon points="214.52 133.28 216.61 139.72 223.38 139.72 217.9 143.7 220 150.15 214.52 146.16 209.04 150.15 211.13 143.7 205.65 139.72 212.42 139.72 214.52 133.28" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" />) },
];

/**
 * The Shapes dialog (Draw › Shapes, "Shapes.svg"): six tiles; the tool in use sits on a dark square. Picking one turns that
 * tool on and closes the dialog (its own options panel opens in the same place).
 */
export default function ShapesDialog({ left, top, active, onPick, onClose }: { left: number; top: number; active: ShapeTool | null; onPick: (tool: ShapeTool) => void; onClose: () => void }) {
  const close = useRef(onClose);
  close.current = onClose;
  // Escape closes it wherever the focus is (and does nothing else, as a dialog's Escape in Illustrator).
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") { event.preventDefault(); event.stopImmediatePropagation(); close.current(); } };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);
  return (
    <div className="cb-light-dark cb-shapes-dialog" style={{ left, top }} role="dialog" aria-label="Shapes">
      <header><PanelClose onClose={onClose} label="Close Shapes" />Shapes</header>
      <div className="cb-shapes-grid">
        {TILES.map((tile) => (
          <button key={tile.id} type="button" className={active === tile.id ? "active" : ""} aria-pressed={active === tile.id} title={tile.title} onClick={() => onPick(tile.id)}>
            <span className="cb-shapes-tile">{tile.icon}</span>
            <span className="cb-shapes-label">{tile.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
