"use client";

import { useEffect, useRef, useState } from "react";
import PanelClose from "@/components/PanelClose";
import DontShowAgain from "./DontShowAgain";
import { DROPPER_DEFAULTS, DROPPER_TREE, type DropperFilter, type DropperKey, type DropperPrefs, type DropperSample } from "@/lib/eyedropper";

const Tick = () => <svg viewBox="0 0 10.16 6.39" aria-hidden="true"><polyline points="10.16 0 3.77 6.39 0 2.62" fill="none" stroke="#fff" strokeWidth="1" strokeMiterlimit="10" /></svg>;
const Dash = () => <svg viewBox="0 0 10 2" aria-hidden="true"><line x1="1" y1="1" x2="9" y2="1" stroke="#fff" strokeWidth="1.4" /></svg>;

type Node = { label: string; keys: DropperKey[]; children: Node[] };
/** The dialog's tree with every node's keys (a group: all of its own). */
const nodes: Node[] = (() => {
  const build = (entry: { label: string; keys?: DropperKey[]; children?: Array<{ label: string; keys?: DropperKey[]; children?: unknown[] }> }): Node => {
    const children = (entry.children || []).map((child) => build(child as never));
    return { label: entry.label, keys: entry.keys || children.flatMap((child) => child.keys), children };
  };
  return DROPPER_TREE.map((group) => build(group as never));
})();

/** One side of the dialog (Picks Up or Applies): a tree of check boxes; a group's box ticks or clears everything under it. */
function FilterTree({ title, filter, onChange }: { title: string; filter: DropperFilter; onChange: (filter: DropperFilter) => void }) {
  const [closed, setClosed] = useState<Set<string>>(() => new Set(["Character", "Paragraph"]));
  const row = (node: Node, depth: number, path: string) => {
    const on = node.keys.filter((key) => filter[key]).length;
    const state = on === node.keys.length ? "on" : on ? "mixed" : "off";
    const toggle = () => onChange({ ...filter, ...Object.fromEntries(node.keys.map((key) => [key, state !== "on"])) });
    const open = !closed.has(path);
    return (
      <div key={path} className="cb-eo-node">
        <div className="cb-eo-row" style={{ paddingLeft: depth * 18 }}>
          {node.children.length
            ? <button type="button" className={`cb-eo-twist ${open ? "open" : ""}`} aria-label={`${open ? "Hide" : "Show"} ${node.label}`} aria-expanded={open}
                onClick={() => setClosed((set) => { const next = new Set(set); if (next.has(path)) next.delete(path); else next.add(path); return next; })}>
                <svg viewBox="0 0 8 8" aria-hidden="true"><path d="M2 1 6 4 2 7Z" fill="currentColor" /></svg>
              </button>
            : <span className="cb-eo-twist" />}
          <button type="button" role="checkbox" aria-checked={state === "on" ? true : state === "mixed" ? "mixed" : false} aria-label={`${title}: ${node.label}`}
            className={`cb-ps-dash-check cb-cp-check ${state !== "off" ? "on" : ""}`} onClick={toggle}>
            {state === "on" ? <Tick /> : state === "mixed" ? <Dash /> : null}
          </button>
          <span className="cb-po-words" onClick={toggle}>{node.label}</span>
        </div>
        {open && node.children.map((child) => row(child, depth + 1, `${path}/${child.label}`))}
      </div>
    );
  };
  return (
    <div className="cb-eo-side">
      <span className="cb-po-head">{title}</span>
      <div className="cb-eo-tree">{nodes.map((node) => row(node, 0, node.label))}</div>
    </div>
  );
}

/**
 * Eyedropper Options (Illustrator's; double-click the Colour Dropper in the Colour flyout): what the dropper picks up from the object
 * clicked and what it puts onto the selection, each on its own; Raster Sample Size for colours read from what is seen (pictures,
 * characters, Shift+click). Pick from screen: the browser's own colour picker, anywhere on the screen (colour only, into the active box).
 * OK keeps the changes (remembered), Cancel or Escape drops them.
 */
export default function EyedropperOptionsDialog({ initial, onDone, onCancel, onScreenColour }: {
  initial: DropperPrefs; onDone: (prefs: DropperPrefs) => void; onCancel: () => void;
  /** The colour picked from the screen (the dialog closes first). */
  onScreenColour: (hex: string) => void;
}) {
  const [prefs, setPrefs] = useState(initial);
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => { root.current?.focus(); }, []);
  const screenPicker = typeof window !== "undefined" && "EyeDropper" in window;
  const pickFromScreen = async () => {
    const Picker = (window as unknown as { EyeDropper?: new () => { open: () => Promise<{ sRGBHex: string }> } }).EyeDropper;
    if (!Picker) return;
    onCancel();
    try { const { sRGBHex } = await new Picker().open(); if (sRGBHex) onScreenColour(sRGBHex); } catch { /* Esc in the picker */ }
  };
  const isDefault = JSON.stringify(prefs) === JSON.stringify(DROPPER_DEFAULTS);
  return (
    <div className="cb-cp-modal" onPointerDown={(event) => { if (event.target === event.currentTarget) onCancel(); }}>
      <div ref={root} tabIndex={-1} className="cb-light-dark cb-pencil-stroke cb-circle-size cb-pencil-options cb-eyedropper-options" role="dialog" aria-label="Eyedropper Options"
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === "Escape") { event.preventDefault(); onCancel(); }
          else if (event.key === "Enter" && !(event.target instanceof HTMLButtonElement)) { event.preventDefault(); onDone(prefsRef.current); }
        }}>
        <header><PanelClose onClose={onCancel} label="Cancel" />Eyedropper Options</header>
        <div className="cb-po-body">
          <div className="cb-eo-sides">
            <FilterTree title="Eyedropper Picks Up" filter={prefs.picks} onChange={(picks) => setPrefs((current) => ({ ...current, picks }))} />
            <FilterTree title="Eyedropper Applies" filter={prefs.applies} onChange={(applies) => setPrefs((current) => ({ ...current, applies }))} />
          </div>
          <div className="cb-po-row cb-eo-sample">
            <span className="cb-po-words">Raster Sample Size:</span>
            <select className="cb-eo-select" aria-label="Raster Sample Size" value={prefs.sample}
              title="The colour of one screen pixel, or the average around it, when a colour is read from what is seen (pictures, characters, Shift+click)"
              onChange={(event) => setPrefs((current) => ({ ...current, sample: Number(event.target.value) as DropperSample }))}>
              <option value={1}>Point Sample</option>
              <option value={3}>3 x 3 Average</option>
              <option value={5}>5 x 5 Average</option>
            </select>
          </div>
          <div className="cb-po-row">
            <button type="button" className="cb-cp-reset cb-eo-screen" disabled={!screenPicker} onClick={() => void pickFromScreen()}
              title={screenPicker ? "Pick a colour anywhere on the screen, outside CB too (colour only, into the active Fill or Stroke box)" : "This browser has no screen colour picker (Chrome and Edge do)"}>
              Pick from screen
            </button>
          </div>
        </div>
        <div className="cb-cp-foot">
          <button type="button" className="cb-cp-reset" disabled={isDefault} title="Back to the Eyedropper's defaults (everything ticked, Point Sample)" onClick={() => setPrefs(JSON.parse(JSON.stringify(DROPPER_DEFAULTS)))}>Reset</button>
          <span className="cb-po-gap" />
          <button type="button" className="cb-cp-reset" onClick={onCancel}>Cancel</button>
          <button type="button" className="cb-cp-reset cb-cp-ok" onClick={() => onDone(prefsRef.current)}>OK</button>
        </div>
        <DontShowAgain id="eyedropper-options" />
      </div>
    </div>
  );
}
