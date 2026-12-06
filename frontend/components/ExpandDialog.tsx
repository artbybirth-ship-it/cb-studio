"use client";

import { useEffect, useRef, useState } from "react";
import PanelClose from "@/components/PanelClose";

export type ExpandOptions = { object: boolean; fill: boolean; stroke: boolean };

/**
 * Object › Expand… (Illustrator): what to turn into plain shapes. Object: text becomes its letters' outlines (Type › Create
 * Outlines). Fill: the fill becomes a shape of its own. Stroke: the line becomes filled shapes that look as it did.
 * A box is greyed out when nothing selected has it. Return is OK, Escape cancels.
 */
export default function ExpandDialog({ initial, has, onDone, onCancel }: {
  initial: ExpandOptions; has: ExpandOptions; onDone: (options: ExpandOptions) => void; onCancel: () => void;
}) {
  const [options, setOptions] = useState(initial);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => { root.current?.querySelector<HTMLButtonElement>("button.cb-expand-ok")?.focus(); }, []);
  const usable = (has.object && options.object) || (has.stroke && options.stroke) || (has.fill && options.fill);
  const rows: { key: keyof ExpandOptions; label: string; title: string }[] = [
    { key: "object", label: "Object", title: "Text becomes the outlines of its letters (Create Outlines)" },
    { key: "fill", label: "Fill", title: "The fill becomes a shape of its own" },
    { key: "stroke", label: "Stroke", title: "The line becomes filled shapes that look exactly as it did (weight, corners, ends, dashes, arrowheads, brush)" },
  ];
  return (
    <div className="cb-cp-modal" onPointerDown={(event) => { if (event.target === event.currentTarget) onCancel(); }}>
      <div ref={root} tabIndex={-1} className="cb-light-dark cb-pencil-stroke cb-circle-size cb-expand-dialog" role="dialog" aria-modal="true" aria-label="Expand"
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === "Escape") { event.preventDefault(); onCancel(); }
          else if (event.key === "Enter") { event.preventDefault(); if (usable) onDone(options); }
        }}>
        <header><PanelClose onClose={onCancel} label="Cancel" />Expand</header>
        <div className="cb-expand-body">
          <span className="cb-expand-title">Expand</span>
          {rows.map((row) => {
            const on = has[row.key] && options[row.key];
            return (
              <button key={row.key} type="button" role="checkbox" aria-checked={on} disabled={!has[row.key]} className={`cb-dont-show cb-expand-row ${on ? "on" : ""}`}
                title={has[row.key] ? row.title : `${row.label}: nothing selected has one`}
                onClick={() => setOptions((current) => ({ ...current, [row.key]: !current[row.key] }))}>
                <span className="cb-dont-show-box" aria-hidden="true">
                  {on && <svg viewBox="0 0 12 9"><polyline points="1 4.6 4.3 7.9 11 1.1" fill="none" stroke="#fff" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" /></svg>}
                </span>
                <span className="cb-dont-show-label">{row.label}</span>
              </button>
            );
          })}
        </div>
        <div className="cb-cp-foot">
          <button type="button" className="cb-cp-reset" onClick={onCancel}>Cancel</button>
          <button type="button" className="cb-cp-reset cb-cp-ok cb-expand-ok" disabled={!usable} onClick={() => onDone(options)}>OK</button>
        </div>
      </div>
    </div>
  );
}
