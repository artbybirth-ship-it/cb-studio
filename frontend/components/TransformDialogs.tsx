"use client";

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { scrubProps } from "@/lib/scrub";
import { useEscClose } from "@/lib/escClose";
import type { DialogSpec } from "@/lib/scaleRotate";
import PanelClose from "./PanelClose";

/**
 * Scale (S, then Return) and Rotate (R, then Return), after "Scale and rotate new.svg", and Reflect (O, then Return), after "reflect.svg". Preview shows the change on the
 * canvas as it is set; OK / Return keeps it (one undo step); Cancel / Escape puts everything back. Each opens with what it was last
 * OK'd with (Illustrator), in every project and after a restart.
 */
type Props = {
  /** What the options can change on the selection (greyed out otherwise). */
  canCorners?: boolean; canStrokes?: boolean;
  /** Option turns OK into Copy: the original stays. */
  canCopy?: boolean;
  onPreview: (spec: DialogSpec | null) => void;
  onApply: (spec: DialogSpec, copy?: boolean) => void;
  onCancel: () => void;
};

const round = (value: number) => Math.round(value * 100) / 100;
type Prefs = Record<string, boolean | number>;
const readPrefs = (key: string): Prefs => { try { return JSON.parse(window.localStorage.getItem(key) || "{}") || {}; } catch { return {}; } };
const writePrefs = (key: string, prefs: Prefs) => { try { window.localStorage.setItem(key, JSON.stringify(prefs)); } catch { /* not remembered */ } };
/** A remembered number, if it is one the box takes. */
const lastNumber = (value: unknown, fallback: number, min: number, max: number) => (typeof value === "number" && value >= min && value <= max ? value : fallback);

/** A number box: type, drag across it, or the arrow keys (Shift: 10). `mixed`: nothing shown (the two values behind it differ). */
function NumberBox({ value, unit, onChange, min, max, label, className, mixed, main }: {
  value: number; unit: string; onChange: (value: number) => void; min: number; max: number; label: string; className: string; mixed?: boolean;
  /** The box that takes a number typed while no box is in use. */
  main?: boolean;
}) {
  const [text, setText] = useState<string | null>(null);
  const set = (next: number) => onChange(round(Math.min(max, Math.max(min, next))));
  const type = (next: string) => {
    setText(next);
    const typed = Number(next.replace(/[%°\s]/g, "").replace(",", "."));
    if (next.trim() && Number.isFinite(typed) && typed >= min && typed <= max) set(typed);
  };
  return (
    <input type="text" inputMode="decimal" className={className} aria-label={label} autoComplete="off" data-main-box={main ? "" : undefined}
      value={text ?? (mixed ? "–" : `${value}${unit}`)}
      {...scrubProps({ value, onChange: (next) => { setText(null); set(next); }, min, max, decimals: 1 })}
      onFocus={(event) => {
        const input = event.currentTarget, started = input.dataset.typed;
        if (started) { delete input.dataset.typed; type(started); return; }
        setText(mixed ? "" : String(value)); requestAnimationFrame(() => input.select());
      }}
      onBlur={() => setText(null)}
      onChange={(event) => type(event.target.value)}
      onKeyDown={(event) => {
        if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
        event.preventDefault();
        const next = round(Math.min(max, Math.max(min, value + (event.key === "ArrowUp" ? 1 : -1) * (event.shiftKey ? 10 : 1))));
        setText(String(next));
        onChange(next);
      }} />
  );
}

function Check({ label, on, disabled, title, className, onToggle }: { label: string; on: boolean; disabled?: boolean; title?: string; className: string; onToggle: () => void }) {
  return (
    <button type="button" role="checkbox" aria-checked={on} disabled={disabled} title={title} className={`cb-td-check ${className}`} onClick={onToggle}>
      <span aria-hidden="true">{on && <svg viewBox="0 0 11.8 11.8"><polyline points="2.9 6.2 5 8.3 9.2 4" fill="none" stroke="#fff" strokeWidth=".63" strokeLinecap="round" strokeLinejoin="round" /></svg>}</span>
      {label}
    </button>
  );
}

/**
 * While a dialog is open every key belongs to it: Return = OK, Escape = Cancel, a number goes to its first box. The listener is added
 * when this module loads, before the editor's own, so no editor shortcut runs behind the dialog.
 */
let openDialog: { box: () => HTMLElement | null; ok: (option: boolean) => void; cancel: () => void; option: (held: boolean) => void } | null = null;
if (typeof window !== "undefined") window.addEventListener("keydown", (event) => {
  if (!openDialog) return;
  openDialog.option(event.altKey);
  const box = openDialog.box(), target = event.target as HTMLElement | null;
  const inside = Boolean(target && box?.contains(target)), typing = inside && target instanceof HTMLInputElement;
  // A drag on a number box: Escape puts the number back (lib/scrub).
  if (event.key === "Escape" && document.body.classList.contains("cb-scrubbing")) return;
  if (typing && (event.key === "ArrowUp" || event.key === "ArrowDown")) return;
  event.stopImmediatePropagation();
  if (event.key === "Enter") {
    // Return is OK, also just after a click on a choice, a tick or an arrow; Cancel and the list keep theirs.
    if (inside && target?.closest(".cb-td-cancel,.cb-panel-close,.cb-td-menu,.cb-td-more[aria-expanded=true]") && !event.repeat) return;
    event.preventDefault();
    if (!event.repeat) openDialog.ok(event.altKey);
  } else if (event.key === "Escape") {
    event.preventDefault();
    openDialog.cancel();
  } else if (!typing) {
    if (event.metaKey || event.ctrlKey || event.altKey) { event.preventDefault(); return; }
    if (event.key === "Tab" || (event.key === " " && inside)) return;
    if (!/^[0-9.\-]$/.test(event.key)) { event.preventDefault(); return; }
    // The character starts the number in the first box, in place of what is there.
    event.preventDefault();
    const main = box?.querySelector<HTMLInputElement>("[data-main-box]");
    if (!main) return;
    main.dataset.typed = event.key;
    main.focus();
  } else if ((event.metaKey || event.ctrlKey) && !/^[acvxz]$/i.test(event.key)) event.preventDefault();
}, true);

function Frame({ title, children, className, preview, canCopy, onPreview, onOk, onCancel }: {
  title: string; children: ReactNode; className: string; preview: boolean; canCopy?: boolean; onPreview: () => void; onOk: (copy: boolean) => void; onCancel: () => void;
}) {
  useEscClose(true, onCancel);
  const dialog = useRef<HTMLDivElement>(null);
  const [option, setOption] = useState(false);
  const ok = (held: boolean) => onOk(Boolean(canCopy) && held);
  const actions = useRef({ ok, onCancel });
  actions.current = { ok, onCancel };
  useEffect(() => { dialog.current?.focus(); }, []);
  useEffect(() => {
    const mine = { box: () => dialog.current, ok: (held: boolean) => actions.current.ok(held), cancel: () => actions.current.onCancel(), option: setOption };
    openDialog = mine;
    const released = (event: KeyboardEvent) => setOption(event.altKey), left = () => setOption(false);
    window.addEventListener("keyup", released, true);
    window.addEventListener("blur", left);
    return () => {
      if (openDialog === mine) openDialog = null;
      window.removeEventListener("keyup", released, true);
      window.removeEventListener("blur", left);
    };
  }, []);
  return (
    <div className="cb-td-backdrop">
      <div ref={dialog} tabIndex={-1} className={`cb-td-dialog ${className}`} role="dialog" aria-modal="true" aria-label={title} onKeyDown={(event) => event.stopPropagation()}>
        <header><PanelClose onClose={onCancel} label="Cancel" />{title}</header>
        {children}
        <Check label="Preview" className="cb-td-preview" on={preview} onToggle={onPreview} />
        <button type="button" className="cb-td-button cb-td-cancel" onClick={onCancel}>Cancel</button>
        <button type="button" className="cb-td-button cb-td-ok" onClick={(event) => ok(event.altKey)} title={canCopy ? "Hold Option for a copy: the original stays" : undefined}>{canCopy && option ? "Copy" : "OK"}</button>
      </div>
    </div>
  );
}

const SCALE_PREFS = "cb-scale-dialog";
const SCALE_BOX = { unit: "%", min: 2, max: 2000 };
export function ScaleDialog({ canCorners, canStrokes, onPreview, onApply, onCancel }: Props) {
  const [prefs] = useState(() => readPrefs(SCALE_PREFS));
  const [uniform, setUniform] = useState(prefs.uniform !== false);
  const last = (value: unknown) => lastNumber(value, 100, SCALE_BOX.min, SCALE_BOX.max);
  const [size, setSize] = useState(() => last(prefs.size));
  const [across, setAcross] = useState(() => last(prefs.across));
  const [down, setDown] = useState(() => last(prefs.down));
  const [corners, setCorners] = useState(prefs.corners !== false);
  const [strokes, setStrokes] = useState(prefs.strokes !== false);
  const [preview, setPreview] = useState(prefs.preview !== false);
  const spec: DialogSpec = { kind: "scale", fx: (uniform ? size : across) / 100, fy: (uniform ? size : down) / 100, corners: corners || !canCorners, strokes: strokes || !canStrokes };
  const key = JSON.stringify(spec);
  useEffect(() => { onPreview(preview ? spec : null); }, [preview, key]); // eslint-disable-line react-hooks/exhaustive-deps
  const keep = () => writePrefs(SCALE_PREFS, { uniform, size, across, down, corners, strokes, preview });
  const box = SCALE_BOX;
  const radio = (on: boolean, label: string, className: string, pick: () => void) => (
    <button type="button" role="radio" aria-checked={on} className={`cb-td-radio ${className}`} onClick={pick}><span aria-hidden="true" />{label}</button>
  );
  return (
    <Frame title="Scale" className="cb-td-scale" preview={preview} onPreview={() => setPreview((on) => !on)} onOk={() => { keep(); onApply(spec); }} onCancel={onCancel}>
      <NumberBox {...box} main={uniform} className="cb-td-box cb-td-uniform" label="Uniform scale" value={size} onChange={(value) => { setUniform(true); setSize(value); }} />
      {radio(uniform, "Uniform", "cb-td-r1", () => setUniform(true))}
      <NumberBox {...box} main={!uniform} className="cb-td-box cb-td-both" label="Non uniform scale, both ways" value={across} mixed={across !== down}
        onChange={(value) => { setUniform(false); setAcross(value); setDown(value); }} />
      {radio(!uniform, "Non Uniform", "cb-td-r2", () => setUniform(false))}
      <span className="cb-td-label cb-td-l1">Horizontal</span>
      <NumberBox {...box} className="cb-td-box cb-td-across" label="Horizontal scale" value={across} onChange={(value) => { setUniform(false); setAcross(value); }} />
      <span className="cb-td-label cb-td-l2">Vertical</span>
      <NumberBox {...box} className="cb-td-box cb-td-down" label="Vertical scale" value={down} onChange={(value) => { setUniform(false); setDown(value); }} />
      <Check label="Scale Corners" className="cb-td-corners" on={corners} disabled={!canCorners} onToggle={() => setCorners((on) => !on)}
        title={canCorners ? "Off: a rectangle's rounded corners keep their size" : "For rectangles with rounded corners"} />
      <Check label="Scale Strokes & Effects" className="cb-td-strokes" on={strokes} disabled={!canStrokes} onToggle={() => setStrokes((on) => !on)}
        title={canStrokes ? "Off: lines keep their thickness" : "Nothing selected has lines of its own to keep"} />
    </Frame>
  );
}

const PRESETS = [-180, -135, -90, -45, -30, 0, 30, 45, 90, 135, 180];
/** The dial, the angle box with its arrows, and the list of angles. The needle points right at 0°; `clockwise`: which way it turns. */
function AngleField({ angle, onAngle, clockwise, label, menu, onMenu }: {
  angle: number; onAngle: (angle: number) => void; clockwise: boolean; label: string; menu: boolean; onMenu: (open: boolean) => void;
}) {
  const way = clockwise ? 1 : -1;
  const step = (by: number) => onAngle(Math.min(360, Math.max(-360, round(angle + by))));
  const dial = (event: ReactPointerEvent<HTMLElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const raw = (Math.atan2(way * (event.clientY - (box.top + box.height / 2)), event.clientX - (box.left + box.width / 2)) * 180) / Math.PI;
    const by = event.shiftKey ? 15 : 1;
    const next = Math.round(raw / by) * by;
    onAngle(next === -180 ? 180 : next + 0);
  };
  const turn = (way * angle * Math.PI) / 180;
  return <>
    <span className="cb-td-dial" role="slider" aria-label="Angle dial" aria-valuemin={-180} aria-valuemax={180} aria-valuenow={Math.round(angle)} title="Drag to turn (Shift: 15° steps)"
      onPointerDown={(event) => { event.preventDefault(); event.currentTarget.setPointerCapture(event.pointerId); dial(event); }}
      onPointerMove={(event) => { if (event.buttons & 1) dial(event); }}>
      <svg viewBox="-20.83 -20.83 41.66 41.66" aria-hidden="true"><g fill="none" stroke="#b4b4b4"><circle r="20.33" /><path d={`M0 0L${20.33 * Math.cos(turn)} ${20.33 * Math.sin(turn)}`} /></g></svg>
    </span>
    <span className="cb-td-anglebox">
      <span className="cb-td-steps">
        <button type="button" tabIndex={-1} aria-label="One degree more" onClick={(event) => step(event.shiftKey ? 10 : 1)} />
        <button type="button" tabIndex={-1} aria-label="One degree less" onClick={(event) => step(event.shiftKey ? -10 : -1)} />
        <svg viewBox="0 0 23.64 23.64" aria-hidden="true"><g fill="none" stroke="#fff" strokeLinecap="round" strokeLinejoin="round"><path d="M8.2 9.5l4.1-4 4.1 4" /><path d="M8.2 13.3l4.1 4 4.1-4" /></g></svg>
      </span>
      <NumberBox main unit="°" min={-360} max={360} className="cb-td-angle" label={label} value={angle} onChange={onAngle} />
      <button type="button" tabIndex={-1} className="cb-td-more" aria-label="Angles" aria-haspopup="listbox" aria-expanded={menu} onClick={() => onMenu(!menu)}>
        <svg viewBox="0 0 12 7" aria-hidden="true"><path d="M.7.9l5.1 5 5.1-5" fill="none" stroke="#fff" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </button>
    </span>
    {menu && <>
      <span className="cb-td-shade" onPointerDown={() => onMenu(false)} />
      <span className="cb-td-menu" role="listbox" aria-label="Angles">
        {PRESETS.map((preset) => <button key={preset} type="button" role="option" aria-selected={preset === angle} onClick={() => { onAngle(preset); onMenu(false); }}>{preset}°</button>)}
      </span>
    </>}
    <span className="cb-td-label cb-td-angle-label">Angle</span>
  </>;
}

const ROTATE_PREFS = "cb-rotate-dialog";
export function RotateDialog({ onPreview, onApply, onCancel }: Props) {
  const [prefs] = useState(() => readPrefs(ROTATE_PREFS));
  const [angle, setAngle] = useState(() => lastNumber(prefs.angle, 0, -360, 360));
  const [preview, setPreview] = useState(prefs.preview !== false);
  const [menu, setMenu] = useState(false);
  const spec: DialogSpec = { kind: "rotate", angle };
  useEffect(() => { onPreview(preview ? spec : null); }, [preview, angle]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Frame title="Rotate" className="cb-td-rotate" preview={preview} onPreview={() => setPreview((on) => !on)}
      onOk={() => { writePrefs(ROTATE_PREFS, { angle, preview }); onApply(spec); }} onCancel={() => { if (menu) setMenu(false); else onCancel(); }}>
      <AngleField clockwise label="Angle, clockwise" angle={angle} onAngle={setAngle} menu={menu} onMenu={setMenu} />
    </Frame>
  );
}

const REFLECT_PREFS = "cb-reflect-dialog";
/** The last reflection OK'd; before this dialog's first, the one the old Reflect dialog kept. */
const readReflect = (): Prefs => {
  const prefs = readPrefs(REFLECT_PREFS);
  if (prefs.angle != null) return prefs;
  const old = readPrefs("cb-reflect-last") as Record<string, unknown>;
  const angle = old.axis === "horizontal" ? 0 : old.axis === "vertical" ? 90 : old.axis === "angle" && old.angle ? Number(old.angle) : 90;
  return { angle, preview: old.preview !== false };
};
/** Reflect: the axis is Illustrator's, anticlockwise from horizontal (0° Horizontal: upside down; 90° Vertical: left to right). */
export function ReflectDialog({ canCopy, onPreview, onApply, onCancel }: Props) {
  const [prefs] = useState(readReflect);
  const [angle, setAngle] = useState(() => lastNumber(prefs.angle, 90, -360, 360));
  const [preview, setPreview] = useState(prefs.preview !== false);
  const [menu, setMenu] = useState(false);
  const spec: DialogSpec = { kind: "reflect", angle };
  useEffect(() => { onPreview(preview ? spec : null); }, [preview, angle]); // eslint-disable-line react-hooks/exhaustive-deps
  // The same line at 180° more.
  const line = ((angle % 180) + 180) % 180;
  return (
    <Frame title="Reflect" className="cb-td-reflect" preview={preview} canCopy={canCopy} onPreview={() => setPreview((on) => !on)}
      onOk={(copy) => { writePrefs(REFLECT_PREFS, { angle, preview }); onApply(spec, copy); }} onCancel={() => { if (menu) setMenu(false); else onCancel(); }}>
      <span className="cb-td-axis" aria-hidden="true"><span>Axis</span></span>
      <button type="button" role="radio" aria-checked={line === 0} className="cb-td-radio cb-td-horizontal" onClick={() => setAngle(0)}><span aria-hidden="true" />Horizontal
        <svg viewBox="147.34 108.04 16.62 22.96" aria-hidden="true"><g fill="none" stroke="#b3b3b3"><path strokeWidth=".5" strokeDasharray="1.04 1.04" d="M147.34 119.52H163.96" /><path strokeWidth=".47" d="M159.45 111.65c0-1.87-1.7-3.38-3.8-3.38s-3.79 1.51-3.79 3.38 3.79 6.79 3.79 6.79c0 0 3.8-4.93 3.8-6.79z" /></g><path fill="#b3b3b3" d="M151.86 127.39c0 1.86 1.69 3.38 3.79 3.38s3.8-1.52 3.8-3.38-3.8-6.79-3.8-6.79c0 0-3.79 4.93-3.79 6.79z" /></svg>
      </button>
      <button type="button" role="radio" aria-checked={line === 90} className="cb-td-radio cb-td-vertical" onClick={() => setAngle(90)}><span aria-hidden="true" />Vertical
        <svg viewBox="265.56 113.21 20.2 12.62" aria-hidden="true"><g fill="none" stroke="#b3b3b3"><path strokeWidth=".5" strokeDasharray="1.06 1.06" d="M275.66 113.21V125.83" /><path strokeWidth=".44" d="M268.74 123.31c-1.64 0-2.96-1.7-2.96-3.79s1.32-3.8 2.96-3.8 5.97 3.8 5.97 3.8c0 0-4.33 3.79-5.97 3.79z" /></g><path fill="#b3b3b3" d="M282.58 115.72c1.64 0 2.97 1.7 2.97 3.8s-1.33 3.79-2.97 3.79-5.97-3.79-5.97-3.79c0 0 4.33-3.8 5.97-3.8z" /></svg>
      </button>
      <AngleField clockwise={false} label="Axis angle, anticlockwise" angle={angle} onAngle={setAngle} menu={menu} onMenu={setMenu} />
    </Frame>
  );
}
