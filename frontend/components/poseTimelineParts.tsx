"use client";

/**
 * What a pose's timeline panel works with (components/PoseTimeline.tsx, in place of the older SymbolTimeline, Stage C4d-5): the
 * timeline data of a pose (an Animate symbol's layers and keyframes, as cb-fla-timeline/<document>/<Symbol>.json or the native
 * document gives them), the panel's props, its number box and its Library pictures.
 */
import { useState } from "react";
import { useMediaLibrary } from "@/lib/useMediaLibrary";
import type { MediaLibraryItem } from "@/lib/mediaLibrary";
import type { FrameOp } from "@/components/Timeline";
import type { SymbolEaseEdit, SymbolKeyEdit, SymbolLayerEdit, SymbolValueEdit, SymbolValueKey } from "@/types";
import { scrubProps } from "@/lib/scrub";
import type { Anchor } from "@/lib/symbolKeys";

export type FlaFrame = {
  i: number; d: number; tween?: "classic" | "shape" | "motion"; ease?: number | string; label?: string; sound?: string;
  symbols?: Array<{ name: string; js?: string }>; shapes?: number; texts?: number; bitmaps?: number; blank?: boolean; ended?: boolean;
};
export type FlaLayer = {
  name: string; type: "normal" | "folder" | "mask" | "guide" | string; parent?: number; color?: string;
  hidden?: boolean; locked?: boolean; outline?: boolean; frames: FlaFrame[]; props?: string[]; classes?: Record<string, string>;
};
export type FlaSymbol = { version: number; js: string; fps: number; name: string; frames: number; layers: FlaLayer[] };

export type { FrameOp };

/** One number of a keyframe: drag it left / right like every number box, or click to type. */
export function ValueField({ label, unit, value, decimals, min, max, onChange }: { label: string; unit?: string; value: number; decimals: number; min?: number; max?: number; onChange: (value: number) => void }) {
  const [text, setText] = useState<string | null>(null);
  const shown = `${Math.round(value * 10 ** decimals) / 10 ** decimals}${unit ? ` ${unit}` : ""}`;
  const commit = () => {
    const next = parseFloat(String(text ?? "").replace(",", ".").replace(/[^\d.+-]/g, ""));
    setText(null);
    if (Number.isFinite(next) && Math.abs(next - value) > 1e-6) onChange(Math.max(min ?? -Infinity, Math.min(max ?? Infinity, next)));
  };
  return (
    <label className="cb-symbol-value"><span>{label}</span>
      <input type="text" inputMode="decimal" aria-label={label} value={text ?? shown}
        {...scrubProps({ value, onChange, min, max, decimals, step: decimals ? 0.5 : 1 })}
        onFocus={(event) => { setText(String(Math.round(value * 10 ** decimals) / 10 ** decimals)); event.target.select(); }}
        onChange={(event) => setText(event.target.value)} onBlur={commit}
        onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); event.currentTarget.blur(); } else if (event.key === "Escape") { setText(null); event.currentTarget.blur(); } }} />
    </label>
  );
}

/** The pose timeline panel's props (the native pose editor and the older pose view pass the same ones). */
export type PoseTimelineProps = {
  /** Opens the native pose editor for this character's pose (beta). */
  onNative?: () => void;
  /** Scene › character › … › this symbol; clicking one steps back out to it. */
  crumbs: string[];
  /** Auto rig: the names of the layers' parts, by layer, shown instead of the layers' names. */
  layerTitles?: Record<number, string>;
  symbol: FlaSymbol;
  frame: number;
  playing: boolean;
  /** How the layers were arranged here (order, hidden, locked, renamed, deleted, folders), saved with the character. */
  layerEdit?: SymbolLayerEdit;
  /** Change that arrangement (one undo step); a null result puts it back as the file has it. */
  onDuplicateLayers?: (ids: number[]) => void;
  /** Library symbols of the pose (names), and adding one on a new layer. */
  onListLibrary?: () => Promise<string[]>;
  onAddSymbol?: (name: string, above: number | null) => void;
  onAddPicture?: (item: MediaLibraryItem, above: number | null) => void;
  onUploadPicture?: (file: File, above: number | null) => void;
  onLayerEdit: (change: (edit: SymbolLayerEdit) => SymbolLayerEdit | null) => void;
  onNotice?: (text: string) => void;
  /** This symbol's edited eases, by "<layer index>:<keyframe>". */
  eases?: Record<string, SymbolEaseEdit>;
  /** This symbol's moved and added keyframes, by layer index. */
  keys?: Record<string, SymbolKeyEdit>;
  /** Layers whose keyframes the player can move (asked of it); the rest are view only. */
  editable?: Record<number, boolean>;
  /** Values edited on this symbol's keyframes, by "<layer index>:<file frame>". */
  values?: Record<string, SymbolValueEdit>;
  /** The picked keyframe's values as the file has them (null: the player could not read them). */
  keyValues?: { layer: number; frame: number; values: Record<string, number> | null } | null;
  /** The part picked on the stage (its property name in this symbol): the layers that show it are highlighted. */
  pickedProp?: string | null;
  /** All the parts picked on the stage (several with Shift or a box); the rows of these are lit. */
  pickedProps?: string[];
  /** The layers (indexes) of what is picked on the stage, named or not: their rows are lit, a closed folder holding one opens and the
   *  panel scrolls to it (Animate). */
  pickedLayers?: number[];
  /** Several rows picked here (Shift / ⌘): the layers' indexes. */
  onPickLayers?: (ids: number[]) => void;
  /** A frame operation of Animate on the selected frames (insert / remove frames, insert / clear keyframes, copy / cut / paste). */
  /** Shape tweens can be made and eased here (native poses). */
  shapeTweens?: boolean;
  onFrameOp: (op: FrameOp, selection: { layers: number[]; from: number; to: number }, by?: number) => void | Promise<void>;
  /** Frames were copied: Paste is available. */
  canPaste: boolean;
  /** A layer was picked by its name (null: none): its part is picked on the stage. */
  onSelectLayer: (layerIndex: number | null) => void;
  /** A keyframe was picked (file frame), or none. */
  onSelectKey: (layerIndex: number, frame: number | null) => void;
  /** Change values of a keyframe; null puts them back. */
  onSetValue: (layerIndex: number, frame: number, patch: Partial<Record<SymbolValueKey, number>> | null) => void;
  onSeek: (frame: number) => void;
  onPlay: () => void;
  onCrumb: (index: number) => void;
  onStepInto: (layerIndex: number, frame: number, js: string) => void;
  /** A new ease for a keyframe's tween; null goes back to the .fla's. */
  onSetEase: (layerIndex: number, keyframe: FlaFrame, value: number | null) => void;
  /** The ease during a drag on the Ease box, then null when the drag ends. */
  onPreviewEase: (layerIndex: number, keyframe: FlaFrame, value: number | null) => void;
  /** The layer's keyframes after a move or add; null goes back to the .fla's. */
  onSetKeys: (layerIndex: number, anchors: Anchor[] | null) => void;
  /** The keyframes during a drag, then null when the drag ends. */
  onPreviewKeys: (layerIndex: number, anchors: Anchor[] | null) => void;
  /** The ease of a tween made here (it starts at the keyframe with this file frame), and the same during a drag on the Ease box (null: the drag ended). */
  onSetTweenEase?: (layerIndex: number, fileFrame: number, value: number) => void;
  onPreviewTweenEase?: (layerIndex: number, fileFrame: number, value: number | null) => void;
  /** ⌥-drag of a keyframe: a copy of the keyframe (its file frame, on its layer) dropped on a frame of a layer (the same or another). */
  onCopyKey?: (fromLayer: number, fromFileFrame: number, toLayer: number, toFrame: number) => void;
};

/** Pictures of the Backgrounds and FX libraries, for a new layer in a pose. */
export function PoseLibraryPictures({ filter, onPick }: { filter: string; onPick: (item: MediaLibraryItem) => void }) {
  const backgrounds = useMediaLibrary("backgrounds"), fx = useMediaLibrary("fx");
  const query = filter.toLowerCase();
  const items = [...fx.items, ...backgrounds.items].filter((item) => !query || item.name.toLowerCase().includes(query) || item.category.toLowerCase().includes(query)).slice(0, 60);
  if (!items.length) return null;
  return (
    <>
      <div className="cb-symbol-lib-title">Pictures</div>
      <div className="cb-symbol-lib-pics">
        {items.map((item) => (
          <button key={`${item.type}-${item.id}`} type="button" role="menuitem" title={`${item.name} (${item.category})`} onClick={() => onPick(item)}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={item.previewUrl || item.url} alt="" loading="lazy" />
            <span>{item.name}</span>
          </button>
        ))}
      </div>
    </>
  );
}
