"use client";

import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import type { AlignAction } from "@/lib/layerTransform";
import { changePosePart, changePoseStroke, usePoseNumbers } from "@/lib/poseNumbers";
import { scrubProps } from "@/lib/scrub";
import { useSqueeze } from "@/lib/squeeze";
import AlignPanel, { icons } from "./AlignPanel";
import Popover from "./Popover";
import { AlignIcon } from "./TextPanel";
import type { TransformField, TransformReading } from "./TransformPanel";

/**
 * The Control bar (Illustrator's), in the top bar beside the project tab. From its right corner, always in the same places: the alignment
 * icons, Stroke and Opacity (greyed out where they do not apply); then the selection's other options, to the left. An underlined word
 * opens the panel it belongs to. The drawing tools show DrawOptionsBar in its place.
 */
type Swatch = { colour: string | null; title: string; disabled?: boolean; onClick: () => void };
export type ControlBarProps = {
  /** What is selected, e.g. "Drawing". */
  label: string;
  /** The selection itself: boxes start afresh when it changes. */
  target: string;
  size?: string;
  fill?: Swatch;
  /** Left out: greyed out (so with weight, opacity and align). */
  stroke?: Swatch;
  weight?: { value: number; disabled?: boolean; title: string; onChange: (value: number) => void; onPanel?: () => void };
  text?: { family: string; css: string; size: number; align: "left" | "center" | "right"; onSize: (size: number) => void; onAlign: (align: "left" | "center" | "right") => void; onPanel: () => void };
  /** In %; null: the selected objects differ. */
  opacity?: { value: number | null; disabled?: boolean; onChange: (value: number) => void };
  align?: { run: (action: AlignAction) => void; toStage: boolean; onToStage: (value: boolean) => void };
  transform?: { read: () => TransformReading | null; change: (field: TransformField, value: number) => void; linked: boolean; onLinked: (linked: boolean) => void; onPanel: () => void; rotation?: boolean };
  /** Mirrors the selection: 90 left to right, 0 upside down. */
  onFlip?: (angle: 0 | 90) => void;
  /** A pose is open: the part picked in it. */
  pose?: { linked: boolean; onLinked: (linked: boolean) => void; onStrokePanel?: () => void; onNote?: (text: string) => void };
};

/** What goes when there is no room, the farthest from the corner first. 1: X Y W H become the word Transform; 2: the paragraph icons, a shorter font name, the
 *  canvas size; 3: Transform (⌥⌘T) and the flips; 4: font and size; 5: the words; 6: the lists' arrows; 7: the fill; 8: the alignment icons become one. */
const SQUEEZE = Array.from({ length: 9 }, (_, level) => Array.from({ length: level }, (_, i) => i + 1).join(" "));
const WEIGHTS = [0.25, 0.5, 1, 2, 3, 5, 8, 10, 20], SIZES = [8, 12, 18, 24, 36, 48, 52, 60, 72, 96, 120, 144, 200, 300], OPACITIES = [100, 90, 75, 50, 25, 10, 0];
const tidy = (value: number, decimals: number) => Math.round(value * 10 ** decimals) / 10 ** decimals;

/** A number: type it (Return), drag across it, or the arrow keys (Shift: 10). Escape puts back what was there. */
function Num({ label, word, value, unit = "", min, max, decimals = 1, step, disabled, title, onChange }: {
  label: string; /** The letter or sign in front. */ word?: ReactNode; value: number | null; unit?: string; min?: number; max?: number; decimals?: number; step?: number; disabled?: boolean; title?: string; onChange: (value: number) => void;
}) {
  const [text, setText] = useState<string | null>(null);
  const given = useRef(false);
  const clamp = (next: number) => Math.min(max ?? Infinity, Math.max(min ?? -Infinity, tidy(next, 3)));
  const commit = () => {
    const typed = text == null || given.current ? NaN : parseFloat(text.replace(",", "."));
    given.current = false;
    setText(null);
    if (Number.isFinite(typed) && (value == null || Math.abs(clamp(typed) - tidy(value, decimals)) > 1e-6)) onChange(clamp(typed));
  };
  return (
    <label className="cb-ctl-num" title={title || label}>
      {word && <span>{word}</span>}
      <input type="text" inputMode="decimal" autoComplete="off" aria-label={label} disabled={disabled || (value == null && !unit)} value={text ?? (value == null ? "–" : `${tidy(value, decimals)}${unit}`)}
        {...scrubProps({ value, onChange: (next) => { setText(null); onChange(next); }, min, max, step, decimals, disabled })}
        onFocus={(event) => { const input = event.currentTarget; given.current = false; setText(value == null ? "" : String(tidy(value, decimals))); requestAnimationFrame(() => input.select()); }}
        onChange={(event) => setText(event.target.value)} onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") { event.preventDefault(); event.currentTarget.blur(); }
          else if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); given.current = true; event.currentTarget.blur(); }
          else if ((event.key === "ArrowUp" || event.key === "ArrowDown") && value != null) {
            event.preventDefault();
            const typed = parseFloat((text ?? "").replace(",", "."));
            const next = clamp((Number.isFinite(typed) ? typed : value) + (event.key === "ArrowUp" ? 1 : -1) * (event.shiftKey ? 10 : 1));
            setText(String(tidy(next, decimals)));
            onChange(next);
          }
        }} />
    </label>
  );
}

const Chevron = () => <svg viewBox="0 0 14 8" aria-hidden="true"><polyline points="1.2,1.2 7,6.8 12.8,1.2" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" /></svg>;

/** A list of usual values behind a small arrow. */
function Presets({ label, values, unit, current, disabled, onPick }: { label: string; values: number[]; unit: string; current: number | null; disabled?: boolean; onPick: (value: number) => void }) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  return <>
    <button ref={button} type="button" className="cb-ctl-chev" aria-label={label} aria-haspopup="menu" aria-expanded={open} disabled={disabled} onClick={() => setOpen((now) => !now)}><Chevron /></button>
    <Popover open={open} anchorRef={button} onClose={() => setOpen(false)} align="end" className="cb-ctl-menu" aria-label={label}>
      <div data-text-ui>{values.map((value) => <button key={value} type="button" role="menuitem" className={value === current ? "active" : ""} onClick={() => { onPick(value); setOpen(false); }}>{value}{unit}</button>)}</div>
    </Popover>
  </>;
}

/** Illustrator's fill square and stroke ring; None is white with a red line across. */
function SwatchButton({ swatch, ring }: { swatch: Swatch; ring?: boolean }) {
  return (
    <button type="button" className="cb-ctl-swatch" title={swatch.title} aria-label={swatch.title} disabled={swatch.disabled} onClick={swatch.onClick}>
      <svg viewBox="0 0 20 20" aria-hidden="true">
        <rect x=".5" y=".5" width="19" height="19" rx="2" fill={swatch.colour || "#fff"} stroke="#d0d0d0" />
        {!swatch.colour && <path d="M2 18L18 2" stroke="#e5252a" strokeWidth="2" />}
        {ring && <rect x="5.5" y="5.5" width="9" height="9" fill="#535353" stroke="#d0d0d0" />}
      </svg>
    </button>
  );
}

const LinkButton = ({ linked, onLinked }: { linked: boolean; onLinked: (linked: boolean) => void }) => (
  <button type="button" className={`cb-ctl-link ${linked ? "on" : ""}`} aria-pressed={linked} aria-label="Constrain width and height proportions"
    title={linked ? "Proportions linked: W and H change together" : "Proportions free: W and H change on their own"} onClick={() => onLinked(!linked)}>
    <svg viewBox="0 0 20 20" aria-hidden="true"><g fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round"><path d="M7.5 8.5V6a2.5 2.5 0 0 1 5 0v2.5M7.5 11.5V14a2.5 2.5 0 0 0 5 0v-2.5M10 7.5v5" />{!linked && <path d="M4 3.5l12 13" />}</g></svg>
  </button>
);

type Boxes = { x: number; y: number; w: number; h: number; rotation: number };
function TransformBoxes({ values, percent, linked, onLinked, rotation, disabled, change }: { values: Boxes; percent: boolean; linked: boolean; onLinked: (linked: boolean) => void; rotation?: boolean; disabled?: boolean; change: (field: keyof Boxes, value: number) => void }) {
  const unit = percent ? "%" : "";
  return <>
    <Num word="X" label="X position" value={values.x} disabled={disabled} onChange={(value) => change("x", value)} />
    <Num word="Y" label="Y position" value={values.y} disabled={disabled} onChange={(value) => change("y", value)} />
    <Num word="W" label={percent ? "Width, in % of its own size" : "Width"} value={values.w} unit={unit} min={percent ? 0.1 : 1} disabled={disabled} onChange={(value) => change("w", value)} />
    <LinkButton linked={linked} onLinked={onLinked} />
    <Num word="H" label={percent ? "Height, in % of its own size" : "Height"} value={values.h} unit={unit} min={percent ? 0.1 : 1} disabled={disabled} onChange={(value) => change("h", value)} />
    {rotation && <Num word={<svg viewBox="0 0 20 20" aria-hidden="true"><g fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><path d="M2.5 16.5h15M2.5 16.5l10-11" /><path d="M9 16.5a6.5 6.5 0 0 0-2.2-4.7" /></g></svg>} label="Rotation" value={values.rotation} unit="°" disabled={disabled} onChange={(value) => change("rotation", value)} />}
  </>;
}

/** Where the selected layer or part is. Read again a few times a second, as the Transform panel does (a character's box arrives late). */
function LayerTransform({ read, change, linked, onLinked, onPanel, rotation }: NonNullable<ControlBarProps["transform"]>) {
  const [reading, setReading] = useState<TransformReading | null>(null);
  const refresh = useRef(() => undefined as void);
  refresh.current = () => { const next = read(); setReading((now) => (JSON.stringify(now) === JSON.stringify(next) ? now : next)); };
  useEffect(() => { refresh.current(); });
  useEffect(() => { const timer = window.setInterval(() => refresh.current(), 300); return () => window.clearInterval(timer); }, []);
  if (!reading) return null;
  return <>
    <div className="cb-ctl-group cb-ctl-boxes">
      <TransformBoxes values={reading.values} percent={reading.mode === "part"} linked={linked} onLinked={onLinked} rotation={rotation} change={(field, value) => { change(field, value); window.setTimeout(() => refresh.current(), 40); }} />
    </div>
    <button type="button" className="cb-ctl-word cb-ctl-transform" title="Open the Transform panel" onClick={onPanel}>Transform</button>
  </>;
}

/** The part picked in an open pose. */
function PosePart({ linked, onLinked }: NonNullable<ControlBarProps["pose"]>) {
  const part = usePoseNumbers();
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  if (!part) return <span className="cb-ctl-hint">Select a part of the pose</span>;
  if (part.count > 1) return <span className="cb-ctl-hint">{part.count} parts selected</span>;
  const { numbers, locked } = part;
  const boxes = numbers && <TransformBoxes values={numbers} percent linked={linked} onLinked={onLinked} rotation disabled={locked} change={(field, value) => {
    if (linked && field === "w" && numbers.w) changePosePart({ w: value, h: (numbers.h * value) / numbers.w });
    else if (linked && field === "h" && numbers.h) changePosePart({ h: value, w: (numbers.w * value) / numbers.h });
    else changePosePart({ [field]: value });
  }} />;
  return <>
    {boxes && <>
      <div className="cb-ctl-group cb-ctl-boxes">{boxes}</div>
      <button ref={button} type="button" className="cb-ctl-word cb-ctl-transform" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen((now) => !now)}>Transform</button>
      <Popover open={open} anchorRef={button} onClose={() => setOpen(false)} align="end" role="dialog" className="cb-ctl-card cb-ctl-pose-card" aria-label="Transform">{boxes}</Popover>
    </>}
  </>;
}

function Opacity({ value, disabled, off, onChange }: NonNullable<ControlBarProps["opacity"]> & { off?: boolean }) {
  return (
    <div className="cb-ctl-group cb-ctl-opacity">
      <span className={`cb-ctl-text ${off ? "off" : ""}`}>Opacity</span>
      <Num label="Opacity" unit="%" value={value} min={0} max={100} decimals={0} disabled={disabled} onChange={onChange} />
      <Presets label="Opacities" values={OPACITIES} unit="%" current={value == null ? null : Math.round(value)} disabled={disabled} onPick={onChange} />
    </div>
  );
}

const ALIGNS: { action: AlignAction; label: string }[] = [
  { action: "left", label: "Align left" }, { action: "hcenter", label: "Align horizontal centre" }, { action: "right", label: "Align right" },
  { action: "top", label: "Align top" }, { action: "vcenter", label: "Align vertical centre" }, { action: "bottom", label: "Align bottom" },
];
/** The six alignments, and the whole Align panel behind the arrow. */
function Aligns({ align }: { align: ControlBarProps["align"] }) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  return (
    <div className="cb-ctl-group cb-ctl-aligning" role="group" aria-label="Align">
      {ALIGNS.map(({ action, label }) => <button key={action} type="button" className="cb-ctl-align-icon" aria-label={label} title={label} disabled={!align} onClick={() => align?.run(action)}>{icons[action]}</button>)}
      <button ref={button} type="button" className="cb-ctl-chev cb-ctl-align-more" aria-label="Align panel" title="Align and distribute" aria-haspopup="dialog" aria-expanded={open} disabled={!align} onClick={() => setOpen((now) => !now)}><span>{icons.hcenter}</span><Chevron /></button>
      {align && <Popover open={open} anchorRef={button} onClose={() => setOpen(false)} align="end" role="dialog" className="cb-ctl-card cb-ctl-align" aria-label="Align">
        <AlignPanel run={align.run} alignToStage={align.toStage} setAlignToStage={align.onToStage} />
      </Popover>}
    </div>
  );
}

const FlipIcon = ({ down }: { down?: boolean }) => (
  <svg viewBox="0 0 20 20" aria-hidden="true"><g transform={down ? "rotate(90 10 10)" : undefined} stroke="currentColor" strokeWidth="1.1" strokeLinejoin="round"><path d="M10 2v16" strokeDasharray="2 1.6" fill="none" /><path d="M8 5v10H2z" fill="none" /><path d="M12 5v10h6z" fill="currentColor" /></g></svg>
);

/** A press anywhere else first keeps the number being typed, while what it is for is still selected. */
function useKeepTyping(bar: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const press = (event: PointerEvent) => {
      const typing = document.activeElement;
      if (typing instanceof HTMLInputElement && bar.current?.contains(typing) && !bar.current.contains(event.target as Node)) typing.blur();
    };
    window.addEventListener("pointerdown", press, true);
    return () => window.removeEventListener("pointerdown", press, true);
  }, [bar]);
}

const NONE: Swatch = { colour: null, title: "Stroke colour", disabled: true, onClick: () => undefined };
export default function ControlBar({ label, target, size, fill, stroke, weight, text, opacity, align, transform, onFlip, pose }: ControlBarProps) {
  const bar = useRef<HTMLDivElement>(null);
  useKeepTyping(bar);
  useSqueeze(bar, SQUEEZE);
  const part = usePoseNumbers();
  const faded = pose ? (part && part.count === 1 && part.alpha != null ? { value: part.alpha * 100, disabled: part.locked, onChange: (value: number) => changePosePart({ alpha: value / 100 }) } : undefined) : opacity;
  const of = pose ? part?.label || "" : target;
  // In a pose: the weight of the picked drawn shapes' lines (blank when they differ), set on all of them.
  const lineWeight: { value: number | null; disabled?: boolean; title: string; onChange: (value: number) => void; onPanel?: () => void } | undefined = pose
    ? (part?.stroke ? { value: part.stroke.w, disabled: part.locked, title: "Stroke weight of the picked shapes", onChange: (w) => { const why = changePoseStroke({ w }); if (why) pose.onNote?.(why); }, onPanel: pose.onStrokePanel } : undefined)
    : weight;
  return (
    <div ref={bar} className="cb-control-bar" role="toolbar" aria-label={`Control bar: ${pose ? part?.label || "pose" : label}`} data-text-ui>
      <Aligns align={align} />
      <div className="cb-ctl-group cb-ctl-stroke" key={`w-${of}`}>
        {lineWeight?.onPanel ? <button type="button" className="cb-ctl-word cb-ctl-text" title="Open the Stroke panel" onClick={lineWeight.onPanel}>Stroke</button> : <span className={`cb-ctl-text ${lineWeight ? "" : "off"}`}>Stroke</span>}
        <SwatchButton swatch={stroke || NONE} ring />
        <Num label={lineWeight?.title || "Stroke weight"} unit="pt" value={lineWeight?.value ?? null} min={0} max={200} step={0.1} disabled={!lineWeight || lineWeight.disabled} onChange={(value) => lineWeight?.onChange(value)} />
        <Presets label="Stroke weights" values={WEIGHTS} unit="pt" current={lineWeight?.value ?? null} disabled={!lineWeight || lineWeight.disabled} onPick={(value) => lineWeight?.onChange(value)} />
      </div>
      <Opacity key={`o-${of}`} value={faded ? faded.value : null} disabled={!faded || faded.disabled} off={!faded} onChange={(value) => faded?.onChange(value)} />
      {pose ? <PosePart {...pose} /> : <>
        {fill && <div className="cb-ctl-group cb-ctl-fill"><span className="cb-ctl-text">Fill</span><SwatchButton swatch={fill} /></div>}
        {text && (
          <div className="cb-ctl-group cb-ctl-type" key={`t-${target}`}>
            <button type="button" className="cb-ctl-font" title={`${text.family}: open the Text panel`} onClick={text.onPanel}><span style={{ fontFamily: text.css }}>{text.family}</span><Chevron /></button>
            <Num label="Font size" unit="px" value={text.size} min={1} max={1296} onChange={text.onSize} />
            <Presets label="Font sizes" values={SIZES} unit="px" current={text.size} onPick={text.onSize} />
            <div className="cb-ctl-aligns" role="radiogroup" aria-label="Paragraph alignment">
              {(["left", "center", "right"] as const).map((side) => <button key={side} type="button" role="radio" aria-checked={text.align === side} title={`Align ${side === "center" ? "centre" : side}`} onClick={() => text.onAlign(side)}><AlignIcon align={side} /></button>)}
            </div>
          </div>
        )}
        {transform && <LayerTransform key={`x-${target}`} {...transform} />}
        {onFlip && (
          <div className="cb-ctl-group cb-ctl-flips">
            <button type="button" className="cb-ctl-icon" aria-label="Flip horizontal" title="Flip horizontal (left to right)" onClick={() => onFlip(90)}><FlipIcon /></button>
            <button type="button" className="cb-ctl-icon" aria-label="Flip vertical" title="Flip vertical (upside down)" onClick={() => onFlip(0)}><FlipIcon down /></button>
          </div>
        )}
        {size && <span className="cb-ctl-size">{size}</span>}
      </>}
    </div>
  );
}
