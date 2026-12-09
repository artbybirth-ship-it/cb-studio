"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import type { ArrowHead, StrokeProfile } from "@/types";
import PanelClose from "@/components/PanelClose";
import { scrubProps } from "@/lib/scrub";
import { cornerAnchor } from "@/lib/drawing";
import { ARROWHEADS, STROKE_CAPS, STROKE_JOINS, STROKE_PROFILES, drawingShapes, type StrokeCap, type StrokeJoin } from "@/lib/drawStroke";
import DontShowAgain from "./DontShowAgain";

/** Dashed Line: on / off, then dash, gap, dash, gap (pt). The numbers stay when it is turned off. */
export type DashState = { on: boolean; dash: number; gap: number; dash2: number; gap2: number };
const WEIGHTS = [0.25, 0.5, 0.75, 1, 2];

/** A stroke on a straight line, drawn by the canvas's own code (lib/drawStroke): the panel's previews. */
export function StrokePreview({ profile = "uniform", weight, length, arrowStart, arrowEnd, viewBox, className }: {
  profile?: StrokeProfile; weight: number; length: number; arrowStart?: ArrowHead; arrowEnd?: ArrowHead; viewBox: string; className?: string;
}) {
  const { shapes } = drawingShapes({ strokeColor: "#000000", strokeWidth: weight, strokeProfile: profile, strokeCap: "butt", arrowStart, arrowEnd }, [{ anchors: [cornerAnchor(0, 0), cornerAnchor(length, 0)], closed: false }]);
  return (
    <svg className={className} viewBox={viewBox} aria-hidden="true">
      {shapes.map((shape, index) => <path key={index} d={shape.d} fill={shape.fill} stroke={shape.stroke} strokeWidth={shape.strokeWidth} strokeDasharray={shape.dash} strokeLinecap={shape.cap} opacity={shape.opacity} strokeLinejoin="round" />)}
    </svg>
  );
}
/** The previews use the design's own units ("pen.pdf": a 104.58 × 7.22 stroke in a 116.19 × 31.13 tile). */
export const ProfilePreview = ({ profile, className }: { profile: StrokeProfile; className?: string }) => (
  <StrokePreview className={className} profile={profile} weight={7.22} length={104.58} viewBox="-5.81 -15.565 116.19 31.13" />
);
const ArrowPreview = ({ which, kind }: { which: "start" | "end"; kind: ArrowHead }) => (
  <StrokePreview className="cb-ps-arrow-preview" weight={1} length={19.13} arrowStart={which === "start" ? kind : undefined} arrowEnd={which === "end" ? kind : undefined} viewBox="-6.25 -8.87 30.46 17.75" />
);

const Chevron = () => (
  <svg className="cb-ps-chev" viewBox="0 0 9.45 4.72" aria-hidden="true"><polyline points="0 0 4.73 4.72 9.45 0" fill="none" stroke="#fff" strokeWidth="1" strokeMiterlimit="10" /></svg>
);

/** A number box: drag it sideways to change it (lib/scrub), or click and type; it shows its unit when not being typed in. */
export function NumField({ value, onChange, min, max, step = 1, decimals = 0, suffix = "", label, className, disabled, style }: {
  value: number; onChange: (value: number) => void; min: number; max: number; step?: number; decimals?: number; suffix?: string; label: string; className?: string; disabled?: boolean; style?: React.CSSProperties;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const clamp = (n: number) => Math.max(min, Math.min(max, Math.round(n * 10 ** decimals) / 10 ** decimals));
  return (
    <input className={className} style={style} type="text" inputMode="decimal" aria-label={label} title={label} disabled={disabled}
      value={draft ?? `${value}${suffix}`}
      {...scrubProps({ value, onChange, min, max, step, decimals, disabled })}
      onFocus={(event) => { setDraft(String(value)); const input = event.currentTarget; requestAnimationFrame(() => input.select()); }}
      onChange={(event) => { setDraft(event.target.value); const n = parseFloat(event.target.value); if (Number.isFinite(n)) onChange(clamp(n)); }}
      onBlur={() => setDraft(null)}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === "Escape") { event.preventDefault(); event.currentTarget.blur(); }
        else if (event.key === "ArrowUp" || event.key === "ArrowDown") { event.preventDefault(); const next = clamp(value + (event.key === "ArrowUp" ? step : -step) * (event.shiftKey ? 10 : 1)); onChange(next); setDraft(String(next)); }
      }} />
  );
}

/** Smooth Level 0–4: click or drag along it, or use the arrow keys. (Pencil Tool Options shows it as Fidelity.) */
export function LevelSlider({ value, onChange, label = "Smooth Level", title = "Smooth Level: how smooth new Pencil lines are, and how much Smooth does", className = "" }: {
  value: number; onChange: (value: number) => void; label?: string; title?: string; className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const fromX = (clientX: number) => {
    const box = ref.current?.getBoundingClientRect();
    if (!box) return;
    const next = Math.max(0, Math.min(4, Math.round(((clientX - box.left) / box.width) * 4)));
    if (next !== value) onChange(next);
  };
  return (
    <div className={`cb-ps-slider ${className}`} ref={ref} role="slider" tabIndex={0} aria-label={label} aria-valuemin={0} aria-valuemax={4} aria-valuenow={value}
      title={title}
      onPointerDown={(event) => { if (event.button !== 0) return; event.currentTarget.setPointerCapture(event.pointerId); fromX(event.clientX); }}
      onPointerMove={(event) => { if (event.currentTarget.hasPointerCapture(event.pointerId)) fromX(event.clientX); }}
      onKeyDown={(event) => {
        if (event.key === "ArrowLeft" || event.key === "ArrowDown") { event.preventDefault(); onChange(Math.max(0, value - 1)); }
        if (event.key === "ArrowRight" || event.key === "ArrowUp") { event.preventDefault(); onChange(Math.min(4, value + 1)); }
      }}>
      <svg className="cb-ps-ruler" viewBox="0 0 146.12 3.83" aria-hidden="true">
        <polyline points="146.12 3.83 146.12 0 0 0 0 3.83" fill="none" stroke="#b1b1b1" strokeWidth=".5" strokeMiterlimit="10" />
        {[36.53, 73.06, 109.59].map((x) => <line key={x} x1={x} y1="0" x2={x} y2="3.83" stroke="#b1b1b1" strokeWidth=".5" />)}
      </svg>
      {[0, 1, 2, 3, 4].map((n) => <span key={n} className={`cb-ps-tick ${n === value ? "active" : ""}`} style={{ left: `${n * 25}%` }}>{n}</span>)}
      <i className="cb-ps-track" />
      <i className="cb-ps-knob" style={{ left: `${value * 25}%` }} />
    </div>
  );
}

/** Cap's and Corner's pictures, in the design's own coordinates ("new stroke design.svg"), each in its 27.53 square. */
const art = (box: string, shape: string, line: string, dot: [number, number]) => (
  <svg viewBox={`${box} 27.53 27.53`} aria-hidden="true">
    <path d={shape} /><path d={line} fill="none" stroke="#4f80ff" strokeWidth=".75" /><rect x={dot[0]} y={dot[1]} width="2.58" height="2.58" fill="#fff" stroke="#4f80ff" strokeWidth=".5" />
  </svg>
);
const CAP_ART: Record<StrokeCap, ReactNode> = {
  butt: art("158.06 106.56", "M169.27 112.51h10.37v15.64h-10.37z", "M169.46 120.33h10.18", [168.17, 119.04]),
  round: art("185.59 106.56", "M198.92 112.51h8.69v15.64h-8.69a7.82 7.82 0 0 1 0-15.64z", "M197.42 120.33h10.19", [196.13, 119.04]),
  square: art("213.12 106.56", "M219.06 112.51h16.43v15.64h-16.43z", "M225.3 120.33h10.19", [224.01, 119.04]),
};
const CORNER_ART: Record<StrokeJoin, ReactNode> = {
  miter: art("158.06 168.46", "M175.27 190.79h-12v-17.13h17.11v12h-5.11z", "M169.27 190.79v-11.13h11.11", [167.98, 178.37]),
  round: art("185.59 168.46", "M202.8 191.73h-12V180.6a6 6 0 0 1 6-6h11.11v12h-5.11z", "M196.8 191.73V180.6h11.11", [195.51, 179.31]),
  bevel: art("213.12 168.46", "M230.72 191.73h-12V180.6l6-6h11.11v12h-5.11z", "M224.72 191.73V180.6h11.11", [223.43, 179.31]),
};
function Choice<T extends string>({ label, options, art, value, disabled, onPick }: { label: string; options: { id: T; label: string }[]; art: Record<T, ReactNode>; value: T | null; disabled: boolean; onPick: (id: T) => void }) {
  return (
    <div className={`cb-ps-choice cb-ps-choice-${label.toLowerCase()} ${disabled ? "off" : ""}`} role="radiogroup" aria-label={label}>
      <span>{label}</span>
      {options.map((item) => (
        <button key={item.id} type="button" role="radio" aria-checked={value === item.id} aria-label={item.label} disabled={disabled}
          title={disabled ? "A brush makes its own ends and corners" : item.label} onClick={() => onPick(item.id)}>{art[item.id]}</button>
      ))}
    </div>
  );
}

type Props = {
  left: number;
  top: number;
  onClose: () => void;
  profile: StrokeProfile;
  onProfile: (profile: StrokeProfile) => void;
  /** null: an older drawing with ends no cap looks like. */
  cap: StrokeCap | null;
  onCap: (cap: StrokeCap) => void;
  corner: StrokeJoin;
  onCorner: (corner: StrokeJoin) => void;
  /** A brushed line (its brush makes its ends): Cap and Corner are greyed out. */
  brushed: boolean;
  expanded: boolean;
  onExpanded: (expanded: boolean) => void;
  weight: number;
  onWeight: (weight: number) => void;
  arrows: { start: ArrowHead; end: ArrowHead };
  onArrow: (which: "start" | "end", kind: ArrowHead) => void;
  dash: DashState;
  onDash: (patch: Partial<DashState>) => void;
  /** ☰ › Join Strokes (⌘J). */
  onJoin: () => void;
  /** ☰ › Expand… (Illustrator's Object › Expand). */
  onExpand?: () => void;
};
/** ☰'s card ("stroke update.svg"): Show options opens Weight, Arrowheads and Dashed Line; below it the drawing aids. Only Join
 *  works yet; the others are drawn as designed (their ticks are the design's defaults) and say "coming soon". */
const SHOW_OPTIONS: { id: string; label: string; key?: string; tick?: boolean }[] = [
  { id: "join", label: "Join Strokes", key: "⌘J" },
  { id: "expand", label: "Expand…", key: "⌘E" },
  { id: "wireframes", label: "Wireframes", key: "⌘Y" },
  { id: "guides", label: "Smart Guides", key: "⌘U", tick: true },
  { id: "grid", label: "Snap to Grid", key: "⌘⇧'", tick: true },
  { id: "point", label: "Snap to Point", key: "⌥⇧'" },
  { id: "pixel", label: "Snap to Pixel", tick: true },
];
type Pop = "menu" | "weight" | "start" | "end" | null;

/**
 * The Stroke dialog (Draw › Stroke, alt+S; "new stroke design.svg"): the stroke shapes, Cap and Corner, and behind
 * the ☰ menu's Show options: Weight, Arrowheads and Dashed Line. Every change sets the next
 * Pen, Pencil, Circle and Rectangle lines and the selected drawing (EditorShell). It is not tied to a tool; the
 * Pencil's own settings are in Pencil Tool Options. Sizes are the design's, at 1 SVG unit = 1.4646px.
 */
export default function PencilStrokePanel(props: Props) {
  const { profile, expanded, weight, arrows, dash } = props;
  const [pop, setPop] = useState<Pop>(null);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!pop) return;
    const close = (event: PointerEvent) => { if (!(event.target as Element | null)?.closest?.(`[data-ps-pop="${pop}"]`)) setPop(null); };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") { event.stopPropagation(); setPop(null); } };
    window.addEventListener("pointerdown", close, true);
    window.addEventListener("keydown", escape, true);
    return () => { window.removeEventListener("pointerdown", close, true); window.removeEventListener("keydown", escape, true); };
  }, [pop]);
  const toggle = (which: Exclude<Pop, null>) => setPop((current) => (current === which ? null : which));

  const arrowPicker = (which: "start" | "end") => (
    <div className={`cb-ps-arrow cb-ps-arrow-${which}`} data-ps-pop={which}>
      <button type="button" className={`cb-ps-combo ${pop === which ? "open" : ""}`} aria-haspopup="listbox" aria-expanded={pop === which}
        title={`${which === "start" ? "Start" : "End"} arrowhead: ${ARROWHEADS.find((item) => item.id === arrows[which])?.label}`} onClick={() => toggle(which)}>
        <span className="cb-ps-combo-face"><ArrowPreview which={which} kind={arrows[which]} /></span>
        <span className="cb-ps-combo-chev"><Chevron /></span>
      </button>
      {pop === which && (
        <ul className="cb-ps-pop cb-ps-arrow-list" role="listbox" aria-label={`${which === "start" ? "Start" : "End"} arrowhead`}>
          {ARROWHEADS.map((item) => (
            <li key={item.id}>
              <button type="button" role="option" aria-selected={arrows[which] === item.id} className={arrows[which] === item.id ? "active" : ""} onClick={() => { props.onArrow(which, item.id); setPop(null); }}>
                <span className="cb-ps-combo-face"><ArrowPreview which={which} kind={item.id} /></span>{item.label}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );

  return (
    <div ref={root} className={`cb-light-dark cb-pencil-stroke cb-stroke-panel ${expanded ? "expanded" : ""}`} style={{ left: props.left, top: props.top }} role="dialog" aria-label="Stroke">
      <header>
        <PanelClose onClose={props.onClose} label="Close Stroke" />
        Stroke
        <span className="cb-ps-menu" data-ps-pop="menu">
          <button type="button" className="cb-ps-menu-button" aria-haspopup="menu" aria-expanded={pop === "menu"} title="Options" onClick={() => toggle("menu")}>
            <svg viewBox="0 0 13.57 13.57" aria-hidden="true"><rect x="2.87" y="3.3" width="7.82" height=".86" fill="#fff" /><rect x="2.87" y="6.36" width="7.82" height=".86" fill="#fff" /><rect x="2.87" y="9.42" width="7.82" height=".86" fill="#fff" /></svg>
          </button>
          {pop === "menu" && (
            <span className="cb-ps-showcard" role="menu" aria-label="Stroke options">
              <button type="button" role="menuitem" className="cb-ps-showcard-head" title={expanded ? "Hide Weight, Arrowheads and Dashed Line" : "Show Weight, Arrowheads and Dashed Line"}
                onClick={() => { props.onExpanded(!expanded); setPop(null); }}>{expanded ? "Hide options" : "Show options"}</button>
              {SHOW_OPTIONS.map((item) => {
                const works = item.id === "join" || (item.id === "expand" && Boolean(props.onExpand));
                return (
                  <button key={item.id} type="button" role="menuitem" className={`cb-ps-showcard-item ${works ? "" : "soon"}`} aria-disabled={!works}
                    title={item.id === "expand" ? "Expand (Illustrator): the selected lines become filled shapes that look the same, text becomes outlines"
                      : works ? "Join the selected lines at their nearest ends (one open line is closed)" : `${item.label}: coming soon`}
                    onClick={() => { if (!works) return; setPop(null); if (item.id === "expand") props.onExpand?.(); else props.onJoin(); }}>
                    {item.tick && <svg viewBox="292.18 106.33 6.74 4.52" aria-hidden="true"><polyline points="298.92 106.33 294.41 110.85 292.18 108.62" fill="none" stroke="#fff" strokeWidth=".63" strokeMiterlimit="10" /></svg>}
                    {item.label}{item.key ? ` (${item.key})` : ""}
                  </button>
                );
              })}
            </span>
          )}
        </span>
      </header>

      <div className="cb-ps-list" role="listbox" aria-label="Strokes">
        {STROKE_PROFILES.map((item) => (
          <button key={item.id} type="button" role="option" aria-selected={profile === item.id} className="cb-ps-tile" title={item.label} onClick={() => props.onProfile(item.id)}>
            <ProfilePreview profile={item.id} />
          </button>
        ))}
      </div>
      <Choice label="Cap" options={STROKE_CAPS} art={CAP_ART} value={props.brushed ? null : props.cap} disabled={props.brushed} onPick={props.onCap} />
      <Choice label="Corner" options={STROKE_JOINS} art={CORNER_ART} value={props.brushed ? null : props.corner} disabled={props.brushed} onPick={props.onCorner} />

      {expanded && (
        <div className="cb-ps-options">
          <i className="cb-ps-rule" aria-hidden="true" />
          <span className="cb-ps-label cb-ps-weight-label">Weight</span>
          <div className="cb-ps-weight" data-ps-pop="weight">
            <NumField className="cb-ps-weight-input" label="Stroke weight (pt)" value={weight} suffix="pt" min={0.1} max={200} step={0.1} decimals={2} onChange={props.onWeight} />
            <button type="button" className={`cb-ps-weight-chev ${pop === "weight" ? "open" : ""}`} aria-label="Stroke weights" aria-haspopup="listbox" aria-expanded={pop === "weight"} onClick={() => toggle("weight")}><Chevron /></button>
            {pop === "weight" && (
              <ul className="cb-ps-pop cb-ps-weight-list" role="listbox" aria-label="Stroke weight">
                {WEIGHTS.map((value) => (
                  <li key={value}>
                    <button type="button" role="option" aria-selected={value === weight} className={value === weight ? "active" : ""} onClick={() => { props.onWeight(value); setPop(null); }}>
                      {value === weight && <svg viewBox="0 0 7.44 5.03" aria-hidden="true"><polyline points="0 2.4 2.6 5.03 7.44 0" fill="none" stroke="#fff" strokeWidth="1" strokeMiterlimit="10" /></svg>}
                      {value} pt
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <span className="cb-ps-label cb-ps-arrows-label">Arrowheads</span>
          {arrowPicker("start")}
          {arrowPicker("end")}

          <button type="button" role="checkbox" aria-checked={dash.on} className={`cb-ps-dash-check ${dash.on ? "on" : ""}`} title="Dashed Line" onClick={() => props.onDash({ on: !dash.on })}>
            {dash.on && <svg viewBox="0 0 10.16 6.39" aria-hidden="true"><polyline points="10.16 0 3.77 6.39 0 2.62" fill="none" stroke="#fff" strokeWidth="1" strokeMiterlimit="10" /></svg>}
          </button>
          <span className="cb-ps-label cb-ps-dash-label" onClick={() => props.onDash({ on: !dash.on })}>Dashed Line</span>
          {(["dash", "gap", "dash2", "gap2"] as const).map((key, index) => (
            <span key={key} className={`cb-ps-dash-field ${dash.on ? "" : "off"}`} style={{ left: 138.9 + index * 46.5 }}>
              <NumField className="cb-ps-box" label={`${index % 2 ? "Gap" : "Dash"} ${index < 2 ? 1 : 2} (pt)`} value={dash[key]} min={0} max={500} step={0.5} decimals={1} disabled={!dash.on} onChange={(value) => props.onDash({ [key]: value })} />
              <em>{index % 2 ? "gap" : "dash"}</em>
            </span>
          ))}
        </div>
      )}
      <DontShowAgain id="stroke" className="abs" />
    </div>
  );
}
