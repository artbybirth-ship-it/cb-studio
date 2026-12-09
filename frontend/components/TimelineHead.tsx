"use client";

/**
 * The timeline head (item 27, from the design "item #27 ka design.svg" and the dialog sheet "diolouge box for onion skin.svg"):
 * zoom out, the frame-width slider, zoom in, reset zoom, fit frames | loop | onion skin and edit multiple frames (each with a
 * small white triangle that opens its menu) | first, previous, play, next, last. Every icon is drawn from the design's own
 * shapes, in the design's units: one design unit is DESIGN_UNIT px on screen (as the annotated screenshot shows them).
 * Used by the scene timeline and by the timeline inside a character.
 */
import { memo, useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { scrubProps } from "@/lib/scrub";

/** One design unit on screen, in px. */
const U = 1.12;
/** Every toolbar icon uses the same band of the design (its y from 32.2 to 50.8), so they line up as drawn. */
const BAND_Y = 32.2, BAND_H = 18.6;

function Art({ x, w, children, label }: { x: number; w: number; children: ReactNode; label?: string }) {
  return (
    <svg viewBox={`${x} ${BAND_Y} ${w} ${BAND_H}`} width={w * U} height={BAND_H * U} aria-hidden={label ? undefined : true} focusable="false">
      {children}
    </svg>
  );
}

// ---- zoom
const MinusArt = () => <Art x={39.35} w={13}><line x1="51.82" y1="41.26" x2="39.85" y2="41.26" stroke="#e9e8e9" /></Art>;
const PlusArt = () => (
  <Art x={154.08} w={13}><line x1="160.57" y1="35.94" x2="160.57" y2="46.58" stroke="#e9e8e9" /><polyline points="166.55 41.26 160.57 41.26 154.58 41.26" fill="none" stroke="#e9e8e9" /></Art>
);
const ResetArt = () => (
  <Art x={174.55} w={14.2}>
    <g fill="none" stroke="#e9e8e9" strokeLinecap="round" strokeLinejoin="round">
      <path d="M186.25,41.26c0-3.04-2.51-5.51-5.6-5.51s-5.6,2.47-5.6,5.51,2.51,5.5,5.6,5.5c1.96,0,3.68-.99,4.68-2.48" />
      <polyline points="188.11 38.02 186.61 41.95 183.06 39.86" />
    </g>
  </Art>
);
/** Fit: not in the design sheet; drawn as the annotated screenshot shows it (white brackets round two grey bars), 23 × 18 px. */
const FitArt = () => (
  <svg viewBox="0 0 36 28" width={23} height={17.9} aria-hidden="true" focusable="false">
    <path d="M13 1.2H1.6V26.8H13M23 1.2H34.4V26.8H23" fill="none" stroke="#e9e8e9" strokeWidth="2.3" />
    <rect x="6" y="5" width="11" height="17" rx="2.6" fill="#a3a3a3" />
    <rect x="19" y="5" width="11" height="17" rx="2.6" fill="#a3a3a3" />
  </svg>
);

// The slider: 0…100 on the slider, with the default frame width in the middle (as drawn); zoom runs 1…100.
const toSlider = (zoom: number, def: number) => (zoom <= def ? ((zoom - 1) / (def - 1)) * 50 : 50 + ((zoom - def) / (100 - def)) * 50);
const fromSlider = (value: number, def: number) => Math.round(value <= 50 ? 1 + (value / 50) * (def - 1) : def + ((value - 50) / 50) * (100 - def));

/** − slider + ↻ and Fit. Memoized: it must not re-render on every playback frame (the slider would flicker). */
export const ZoomControl = memo(function ZoomControl({ zoom, setZoom, defaultZoom, onFit }: {
  zoom: number; setZoom: (update: (value: number) => number) => void; defaultZoom: number; onFit?: () => void;
}) {
  return (
    <div className="cb-head-zoom">
      <button type="button" className="cb-head-minus" onClick={() => setZoom((value) => Math.max(1, value - 8))} title="Zoom out the timeline" aria-label="Zoom out the timeline"><MinusArt /></button>
      <div className="cb-head-slider">
        <Art x={60.5} w={85.3}>
          <line x1="61.57" y1="41.26" x2="145.3" y2="41.26" stroke="#b5b4b4" />
          <line x1="61" y1="48.86" x2="61" y2="33.66" stroke="#b5b4b4" />
          <line x1="145.3" y1="48.86" x2="145.3" y2="33.66" stroke="#b5b4b4" />
        </Art>
        <input type="range" min="0" max="100" step="0.5" value={toSlider(zoom, defaultZoom)} title="Frame width"
          onChange={(event) => { const next = fromSlider(Number(event.target.value), defaultZoom); setZoom(() => next); }} aria-label="Frame width" />
      </div>
      <button type="button" className="cb-head-plus" onClick={() => setZoom((value) => Math.min(100, value + 8))} title="Zoom in the timeline" aria-label="Zoom in the timeline"><PlusArt /></button>
      <button type="button" className="cb-head-reset" onClick={() => setZoom(() => defaultZoom)} title="Reset the timeline zoom" aria-label="Reset the timeline zoom"><ResetArt /></button>
      {onFit && <button type="button" className="cb-head-fit" onClick={onFit} title="Fit the frames in view" aria-label="Fit the frames in view"><FitArt /></button>}
    </div>
  );
});
/** The zoom that shows `frames` frames in `width` px (the frame width is 4 + zoom × 0.26 px). */
export const fitZoom = (width: number, frames: number) => Math.max(1, Math.min(100, Math.floor((((width - 2) / Math.max(1, frames)) - 4) / 26 * 100)));

// ---- loop, onion skin, edit multiple frames
const LoopArt = () => (
  <Art x={529} w={25.4}>
    <g fill="#fff">
      <path d="M554.21,48.14h-25.09v-13.42h25.09V48.14ZM536.57,47.38h16.79v-11.9h-23.39v11.9H536.57Z" />
      <rect x="534.12" y="47.48" width="7.55" height=".57" />
      <polygon points="535.05 50.58 529.55 47.76 535.05 44.93 535.05 50.58" />
      <rect x="536.46" y="34.82" width="12.65" height=".57" />
      <polygon points="548.17 32.28 553.68 35.1 548.17 37.93 548.17 32.28" />
    </g>
  </Art>
);
const OnionArt = () => (
  <Art x={572.8} w={22.1}>
    <path fill="#b5b4b4" d="M580.33,34.23c-1.94,0-3.7.79-4.97,2.06-1.27,1.27-2.06,3.03-2.06,4.97s.79,3.69,2.06,4.97,3.03,2.05,4.97,2.05c1.25,0,2.43-.32,3.45-.9-2.07-1.25-3.45-3.53-3.45-6.12s1.38-4.87,3.45-6.13C582.76,34.56,581.58,34.23,580.33,34.23" />
    <path fill="#fff" d="M587.48,41.26h.13c0-4.02-3.26-7.28-7.28-7.28s-7.28,3.26-7.28,7.28,3.26,7.27,7.28,7.27,7.28-3.25,7.28-7.27h-.25c0,1.94-.79,3.69-2.06,4.97-1.27,1.27-3.03,2.05-4.97,2.05s-3.7-.78-4.97-2.05-2.06-3.03-2.06-4.97.79-3.7,2.06-4.97c1.27-1.27,3.03-2.06,4.97-2.06s3.7.79,4.97,2.06c1.27,1.27,2.06,3.03,2.06,4.97H587.48" />
    <path fill="#b5b4b4" d="M587.48,34.1c-1.25,0-2.42.33-3.45.89,2.14,1.27,3.58,3.6,3.58,6.27h-.13.13c0,2.66-1.44,5-3.58,6.26,1.02.57,2.2.89,3.45.89,3.95,0,7.15-3.2,7.15-7.15S591.43,34.1,587.48,34.1" />
    <path fill="#818080" d="M583.78,35.13c-2.07,1.26-3.45,3.53-3.45,6.13s1.38,4.87,3.45,6.12c.56-.32,1.07-.7,1.52-1.15,1.27-1.28,2.06-3.03,2.06-4.97h.12-.12c0-1.94-.79-3.7-2.06-4.97C584.85,35.84,584.34,35.45,583.78,35.13" />
    <path fill="#b5b4b4" d="M587.61,41.26h-.25c0,1.94-.79,3.69-2.06,4.97-.45.45-.96.83-1.52,1.15l.25.14C586.17,46.26,587.61,43.92,587.61,41.26M584.03,34.99l-.25.14c.56.32,1.07.71,1.52,1.16,1.27,1.27,2.06,3.03,2.06,4.97h.25C587.61,38.59,586.17,36.26,584.03,34.99" />
    {/* the white rims are hairlines in the sheet; drawn as the design screenshot shows them */}
    <g fill="none" stroke="#fff" strokeWidth=".35"><circle cx="580.33" cy="41.26" r="7.15" /><circle cx="587.48" cy="41.26" r="7.15" /></g>
    <path fill="#fff" d="M594.63,41.26h.13c0-4.02-3.26-7.28-7.28-7.28s-7.28,3.26-7.28,7.28,3.26,7.27,7.28,7.27,7.28-3.25,7.28-7.27h-.25c0,1.94-.79,3.69-2.06,4.97-1.27,1.27-3.03,2.05-4.97,2.05s-3.7-.78-4.97-2.05c-1.27-1.28-2.06-3.03-2.06-4.97s.79-3.7,2.06-4.97c1.27-1.27,3.03-2.06,4.97-2.06s3.7.79,4.97,2.06c1.27,1.27,2.06,3.03,2.06,4.97H594.63Z" />
  </Art>
);
const MultiArt = () => (
  <Art x={611.1} w={18.7}>
    <rect fill="#b2b2b1" x="614.01" y="36.52" width="4.12" height="11.28" />
    <rect fill="#fff" x="618.14" y="36.52" width="4.12" height="11.28" />
    <rect fill="#b2b2b1" x="622.26" y="36.52" width="4.12" height="11.28" />
    <g fill="none" stroke="#fff" strokeWidth=".25">
      <rect x="614.01" y="36.52" width="4.12" height="11.28" /><rect x="618.14" y="36.52" width="4.12" height="11.28" /><rect x="622.26" y="36.52" width="4.12" height="11.28" />
    </g>
    <rect fill="#323231" x="619.16" y="41.13" width="2.08" height="2.08" transform="translate(211.47 -426.2) rotate(45)" />
    <g fill="none" stroke="#fff" strokeWidth=".5">
      <polyline points="626.38 36.52 626.38 47.81 614.01 47.81" />
      <polyline points="626.38 35.52 626.38 33.7 611.35 33.7 611.35 47.81 612.97 47.81" />
    </g>
  </Art>
);
/** The small white triangle in the corner of the onion skin and edit multiple frames icons (3.56 design units). */
const CornerArt = () => (
  <svg viewBox="0 0 3.56 3.56" width={3.56 * U} height={3.56 * U} aria-hidden="true" focusable="false"><polygon points="3.56 0 0 3.56 3.56 3.56" fill="#fff" /></svg>
);

export type HeadFrames = "all" | "selected";
export type TimelineHeadState = {
  loop: boolean; onion: boolean; onionFrames: HeadFrames; multi: boolean; multiFrames: HeadFrames;
  /** Keyframe skin settings (the dialog sheet): the skins' opacity in %, outline instead of fill, how many keyframes (1, 3 or 5:
   *  the current one and as many before and after), and the colour of each place, Prev 02, Prev 01, Center, next 01, next 02. */
  onionOpacity: number; onionOutline: boolean; onionRange: number; onionColors: string[];
  /** Edit multiple frames: the frames between the two markers on the ruler (frame numbers from 0), once a marker was dragged; null:
   *  the whole timeline ("All Frames"). */
  multiMarks: { from: number; to: number } | null;
};
/** The sheet's own swatch colours for Prev 01, Center and next 01; Prev 02 and next 02 (None in the sheet) are their deeper shades. */
export const ONION_COLORS = ["#007a3d", "#00cb66", "#6060f7", "#adc600", "#6b7a00"];
export const ONION_RANGES = [1, 3, 5];
export const DEFAULT_HEAD: TimelineHeadState = {
  loop: false, onion: false, onionFrames: "all", multi: false, multiFrames: "all",
  onionOpacity: 100, onionOutline: false, onionRange: 3, onionColors: ONION_COLORS, multiMarks: null,
};
const HEAD_KEY = "cb-timeline-head";
/** The head's switches, kept in the browser between visits. */
export function readHead(): TimelineHeadState {
  try {
    const head = { ...DEFAULT_HEAD, ...JSON.parse(window.localStorage.getItem(HEAD_KEY) || "{}") } as TimelineHeadState;
    if (!Array.isArray(head.onionColors) || head.onionColors.length !== 5) head.onionColors = ONION_COLORS;
    if (!ONION_RANGES.includes(head.onionRange)) head.onionRange = DEFAULT_HEAD.onionRange;
    head.onionOpacity = Math.max(0, Math.min(100, Number(head.onionOpacity) || 0));
    const marks = head.multiMarks;
    head.multiMarks = marks && Number.isFinite(marks.from) && Number.isFinite(marks.to)
      ? { from: Math.max(0, Math.round(Math.min(marks.from, marks.to))), to: Math.max(0, Math.round(Math.max(marks.from, marks.to))) } : null;
    return head;
  } catch { return DEFAULT_HEAD; }
}
export function keepHead(state: TimelineHeadState) {
  try { window.localStorage.setItem(HEAD_KEY, JSON.stringify(state)); } catch { /* storage unavailable */ }
  window.dispatchEvent(new CustomEvent(HEAD_KEY));
}
/** The head's switches, one state for every timeline (the scene's and the one inside a pose): a change in one shows in all. */
export function useTimelineHead(): [TimelineHeadState, (patch: Partial<TimelineHeadState>) => void] {
  const [head, setHead] = useState<TimelineHeadState>(DEFAULT_HEAD);
  useEffect(() => {
    const sync = () => setHead(readHead());
    sync();
    window.addEventListener(HEAD_KEY, sync);
    return () => window.removeEventListener(HEAD_KEY, sync);
  }, []);
  const change = useCallback((patch: Partial<TimelineHeadState>) => keepHead({ ...readHead(), ...patch }), []);
  return [head, change];
}

/** The check mark of the menus, in the menu row's own units (the dialog sheet). */
const Check = () => (
  <svg className="cb-head-check" viewBox="0 0 33.56 16.09" aria-hidden="true" focusable="false"><polyline points="8.33 6.22 13.54 11.43 22.28 2.69" fill="none" stroke="#cdcccb" /></svg>
);

type MenuItem = { label: string; checked?: boolean; onPick: () => void; title?: string; disabled?: boolean };
function HeadMenu({ items, onClose, rows = 3 }: { items: MenuItem[]; onClose: () => void; rows?: number }) {
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const away = (event: PointerEvent) => { if (!ref.current?.parentElement?.contains(event.target as Node)) onClose(); };
    const esc = (event: KeyboardEvent) => { if (event.key === "Escape") { event.stopPropagation(); onClose(); } };
    window.addEventListener("pointerdown", away, true);
    window.addEventListener("keydown", esc, true);
    return () => { window.removeEventListener("pointerdown", away, true); window.removeEventListener("keydown", esc, true); };
  }, [onClose]);
  return (
    <div className="cb-head-menu" role="menu" ref={ref} style={{ ["--cb-head-menu-rows" as string]: rows }}>
      {items.map((item) => (
        <button key={item.label} type="button" role="menuitemradio" aria-checked={Boolean(item.checked)} title={item.title} disabled={item.disabled}
          onClick={() => { item.onPick(); onClose(); }}>
          {item.checked && <Check />}{item.label}
        </button>
      ))}
    </div>
  );
}

/** A switch in a grey box (the box shows while it is on), with an optional corner triangle that opens its menu. */
function HeadSwitch({ on, label, title, onToggle, art, menu, menuLabel, className }: {
  on: boolean; label: string; title: string; onToggle: () => void; art: ReactNode; menu?: (close: () => void) => ReactNode; menuLabel?: string; className: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className={`cb-head-switch ${className} ${on ? "on" : ""} ${open ? "open" : ""}`}>
      <button type="button" className="cb-head-switch-btn" aria-pressed={on} aria-label={label} title={title} onClick={onToggle}>{art}</button>
      {menu && <>
        <button type="button" className="cb-head-corner" aria-haspopup="menu" aria-expanded={open} aria-label={menuLabel} title={menuLabel}
          onClick={() => setOpen((value) => !value)}><CornerArt /></button>
        {open && menu(() => setOpen(false))}
      </>}
    </div>
  );
}

export const HeadSwitches = memo(function HeadSwitches({ state, onChange, loopOnly, noMulti }: {
  state: TimelineHeadState; onChange: (patch: Partial<TimelineHeadState>) => void;
  /** Just the loop switch. */
  loopOnly?: boolean;
  /** Loop and Onion skin, no Edit multiple frames (the timeline inside a pose, for now). */
  noMulti?: boolean;
}) {
  const [skinOpen, setSkinOpen] = useState(false);
  const loop = (
    <HeadSwitch className="cb-head-loop" on={state.loop} label="Loop playback" title={state.loop ? "Loop playback: on" : "Loop playback: off"}
      onToggle={() => onChange({ loop: !state.loop })} art={<LoopArt />} />
  );
  if (loopOnly) return <div className="cb-head-switches">{loop}</div>;
  return (
    <div className="cb-head-switches">
      {loop}
      <i className="cb-head-sep cb-head-sep-short" aria-hidden="true" />
      <HeadSwitch className="cb-head-onion" on={state.onion} label="Onion skin" title={state.onion ? "Onion skin: on" : "Onion skin: off"}
        onToggle={() => onChange({ onion: !state.onion })} art={<OnionArt />} menuLabel="Onion skin options"
        menu={(close) => <HeadMenu onClose={close} items={[
          { label: "All Frames", checked: state.onionFrames === "all", onPick: () => onChange({ onionFrames: "all" }) },
          { label: "Selected frames", checked: state.onionFrames === "selected", onPick: () => onChange({ onionFrames: "selected" }) },
          { label: "Skin Setting", onPick: () => setSkinOpen(true) },
        ]} />} />
      {!noMulti && <HeadSwitch className="cb-head-multi" on={state.multi} label="Edit multiple frames" title={state.multi ? "Edit multiple frames: on" : "Edit multiple frames: off"}
        onToggle={() => onChange({ multi: !state.multi })} art={<MultiArt />} menuLabel="Edit multiple frames options"
        menu={(close) => <HeadMenu onClose={close} items={[
          { label: "All Frames", checked: state.multiFrames === "all", onPick: () => onChange({ multiFrames: "all", multiMarks: null }) },
          { label: "Selected frames", checked: state.multiFrames === "selected", onPick: () => onChange({ multiFrames: "selected" }) },
        ]} />} />}
      {skinOpen && <OnionSkinDialog state={state} onChange={onChange} onClose={() => setSkinOpen(false)} />}
    </div>
  );
});

// ---- transport
const FirstArt = () => (
  <Art x={376.2} w={16.7}>
    <path fill="#fff" d="M392.79,35.04v12.43c0,1.17-1.59,1.75-2.52.93l-11.03-6.22c-.58-.51-.58-1.34,0-1.85l11.03-6.21C391.2,33.29,392.79,33.88,392.79,35.04Z" />
    <line x1="376.78" y1="33.7" x2="376.78" y2="48.81" stroke="#fff" />
  </Art>
);
const PrevArt = () => <Art x={407.4} w={8}><path fill="#fff" d="M415.23,37.84v6.83c0,.65-.88.97-1.39.51l-6.07-3.41c-.31-.29-.31-.74,0-1.02l6.07-3.42C414.35,36.88,415.23,37.2,415.23,37.84Z" /></Art>;
const PlayArt = () => <Art x={433.3} w={14.4}><path fill="#fff" d="M433.39,35.04v12.43c0,1.17,1.59,1.75,2.52.93l11.03-6.22c.58-.51.58-1.34,0-1.85l-11.03-6.21C434.98,33.29,433.39,33.88,433.39,35.04Z" /></Art>;
/** Pause: not in the design; two bars of the play triangle's height, in its box. */
const PauseArt = () => <Art x={433.3} w={14.4}><g fill="#fff"><rect x="434.6" y="33.6" width="4.4" height="15.3" rx="1" /><rect x="441.7" y="33.6" width="4.4" height="15.3" rx="1" /></g></Art>;
const NextArt = () => <Art x={464.7} w={8}><path fill="#fff" d="M464.83,37.84v6.83c0,.65.87.97,1.38.51l6.07-3.41c.32-.29.32-.74,0-1.02l-6.07-3.42C465.7,36.88,464.83,37.2,464.83,37.84Z" /></Art>;
const LastArt = () => (
  <Art x={487.9} w={16.7}>
    <path fill="#fff" d="M487.97,35.04v12.43c0,1.17,1.59,1.75,2.52.93l11.04-6.22c.57-.51.57-1.34,0-1.85l-11.04-6.21C489.56,33.29,487.97,33.88,487.97,35.04Z" />
    <line x1="503.98" y1="33.7" x2="503.98" y2="48.81" stroke="#fff" />
  </Art>
);

export function TransportControls({ playing, onFirst, onPrev, onPlay, onNext, onLast, children }: {
  playing: boolean; onFirst: () => void; onPrev: () => void; onPlay: () => void; onNext: () => void; onLast: () => void; children?: ReactNode;
}) {
  return (
    <div className="cb-head-transport">
      <button type="button" className="cb-head-first" onClick={onFirst} title="First frame" aria-label="First frame"><FirstArt /></button>
      <button type="button" className="cb-head-prev" onClick={onPrev} title="Previous frame (,)" aria-label="Previous frame"><PrevArt /></button>
      <button type="button" className="cb-head-play" onClick={onPlay} title="Play / Stop (Space)" aria-label={playing ? "Pause" : "Play"}>{playing ? <PauseArt /> : <PlayArt />}</button>
      <button type="button" className="cb-head-next" onClick={onNext} title="Next frame (.)" aria-label="Next frame"><NextArt /></button>
      <button type="button" className="cb-head-last" onClick={onLast} title="Last frame" aria-label="Last frame"><LastArt /></button>
      {children}
    </div>
  );
}

// ---- Keyframe skin settings (the dialog sheet "diolouge box for onion skin.svg"), drawn in the sheet's units: 1 unit = D px.
const D = 1.11;
/** The dialog's top-left corner in the sheet. */
const DX = 48.89, DY = 221.12;
const at = (x: number, y: number) => ({ left: (x - DX) * D, top: (y - DY) * D });
const box = (x: number, y: number, w: number, h: number) => ({ ...at(x, y), width: w * D, height: h * D });
/** The five places: their tick (and number) x, their swatch's left x and their name. */
const SLOTS = [
  { tick: 89.85, swatch: 70.12, name: "Prev 02" },
  { tick: 146.86, swatch: 128.01, name: "Prev 01" },
  { tick: 203.88, swatch: 185.9, name: "Center" },
  { tick: 260.9, swatch: 243.49, name: "next 01" },
  { tick: 317.92, swatch: 300.11, name: "next 02" },
];
/** Which places a range uses: 1 → Center; 3 → Prev 01 … next 01; 5 → all. */
export const onionSlotOn = (range: number, slot: number) => Math.abs(slot - 2) <= (range - 1) / 2;

/** Skin Fill: the two filled circles of the sheet. */
const SkinFillArt = ({ on }: { on: boolean }) => (
  <svg viewBox="244.09 279.57 21.71 14.55" width={21.71 * D} height={14.55 * D} aria-hidden="true" focusable="false" style={{ opacity: on ? 1 : 0.45 }}>
    <path fill="#b5b4b4" d="M251.37,279.82c-1.94,0-3.7.78-4.97,2.05-1.27,1.28-2.06,3.03-2.06,4.97s.79,3.7,2.06,4.97,3.03,2.06,4.97,2.06c1.25,0,2.43-.33,3.45-.9-2.07-1.26-3.45-3.53-3.45-6.13s1.38-4.87,3.45-6.12C253.8,280.14,252.62,279.82,251.37,279.82" />
    <path fill="#fff" d="M258.52,286.84h.13c0-4.02-3.26-7.27-7.28-7.27s-7.28,3.25-7.28,7.27,3.26,7.28,7.28,7.28,7.28-3.26,7.28-7.28h-.25c0,1.95-.79,3.7-2.06,4.97-1.27,1.28-3.03,2.06-4.97,2.06s-3.7-.78-4.97-2.06-2.06-3.02-2.06-4.97.79-3.69,2.06-4.97c1.27-1.27,3.03-2.05,4.97-2.05s3.7.78,4.97,2.05c1.27,1.28,2.06,3.03,2.06,4.97H258.52" />
    <path fill="#b5b4b4" d="M258.52,279.69c-1.25,0-2.43.32-3.45.89,2.14,1.26,3.58,3.6,3.58,6.26h-.13.13c0,2.67-1.44,5-3.58,6.27,1.02.57,2.2.89,3.45.89,3.95,0,7.15-3.21,7.15-7.16S262.47,279.69,258.52,279.69" />
    <path fill="#818080" d="M254.82,280.72c-2.07,1.25-3.45,3.53-3.45,6.12s1.38,4.87,3.45,6.13c.56-.32,1.07-.71,1.52-1.16,1.27-1.27,2.06-3.02,2.06-4.97h.12-.12c0-1.94-.79-3.69-2.06-4.97C255.89,281.42,255.38,281.04,254.82,280.72" />
    <path fill="#b5b4b4" d="M258.65,286.84h-.25c0,1.95-.79,3.7-2.06,4.97-.45.45-.96.84-1.52,1.16l.25.14C257.21,291.84,258.65,289.51,258.65,286.84M255.07,280.58l-.25.14c.56.32,1.07.7,1.52,1.15,1.27,1.28,2.06,3.03,2.06,4.97h.25C258.65,284.18,257.21,281.84,255.07,280.58" />
    <path fill="#fff" d="M265.67,286.84h.13c0-4.02-3.26-7.27-7.28-7.27s-7.28,3.25-7.28,7.27,3.26,7.28,7.28,7.28,7.28-3.26,7.28-7.28h-.25c0,1.94-.79,3.7-2.06,4.97-1.27,1.28-3.03,2.06-4.97,2.06s-3.7-.78-4.97-2.06c-1.27-1.27-2.06-3.03-2.06-4.97s.79-3.69,2.06-4.97c1.27-1.27,3.03-2.05,4.97-2.05s3.7.78,4.97,2.05c1.27,1.28,2.06,3.03,2.06,4.97H265.67Z" />
  </svg>
);
/** Skin Outline: the two rings of the sheet (grey while off, white while on). */
const SkinOutlineArt = ({ on }: { on: boolean }) => (
  <svg viewBox="287.92 279.57 21.71 14.55" width={21.71 * D} height={14.55 * D} aria-hidden="true" focusable="false">
    <g fill={on ? "#fff" : "#7f7f7f"}>
      <path d="M302.35,286.84h.12c0-4.02-3.26-7.27-7.28-7.27s-7.27,3.25-7.27,7.27,3.25,7.28,7.27,7.28,7.28-3.26,7.28-7.28h-.25c0,1.95-.78,3.7-2.06,4.97-1.27,1.28-3.02,2.06-4.97,2.06s-3.69-.78-4.96-2.06-2.06-3.02-2.06-4.97.78-3.69,2.06-4.97c1.27-1.27,3.02-2.05,4.96-2.05s3.7.78,4.97,2.05c1.28,1.28,2.06,3.03,2.06,4.97H302.35" />
      <path d="M302.47,286.84h-.25c0,1.95-.78,3.7-2.06,4.97-.45.45-.96.84-1.51,1.16l.25.14C301.04,291.84,302.47,289.51,302.47,286.84M298.9,280.58l-.25.14c.55.32,1.06.7,1.51,1.15,1.28,1.28,2.06,3.03,2.06,4.97h.25C302.47,284.18,301.04,281.84,298.9,280.58" />
      <path d="M309.5,286.84h.13c0-4.02-3.26-7.27-7.28-7.27s-7.28,3.25-7.28,7.27,3.26,7.28,7.28,7.28,7.28-3.26,7.28-7.28h-.25c0,1.94-.79,3.7-2.06,4.97-1.28,1.28-3.03,2.06-4.97,2.06s-3.7-.78-4.97-2.06c-1.27-1.27-2.06-3.03-2.06-4.97s.79-3.69,2.06-4.97c1.27-1.27,3.03-2.05,4.97-2.05s3.69.78,4.97,2.05c1.27,1.28,2.06,3.03,2.06,4.97H309.5Z" />
    </g>
  </svg>
);

/** A number box that scrubs (drag left / right) and takes typing, committed on Enter or on leaving it. `shown`: its text. */
function ScrubBox({ value, min, max, step = 1, shown, className, label, onChange, onType }: {
  value: number; min: number; max: number; step?: number; shown: string; className: string; label: string;
  onChange: (value: number) => void; onType: (typed: number) => void;
}) {
  const [text, setText] = useState<string | null>(null);
  const commit = () => {
    if (text == null) return;
    const n = Number(text.replace(/[^0-9.\-]/g, ""));
    if (text.trim() && Number.isFinite(n)) onType(n);
    setText(null);
  };
  return (
    <input className={className} aria-label={label} value={text ?? shown}
      {...scrubProps({ value, onChange, min, max, step })}
      onFocus={() => setText(shown.replace(/[^0-9.\-]/g, ""))} onChange={(event) => setText(event.target.value)} onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
        if (event.key === "Escape") { event.stopPropagation(); setText(null); const input = event.currentTarget; requestAnimationFrame(() => input.blur()); }
      }} />
  );
}

/** Keyframe skin settings: Skin Opacity, Skin Fill / Outline, Keyframe Range and the colour of each place. Moves by its title bar. */
function OnionSkinDialog({ state, onChange, onClose }: { state: TimelineHeadState; onChange: (patch: Partial<TimelineHeadState>) => void; onClose: () => void }) {
  const W = 304.63 * D, H = 204.78 * D;
  const [pos, setPos] = useState(() => ({ x: Math.round((window.innerWidth - W) / 2), y: Math.round((window.innerHeight - H) / 2) }));
  const [rangeOpen, setRangeOpen] = useState(false);
  const rangeOpenRef = useRef(rangeOpen);
  rangeOpenRef.current = rangeOpen;
  useEffect(() => {
    const esc = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || rangeOpenRef.current || (event.target as HTMLElement | null)?.closest?.("input")) return;
      event.stopPropagation(); onClose();
    };
    window.addEventListener("keydown", esc, true);
    return () => window.removeEventListener("keydown", esc, true);
  }, [onClose]);
  const dragTitle = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || (event.target as HTMLElement).closest("button")) return;
    const start = { x: event.clientX - pos.x, y: event.clientY - pos.y };
    const move = (e: PointerEvent) => setPos({ x: Math.max(-W + 60, Math.min(window.innerWidth - 60, e.clientX - start.x)), y: Math.max(0, Math.min(window.innerHeight - 30, e.clientY - start.y)) });
    const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up);
  };
  const setColor = (slot: number, color: string) => onChange({ onionColors: state.onionColors.map((c, i) => (i === slot ? color : c)) });
  const rangeIndex = Math.max(0, ONION_RANGES.indexOf(state.onionRange));
  return createPortal(
    <div className="cb-head cb-onion-dialog" role="dialog" aria-label="Keyframe skin settings" style={{ left: pos.x, top: pos.y, width: W, height: H }}
      onPointerDown={(event) => event.stopPropagation()} onKeyDown={(event) => event.stopPropagation()}>
      <div className="cb-onion-title" style={{ height: (248.02 - DY) * D }} onPointerDown={dragTitle}>
        <button type="button" className="cb-onion-close" aria-label="Close" title="Close (Esc)" onClick={onClose} style={box(62.43, 229.77, 11, 11)}>
          <svg viewBox="62.43 229.77 11 11" width={11 * D} height={11 * D} aria-hidden="true"><g stroke="#ababab" strokeWidth=".5"><line x1="64.94" y1="232.28" x2="70.93" y2="238.27" /><line x1="70.93" y1="232.28" x2="64.94" y2="238.27" /></g></svg>
        </button>
        <span className="cb-onion-text cb-onion-heading" style={{ ...at(204.6, 234.2) }}>Keyframe skin settings</span>
      </div>
      <span className="cb-onion-text cb-onion-label cb-onion-left" style={at(79.05, 286.6)}>Skin Opacity</span>
      <ScrubBox className="cb-onion-num cb-onion-opacity" label="Skin opacity" value={state.onionOpacity} min={0} max={100} shown={`${state.onionOpacity}%`}
        onChange={(onionOpacity) => onChange({ onionOpacity })} onType={(typed) => onChange({ onionOpacity: Math.max(0, Math.min(100, Math.round(typed))) })} />
      <span className="cb-onion-text cb-onion-label" style={at(274.15, 268.97)}>Skin Fill/Outline</span>
      <button type="button" className={`cb-onion-mode ${!state.onionOutline ? "on" : ""}`} style={box(234.83, 278.28, 40.24, 16.77)} aria-pressed={!state.onionOutline}
        title="Skins drawn filled, in their colours" onClick={() => onChange({ onionOutline: false })}><SkinFillArt on={!state.onionOutline} /></button>
      <button type="button" className={`cb-onion-mode ${state.onionOutline ? "on" : ""}`} style={box(278.65, 278.28, 40.24, 16.77)} aria-pressed={state.onionOutline}
        title="Skins drawn as outlines, in their colours" onClick={() => onChange({ onionOutline: true })}><SkinOutlineArt on={state.onionOutline} /></button>
      <span className="cb-onion-text cb-onion-label cb-onion-range-label cb-onion-right" style={at(216.45, 328.4)}>Keyframe Range</span>
      <div className="cb-onion-range" style={box(221.24, 320.43, 47.24, 16.77)}>
        <ScrubBox className="cb-onion-num cb-onion-range-value" label="Keyframe range" value={rangeIndex} min={0} max={ONION_RANGES.length - 1} step={0.05} shown={String(state.onionRange)}
          onChange={(index) => onChange({ onionRange: ONION_RANGES[Math.round(index)] })}
          onType={(typed) => onChange({ onionRange: ONION_RANGES.reduce((best, range) => (Math.abs(range - typed) < Math.abs(best - typed) ? range : best)) })} />
        <button type="button" className="cb-onion-range-open" aria-haspopup="menu" aria-expanded={rangeOpen} aria-label="Keyframe range list" onClick={() => setRangeOpen((v) => !v)}>
          <svg viewBox="251.2 320.43 17.28 16.77" width={17.28 * D} height={16.77 * D} aria-hidden="true"><polyline points="255.51 326.84 259.98 331.31 264.45 326.84" fill="none" stroke="#fff" /></svg>
        </button>
        {rangeOpen && <HeadMenu rows={3} onClose={() => setRangeOpen(false)} items={ONION_RANGES.map((range) => ({ label: String(range), checked: state.onionRange === range, onPick: () => onChange({ onionRange: range }) }))} />}
      </div>
      <svg className="cb-onion-ticks" viewBox={`${DX} 340 ${304.63} 12`} style={{ ...at(DX, 340), width: W, height: 12 * D }} aria-hidden="true">
        <g stroke="#b0b0b0" strokeWidth=".5" fill="none">
          <polyline points="317.92 349.57 317.92 343.6 89.85 343.6 89.85 349.57" />
          {SLOTS.map((slot) => <line key={slot.tick} x1={slot.tick} y1="343.6" x2={slot.tick} y2="349.57" />)}
        </g>
      </svg>
      {SLOTS.map((slot, i) => {
        const on = onionSlotOn(state.onionRange, i);
        const color = state.onionColors[i];
        return (
          <div key={slot.name}>
            <span className={`cb-onion-text cb-onion-digit ${i === 2 ? "center" : ""}`} style={at(slot.tick, 357.2)}>{i}</span>
            {on
              ? <label className="cb-onion-swatch" style={{ ...box(slot.swatch, 363.81, 36.52, 17.19), background: color }} title={`${slot.name} colour (click to change)`}>
                  <span>{color}</span>
                  <input type="color" value={color} onChange={(event) => setColor(i, event.target.value)} />
                </label>
              : <span className="cb-onion-swatch off" style={box(slot.swatch, 363.81, 36.52, 17.19)} title={`${slot.name}: not used at this keyframe range`}><span>None</span></span>}
            <span className="cb-onion-text cb-onion-name" style={at(slot.tick, 392.5)}>{slot.name}</span>
          </div>
        );
      })}
    </div>,
    document.body,
  );
}
