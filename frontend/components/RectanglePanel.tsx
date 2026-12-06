"use client";

import type { RectOptions } from "@/types";
import PanelClose from "@/components/PanelClose";
import { NumField } from "@/components/PencilStrokePanel";
import { RECT_DEFAULTS, rectPaths, pathD } from "@/lib/drawing";
import { drawingShapes } from "@/lib/drawStroke";
import DontShowAgain from "./DontShowAgain";

/** The rectangle as the options make it, in the panel's colours (a 120 × 88 rectangle shown at half size). */
function RectPreview({ options, fillColor, strokeColor }: { options: RectOptions; fillColor: string | null; strokeColor: string | null }) {
  const scale = 0.5;
  const paths = rectPaths({ x0: 0, y0: 8, x1: 60, y1: 52 }, { ...options, radii: options.radii.map((value) => value * scale) as RectOptions["radii"] });
  const { shapes } = drawingShapes({ fillColor: fillColor || undefined, strokeColor: strokeColor || "none", strokeWidth: 1.4 }, paths);
  return (
    <svg viewBox="-8 -8 76 76" aria-hidden="true">
      {!fillColor && !strokeColor && paths.map((path, index) => <path key={`g${index}`} d={pathD(path)} fill="none" stroke="#fff" strokeWidth={0.8} strokeDasharray="3 2" />)}
      {shapes.map((shape, index) => <path key={index} d={shape.d} fill={shape.fill} stroke={shape.stroke} strokeWidth={shape.strokeWidth} strokeDasharray={shape.dash} strokeLinecap={shape.cap} opacity={shape.opacity} strokeLinejoin="round" />)}
    </svg>
  );
}

type Props = {
  left: number;
  top: number;
  onClose: () => void;
  options: RectOptions;
  onChange: (patch: Partial<RectOptions>) => void;
  fillColor: string | null;
  strokeColor: string | null;
  /** A rectangle drawn by this tool is selected: the options change it too. */
  editing: boolean;
};

const CORNERS = [
  { name: "Top-left", grid: "tl" },
  { name: "Top-right", grid: "tr" },
  { name: "Bottom-right", grid: "br" },
  { name: "Bottom-left", grid: "bl" },
] as const;

/**
 * The Rectangle dialog (CB's own, in the Circle panel's style; Animate's Rectangle options): a radius for each corner,
 * set where that corner is. The lock keeps all four the same. A negative radius scoops the corner inwards. Every box scrubs.
 */
export default function RectanglePanel({ left, top, onClose, options, onChange, fillColor, strokeColor, editing }: Props) {
  const isDefault = options.radii.every((value) => value === 0) && options.locked === RECT_DEFAULTS.locked;
  const setCorner = (index: number, value: number) => {
    if (options.locked) { onChange({ radii: [value, value, value, value] }); return; }
    const radii = [...options.radii] as RectOptions["radii"];
    radii[index] = value;
    onChange({ radii });
  };
  // Locking makes all four corners the top-left one (Illustrator's linked corners).
  const toggleLock = () => onChange(options.locked ? { locked: false } : { locked: true, radii: [options.radii[0], options.radii[0], options.radii[0], options.radii[0]] });
  return (
    <div className="cb-light-dark cb-pencil-stroke cb-circle-panel cb-rect-panel" style={{ left, top }} role="dialog" aria-label="Rectangle">
      <header><PanelClose onClose={onClose} label="Close Rectangle" />Rectangle</header>
      <div className="cb-cp-body">
        <div className="cb-cp-preview" title={editing ? "The selected rectangle" : "The next rectangle"}><RectPreview options={options} fillColor={fillColor} strokeColor={strokeColor} /></div>
        <div className="cb-rp-fields">
          <span className="cb-rp-title">Corner radius</span>
          <div className="cb-rp-grid">
            {CORNERS.map((corner, index) => (
              <NumField key={corner.grid} className={`cb-ps-box cb-cp-box cb-rp-${corner.grid}`} label={`${corner.name} corner radius (px; negative scoops the corner inwards)`}
                value={options.radii[index]} suffix="px" min={-999} max={999} onChange={(value) => setCorner(index, value)} />
            ))}
            <button type="button" className={`cb-rp-lock ${options.locked ? "on" : ""}`} aria-pressed={options.locked}
              title={options.locked ? "Corners locked: all four change together (click to set each one)" : "Lock the corners: all four change together"} onClick={toggleLock}>
              <svg viewBox="0 0 14 18" aria-hidden="true">
                <rect x="1.5" y="8" width="11" height="8.5" rx="1.6" fill="none" stroke="currentColor" strokeWidth="1.3" />
                <path d={options.locked ? "M4 8V5.2a3 3 0 0 1 6 0V8" : "M4 8V5.2a3 3 0 0 1 6 0V5.6"} fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" transform={options.locked ? undefined : "translate(3.2 -1.4)"} />
              </svg>
            </button>
          </div>
        </div>
      </div>
      <div className="cb-cp-foot">
        <span className="cb-cp-hint">Shift: square · Option: from centre</span>
        <button type="button" className="cb-cp-reset" disabled={isDefault} title="Back to square corners" onClick={() => onChange({ ...RECT_DEFAULTS, radii: [0, 0, 0, 0] })}>Reset</button>
      </div>
      <DontShowAgain id="rect" />
    </div>
  );
}
