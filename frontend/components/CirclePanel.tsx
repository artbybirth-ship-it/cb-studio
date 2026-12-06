"use client";

import { useEffect, useRef, useState } from "react";
import type { OvalOptions } from "@/types";
import PanelClose from "@/components/PanelClose";
import { NumField } from "@/components/PencilStrokePanel";
import { OVAL_DEFAULTS, ovalPaths, pathD } from "@/lib/drawing";
import { drawingShapes } from "@/lib/drawStroke";
import DontShowAgain from "./DontShowAgain";

/** The oval as the options make it, in the panel's colours: the next circle (or the selected one). */
function OvalPreview({ options, fillColor, strokeColor }: { options: OvalOptions; fillColor: string | null; strokeColor: string | null }) {
  const paths = ovalPaths({ x0: 0, y0: 0, x1: 60, y1: 60 }, options);
  const { shapes } = drawingShapes({ fillColor: fillColor || undefined, strokeColor: strokeColor || "none", strokeWidth: 1.4, oval: options }, paths);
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
  options: OvalOptions;
  onChange: (patch: Partial<OvalOptions>) => void;
  fillColor: string | null;
  strokeColor: string | null;
  /** A circle drawn by this tool is selected: the options change it too. */
  editing: boolean;
};

/**
 * The Circle dialog (CB's own, in the Pencil Stroke panel's style; Animate's Oval options): Start and End
 * angle make a pie or an arc, Inner radius cuts a hole, Close path joins an arc to the centre. Every box scrubs.
 */
export default function CirclePanel({ left, top, onClose, options, onChange, fillColor, strokeColor, editing }: Props) {
  const whole = ((options.end - options.start) % 360 + 360) % 360 === 0;
  const isDefault = options.start === OVAL_DEFAULTS.start && options.end === OVAL_DEFAULTS.end && options.inner === OVAL_DEFAULTS.inner && options.close === OVAL_DEFAULTS.close;
  return (
    <div className="cb-light-dark cb-pencil-stroke cb-circle-panel" style={{ left, top }} role="dialog" aria-label="Circle">
      <header><PanelClose onClose={onClose} label="Close Circle" />Circle</header>
      <div className="cb-cp-body">
        <div className="cb-cp-preview" title={editing ? "The selected circle" : "The next circle"}><OvalPreview options={options} fillColor={fillColor} strokeColor={strokeColor} /></div>
        <div className="cb-cp-fields">
          <label className="cb-cp-row"><span>Start angle</span>
            <NumField className="cb-ps-box cb-cp-box" label="Start angle (degrees, clockwise from 3 o'clock)" value={options.start} suffix="°" min={0} max={360} onChange={(value) => onChange({ start: value })} /></label>
          <label className="cb-cp-row"><span>End angle</span>
            <NumField className="cb-ps-box cb-cp-box" label="End angle (degrees; the same as Start angle = a whole oval)" value={options.end} suffix="°" min={0} max={360} onChange={(value) => onChange({ end: value })} /></label>
          <label className="cb-cp-row"><span>Inner radius</span>
            <NumField className="cb-ps-box cb-cp-box" label="Inner radius (% of the oval: cuts a hole, 0 = none)" value={options.inner} suffix="%" min={0} max={99} onChange={(value) => onChange({ inner: value })} /></label>
          <div className={`cb-cp-row cb-cp-close ${whole ? "off" : ""}`}>
            <button type="button" role="checkbox" aria-checked={options.close} className={`cb-ps-dash-check cb-cp-check ${options.close ? "on" : ""}`} disabled={whole}
              title={whole ? "Close path: set an End angle first (it joins an arc to the centre)" : "Close path: join the arc to the centre (a pie); off leaves an open arc"} onClick={() => onChange({ close: !options.close })}>
              {options.close && <svg viewBox="0 0 10.16 6.39" aria-hidden="true"><polyline points="10.16 0 3.77 6.39 0 2.62" fill="none" stroke="#fff" strokeWidth="1" strokeMiterlimit="10" /></svg>}
            </button>
            <span onClick={() => !whole && onChange({ close: !options.close })}>Close path</span>
          </div>
        </div>
      </div>
      <div className="cb-cp-foot">
        <span className="cb-cp-hint">Shift: circle · Option: from centre</span>
        <button type="button" className="cb-cp-reset" disabled={isDefault} title="Back to a whole oval" onClick={() => onChange({ ...OVAL_DEFAULTS })}>Reset</button>
      </div>
      <DontShowAgain id="circle" />
    </div>
  );
}

/** A click with the Circle or Rectangle tool (no drag): type the size (Illustrator's Ellipse / Rectangle box). Return draws it, Escape cancels. */
export function CircleSizeDialog({ initial, onDone, onCancel, title = "Circle" }: { initial: { width: number; height: number }; onDone: (size: { width: number; height: number }) => void; onCancel: () => void; title?: string }) {
  const [size, setSize] = useState(initial);
  const [linked, setLinked] = useState(initial.width === initial.height);
  const sizeRef = useRef(size);
  sizeRef.current = size;
  const root = useRef<HTMLDivElement>(null);
  // The Width box is ready to type into (Illustrator).
  useEffect(() => { const input = root.current?.querySelector("input"); input?.focus(); }, []);
  const set = (which: "width" | "height", value: number) => setSize((current) => (linked ? { width: value, height: value } : { ...current, [which]: value }));
  return (
    <div className="cb-cp-modal" onPointerDown={(event) => { if (event.target === event.currentTarget) onCancel(); }}>
      <div ref={root} tabIndex={-1} className="cb-light-dark cb-pencil-stroke cb-circle-size" role="dialog" aria-label={`${title} size`}
        onKeyDown={(event) => {
          // The boxes' own Return / Escape (leave the box) run first; here Return draws the circle, Escape cancels.
          event.stopPropagation();
          if (event.key === "Escape") { event.preventDefault(); onCancel(); }
          else if (event.key === "Enter" && !(event.target instanceof HTMLButtonElement)) { event.preventDefault(); onDone(sizeRef.current); }
        }}>
        <header><PanelClose onClose={onCancel} label="Cancel" />{title}</header>
        <div className="cb-cp-size-fields">
          <label className="cb-cp-row"><span>Width</span><NumField className="cb-ps-box cb-cp-box" label="Width (px)" value={size.width} suffix="px" min={1} max={10000} onChange={(value) => set("width", value)} /></label>
          <button type="button" className={`cb-cp-link ${linked ? "on" : ""}`} aria-pressed={linked} title={linked ? `Width and height stay the same (a ${title === "Circle" ? "circle" : "square"})` : "Keep width and height the same"} onClick={() => { setLinked(!linked); if (!linked) setSize((current) => ({ width: current.width, height: current.width })); }}>
            <svg viewBox="0 0 12 20" aria-hidden="true"><path d="M3 8V5a3 3 0 0 1 6 0v3M3 12v3a3 3 0 0 0 6 0v-3" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />{linked && <line x1="6" y1="7" x2="6" y2="13" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />}</svg>
          </button>
          <label className="cb-cp-row"><span>Height</span><NumField className="cb-ps-box cb-cp-box" label="Height (px)" value={size.height} suffix="px" min={1} max={10000} onChange={(value) => set("height", value)} /></label>
        </div>
        <div className="cb-cp-foot">
          <button type="button" className="cb-cp-reset" onClick={onCancel}>Cancel</button>
          <button type="button" className="cb-cp-reset cb-cp-ok" onClick={() => onDone(sizeRef.current)}>OK</button>
        </div>
      </div>
    </div>
  );
}
