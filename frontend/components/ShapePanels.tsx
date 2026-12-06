"use client";

import { useEffect, useRef, useState } from "react";
import type { DrawPath, GridOptions, PolygonOptions, StarOptions } from "@/types";
import PanelClose from "@/components/PanelClose";
import { NumField } from "@/components/PencilStrokePanel";
import { GRID_DEFAULTS, POLYGON_DEFAULTS, STAR_DEFAULTS, gridPaths, pathD, polygonPaths, regularBox, starPaths } from "@/lib/drawing";
import { drawingShapes } from "@/lib/drawStroke";
import type { DontShowId } from "@/lib/dontShow";
import DontShowAgain from "./DontShowAgain";

/** The shape as the options make it, in the panel's colours (as the Circle panel's preview). */
function Preview({ paths, fillColor, strokeColor }: { paths: DrawPath[]; fillColor: string | null; strokeColor: string | null }) {
  const { shapes } = drawingShapes({ fillColor: fillColor || undefined, strokeColor: strokeColor || "none", strokeWidth: 1.4 }, paths);
  return (
    <svg viewBox="-8 -8 76 76" aria-hidden="true">
      {!fillColor && !strokeColor && paths.map((path, index) => <path key={`g${index}`} d={pathD(path)} fill="none" stroke="#fff" strokeWidth={0.8} strokeDasharray="3 2" />)}
      {shapes.map((shape, index) => <path key={index} d={shape.d} fill={shape.fill} stroke={shape.stroke} strokeWidth={shape.strokeWidth} strokeDasharray={shape.dash} strokeLinecap={shape.cap} opacity={shape.opacity} strokeLinejoin="round" />)}
    </svg>
  );
}

type Field = { label: string; title: string; value: number; suffix?: string; min: number; max: number; onChange: (value: number) => void };

/** One Shapes-tool options panel (the Circle panel's look): preview on the left, scrub boxes on the right, a hint and Reset below. */
function ShapePanel({ name, id, left, top, onClose, paths, fillColor, strokeColor, editing, fields, hint, isDefault, onReset, resetTitle }: {
  name: string; id: DontShowId; left: number; top: number; onClose: () => void; paths: DrawPath[]; fillColor: string | null; strokeColor: string | null;
  editing: boolean; fields: Field[]; hint: string; isDefault: boolean; onReset: () => void; resetTitle: string;
}) {
  return (
    <div className={`cb-light-dark cb-pencil-stroke cb-circle-panel cb-${id}-panel`} style={{ left, top }} role="dialog" aria-label={name}>
      <header><PanelClose onClose={onClose} label={`Close ${name}`} />{name}</header>
      <div className="cb-cp-body">
        <div className="cb-cp-preview" title={editing ? `The selected ${name.toLowerCase()}` : `The next ${name.toLowerCase()}`}><Preview paths={paths} fillColor={fillColor} strokeColor={strokeColor} /></div>
        <div className="cb-cp-fields">
          {fields.map((field) => (
            <label key={field.label} className="cb-cp-row"><span>{field.label}</span>
              <NumField className="cb-ps-box cb-cp-box" label={field.title} value={field.value} suffix={field.suffix} min={field.min} max={field.max} onChange={field.onChange} /></label>
          ))}
        </div>
      </div>
      <div className="cb-cp-foot">
        <span className="cb-cp-hint">{hint}</span>
        <button type="button" className="cb-cp-reset" disabled={isDefault} title={resetTitle} onClick={onReset}>Reset</button>
      </div>
      <DontShowAgain id={id} />
    </div>
  );
}

type PanelBase<T> = { left: number; top: number; onClose: () => void; options: T; onChange: (patch: Partial<T>) => void; fillColor: string | null; strokeColor: string | null; editing: boolean };

/** The Polygon dialog (Illustrator's Polygon tool; Animate's PolyStar "polygon"): how many sides. Every box scrubs. */
export function PolygonPanel({ options, onChange, ...rest }: PanelBase<PolygonOptions>) {
  return (
    <ShapePanel name="Polygon" id="polygon" {...rest} paths={polygonPaths(regularBox("polygon", options, { x: 30, y: 30 }, 30), options)}
      fields={[{ label: "Sides", title: "Sides (3–100)", value: options.sides, min: 3, max: 100, onChange: (sides) => onChange({ sides }) }]}
      hint="Shift: regular · Option: from centre" isDefault={options.sides === POLYGON_DEFAULTS.sides} onReset={() => onChange({ ...POLYGON_DEFAULTS })} resetTitle="Back to a hexagon" />
  );
}

/** The Star dialog (Illustrator's Star tool; Animate's PolyStar "star"): how many points, and how deep they are cut (inner radius). */
export function StarPanel({ options, onChange, ...rest }: PanelBase<StarOptions>) {
  return (
    <ShapePanel name="Star" id="star" {...rest} paths={starPaths(regularBox("star", options, { x: 30, y: 32 }, 32), options)}
      fields={[
        { label: "Points", title: "Points (3–100)", value: options.points, min: 3, max: 100, onChange: (points) => onChange({ points }) },
        { label: "Inner radius", title: "Inner radius (% of the outer radius: smaller makes thinner points)", value: options.inner, suffix: "%", min: 1, max: 99, onChange: (inner) => onChange({ inner }) },
      ]}
      hint="Shift: regular · Option: from centre" isDefault={options.points === STAR_DEFAULTS.points && options.inner === STAR_DEFAULTS.inner}
      onReset={() => onChange({ ...STAR_DEFAULTS })} resetTitle="Back to a five-pointed star" />
  );
}

/** The Rectangle Grid dialog (Illustrator's Rectangular Grid): the dividers across and down inside the frame. */
export function GridPanel({ options, onChange, ...rest }: PanelBase<GridOptions>) {
  return (
    <ShapePanel name="Rectangle Grid" id="grid" {...rest} paths={gridPaths({ x0: 0, y0: 8, x1: 60, y1: 52 }, options)}
      fields={[
        { label: "Rows", title: "Horizontal dividers (0–100: lines across the grid)", value: options.rows, min: 0, max: 100, onChange: (rows) => onChange({ rows }) },
        { label: "Columns", title: "Vertical dividers (0–100: lines down the grid)", value: options.cols, min: 0, max: 100, onChange: (cols) => onChange({ cols }) },
      ]}
      hint="Shift: square · Option: from centre" isDefault={options.rows === GRID_DEFAULTS.rows && options.cols === GRID_DEFAULTS.cols}
      onReset={() => onChange({ ...GRID_DEFAULTS })} resetTitle="Back to 5 dividers each way" />
  );
}

export type NumberSpec = { key: string; label: string; title: string; suffix?: string; min: number; max: number; decimals?: number };

/**
 * A click with the Polygon, Star, Rectangle Grid or Line tool (no drag): type its numbers (Illustrator's tool boxes:
 * Radius and Sides, Radius 1 / 2 and Points, Width / Height and dividers, Length and Angle). Return draws it, Escape cancels.
 */
export function ShapeNumbersDialog({ title, specs, initial, onDone, onCancel }: { title: string; specs: NumberSpec[]; initial: Record<string, number>; onDone: (values: Record<string, number>) => void; onCancel: () => void }) {
  const [values, setValues] = useState(initial);
  const valuesRef = useRef(values);
  valuesRef.current = values;
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => { root.current?.querySelector("input")?.focus(); }, []);
  return (
    <div className="cb-cp-modal" onPointerDown={(event) => { if (event.target === event.currentTarget) onCancel(); }}>
      <div ref={root} tabIndex={-1} className="cb-light-dark cb-pencil-stroke cb-circle-size cb-shape-numbers" role="dialog" aria-label={`${title} size`}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === "Escape") { event.preventDefault(); onCancel(); }
          else if (event.key === "Enter" && !(event.target instanceof HTMLButtonElement)) { event.preventDefault(); onDone(valuesRef.current); }
        }}>
        <header><PanelClose onClose={onCancel} label="Cancel" />{title}</header>
        <div className="cb-cp-size-fields">
          {specs.map((spec) => (
            <label key={spec.key} className="cb-cp-row"><span>{spec.label}</span>
              <NumField className="cb-ps-box cb-cp-box" label={spec.title} value={values[spec.key]} suffix={spec.suffix} min={spec.min} max={spec.max} decimals={spec.decimals}
                onChange={(value) => setValues((current) => ({ ...current, [spec.key]: value }))} /></label>
          ))}
        </div>
        <div className="cb-cp-foot">
          <button type="button" className="cb-cp-reset" onClick={onCancel}>Cancel</button>
          <button type="button" className="cb-cp-reset cb-cp-ok" onClick={() => onDone(valuesRef.current)}>OK</button>
        </div>
      </div>
    </div>
  );
}
