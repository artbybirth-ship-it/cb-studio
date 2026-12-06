"use client";

import { useEffect, useState } from "react";
import type { BrushKind, BrushTip } from "@/types";
import PanelClose from "@/components/PanelClose";
import { cornerAnchor } from "@/lib/drawing";
import { drawingShapes } from "@/lib/drawStroke";
import { BRUSH_LIBRARY, BRUSH_TIPS, type BrushDef } from "@/lib/brushes";
import DontShowAgain from "./DontShowAgain";

/** A brush on a straight line, painted by the canvas's own code: the design's tile is 172.49 × 22 units, the stroke 165 long. */
export function BrushPreview({ kind, tip, className, viewBox = "-3.7 -11 172.49 22", length = 165, weight = 2.6 }: { kind: BrushKind; tip: BrushTip; className?: string; viewBox?: string; length?: number; weight?: number }) {
  const { shapes } = drawingShapes({ strokeColor: "#251f20", strokeWidth: weight, brushKind: kind, brushTip: tip }, [{ anchors: [cornerAnchor(0, 0), cornerAnchor(length, 0)], closed: false }]);
  return (
    <svg className={className} viewBox={viewBox} aria-hidden="true">
      {shapes.map((shape, index) => <path key={index} d={shape.d} fill={shape.fill} stroke={shape.stroke} strokeWidth={shape.strokeWidth} opacity={shape.opacity} strokeLinejoin="round" />)}
    </svg>
  );
}

/** The four tips as "brush.svg" draws them (24.93 square buttons): small dot, large dot, slanted flat nib, small dot (tapered). */
const TipMark = ({ tip }: { tip: BrushTip }) => (
  <svg viewBox="0 0 24.93 24.93" aria-hidden="true">
    {tip === "flat"
      ? <ellipse cx="12.465" cy="12.465" rx="3.38" ry=".54" transform="rotate(-39.16 12.465 12.465)" />
      : <circle cx="12.465" cy="12.465" r={tip === "roundLarge" ? 4.09 : 1.96} />}
  </svg>
);

type Props = {
  left: number;
  top: number;
  onClose: () => void;
  brushes: BrushDef[];
  selected: string;
  onSelect: (id: string) => void;
  tip: BrushTip;
  onTip: (tip: BrushTip) => void;
  liked: string[];
  onLike: (id: string) => void;
  onAddFromLibrary: (id: string) => void;
  onCreate: () => void;
  onDelete: (id: string) => void;
  onRename: (id: string, name: string) => void;
};

/**
 * The Brush Stroke dialog ("brush.svg", 1 SVG unit = 1.4646px): the brushes with their names, the four
 * tips, and the bar with the Brush Library, Like, New brush and Delete brush. The art of the bar is the
 * design's own; the buttons sit over it.
 */
export default function BrushStrokePanel(props: Props) {
  const { brushes, selected, tip, liked } = props;
  const [library, setLibrary] = useState(false);
  const [renaming, setRenaming] = useState<string | null>(null);
  useEffect(() => {
    if (!library) return;
    const close = (event: PointerEvent) => { if (!(event.target as Element | null)?.closest?.("[data-bs-library]")) setLibrary(false); };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") { event.stopPropagation(); setLibrary(false); } };
    window.addEventListener("pointerdown", close, true);
    window.addEventListener("keydown", escape, true);
    return () => { window.removeEventListener("pointerdown", close, true); window.removeEventListener("keydown", escape, true); };
  }, [library]);
  const current = brushes.find((item) => item.id === selected);
  const isLiked = liked.includes(selected);
  const libraryList = BRUSH_LIBRARY.slice().sort((a, b) => Number(liked.includes(b.id)) - Number(liked.includes(a.id)));

  return (
    <div className="cb-light-dark cb-pencil-stroke cb-brush-stroke" style={{ left: props.left, top: props.top }} role="dialog" aria-label="Brush Stroke">
      <header><PanelClose onClose={props.onClose} label="Close Brush Stroke" />Brush Stroke</header>

      {/* The design's own art for the rule and the bar (pointer-events off; the buttons below sit on it). */}
      <svg className="cb-bs-art" viewBox="75.75 14.17 227.61 292.74" aria-hidden="true">
        <line x1="91.11" y1="193.2" x2="290.3" y2="193.2" stroke="#444343" strokeMiterlimit="10" />
        <rect x="85.89" y="275.62" width="208.94" height="22.41" rx="6.3" fill="none" stroke="#757575" strokeMiterlimit="10" />
        <g fill="none" stroke="#fff" strokeWidth=".5" strokeMiterlimit="10">
          <rect x="100.4" y="282.66" width="3.64" height="8.23" rx=".42" />
          <rect x="96.47" y="283.51" width="2.7" height="7.35" rx=".53" />
          <rect x="105.31" y="283.54" width="2.7" height="7.35" rx=".53" transform="translate(-52.16 25.21) rotate(-10.85)" />
          <line x1="96.47" y1="289.29" x2="99.17" y2="289.29" />
          <line x1="96.47" y1="288.55" x2="99.17" y2="288.55" />
        </g>
        <rect x="101.13" y="283.54" width="2.26" height="3.23" fill="#fff" />
        <polyline points="112.47 284.85 117.2 289.58 121.92 284.85" fill="none" stroke="#fff" strokeMiterlimit="10" />
        <path fill={isLiked ? "#fff" : "none"} stroke="#fff" strokeMiterlimit="10" d="M229.19,292.68H229.19s0,0,0,0h-.01s0,0,0,0c-2.85-1.06-6.32-4.59-6.07-7.88v-.02c0-1.67,1.37-3.03,3.04-3.03s2.91,1.23,3.04,2.79c0,.01,0,.02,0,.03h0c.04-.44.16-.84.35-1.21h0c.03-.05.06-.1.09-.15h0c.03-.06.07-.12.11-.17,0,0,0,0,0,0,.11-.15.22-.29.35-.41.1-.11.21-.2.33-.29h0c.12-.08.24-.16.36-.23.13-.07.26-.13.4-.18.33-.11.68-.18,1.04-.18s.73.07,1.05.18q.12.04.22.09c.34.16.66.39.92.66.07.06.13.14.19.21.41.52.66,1.17.67,1.89v.02c0,.06,0,.12,0,.18,0-.03,0-.07,0-.1C235.46,288.15,232.02,291.64,229.19,292.68Z" />
        <g stroke="#fff" strokeMiterlimit="10"><line x1="257.37" y1="281.04" x2="257.37" y2="292.61" /><line x1="263.16" y1="286.82" x2="251.59" y2="286.82" /></g>
        <path fill="#fff" d="M285.99,283.09l.04-.44h-.08c-.2-1.16-1.21-2.05-2.43-2.05h-.87c-.12-.44-.41-.76-.76-.76h-2.3c-.35,0-.64.32-.76.76h-1.02c-1.21,0-2.22.89-2.42,2.05h-.08l.03.44v.4h.04l.72,8.38c.07.79.72,1.39,1.51,1.39h6.12c.79,0,1.44-.6,1.51-1.39l.72-8.38h.03V283.09ZM280.25,283.49v8.93h-1.21l-.39-8.93H280.25ZM281.09,283.49h1.59l-.38,8.93h-1.21V283.49ZM276.94,291.8l-.72-8.31h1.59l.39,8.93h-.59C277.26,292.42,276.97,292.15,276.94,291.8ZM283.73,292.42h-.59l.38-8.93h1.6l-.72,8.31C284.37,292.15,284.08,292.42,283.73,292.42Z" />
        <rect x="276.48" y="290.98" width="8.21" height="1.92" fill="#fff" />
      </svg>

      <div className="cb-bs-list" role="listbox" aria-label="Brushes">
        {brushes.map((item, index) => (
          <div key={item.id} className={`cb-bs-row ${item.id === selected ? "active" : ""}`} style={{ top: index * 64.94 }}>
            {renaming === item.id ? (
              <input className="cb-bs-name cb-bs-rename" defaultValue={item.name} autoFocus aria-label="Brush name"
                onBlur={(event) => { props.onRename(item.id, event.currentTarget.value.trim() || item.name); setRenaming(null); }}
                onKeyDown={(event) => { event.stopPropagation(); if (event.key === "Enter") event.currentTarget.blur(); if (event.key === "Escape") setRenaming(null); }} />
            ) : (
              <span className="cb-bs-name" title={item.custom ? "Double-click to rename" : undefined} onDoubleClick={() => item.custom && setRenaming(item.id)}>{item.name}</span>
            )}
            {item.id === selected && <svg className="cb-ps-check cb-bs-check" viewBox="0 0 21.3 14" aria-hidden="true"><polyline points="21.3 0 7.32 14 0 6.66" fill="none" stroke="#fff" strokeWidth="1.46" strokeMiterlimit="10" /></svg>}
            <button type="button" role="option" aria-selected={item.id === selected} className="cb-bs-tile" title={item.name} onClick={() => props.onSelect(item.id)}>
              <BrushPreview kind={item.kind} tip={item.id === selected ? tip : item.tip || tip} />
            </button>
          </div>
        ))}
      </div>

      {BRUSH_TIPS.map((item, index) => (
        <button key={item.id} type="button" className={`cb-bs-tip ${tip === item.id ? "active" : ""}`} style={{ left: 138.5 + index * 42.8 }} title={item.label} aria-label={item.label} aria-pressed={tip === item.id} onClick={() => props.onTip(item.id)}>
          <TipMark tip={item.id} />
        </button>
      ))}

      <div className="cb-bs-library" data-bs-library="">
        <button type="button" className="cb-bs-bar-button cb-bs-library-button" title="Brush Library" aria-haspopup="listbox" aria-expanded={library} onClick={() => setLibrary((open) => !open)} />
        {library && (
          <ul className="cb-ps-pop cb-bs-library-list" role="listbox" aria-label="Brush Library">
            {libraryList.map((item) => {
              const added = brushes.some((own) => own.id === item.id);
              return (
                <li key={item.id}>
                  <button type="button" role="option" aria-selected={added} title={added ? `${item.name}: in your brushes (click to use it)` : `Add ${item.name} to your brushes`} onClick={() => { props.onAddFromLibrary(item.id); setLibrary(false); }}>
                    <span className="cb-bs-library-face"><BrushPreview kind={item.kind} tip="round" /></span>
                    <span className="cb-bs-library-name">{item.name}</span>
                    {liked.includes(item.id) && <em aria-label="Liked">♥</em>}
                    <kbd>{added ? "✓" : "+"}</kbd>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      <button type="button" className="cb-bs-bar-button cb-bs-like" title={isLiked ? `Unlike ${current?.name || "brush"}` : `Like ${current?.name || "brush"} (liked brushes come first in the Brush Library)`} aria-pressed={isLiked} onClick={() => props.onLike(selected)} />
      <button type="button" className="cb-bs-bar-button cb-bs-new" title="Create new brush (a copy of this brush with the chosen tip, double-click its name to rename it)" onClick={props.onCreate} />
      <button type="button" className="cb-bs-bar-button cb-bs-delete" title={brushes.length > 1 ? `Delete ${current?.name || "brush"} from your brushes (the Brush Library still has the built-in ones)` : "The last brush can't be deleted"} disabled={brushes.length < 2} onClick={() => props.onDelete(selected)} />
      <DontShowAgain id="brush" className="abs" />
    </div>
  );
}
