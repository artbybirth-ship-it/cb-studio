"use client";

import { useEffect, useRef, useState } from "react";
import type { BrushTip, StrokeProfile } from "@/types";
import { scrubProps } from "@/lib/scrub";
import { STROKE_PROFILES } from "@/lib/drawStroke";
import { ProfilePreview } from "./PencilStrokePanel";
import { BrushPreview } from "./BrushStrokePanel";
import type { BrushDef } from "@/lib/brushes";

const WEIGHTS = [0.25, 0.5, 1, 2, 3, 5, 8, 10, 20];
type Menu = "weight" | "strokes" | "brushes" | null;

/**
 * The options shown at the top while Pen or Pencil is active ("Pen option header.svg"): Smooth, Stroke Weight,
 * Strokes, Brushes. Smooth and Strokes are the Pencil Stroke panel's (the selected line smoothed once more; the stroke shape).
 */
export default function DrawOptionsBar({ tool = "pen", weight, onWeight, profile, rounds, onProfile, onSmooth, brushes, brush, brushTip, onBrush }: {
  /** Circle and Rectangle have no Smooth or Brushes (their shapes are exact, and are not brushed). */
  tool?: "pen" | "pencil" | "brush" | "circle" | "rect";
  weight: number; onWeight: (value: number) => void;
  profile: StrokeProfile; rounds: Record<StrokeProfile, number>; onProfile: (profile: StrokeProfile) => void; onSmooth: () => void;
  brushes: BrushDef[]; brush: string; brushTip: BrushTip; onBrush: (id: string) => void;
}) {
  const currentBrush = brushes.find((item) => item.id === brush) || brushes[0];
  const [menu, setMenu] = useState<Menu>(null);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const close = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setMenu(null); };
    window.addEventListener("pointerdown", close, true);
    return () => window.removeEventListener("pointerdown", close, true);
  }, [menu]);
  const chevron = (which: Exclude<Menu, null>, label: string) => (
    <button type="button" className="cb-dob-chev" aria-label={label} aria-expanded={menu === which} onClick={() => setMenu(menu === which ? null : which)}>
      <svg viewBox="0 0 14 8" aria-hidden="true"><polyline points="1.2,1.2 7,6.8 12.8,1.2" fill="none" stroke="#fff" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
    </button>
  );
  return (
    <div className="cb-draw-options" ref={root} role="toolbar" aria-label="Pen options">
      {tool !== "circle" && tool !== "rect" && <div className="cb-dob-group">
        <span>Smooth</span>
        <button type="button" className="cb-dob-box cb-dob-smooth" title="Smooth the selected line (each click smooths it more; Smooth Level is in the Pencil Stroke panel)" onClick={onSmooth}>
          <svg viewBox="0 0 28 10" aria-hidden="true"><path d="M2 8 C 9 7.5, 14 3.5, 26 2.6 C 15 3.6, 9 7, 2 8 Z" fill="#fff" stroke="#fff" strokeWidth=".6" strokeLinejoin="round" /></svg>
        </button>
      </div>}
      <div className="cb-dob-group">
        <span>Stroke Weight</span>
        <input className="cb-dob-box cb-dob-weight" type="text" inputMode="decimal" aria-label="Stroke weight in points" value={`${weight}pt`}
          {...scrubProps({ value: weight, onChange: onWeight, min: 0.1, max: 200, step: 0.1, decimals: 1 })}
          onChange={(event) => { const n = parseFloat(event.target.value); if (Number.isFinite(n) && n > 0) onWeight(n); }} />
        {chevron("weight", "Stroke weights")}
        {menu === "weight" && (
          <ul className="cb-dob-menu" role="menu">
            {WEIGHTS.map((w) => <li key={w}><button type="button" role="menuitem" className={w === weight ? "active" : ""} onClick={() => { onWeight(w); setMenu(null); }}>{w}pt</button></li>)}
          </ul>
        )}
      </div>
      <div className="cb-dob-group">
        <span>Strokes</span>
        <div className="cb-dob-preview cb-dob-strokes" title={STROKE_PROFILES.find((item) => item.id === profile)?.label}><ProfilePreview profile={profile} round={rounds[profile]} /></div>
        {chevron("strokes", "Strokes")}
        {menu === "strokes" && (
          <ul className="cb-dob-menu cb-dob-strokes-menu" role="menu">
            {STROKE_PROFILES.map((item) => (
              <li key={item.id}>
                <button type="button" role="menuitem" className={item.id === profile ? "active" : ""} onClick={() => { onProfile(item.id); setMenu(null); }}>
                  <ProfilePreview profile={item.id} round={rounds[item.id]} />{item.label}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {tool !== "circle" && tool !== "rect" && <div className="cb-dob-group">
        <span>Brushes</span>
        <div className="cb-dob-preview cb-dob-brushes" title={currentBrush?.name}>{currentBrush ? <BrushPreview kind={currentBrush.kind} tip={brushTip} /> : <i />}</div>
        {chevron("brushes", "Brushes")}
        {menu === "brushes" && (
          <ul className="cb-dob-menu cb-dob-strokes-menu" role="menu">
            {brushes.map((item) => (
              <li key={item.id}>
                <button type="button" role="menuitem" className={item.id === brush ? "active" : ""} onClick={() => { onBrush(item.id); setMenu(null); }}>
                  <BrushPreview kind={item.kind} tip={item.tip || brushTip} />{item.name}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>}
    </div>
  );
}
