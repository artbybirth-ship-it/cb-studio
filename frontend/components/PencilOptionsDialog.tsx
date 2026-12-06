"use client";

import { useEffect, useRef, useState } from "react";
import PanelClose from "@/components/PanelClose";
import { LevelSlider, NumField } from "@/components/PencilStrokePanel";
import { PENCIL_DEFAULTS, isDefaultPencil, type PencilPrefs } from "@/lib/pencilOptions";
import DontShowAgain from "./DontShowAgain";

const Tick = () => <svg viewBox="0 0 10.16 6.39" aria-hidden="true"><polyline points="10.16 0 3.77 6.39 0 2.62" fill="none" stroke="#fff" strokeWidth="1" strokeMiterlimit="10" /></svg>;

/** A check box with its words (the Circle panel's Close path look); clicking the words ticks it too. */
function Check({ on, onChange, label, title, disabled = false }: { on: boolean; onChange: (on: boolean) => void; label: string; title: string; disabled?: boolean }) {
  return (
    <>
      <button type="button" role="checkbox" aria-checked={on} aria-label={label} className={`cb-ps-dash-check cb-cp-check ${on ? "on" : ""}`} title={title} disabled={disabled} onClick={() => onChange(!on)}>
        {on && <Tick />}
      </button>
      <span className="cb-po-words" title={title} onClick={() => !disabled && onChange(!on)}>{label}</span>
    </>
  );
}

/**
 * Pencil Tool Options (Illustrator's dialog; picking the Pencil in Draw, or N then Return):
 * Fidelity (how smooth new Pencil lines are), Fill new pencil strokes, Keep selected, Close paths when
 * ends are within, Edit selected paths within. OK keeps the changes (remembered), Cancel or Escape drops them.
 */
export default function PencilOptionsDialog({ initial, onDone, onCancel }: { initial: PencilPrefs; onDone: (prefs: PencilPrefs) => void; onCancel: () => void }) {
  const [prefs, setPrefs] = useState(initial);
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => { root.current?.querySelector<HTMLElement>("[role=slider]")?.focus(); }, []);
  const set = (patch: Partial<PencilPrefs>) => setPrefs((current) => ({ ...current, ...patch }));
  return (
    <div className="cb-cp-modal" onPointerDown={(event) => { if (event.target === event.currentTarget) onCancel(); }}>
      <div ref={root} tabIndex={-1} className="cb-light-dark cb-pencil-stroke cb-circle-size cb-pencil-options" role="dialog" aria-label="Pencil Tool Options"
        onKeyDown={(event) => {
          // The boxes' own Return / Escape (leave the box) run first; here Return is OK, Escape is Cancel.
          event.stopPropagation();
          if (event.key === "Escape") { event.preventDefault(); onCancel(); }
          else if (event.key === "Enter" && !(event.target instanceof HTMLButtonElement)) { event.preventDefault(); onDone(prefsRef.current); }
        }}>
        <header><PanelClose onClose={onCancel} label="Cancel" />Pencil Tool Options</header>
        <div className="cb-po-body">
          <span className="cb-po-head">Fidelity</span>
          <div className="cb-po-fidelity">
            <LevelSlider className="cb-po-slider" value={prefs.fidelity} onChange={(fidelity) => set({ fidelity })} label="Fidelity"
              title="Fidelity: Accurate keeps the line close to your hand, Smooth irons out more of it" />
            <div className="cb-po-ends"><span>Accurate</span><span>Smooth</span></div>
          </div>

          <span className="cb-po-head">Options</span>
          <div className="cb-po-row">
            <Check on={prefs.fill} onChange={(fill) => set({ fill })} label="Fill new pencil strokes" title="New Pencil lines take the fill colour (off: lines only)" />
          </div>
          <div className="cb-po-row">
            <Check on={prefs.keepSelected} onChange={(keepSelected) => set({ keepSelected })} label="Keep selected" title="The line just drawn stays selected, so the next stroke can carry it on or reshape it" />
          </div>
          <div className={`cb-po-row ${prefs.close ? "" : "off"}`}>
            <Check on={prefs.close} onChange={(close) => set({ close })} label="Close paths when ends are within:" title="Letting go this near where the line began closes it" />
            <NumField className="cb-ps-box cb-cp-box cb-po-box" label="Close paths when ends are within (screen pixels)" value={prefs.closeWithin} suffix=" px" min={1} max={100} disabled={!prefs.close} onChange={(closeWithin) => set({ closeWithin })} />
          </div>
          <div className={`cb-po-row ${prefs.edit ? "" : "off"}`}>
            <Check on={prefs.edit} onChange={(edit) => set({ edit })} label="Edit selected paths" title="Drawing from the end of the selected line carries it on; drawing across it reshapes it (off: always a new line)" />
          </div>
          <div className={`cb-po-row cb-po-sub ${prefs.edit ? "" : "off"}`}>
            <span className="cb-po-words">Within:</span>
            <NumField className="cb-ps-box cb-cp-box cb-po-box" label="Edit selected paths within (screen pixels)" value={prefs.editWithin} suffix=" px" min={1} max={100} disabled={!prefs.edit} onChange={(editWithin) => set({ editWithin })} />
          </div>
        </div>
        <div className="cb-cp-foot">
          <button type="button" className="cb-cp-reset" disabled={isDefaultPencil(prefs)} title="Back to the Pencil's defaults" onClick={() => setPrefs({ ...PENCIL_DEFAULTS })}>Reset</button>
          <span className="cb-po-gap" />
          <button type="button" className="cb-cp-reset" onClick={onCancel}>Cancel</button>
          <button type="button" className="cb-cp-reset cb-cp-ok" onClick={() => onDone(prefsRef.current)}>OK</button>
        </div>
        <DontShowAgain id="pencil-options" />
      </div>
    </div>
  );
}
