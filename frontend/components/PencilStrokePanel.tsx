"use client";

import { useEffect, useRef, useState } from "react";
import type { ArrowHead, StrokeProfile } from "@/types";
import PanelClose from "@/components/PanelClose";
import { scrubProps } from "@/lib/scrub";
import { cornerAnchor } from "@/lib/drawing";
import { ARROWHEADS, ROUND_MAX, STROKE_PROFILES, drawingShapes } from "@/lib/drawStroke";

/** Dashed Line: on / off, then dash, gap, dash, gap (pt). The numbers stay when it is turned off. */
export type DashState = { on: boolean; dash: number; gap: number; dash2: number; gap2: number };
const WEIGHTS = [0.25, 0.5, 0.75, 1, 2];

/** A stroke on a straight line, drawn by the canvas's own code (lib/drawStroke): the panel's previews. */
export function StrokePreview({ profile = "uniform", round = 0, weight, length, arrowStart, arrowEnd, viewBox, className }: {
  profile?: StrokeProfile; round?: number; weight: number; length: number; arrowStart?: ArrowHead; arrowEnd?: ArrowHead; viewBox: string; className?: string;
}) {
  const { shapes } = drawingShapes({ strokeColor: "#000000", strokeWidth: weight, strokeProfile: profile, strokeRound: round, arrowStart, arrowEnd }, [{ anchors: [cornerAnchor(0, 0), cornerAnchor(length, 0)], closed: false }]);
  return (
    <svg className={className} viewBox={viewBox} aria-hidden="true">
      {shapes.map((shape, index) => <path key={index} d={shape.d} fill={shape.fill} stroke={shape.stroke} strokeWidth={shape.strokeWidth} strokeDasharray={shape.dash} strokeLinecap={shape.cap} opacity={shape.opacity} strokeLinejoin="round" />)}
    </svg>
  );
}
/** The previews use the design's own units ("pen.pdf": a 104.58 × 7.22 stroke in a 116.19 × 31.13 tile). */
export const ProfilePreview = ({ profile, round, className }: { profile: StrokeProfile; round: number; className?: string }) => (
  <StrokePreview className={className} profile={profile} round={round} weight={7.22} length={104.58} viewBox="-5.81 -15.565 116.19 31.13" />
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

/** Smooth Level 0–4: click or drag along it, or use the arrow keys. */
function LevelSlider({ value, onChange }: { value: number; onChange: (value: number) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const fromX = (clientX: number) => {
    const box = ref.current?.getBoundingClientRect();
    if (!box) return;
    const next = Math.max(0, Math.min(4, Math.round(((clientX - box.left) / box.width) * 4)));
    if (next !== value) onChange(next);
  };
  return (
    <div className="cb-ps-slider" ref={ref} role="slider" tabIndex={0} aria-label="Smooth Level" aria-valuemin={0} aria-valuemax={4} aria-valuenow={value}
      title="Smooth Level: how smooth new Pencil lines are, and how much Smooth does"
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

type Props = {
  left: number;
  top: number;
  onClose: () => void;
  profile: StrokeProfile;
  rounds: Record<StrokeProfile, number>;
  onProfile: (profile: StrokeProfile) => void;
  onRound: (profile: StrokeProfile, value: number) => void;
  expanded: boolean;
  onExpanded: (expanded: boolean) => void;
  smoothLevel: number;
  onSmoothLevel: (level: number) => void;
  onSmooth: () => void;
  canSmooth: boolean;
  weight: number;
  onWeight: (weight: number) => void;
  arrows: { start: ArrowHead; end: ArrowHead };
  onArrow: (which: "start" | "end", kind: ArrowHead) => void;
  dash: DashState;
  onDash: (patch: Partial<DashState>) => void;
};
type Pop = "menu" | "weight" | "start" | "end" | null;

/**
 * The Pencil Stroke dialog ("pen.pdf"): the stroke shapes with their Round edge, and behind the ☰
 * menu's Show options: Smooth, Smooth Level, Weight, Arrowheads and Dashed Line. Every change sets the
 * next lines and the selected drawing (EditorShell). Sizes are the design's, at 1 SVG unit = 1.4646px.
 */
export default function PencilStrokePanel(props: Props) {
  const { profile, rounds, expanded, weight, arrows, dash } = props;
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
    <div ref={root} className={`cb-light-dark cb-pencil-stroke ${expanded ? "expanded" : ""}`} style={{ left: props.left, top: props.top }} role="dialog" aria-label="Pencil Stroke">
      <header>
        <PanelClose onClose={props.onClose} label="Close Pencil Stroke" />
        Pencil Stroke
        <span className="cb-ps-menu" data-ps-pop="menu">
          <button type="button" className="cb-ps-menu-button" aria-haspopup="menu" aria-expanded={pop === "menu"} title="Options" onClick={() => toggle("menu")}>
            <svg viewBox="0 0 13.57 13.57" aria-hidden="true"><rect x="2.87" y="3.3" width="7.82" height=".86" fill="#fff" /><rect x="2.87" y="6.36" width="7.82" height=".86" fill="#fff" /><rect x="2.87" y="9.42" width="7.82" height=".86" fill="#fff" /></svg>
          </button>
          {pop === "menu" && (
            <button type="button" role="menuitem" className="cb-ps-pill" onClick={() => { props.onExpanded(!expanded); setPop(null); }}>{expanded ? "Hide options" : "Show options"}</button>
          )}
        </span>
      </header>

      <span className="cb-ps-round-label">Round edge</span>
      <div className="cb-ps-list" role="listbox" aria-label="Strokes">
        {STROKE_PROFILES.map((item, index) => (
          <div key={item.id} className={`cb-ps-row ${profile === item.id ? "active" : ""}`} style={{ top: 70.9 + index * 47.38 }}>
            {profile === item.id && <svg className="cb-ps-check" viewBox="0 0 21.3 14" aria-hidden="true"><polyline points="21.3 0 7.32 14 0 6.66" fill="none" stroke="#fff" strokeWidth="1.46" strokeMiterlimit="10" /></svg>}
            <button type="button" role="option" aria-selected={profile === item.id} className="cb-ps-tile" title={item.label} onClick={() => props.onProfile(item.id)}>
              <ProfilePreview profile={item.id} round={rounds[item.id]} />
            </button>
            <NumField className="cb-ps-box cb-ps-round" style={{ top: 8.5 + index * 0.82 }} label={`${item.label}: Round edge (50% = fully round ends)`} value={rounds[item.id]} suffix="%" min={0} max={ROUND_MAX} onChange={(value) => props.onRound(item.id, value)} />
          </div>
        ))}
      </div>
      <i className="cb-ps-scroll" aria-hidden="true" />

      {expanded && (
        <div className="cb-ps-options">
          <i className="cb-ps-rule" aria-hidden="true" />
          <span className="cb-ps-label cb-ps-smooth-label">Smooth</span>
          <button type="button" className="cb-ps-smooth" title={props.canSmooth ? "Smooth the selected line (each click smooths it more)" : "Smooth: select a line first"} onClick={props.onSmooth}>
            <svg viewBox="196.56 351.94 19.9 2.8" aria-hidden="true"><path fill="#fff" d="M196.56,353.3s.06.04.17.12c.12.08.29.19.52.32.47.24,1.19.57,2.14.76.94.21,2.1.29,3.37.21,1.26-.07,2.61-.31,3.97-.58,1.37-.27,2.63-.53,3.77-.65,1.15-.12,2.19-.09,3.08.02.89.1,1.61.27,2.11.4.5.14.77.23.77.23,0,0-.21-.19-.65-.48-.44-.3-1.11-.69-2.01-1.03-.9-.35-2.05-.62-3.34-.67-1.29-.05-2.69.12-4.08.4-1.39.28-2.66.62-3.82.85-1.15.23-2.2.37-3.09.4-.89.04-1.62-.05-2.12-.13-.26-.04-.45-.09-.59-.12C196.63,353.32,196.56,353.3,196.56,353.3Z" /></svg>
          </button>
          <span className="cb-ps-sublabel cb-ps-level-label">Smooth Level</span>
          <LevelSlider value={props.smoothLevel} onChange={props.onSmoothLevel} />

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
    </div>
  );
}
