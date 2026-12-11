"use client";

import { Fragment, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
// Frames a second on the panel: the project's frame rate.
import { sceneFps as FPS } from "@/lib/frameRate";
import type { MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent, ReactNode } from "react";
import type { CharacterKeyframe, EditorObject, Scene } from "@/types";
import { canShareLayer, isGroupRow } from "@/lib/layerRows";
import { holdHeadSlot } from "@/lib/headSlot";
import { useSqueeze } from "@/lib/squeeze";
import type { PlaybackClock } from "@/lib/playbackClock";
import { DEFAULT_HEAD, HeadSwitches, TransportControls, ZoomControl, fitZoom, type TimelineHeadState } from "@/components/TimelineHead";

/** Frames selected on one or more layers (inclusive, 0-based frame indexes). layerId is the
 *  layer the selection started on; layerIds lists every selected layer, top to bottom. */
export type FrameSelection = { layerId: string; layerIds?: string[]; from: number; to: number } | null;
export const selectionLayerIds = (selection: FrameSelection): string[] =>
  (selection ? (selection.layerIds?.length ? selection.layerIds : [selection.layerId]) : []);
/** Where dragged frames land: onto a layer, or into the gap above `belowId` (null = below the last layer). */
export type LayerDropTarget = { kind: "layer"; id: string } | { kind: "gap"; belowId: string | null };
export type FrameAction = "keyframe" | "blank" | "insert-frame" | "remove-frames" | "clear-keyframe" | "tween" | "shape-tween" | "remove-tween";
/** Animate's frame operations on a pose's timeline (inside a character, native poses). */
export type FrameOp = "insert-frame" | "remove-frames" | "insert-keyframe" | "clear-keyframe" | "blank-keyframe" | "delete-drawing" | "paste-place" | "create-tween" | "create-shape-tween" | "remove-tween" | "copy" | "cut" | "paste" | "move" | "reverse";

/** One keyframe of a pose's layer and the frames it holds: a plain hold, a classic or shape tween, or a blank keyframe. */
export type PoseSpan = {
  i: number; d: number; kind: "classic" | "shape" | "blank" | "frames";
  /** The tween's ease as the Ease box shows it (−100 ease in … 100 ease out); absent: no ease to edit here. */
  ease?: number;
  info: string; label?: string; sound?: string;
  /** It holds a symbol: a double-click steps inside it. */
  enter?: boolean;
};
/** A row of a pose's timeline: the layer as Animate lists it (folder, mask, guide, nesting) and its keyframes. */
export type PoseRow = {
  kind: string; depth: number; open?: boolean; spans: PoseSpan[];
  /** Lit: it shows a part picked on the stage. */
  lit?: boolean;
  /** Hidden because a folder it is in is hidden. */
  dimmed?: boolean;
  /** The keyframe picked (its first frame). */
  chosen?: number;
  /** Shapes taken out of it with Delete: a badge brings them back. */
  restore?: { count: number; label: string };
  /** The layer's colour in Animate (its outline colour). */
  color?: string;
};
/** A timeline row: a scene layer, or (with poseRow) a layer of the pose open inside a character. */
export type TimelineLayer = EditorObject & { poseRow?: PoseRow };

type Props = {
  scenes: Scene[];
  activeId: string;
  layers: TimelineLayer[];
  selectedObjectId: string | null;
  isPlaying: boolean;
  playhead: number;
  /** While the scene plays on this clock (lib/playbackClock), the head and the playhead line follow it, with no redraw of the timeline. */
  playClock?: PlaybackClock;
  activeDuration: number;
  onSelect: (scene: Scene) => void;
  onSelectLayer: (id: string) => void;
  /** Shift+click / ⌘-click on layer names: several layers selected (with all their frames). */
  onSelectLayers?: (ids: string[]) => void;
  onAdd: () => void;
  /** Delete a scene (asks first); only offered when the project has more than one. */
  onDelete?: (scene: Scene) => void;
  onPlay: () => void;
  onSeek: (seconds: number) => void;
  onAddKeyframe?: (id: string, time: number) => void;
  onImportAudio?: () => void;
  onCreateMotion?: (id: string) => void;
  /** Layers dragged by their name (Animate): the new order, top to bottom. */
  onReorderLayers?: (idsTopToBottom: string[]) => void;
  /** Frames dragged up or down onto another layer (from..to of the source layer, moved `shift` frames). */
  onMoveFramesToLayer?: (sourceId: string, from: number, to: number, shift: number, target: LayerDropTarget) => void;
  onDeleteLayer?: (id: string) => void;
  onUpdateLayerTiming?: (id: string, patch: { startTime?: number; actionDurationMs?: number }) => void;
  /** Animate symbol looping: toggles a layer between Loop and Play Once. */
  onToggleLayerLoop?: (id: string) => void;
  /** Source animation length (seconds) per layer id, used to mark where each loop restarts. */
  sourceDurations?: Record<string, number>;
  /** Called when a clip move/resize drag starts (true) and ends (false). */
  onClipDragChange?: (active: boolean) => void;
  /** Animate frame selection on the frame grid. */
  frameSelection?: FrameSelection;
  onSelectFrames?: (selection: FrameSelection) => void;
  onFrameAction?: (action: FrameAction, layerIds: string[], from: number, to: number) => void;
  onAddLayer?: () => void;
  onToggleLayerHidden?: (id: string) => void;
  /** Merge Layers: the given layers become one layer holding all their objects. */
  onMergeLayers?: (layerIds: string[]) => void;
  /** Distribute to Layers on layers that hold several objects: one object per layer again. */
  onSplitLayers?: (layerIds: string[]) => void;
  /** How many objects each layer holds (a merged layer holds several). */
  layerMemberCounts?: Record<string, number>;
  /** ⌥-click a layer's eye: show only that layer (again: show every layer). */
  onSoloLayer?: (id: string) => void;
  /** Double-click a merged layer's name: its own name ("" = its objects' names again). */
  onRenameLayer?: (id: string, name: string) => void;
  /** Double-click a one-object layer's name: renames the object. */
  onRenameObject?: (id: string, name: string) => void;
  /** A ⌘G group's row (⤵, or a double-click on its frames): go inside the group. */
  onEnterGroup?: (id: string) => void;
  onToggleLayerLocked?: (id: string) => void;
  /** Drag a keyframe from one frame to another. */
  onMoveKeyframe?: (layerId: string, fromFrame: number, toFrame: number) => void;
  /** Tween easing on the keyframe that starts the tween (0..100 each). */
  onSetTweenEase?: (layerId: string, keyframeId: string, easeIn: number, easeOut: number) => void;
  /** The head's switches: loop playback, onion skin, edit multiple frames (and their menus). */
  head?: TimelineHeadState;
  onHeadChange?: (patch: Partial<TimelineHeadState>) => void;
  /** Inside a character: where you are (Scene › character › pose …) in place of the scene menu; a click steps back out to that level. */
  crumbs?: { items: string[]; title?: string; onCrumb: (index: number) => void };
  /** More controls in the head, after where you are (a pose's picked tween ease, opacity). */
  headExtra?: ReactNode;
  /** Shown beside the transport buttons (a pose's "frame / frames"). */
  counter?: ReactNode;
  /** Only the Loop switch in the head. */
  headLoopOnly?: boolean;
  /** The head without Edit multiple frames (the timeline inside a pose). */
  headNoMulti?: boolean;
  /** In place of the layer tools (a pose's: new layer, from the library, duplicate, folder, hide, lock, delete, reset). */
  layerTools?: ReactNode;
  /** The ruler marks seconds every this many frames (a pose's own fps; the scene's is the project's). */
  labelFps?: number;
  /** The open pose's rows (layers with poseRow): what its frames, keyframes, folders and layer drags do. */
  pose?: PoseActions;
};

export type PoseActions = {
  canPaste: boolean;
  shapeTweens: boolean;
  /** Layers picked by their names (several with Shift / ⌘): a name dragged takes all of them along. */
  picked?: string[];
  onOp: (op: FrameOp, layerIds: string[], from: number, to: number) => void;
  /** Selected frames dragged `shift` frames (copyTo: ⌥ held, a copy lands on these layers instead). */
  onMoveFrames: (layerIds: string[], from: number, to: number, shift: number, copyTo?: string[]) => void;
  /** ⌥-drag of a keyframe: a copy of it dropped on a frame of a layer. */
  onCopyKeyframe: (fromId: string, fromFrame: number, toId: string, toFrame: number) => void;
  onFold: (id: string) => void;
  onMoveLayers: (ids: string[], targetId: string, where: "before" | "after" | "into") => void;
  onStepInto: (id: string, frame: number) => void;
  onRestore: (id: string) => void;
  onEase: (id: string, frame: number, value: number) => void;
};

const LoopIcon = () => (
  <svg viewBox="0 0 16 16" aria-hidden="true"><g fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
    <path d="M3 7.2V6.4A2.4 2.4 0 0 1 5.4 4h7.1M10.6 2l1.9 2-1.9 2" /><path d="M13 8.8v.8A2.4 2.4 0 0 1 10.6 12H3.5M5.4 14l-1.9-2 1.9-2" />
  </g></svg>
);
// Layer tool icons (mockup): thick menu bars, an outlined folder, a thin plus, a bold eye, and a
// solid padlock and bin with their details cut out.
const ToolIcon = ({ kind }: { kind: "menu" | "folder" | "add" | "hide" | "show" | "lock" | "trash" }) => (
  <svg viewBox="0 0 16 16" aria-hidden="true"><g fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round">
    {kind === "menu" && <g fill="currentColor" stroke="none"><rect x="1.5" y="2.8" width="13" height="2.2" /><rect x="1.5" y="6.9" width="13" height="2.2" /><rect x="1.5" y="11" width="13" height="2.2" /></g>}
    {kind === "folder" && <path d="M2 3.6h4.3l1.5 1.8H14v7.2H2z" strokeWidth="1.25" strokeLinecap="butt" strokeLinejoin="miter" />}
    {kind === "add" && <path d="M8 2.5v11M2.5 8h11" strokeWidth="1.2" />}
    {kind === "hide" && <><path d="M1.5 8s2.4-4.3 6.5-4.3S14.5 8 14.5 8s-2.4 4.3-6.5 4.3S1.5 8 1.5 8z" strokeWidth="1.6" /><circle cx="8" cy="8" r="2" fill="currentColor" stroke="none" /><path d="M3 13.2 13 2.8" strokeWidth="1.6" /></>}
    {kind === "show" && <><path d="M1.5 8s2.4-4.3 6.5-4.3S14.5 8 14.5 8s-2.4 4.3-6.5 4.3S1.5 8 1.5 8z" strokeWidth="1.6" /><circle cx="8" cy="8" r="2" fill="currentColor" stroke="none" /></>}
    {kind === "lock" && <><path d="M5.3 7.2V5.1a2.7 2.7 0 0 1 5.4 0v2.1" strokeWidth="1.7" /><path fill="currentColor" stroke="none" fillRule="evenodd" d="M4.2 7h7.6A1.2 1.2 0 0 1 13 8.2v4.9a1.2 1.2 0 0 1-1.2 1.2H4.2A1.2 1.2 0 0 1 3 13.1V8.2A1.2 1.2 0 0 1 4.2 7zM8 9.3a1.05 1.05 0 0 0-.5 1.97v1.33h1v-1.33A1.05 1.05 0 0 0 8 9.3z" /></>}
    {kind === "trash" && <g fill="currentColor" stroke="none" fillRule="evenodd"><path d="M6.3 1.8h3.4a.6.6 0 0 1 .6.6v.7h3.1a.7.7 0 0 1 0 1.4H2.6a.7.7 0 0 1 0-1.4h3.1v-.7a.6.6 0 0 1 .6-.6z" /><path d="M3.4 5.8h9.2l-.85 8a1 1 0 0 1-1 .9H5.25a1 1 0 0 1-1-.9zM6 7.4h.9v5.6H6zM7.55 7.4h.9v5.6h-.9zM9.1 7.4h.9v5.6h-.9z" /></g>}
  </g></svg>
);

const iconFor = (type: EditorObject["type"]) => type === "audio" ? "♫" : type === "background" ? "▧" : type === "text" ? "T" : type === "prop" ? "◇" : type === "empty" ? "○" : "♙";
const DEFAULT_ZOOM = 27; // ≈ 11 px per frame, like Animate's default frame width
const cellWidthFor = (zoom: number) => 4 + (Math.max(1, Math.min(100, zoom)) / 100) * 26;
/** While dragging on the timeline, nothing on the page may be text-selected (returns the undo). */
const blockTextSelection = () => {
  window.getSelection()?.removeAllRanges();
  const previous = document.body.style.userSelect;
  document.body.style.userSelect = "none";
  return () => { document.body.style.userSelect = previous; };
};
const ROW_HEIGHT = 31; // 30px row + 1px line
const RULER_HEIGHT = 30;

/** First/last frame (inclusive) of a layer's content on the frame grid. */
const layerSpan = (layer: EditorObject, lastSceneFrame: number) => {
  const start = Math.max(0, Number(layer.startTime || 0));
  const startFrame = Math.round(start * FPS);
  if (layer.type === "empty") return { startFrame: 0, endFrame: lastSceneFrame };
  const endFrame = layer.actionDurationMs
    ? Math.max(startFrame, Math.round((start + layer.actionDurationMs / 1000) * FPS) - 1)
    : Math.max(startFrame, lastSceneFrame);
  return { startFrame, endFrame };
};

/** Rows whose keyframes move something: characters, and ⌘G groups (the group's own motion). */
const hasMotionKeys = (layer: EditorObject) => layer.type === "character" || isGroupRow(layer.id) || Boolean(layer.keyframes?.length);
/** Frames that hold a keyframe: where the content starts, plus every position keyframe. */
export const layerKeyframeFrames = (layer: EditorObject, lastSceneFrame: number) => {
  const { startFrame } = layerSpan(layer, lastSceneFrame);
  const frames = new Set<number>([startFrame]);
  if (hasMotionKeys(layer)) for (const keyframe of layer.keyframes || []) frames.add(Math.round(keyframe.time * FPS));
  for (const key of layer.rowKeys || []) frames.add(key.frame);
  return frames;
};

const frameOfTime = (time: number) => Math.round(time * FPS);
const sortedKeys = (layer: EditorObject) => (hasMotionKeys(layer) ? [...(layer.keyframes || [])].sort((a, b) => a.time - b.time) : []);
/** Tweened stretches: from a keyframe whose tween is not off to the next keyframe. */
const tweenSegments = (layer: EditorObject) => {
  const keys = sortedKeys(layer);
  const result: Array<{ left: CharacterKeyframe; fromFrame: number; toFrame: number; easeIn: number; easeOut: number }> = [];
  for (let index = 0; index < keys.length - 1; index += 1) {
    const left = keys[index];
    if (left.tween === false) continue;
    result.push({ left, fromFrame: frameOfTime(left.time), toFrame: frameOfTime(keys[index + 1].time), easeIn: left.tween?.easeIn ?? 0, easeOut: left.tween?.easeOut ?? 0 });
  }
  return result;
};

/** One ease control per tween (Animate's single ease value): drag left for ease in (shown as
 *  −1…−100, starts slowly), right for ease out (1…100, ends slowly); 0 = no easing.
 *  Double-click to type a value from −100 to 100. onPreview gets the value during a drag, then null. */
export const EaseControl = ({ value, onCommit, onPreview }: { value: number; onCommit: (next: number) => void; onPreview?: (next: number | null) => void }) => {
  const [preview, setPreview] = useState<number | null>(null);
  const [editing, setEditing] = useState(false);
  const shown = preview ?? value;
  const commitTyped = (raw: string) => {
    setEditing(false);
    const parsed = Number(raw);
    if (Number.isFinite(parsed)) onCommit(Math.max(-100, Math.min(100, Math.round(parsed))));
  };
  const beginScrub = (event: ReactPointerEvent<HTMLSpanElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const startX = event.clientX;
    let latest = value;
    let moved = false;
    const release = blockTextSelection();
    const move = (moveEvent: PointerEvent) => {
      const dx = moveEvent.clientX - startX;
      if (Math.abs(dx) > 2) moved = true;
      latest = Math.max(-100, Math.min(100, Math.round(value + dx / 2)));
      setPreview(latest);
      onPreview?.(latest);
    };
    const up = () => {
      release();
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setPreview(null);
      if (moved && latest !== value) onCommit(latest);
      if (moved) onPreview?.(null);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };
  if (editing) {
    return (
      <input className="cb-ease-input" autoFocus defaultValue={String(value)} aria-label="Ease"
        onPointerDown={(event) => event.stopPropagation()} onMouseDown={(event) => event.stopPropagation()}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === "Enter") commitTyped(event.currentTarget.value);
          if (event.key === "Escape") setEditing(false);
        }}
        onBlur={(event) => commitTyped(event.currentTarget.value)} />
    );
  }
  return (
    <>
      <span className="cb-ease-box" role="slider" aria-label="Ease (left = ease in, right = ease out)" aria-valuemin={-100} aria-valuemax={100} aria-valuenow={shown}
        title={shown < 0 ? `Ease in ${-shown}: drag left/right, double-click to type` : shown > 0 ? `Ease out ${shown}: drag left/right, double-click to type` : "No easing: drag left for ease in, right for ease out (double-click to type)"}
        onPointerDown={beginScrub} onDoubleClick={() => setEditing(true)}>{String(shown)}</span>
      {shown !== 0 && <em className="cb-ease-word">{shown < 0 ? "in" : "out"}</em>}
    </>
  );
};

type RowHandlers = {
  lanePress: (event: ReactPointerEvent<HTMLDivElement>, layer: EditorObject) => void;
  laneDoubleClick: (event: ReactMouseEvent<HTMLDivElement>, layer: EditorObject) => void;
  contextMenu: (event: ReactMouseEvent<HTMLDivElement>, layer: EditorObject) => void;
  /** A click on the layer's name; Shift adds the layers in between, ⌘ / Ctrl adds or removes one. */
  selectLayer: (id: string, how?: "range" | "toggle") => void;
  deleteLayer: (id: string) => void;
  toggleLoop: (id: string) => void;
  toggleHidden: (id: string) => void;
  soloLayer: (id: string) => void;
  toggleLocked: (id: string) => void;
  enterGroup: (id: string) => void;
  namePress: (event: ReactPointerEvent<HTMLDivElement>, id: string) => void;
  nameMenu: (event: ReactMouseEvent<HTMLDivElement>, id: string) => void;
  startRename: (id: string) => void;
  /** null = cancelled (Esc). */
  finishRename: (id: string, value: string | null) => void;
  setEase: (layerId: string, keyframeId: string, easeIn: number, easeOut: number) => void;
  /** Pose rows: open / close a folder, bring back a layer's deleted shapes, a tween's ease. */
  fold: (id: string) => void;
  restore: (id: string) => void;
  poseEase: (id: string, frame: number, value: number) => void;
};

/** The text box that replaces a name while it is renamed: Enter or clicking away keeps it, Esc cancels. */
function RenameBox({ value, label, onDone }: { value: string; label: string; onDone: (value: string | null) => void }) {
  const done = useRef(false);
  const finish = (next: string | null) => { if (!done.current) { done.current = true; onDone(next); } };
  return (
    <input className="cb-layer-rename" defaultValue={value} aria-label={label} autoFocus spellCheck={false}
      onFocus={(event) => event.currentTarget.select()}
      onPointerDown={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Enter") finish(event.currentTarget.value);
        else if (event.key === "Escape") finish(null);
      }}
      onBlur={(event) => finish(event.currentTarget.value)} />
  );
}

type LayerRowProps = {
  layer: TimelineLayer;
  cell: number;
  lastFrame: number;
  selected: boolean;
  dragging: boolean;
  /** Where a dragged layer or frames would land: a line above / below this row (into: a folder takes it). */
  dropLine: "above" | "below" | "into" | null;
  /** Frames dragged here from another layer: where they would land (red when they can't). */
  moveGhost: { from: number; to: number; invalid: boolean } | null;
  selection: FrameSelection;
  ghostFrame: number | null;
  spanEditing: boolean;
  loopLength: number;
  /** Objects on the layer (a merged layer holds several). */
  memberCount: number;
  /** Its name is being typed. */
  renaming: boolean;
  handlers: RowHandlers;
};

/** One layer row. Memoized: playback only moves the shared playhead, so rows don't redraw. */
const LayerRow = memo(function LayerRow({ layer, cell, lastFrame, selected, dragging, dropLine, moveGhost, selection, ghostFrame, spanEditing, loopLength, memberCount, renaming, handlers }: LayerRowProps) {
  if (layer.poseRow) return <PoseLayerRow layer={layer} pose={layer.poseRow} cell={cell} selected={selected} dragging={dragging} dropLine={dropLine} moveGhost={moveGhost} selection={selection} ghostFrame={ghostFrame} renaming={renaming} handlers={handlers} />;
  // One name per layer: a merged layer's own name (else its objects' names), or the object's name.
  const title = layer.layerName || (layer.type === "empty" && memberCount < 2 ? "Empty layer" : layer.name);
  // A ⌘G group's row (like a symbol): its own colour and icon, and ⤵ to go inside.
  const group = isGroupRow(layer.id);
  const span = layerSpan(layer, lastFrame);
  const keyframes = layerKeyframeFrames(layer, lastFrame);
  const animated = layer.type === "character" && layer.assetKind === "animate-createjs";
  const looping = animated && layer.loopMode === "loop";
  const spanFrames = span.endFrame - span.startFrame + 1;
  // Where each repeat of the source animation starts inside the span (looping layers only).
  // A piece split off another layer starts part-way into the animation (sourceOffsetMs).
  const offsetFrames = loopLength > 0 ? Math.round((Number(layer.sourceOffsetMs || 0) / 1000) * FPS) % loopLength : 0;
  const firstLoop = loopLength - offsetFrames;
  const loopMarks = looping && loopLength > 0 && !(layer.sourceAnimationClips || []).length
    ? Array.from({ length: Math.max(0, Math.min(200, Math.ceil((spanFrames - firstLoop) / loopLength))) }, (_, index) => span.startFrame + firstLoop + index * loopLength).filter((frame) => frame <= span.endFrame)
    : [];
  return (
    <div data-layer-row={layer.id}
      className={`cb-timeline-row ${selected ? "selected" : ""} ${dragging ? "dragging" : ""} ${dropLine ? `drop-${dropLine}` : ""} ${layer.hidden ? "is-hidden" : ""} ${layer.locked ? "is-locked" : ""} ${group ? "is-group" : layer.type === "character" ? "is-character" : ""}`}
    >
      <div className="cb-layer-name" onPointerDown={(event) => handlers.namePress(event, layer.id)} onContextMenu={(event) => handlers.nameMenu(event, layer.id)}
        title="Drag up or down to move the layer. Double-click its name to rename it.">
        <span className="cb-layer-drag-handle" aria-hidden="true">⋮⋮</span>
        {renaming ? (
          <div className="cb-layer-select cb-layer-renaming">
            <b>{group ? "❒" : iconFor(layer.type)}</b>
            <span><RenameBox value={title} label="Layer name" onDone={(value) => handlers.finishRename(layer.id, value)} /></span>
          </div>
        ) : (
          <button className="cb-layer-select" onClick={(event) => handlers.selectLayer(layer.id, event.shiftKey ? "range" : event.metaKey || event.ctrlKey ? "toggle" : undefined)} title={title}>
            <b>{group ? "❒" : iconFor(layer.type)}</b>
            <span><em className="cb-layer-title" onDoubleClick={(event) => { event.stopPropagation(); handlers.startRename(layer.id); }}>{title}</em></span>
          </button>
        )}
        <span className="cb-layer-flags">
          {group && (
            <button type="button" className="cb-layer-flag cb-layer-enter" onClick={(event) => { event.stopPropagation(); handlers.enterGroup(layer.id); }}
              title={`Go inside ${title} (its layers show here; Esc steps out)`} aria-label={`Go inside ${title}`}>⤵</button>
          )}
          {/* Every layer's eye (Animate): show / hide in the editor; ⌥-click shows only this layer. Exports still include it. */}
          <button type="button" className={`cb-layer-flag cb-layer-eye ${layer.hidden ? "off" : ""}`} aria-pressed={!layer.hidden}
            onClick={(event) => { event.stopPropagation(); if (event.altKey) handlers.soloLayer(layer.id); else handlers.toggleHidden(layer.id); }}
            title={layer.hidden ? "Hidden in the editor — click to show (⌥-click: show only this layer)" : "Click to hide in the editor (⌥-click: show only this layer)"}
            aria-label={`${layer.hidden ? "Show" : "Hide"} ${layer.name}`}><ToolIcon kind={layer.hidden ? "hide" : "show"} /></button>
          {layer.locked && <button type="button" className="cb-layer-flag" onClick={() => handlers.toggleLocked(layer.id)} title="Locked — click to unlock" aria-label={`Unlock ${layer.name}`}><ToolIcon kind="lock" /></button>}
          {animated && (
            <button type="button" className={`cb-layer-loop ${looping ? "active" : ""}`} aria-pressed={looping}
              onClick={(event) => { event.stopPropagation(); handlers.toggleLoop(layer.id); }}
              aria-label={`${looping ? "Loop" : "Play once"}: ${layer.name}`}
              title={looping ? "Loop: this character's animation repeats for the whole clip. Click for Play once." : "Play once: this character's animation plays once and holds its last frame. Click to loop it."}><LoopIcon /><span>{looping ? "Loop" : "Once"}</span></button>
          )}
        </span>
        <button className="cb-layer-delete" onClick={(event) => { event.stopPropagation(); handlers.deleteLayer(layer.id); }} title="Remove layer from the scene (the library keeps it)" aria-label={`Remove ${layer.name} from the scene`}>×</button>
      </div>
      <div className="cb-track-lane" onPointerDown={(event) => handlers.lanePress(event, layer)} onMouseDown={(event) => event.preventDefault()} onDoubleClick={(event) => handlers.laneDoubleClick(event, layer)} onContextMenu={(event) => handlers.contextMenu(event, layer)}>
        <span
          className={`cb-frame-span cb-span-${group ? "group" : layer.type} ${spanEditing ? "editing" : ""}`}
          style={{ left: `${span.startFrame * cell}px`, width: `${spanFrames * cell}px` }}
          title={`${layer.type === "empty" ? "Empty layer" : layer.name} · frames ${span.startFrame + 1}–${span.endFrame + 1}`}
        >
          {layer.type !== "empty" && <><b className="cb-span-handle left" title="Drag to trim the start" /><b className="cb-span-handle right" title="Drag to trim or extend the end" /></>}
        </span>
        {/* Blank keyframes inside a layer with content: their frames in the empty-frame colour, up to the next keyframe (Animate). */}
        {layer.type !== "empty" && (() => {
          const keys = [...(layer.rowKeys || [])].sort((a, b) => a.frame - b.frame);
          return keys.map((key, index) => {
            if (!key.blank) return null;
            const end = Math.min(index + 1 < keys.length ? keys[index + 1].frame : span.endFrame + 1, span.endFrame + 1);
            if (end <= key.frame) return null;
            return <span key={`blank-${key.frame}`} className="cb-frame-span cb-span-empty cb-blank-stretch" style={{ left: `${key.frame * cell}px`, width: `${(end - key.frame) * cell}px` }} aria-hidden="true" />;
          });
        })()}
        {layer.type !== "empty" && <span className="cb-span-end" style={{ left: `${span.endFrame * cell}px`, width: `${cell}px` }} aria-hidden="true" />}
        {tweenSegments(layer).map((segment) => {
          const width = (segment.toFrame - segment.fromFrame + 1) * cell;
          const ease = segment.easeOut - segment.easeIn;
          return (
            <span key={`tween-${segment.left.id}`} className="cb-tween-span" style={{ left: `${segment.fromFrame * cell}px`, width: `${width}px`, paddingLeft: `${cell + 4}px`, paddingRight: `${cell + 4}px` }}
              title={`Tween · frames ${segment.fromFrame + 1}–${segment.toFrame + 1}${ease ? ` · ${ease < 0 ? `ease in ${-ease}` : `ease out ${ease}`}` : ""}`}>
              {width >= 150 ? (
                <>
                  <i className="cb-tween-arrow to-left" aria-hidden="true" />
                  <EaseControl value={ease} onCommit={(next) => handlers.setEase(layer.id, segment.left.id, next < 0 ? -next : 0, next > 0 ? next : 0)} />
                  <i className="cb-tween-arrow to-right" aria-hidden="true" />
                </>
              ) : width >= 40 ? <i className="cb-tween-arrow to-right" aria-hidden="true" /> : null}
            </span>
          );
        })}
        {(layer.rowShapeTweens || []).map((segment) => {
          const width = (segment.to - segment.from + 1) * cell;
          return (
            <span key={`shape-${segment.id}`} className="cb-tween-span is-shape" style={{ left: `${segment.from * cell}px`, width: `${width}px`, paddingLeft: `${cell + 4}px`, paddingRight: `${cell + 4}px` }}
              title={`Shape tween · frames ${segment.from + 1}–${segment.to + 2}${segment.ease ? ` · ${segment.ease < 0 ? `ease in ${-segment.ease}` : `ease out ${segment.ease}`}` : ""}`}>
              {width >= 150 ? (
                <>
                  <i className="cb-tween-arrow to-left" aria-hidden="true" />
                  {/* The shape tween's Ease, as on a classic tween (the drawing's id goes where a keyframe's would). */}
                  <EaseControl value={segment.ease} onCommit={(next) => handlers.setEase(layer.id, segment.id, next < 0 ? -next : 0, next > 0 ? next : 0)} />
                  <i className="cb-tween-arrow to-right" aria-hidden="true" />
                </>
              ) : width >= 40 ? <i className="cb-tween-arrow to-right" aria-hidden="true" /> : null}
            </span>
          );
        })}
        {selection && <span className="cb-frame-selection" style={{ left: `${selection.from * cell}px`, width: `${(selection.to - selection.from + 1) * cell}px` }} aria-hidden="true" />}
        {moveGhost && <span className={`cb-frame-move-ghost ${moveGhost.invalid ? "invalid" : ""}`} style={{ left: `${moveGhost.from * cell}px`, width: `${(moveGhost.to - moveGhost.from + 1) * cell}px` }} aria-hidden="true" />}
        {ghostFrame != null && <span className="cb-keyframe-ghost" style={{ left: `${ghostFrame * cell}px`, width: `${cell}px` }} aria-hidden="true"><i /></span>}
        {[...keyframes].map((frame) => (
          <span key={`key-${frame}`} className={`cb-keyframe-cell ${layer.type === "empty" || layer.rowKeys?.find((key) => key.frame === frame)?.blank ? "blank" : ""}`} style={{ left: `${frame * cell}px`, width: `${cell}px` }}
            title={layer.type === "empty" || layer.rowKeys?.find((key) => key.frame === frame)?.blank ? "Blank keyframe — draw here, or add a character or object" : `Keyframe · frame ${frame + 1}`}>
            <i />
          </span>
        ))}
        {loopMarks.map((frame) => <b key={`loop-${frame}`} className="cb-loop-mark" style={{ left: `${frame * cell}px` }} aria-hidden="true" />)}
        {layer.type === "character" && (layer.animationClips || []).map((clip) => (
          <span key={clip.id} className={`cb-ai-action-clip cb-ai-action-${clip.type}`} style={{ left: `${clip.start * FPS * cell}px`, width: `${Math.max(cell, clip.duration * FPS * cell)}px` }} title={`${clip.label} · ${clip.start.toFixed(2)}s → ${(clip.start + clip.duration).toFixed(2)}s`}>{clip.label}</span>
        ))}
        {layer.type === "character" && layer.manualMotionRange && (() => {
          const motionStart = Math.max(0, layer.manualMotionRange!.start);
          const motionEnd = Math.max(motionStart, layer.manualMotionRange!.end);
          return <span className="cb-motion-range" style={{ left: `${motionStart * FPS * cell}px`, width: `${Math.max(cell, (motionEnd - motionStart) * FPS * cell)}px` }} title={`Motion Tween · ${motionStart.toFixed(2)}s → ${motionEnd.toFixed(2)}s`}><em>motion tween</em></span>;
        })()}
        {layer.type === "character" && Object.entries(layer.partKeyframes || {}).flatMap(([partKey, frames]) => frames.map((keyframe) => (
          <span key={`${partKey}-${keyframe.id}`} className="cb-part-keyframe-marker" style={{ left: `${(Math.round(keyframe.time * FPS) + 0.5) * cell}px` }} title={`${partKey} · frame ${Math.round(keyframe.time * FPS) + 1}`}>◇</span>
        )))}
      </div>
    </div>
  );
});

/** A pose's layer type, as Animate lists it. */
const PoseLayerIcon = ({ type, open }: { type: string; open: boolean }) => (
  <svg viewBox="0 0 16 16" aria-hidden="true"><g fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round">
    {type === "folder" ? <path d={open ? "M1.5 4.5h4.2l1.3 1.5h7.5v7.5H1.5zM1.5 7.5h13" : "M1.5 4.5h4.2l1.3 1.5h7.5v7.5H1.5z"} />
      : type === "mask" ? <><rect x="2" y="3" width="12" height="10" rx="1.5" /><circle cx="8" cy="8" r="2.6" fill="currentColor" /></>
      : type === "guide" ? <path d="M3 13c2-6 4 1 6-5s3-3 4-5" strokeDasharray="2 1.6" />
      : <path d="M2.5 5.5 8 3l5.5 2.5L8 8zM2.5 8.5 8 11l5.5-2.5M2.5 11.5 8 14l5.5-2.5" />}
  </g></svg>
);

/** A layer of the pose open inside a character, drawn as the scene's rows are: its keyframes (filled, or hollow when blank), held
 *  frames, classic (blue) and shape (green) tweens with their ease, labels and sounds; folders open and close, nested rows are indented. */
function PoseLayerRow({ layer, pose, cell, selected, dragging, dropLine, moveGhost, selection, ghostFrame, renaming, handlers }: Pick<LayerRowProps, "layer" | "cell" | "selected" | "dragging" | "dropLine" | "moveGhost" | "selection" | "ghostFrame" | "renaming" | "handlers"> & { pose: PoseRow }) {
  const title = layer.name;
  const folder = pose.kind === "folder";
  const open = pose.open !== false;
  const icon = folder
    ? <b className="cb-pose-fold" role="button" tabIndex={-1} aria-label={open ? `Close ${title}` : `Open ${title}`} aria-expanded={open}
        onClick={(event) => { event.stopPropagation(); handlers.fold(layer.id); }}><PoseLayerIcon type="folder" open={open} /></b>
    : <b className="cb-pose-type"><PoseLayerIcon type={pose.kind} open /></b>;
  return (
    <div data-pose-row={layer.id}
      className={`cb-timeline-row cb-pose-row ${selected || pose.lit ? "selected" : ""} ${dragging ? "dragging" : ""} ${dropLine ? `drop-${dropLine}` : ""} ${layer.hidden || pose.dimmed ? "is-hidden" : ""} ${layer.locked ? "is-locked" : ""} ${folder ? "is-folder" : ""}`}>
      <div className="cb-layer-name" onPointerDown={(event) => handlers.namePress(event, layer.id)} onContextMenu={(event) => handlers.nameMenu(event, layer.id)}
        title={`${title}${pose.kind !== "normal" ? ` (${pose.kind} layer)` : ""} · drag to reorder${folder ? " or drop layers into it" : ""}, double-click to rename`}>
        <span className="cb-layer-drag-handle" aria-hidden="true">⋮⋮</span>
        {renaming ? (
          <div className="cb-layer-select cb-layer-renaming" style={{ paddingLeft: pose.depth * 14 }}>
            {icon}
            <span><RenameBox value={title} label="Layer name" onDone={(value) => handlers.finishRename(layer.id, value)} /></span>
          </div>
        ) : (
          <button className="cb-layer-select" style={{ paddingLeft: pose.depth * 14 }} onClick={(event) => handlers.selectLayer(layer.id, event.shiftKey ? "range" : event.metaKey || event.ctrlKey ? "toggle" : undefined)} title={title}>
            {icon}
            <span><em className="cb-layer-title" onDoubleClick={(event) => { event.stopPropagation(); handlers.startRename(layer.id); }}>{title}</em></span>
          </button>
        )}
        <span className="cb-layer-flags">
          {pose.color && <i className="cb-pose-swatch" style={{ borderColor: pose.color }} aria-hidden="true" />}
          {pose.restore && (
            <button type="button" className="cb-layer-flag cb-pose-restore" data-testid={`restore-${layer.id}`} onClick={(event) => { event.stopPropagation(); handlers.restore(layer.id); }}
              aria-label={pose.restore.label} title={pose.restore.label}>↺ {pose.restore.count}</button>
          )}
          <button type="button" className={`cb-layer-flag cb-layer-eye ${layer.hidden ? "off" : ""}`} aria-pressed={!layer.hidden}
            onClick={(event) => { event.stopPropagation(); handlers.toggleHidden(layer.id); }}
            title={layer.hidden ? "Hidden — click to show (saved with the character, also in exports)" : "Click to hide (saved with the character, also in exports)"}
            aria-label={`${layer.hidden ? "Show" : "Hide"} ${title}`}><ToolIcon kind={layer.hidden ? "hide" : "show"} /></button>
          {layer.locked && <button type="button" className="cb-layer-flag" onClick={(event) => { event.stopPropagation(); handlers.toggleLocked(layer.id); }} title="Locked — click to unlock" aria-label={`Unlock ${title}`}><ToolIcon kind="lock" /></button>}
        </span>
        <button className="cb-layer-delete" onClick={(event) => { event.stopPropagation(); handlers.deleteLayer(layer.id); }} title="Delete this layer (Undo brings it back)" aria-label={`Delete ${title}`}>×</button>
      </div>
      <div className="cb-track-lane" onPointerDown={(event) => handlers.lanePress(event, layer)} onMouseDown={(event) => event.preventDefault()} onDoubleClick={(event) => handlers.laneDoubleClick(event, layer)} onContextMenu={(event) => handlers.contextMenu(event, layer)}>
        {!folder && pose.spans.map((span) => {
          const left = span.i * cell, width = span.d * cell;
          const tween = span.kind === "classic" || span.kind === "shape";
          return (
            <Fragment key={span.i}>
              {span.kind !== "blank" && <span className="cb-frame-span cb-span-pose" style={{ left: `${left}px`, width: `${width}px` }} title={span.info} />}
              {tween && (
                <span className={`cb-tween-span ${span.kind === "shape" ? "is-shape" : ""}`} style={{ left: `${left}px`, width: `${width}px`, paddingLeft: `${cell + 4}px`, paddingRight: "4px" }} title={span.info}>
                  {width >= 150 && span.ease != null ? (
                    <>
                      <i className="cb-tween-arrow to-left" aria-hidden="true" />
                      <EaseControl value={span.ease} onCommit={(next) => handlers.poseEase(layer.id, span.i, next)} />
                      <i className="cb-tween-arrow to-right" aria-hidden="true" />
                    </>
                  ) : width >= 40 ? <i className="cb-tween-arrow to-right" aria-hidden="true" /> : null}
                </span>
              )}
              {!tween && span.kind !== "blank" && span.d > 1 && <span className="cb-span-end" style={{ left: `${(span.i + span.d - 1) * cell}px`, width: `${cell}px` }} aria-hidden="true" />}
              <span className={`cb-keyframe-cell ${span.kind === "blank" ? "blank" : ""} ${pose.chosen === span.i ? "chosen" : ""}`} data-key={span.kind} data-d={span.d} style={{ left: `${left}px`, width: `${cell}px` }} title={span.info}><i /></span>
              {(span.label || span.sound) && <small className="cb-pose-mark" style={{ left: `${left + cell + 3}px` }}>{span.label ? `⚑ ${span.label}` : `♪ ${span.sound}`}</small>}
            </Fragment>
          );
        })}
        {selection && <span className="cb-frame-selection" style={{ left: `${selection.from * cell}px`, width: `${(selection.to - selection.from + 1) * cell}px` }} aria-hidden="true" />}
        {moveGhost && <span className={`cb-frame-move-ghost ${moveGhost.invalid ? "invalid" : ""}`} style={{ left: `${moveGhost.from * cell}px`, width: `${(moveGhost.to - moveGhost.from + 1) * cell}px` }} aria-hidden="true" />}
        {ghostFrame != null && <span className="cb-keyframe-ghost" style={{ left: `${ghostFrame * cell}px`, width: `${cell}px` }} aria-hidden="true"><i /></span>}
      </div>
    </div>
  );
}

const FillerRows = memo(function FillerRows({ count, showHint }: { count: number; showHint: boolean }) {
  return (
    <>
      {Array.from({ length: count }, (_, index) => (
        <div key={`filler-${index}`} className="cb-timeline-row cb-filler-row" aria-hidden="true">
          <div className="cb-layer-name">{index === 0 && showHint ? <em className="cb-empty-hint" title="Add a character or background from the library, or press ＋ for an empty layer">Add from the library, or ＋</em> : null}</div>
          <div className="cb-track-lane" />
        </div>
      ))}
    </>
  );
});


type DragState = {
  layerId: string;
  mode: "move" | "resize-start" | "resize-end" | "keyframe" | "select";
  originX: number;
  startFrame: number;
  endFrame: number;
  active: boolean;
  pressedFrame: number;
  /** Keyframe drags: the frame it would land on. */
  targetFrame?: number;
  /** Move: each selected layer with content, where its content started, and the frames moved so far. */
  moves?: Array<{ id: string; startFrame: number }>;
  carried?: { layerIds: string[]; from: number; to: number };
  delta?: number;
  /** Select (drag across frames): the lane and row pressed, and the last cell reached. */
  lane?: HTMLElement;
  anchorRow?: number;
  lastCell?: string;
  /** Held past the right edge, the grid runs on by itself: at most this far (25 seconds past where the grid ended when the drag began). */
  reachLimit?: number;
  /** Up / down onto another layer (move, keyframe and start-cell drags on one layer). */
  originY?: number;
  sourceRow?: number;
  /** The frames that go to another layer, and whether that is the layer's whole content. */
  range?: { from: number; to: number; whole: boolean };
  /** Set while the pointer is over another layer or a gap between layers. */
  vertical?: { target: LayerDropTarget; shift: number; invalid: boolean } | null;
  /** A pose's rows: frames and keyframes are moved (or, with ⌥, copied) when the drag ends; `targetId(s)` are where a copy lands. */
  pose?: boolean;
  copy?: boolean;
  targetId?: string;
  targetIds?: string[];
};

/** A layer being dragged by its name: the gap (0 = above the top layer) it would drop into. */
type LayerDrag = { id: string; originY: number; active: boolean; gap: number | null; into?: string | null };

/** How the timeline header makes room (.cb-head[data-squeeze] in globals.css), tried in this order. */
const HEAD_SQUEEZE = ["", "1", "1 2", "1 2 3", "1 4", "1 2 4", "1 2 3 4", "1 2 3 4 5", "1 2 3 4 5 6", "1 2 3 4 5 6 7", "1 2 3 4 5 6 7 8"];

export default function Timeline({ scenes, activeId, onSelect, onAdd, onDelete, layers, selectedObjectId, isPlaying, playhead, activeDuration, onSelectLayer, onSelectLayers, onPlay, onSeek, onReorderLayers, onMoveFramesToLayer, onDeleteLayer, onUpdateLayerTiming, onToggleLayerLoop, sourceDurations = {}, onClipDragChange, frameSelection = null, onSelectFrames, onFrameAction, onAddLayer, onToggleLayerHidden, onSoloLayer, onRenameLayer, onRenameObject, onEnterGroup, onMergeLayers, onSplitLayers, layerMemberCounts = {}, onToggleLayerLocked, onMoveKeyframe, onSetTweenEase, head = DEFAULT_HEAD, onHeadChange, crumbs, headExtra, counter, headLoopOnly, headNoMulti, layerTools, labelFps = FPS, pose, playClock }: Props) {
  const frameCount = Math.max(1, Math.ceil(activeDuration * FPS - 1e-6));
  const lastFrame = frameCount - 1;
  // The playhead may stand on the empty frames past the end (Animate); the grid's cells are counted below.
  const playheadLimitRef = useRef(lastFrame);
  const frameOf = (seconds: number) => Math.max(0, Math.min(playheadLimitRef.current, Math.floor(seconds * FPS + 1e-6)));
  const playheadFrame = frameOf(playClock?.live() ? playClock.get() : playhead);
  const selectedLayer = layers.find((layer) => layer.id === selectedObjectId) || null;
  const timelineLayers = useMemo(() => [...layers].reverse(), [layers]);
  const [layerDrag, setLayerDrag] = useState<LayerDrag | null>(null);
  const [drag, setDrag] = useState<DragState | null>(null);
  /** Frames dragged up / down: the row they would land on (ghost) or the gap (line). */
  const [frameDrop, setFrameDrop] = useState<{ row: number | null; gap: number | null; from: number; to: number; invalid: boolean } | null>(null);
  const [timelineZoom, setTimelineZoom] = useState(DEFAULT_ZOOM);
  const [layerPanelWidth, setLayerPanelWidth] = useState(210);
  const [viewWidth, setViewWidth] = useState(800);
  const [viewHeight, setViewHeight] = useState(200);
  const [menu, setMenu] = useState<{ x: number; y: number; layerIds: string[]; from: number; to: number } | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [keyframeGhost, setKeyframeGhost] = useState<{ layerId: string; frame: number } | null>(null);
  /** A pose's selected frames being carried: where they would land. */
  const [poseGhost, setPoseGhost] = useState<{ ids: string[]; from: number; to: number } | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [menuPosition, setMenuPosition] = useState<{ left: number; top: number } | null>(null);
  const tracksRef = useRef<HTMLDivElement | null>(null);
  const headSlot = useRef<HTMLElement | null>(null);
  const holdSlot = useCallback((element: HTMLDivElement | null) => holdHeadSlot(element, headSlot), []);
  // The header gives up its least needed parts, one by one, only while it is short of room (see .cb-head[data-squeeze]).
  const headRef = useRef<HTMLDivElement | null>(null);
  useSqueeze(headRef, HEAD_SQUEEZE);

  // Frame grid geometry (Animate): fixed-width frame cells; empty cells continue past the last
  // frame so a keyframe can be added there, and the playhead can be put there (the stage is empty there).
  const cell = cellWidthFor(timelineZoom);
  // A frame selection dragged past the end makes room as it goes (edgeRun below); the room stays for the next drag.
  const [reachCells, setReachCells] = useState(0);
  useEffect(() => { setReachCells(0); }, [activeId]);
  // 25 seconds of empty frames after the end, to scroll to (or drag a selection into) at once; a drag held past them adds 25 more.
  const cells = Math.max(frameCount + Math.round(25 * Math.max(1, labelFps)), Math.ceil(viewWidth / cell) + 1, reachCells);
  playheadLimitRef.current = cells - 1;
  // Fit: the scene's frames fill the visible frames area. Kept the same function, so the memoized zoom control does not redraw while playing.
  const fitRef = useRef(() => {});
  fitRef.current = () => setTimelineZoom(() => fitZoom(viewWidth, frameCount));
  const fitFrames = useCallback(() => fitRef.current(), []);
  const laneWidth = cells * cell;
  const labelStep = cell >= 8 ? 5 : cell >= 5 ? 10 : 30;
  const labels = useMemo(() => {
    const result: Array<{ frame: number; text: string; second: boolean }> = [];
    const second = Math.max(1, Math.round(labelFps));
    // Seconds first (every one that fits), then frame numbers that do not run into a second (24 fps: "1s" and 25).
    const every = second * Math.max(1, Math.ceil(26 / (second * cell)));
    for (let frame = every; frame <= cells; frame += every) result.push({ frame, text: `${frame / second}s`, second: true });
    for (let frame = labelStep; frame <= cells; frame += labelStep) {
      const past = frame % every;
      if (past !== 0 && past * cell >= 20 && (every - past) * cell >= 20) result.push({ frame, text: String(frame), second: false });
    }
    return result;
  }, [cell, cells, labelStep, labelFps]);

  useEffect(() => {
    const tracks = tracksRef.current;
    if (!tracks) return;
    // Width from the whole box (offset width less its borders), not clientWidth: that shrinks when the vertical scrollbar shows, and
    // the frames drawn for the narrower view dropped both scrollbars again, so a wide timeline flickered between the two every frame.
    // Drawn this way the frames always run past the view, so the horizontal scrollbar always shows and clientHeight stays put.
    const measure = () => {
      const style = getComputedStyle(tracks);
      const borders = (parseFloat(style.borderLeftWidth) || 0) + (parseFloat(style.borderRightWidth) || 0);
      setViewWidth(Math.max(100, tracks.offsetWidth - borders - layerPanelWidth));
      setViewHeight(tracks.clientHeight);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(tracks);
    return () => observer.disconnect();
  }, [layerPanelWidth]);

  // The row of what is picked on the stage scrolls into view, however far down it is (Animate): on the scene the selected object's
  // layer, inside a pose the lit rows (the layers of the parts picked there). Only when the pick changes, so the panel can still be scrolled.
  const revealKey = pose ? timelineLayers.filter((layer) => layer.poseRow?.lit).map((layer) => layer.id).join(",") : selectedObjectId || "";
  useEffect(() => {
    if (!revealKey) return;
    const tracks = tracksRef.current;
    if (!tracks) return;
    const ids = new Set(revealKey.split(","));
    const rows = [...tracks.querySelectorAll<HTMLElement>("[data-pose-row], [data-layer-row]")].filter((row) => ids.has(row.dataset.poseRow ?? row.dataset.layerRow ?? ""));
    if (!rows.length) return;
    const box = tracks.getBoundingClientRect();
    const top = Math.min(...rows.map((row) => row.getBoundingClientRect().top)), bottom = Math.max(...rows.map((row) => row.getBoundingClientRect().bottom));
    const viewTop = box.top + RULER_HEIGHT, viewBottom = box.top + tracks.clientHeight;
    if (top < viewTop) tracks.scrollTop -= viewTop - top;
    else if (bottom > viewBottom) tracks.scrollTop += Math.min(bottom - viewBottom, top - viewTop);
  }, [revealKey]);

  // Keep the playhead in view while playing, stepping or zooming (pages like Animate).
  useEffect(() => {
    const tracks = tracksRef.current;
    if (!tracks) return;
    const x = layerPanelWidth + playheadFrame * cell;
    const visibleLeft = tracks.scrollLeft + layerPanelWidth;
    const visibleRight = tracks.scrollLeft + tracks.clientWidth;
    if (x < visibleLeft || x + cell > visibleRight) tracks.scrollLeft = Math.max(0, x - layerPanelWidth - cell * 2);
  }, [cell, layerPanelWidth, playheadFrame]);

  // Playing on the clock: the ruler head and the playhead line move with it (and the view keeps the head in sight, as above).
  const rulerHeadRef = useRef<HTMLElement | null>(null);
  const playheadLineRef = useRef<HTMLElement | null>(null);
  const clockViewRef = useRef({ cell, layerPanelWidth, frameOf });
  clockViewRef.current = { cell, layerPanelWidth, frameOf };
  useEffect(() => playClock?.subscribe((seconds) => {
    if (!playClock.live()) return;
    const view = clockViewRef.current, frame = view.frameOf(seconds);
    if (rulerHeadRef.current) rulerHeadRef.current.style.transform = `translateX(${frame * view.cell}px)`;
    if (playheadLineRef.current) playheadLineRef.current.style.transform = `translateX(${view.layerPanelWidth + frame * view.cell + view.cell / 2 - 1}px)`;
    rulerHeadRef.current?.parentElement?.setAttribute("aria-valuenow", String(frame + 1));
    const tracks = tracksRef.current;
    if (!tracks) return;
    const x = view.layerPanelWidth + frame * view.cell;
    if (x < tracks.scrollLeft + view.layerPanelWidth || x + view.cell > tracks.scrollLeft + tracks.clientWidth) tracks.scrollLeft = Math.max(0, x - view.layerPanelWidth - view.cell * 2);
  }), [playClock]);

  // The frame menu opens upward from the pointer (towards the canvas); near the top of the
  // window it opens downward instead, and it always stays inside the window.
  useLayoutEffect(() => {
    if (!menu || !menuRef.current) { setMenuPosition(null); return; }
    const rect = menuRef.current.getBoundingClientRect();
    const above = menu.y - rect.height - 4;
    const top = above >= 8 ? above : Math.max(8, Math.min(menu.y + 4, window.innerHeight - rect.height - 8));
    const left = Math.max(8, Math.min(menu.x, window.innerWidth - rect.width - 8));
    setMenuPosition({ left, top });
  }, [menu]);

  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", close);
    window.addEventListener("blur", close);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("keydown", close);
      window.removeEventListener("blur", close);
    };
  }, [menu]);

  const beginLayerPanelResize = (event: ReactMouseEvent<HTMLDivElement>) => {
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = layerPanelWidth;
    const move = (moveEvent: MouseEvent) => setLayerPanelWidth(Math.max(150, Math.min(420, startWidth + moveEvent.clientX - startX)));
    const up = () => {
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
    };
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up, { once: true });
  };

  const frameAt = (clientX: number, element: HTMLElement) => Math.max(0, Math.floor((clientX - element.getBoundingClientRect().left) / cell));
  // Moving the playhead (transport, ruler, playback) ends the frame selection (Animate).
  const clearFrameSelection = () => { if (frameSelection) onSelectFrames?.(null); };
  const goToFrame = (frame: number) => {
    const target = Math.max(0, Math.min(lastFrame, frame));
    clearFrameSelection();
    onSeek(target / FPS);
  };

  // Edit multiple frames (Animate): two markers on the ruler hold the frames edited together, shaded between them. "Selected frames": the
  // frames selected on the timeline; else the markers as last dragged, or the whole timeline. Dragging a marker sets them (All Frames).
  const multiSpan = head.multi && !isPlaying
    ? (head.multiFrames === "selected"
      ? (frameSelection ? { from: Math.min(frameSelection.from, frameSelection.to), to: Math.max(frameSelection.from, frameSelection.to) } : null)
      : head.multiMarks ? { from: Math.min(head.multiMarks.from, cells - 1), to: Math.min(head.multiMarks.to, cells - 1) } : { from: 0, to: lastFrame })
    : null;
  const dragMultiMark = (event: ReactPointerEvent<HTMLElement>, end: "from" | "to") => {
    if (event.button !== 0 || !multiSpan || !onHeadChange) return;
    event.preventDefault();
    event.stopPropagation();
    const ruler = event.currentTarget.closest<HTMLElement>(".cb-frame-ruler");
    if (!ruler) return;
    const start = multiSpan, releaseSelection = blockTextSelection();
    const move = (moveEvent: PointerEvent) => {
      const at = Math.max(0, Math.min(cells - 1, frameAt(moveEvent.clientX, ruler)));
      const from = end === "from" ? Math.min(at, start.to) : start.from, to = end === "to" ? Math.max(at, start.from) : start.to;
      onHeadChange({ multiFrames: "all", multiMarks: { from, to } });
    };
    const up = () => {
      releaseSelection();
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  // Drag along the ruler to scrub, also past the last frame (Animate).
  const beginScrub = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault(); // a scrub must never start a text selection
    clearFrameSelection();
    const ruler = event.currentTarget;
    const seek = (clientX: number) => onSeek(Math.min(cells - 1, frameAt(clientX, ruler)) / FPS);
    seek(event.clientX);
    const releaseSelection = blockTextSelection();
    const move = (moveEvent: PointerEvent) => seek(moveEvent.clientX);
    const up = () => {
      releaseSelection();
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  /** A block of frames: rows anchorRow..row (top to bottom), frames a..b in either order. */
  const blockSelection = (anchorRow: number, row: number, a: number, b: number): FrameSelection => {
    const ids = timelineLayers.slice(Math.min(anchorRow, row), Math.max(anchorRow, row) + 1).map((item) => item.id);
    const anchorId = timelineLayers[anchorRow]?.id;
    if (!anchorId) return null;
    return { layerId: anchorId, ...(ids.length > 1 ? { layerIds: ids } : {}), from: Math.max(0, Math.min(a, b)), to: Math.max(0, a, b) };
  };

  // Pressing on frames (Animate): drag across frames — and up or down across layers — to select
  // them; Shift+click extends the selection. Dragging frames that are already selected moves
  // that content; a keyframe drags to another frame; the span's edge handles trim or extend it.
  const beginLanePress = (event: ReactPointerEvent<HTMLDivElement>, layer: TimelineLayer) => {
    if (layer.poseRow) { beginPosePress(event, layer, layer.poseRow); return; }
    if (event.button !== 0) return;
    if ((event.target as HTMLElement).closest(".cb-ease-box, .cb-ease-input")) return;
    event.preventDefault();
    const lane = event.currentTarget;
    const frame = frameAt(event.clientX, lane);
    const row = timelineLayers.findIndex((item) => item.id === layer.id);
    if (event.shiftKey && frameSelection) {
      const anchorRow = timelineLayers.findIndex((item) => item.id === frameSelection.layerId);
      if (anchorRow >= 0) { onSelectFrames?.(blockSelection(anchorRow, row, frameSelection.from, frame)); return; }
    }
    const span = layerSpan(layer, lastFrame);
    const base = { layerId: layer.id, originX: event.clientX, originY: event.clientY, sourceRow: row, startFrame: span.startFrame, endFrame: span.endFrame, pressedFrame: frame };
    const wholeRange = { from: span.startFrame, to: span.endFrame, whole: true };
    const handle = (event.target as HTMLElement).closest<HTMLElement>(".cb-span-handle");
    if (handle && layer.type !== "empty") {
      setDrag({ ...base, mode: handle.classList.contains("left") ? "resize-start" : "resize-end", active: true });
      onClipDragChange?.(true);
      return;
    }
    const selectedIds = selectionLayerIds(frameSelection);
    const inSelection = Boolean(frameSelection && selectedIds.includes(layer.id) && frame >= frameSelection.from && frame <= frameSelection.to);
    const multiCell = Boolean(frameSelection && (selectedIds.length > 1 || frameSelection.to > frameSelection.from));
    const insideContent = layer.type !== "empty" && frame >= span.startFrame && frame <= span.endFrame;
    const onKeyframe = sortedKeys(layer).some((key) => frameOfTime(key.time) === frame);
    const startMove = () => {
      const moves = (inSelection ? selectedIds : [layer.id])
        .map((id) => layers.find((item) => item.id === id))
        .filter((item): item is EditorObject => Boolean(item && item.type !== "empty"))
        .map((item) => ({ id: item.id, startFrame: layerSpan(item, lastFrame).startFrame }));
      const carried = frameSelection && inSelection ? { layerIds: selectedIds, from: frameSelection.from, to: frameSelection.to } : undefined;
      // Frames of one layer can also go up or down to another layer (a block over several layers moves in time only).
      const range = carried && carried.layerIds.length === 1
        ? { from: Math.max(carried.from, span.startFrame), to: Math.min(carried.to, span.endFrame), whole: layer.type === "audio" || (carried.from <= span.startFrame && carried.to >= span.endFrame) }
        : undefined;
      setDrag({ ...base, mode: "move", active: false, moves, carried, delta: 0, range });
    };
    // A block of selected frames moves together, keyframes included.
    if (inSelection && multiCell && insideContent) { startMove(); return; }
    // Press on a keyframe: drag it to another frame (a click still just selects the frame).
    // Up or down, a keyframe takes the layer's whole content to the other layer.
    if (onKeyframe) {
      setDrag({ ...base, mode: "keyframe", active: false, targetFrame: frame, range: layer.type !== "empty" ? wholeRange : undefined });
      return;
    }
    // The span's first cell is its start keyframe: dragging it trims or extends the start.
    if (layer.type !== "empty" && frame === span.startFrame) {
      setDrag({ ...base, mode: "resize-start", active: false, range: wholeRange });
      return;
    }
    if (inSelection && insideContent) { startMove(); return; }
    onSelectFrames?.({ layerId: layer.id, from: frame, to: frame });
    setDrag({ ...base, mode: "select", active: false, lane, anchorRow: row, lastCell: `${row}:${frame}` });
  };

  // A pose's frames (Animate): press and drag across frames and layers to select them (Shift extends); selected frames are
  // carried by dragging them (⌥: a copy, which may land on other layers); a keyframe drags to another frame (⌥: a copy of it).
  const beginPosePress = (event: ReactPointerEvent<HTMLDivElement>, layer: TimelineLayer, row: PoseRow) => {
    if (event.button !== 0 || row.kind === "folder") return;
    if ((event.target as HTMLElement).closest(".cb-ease-box, .cb-ease-input")) return;
    event.preventDefault();
    const lane = event.currentTarget;
    const frame = frameAt(event.clientX, lane);
    const rowIndex = timelineLayers.findIndex((item) => item.id === layer.id);
    if (event.shiftKey && frameSelection) {
      const anchorRow = timelineLayers.findIndex((item) => item.id === frameSelection.layerId);
      if (anchorRow >= 0) { onSelectFrames?.(blockSelection(anchorRow, rowIndex, frameSelection.from, frame)); return; }
    }
    const base = { layerId: layer.id, originX: event.clientX, originY: event.clientY, sourceRow: rowIndex, startFrame: 0, endFrame: lastFrame, pressedFrame: frame, pose: true, copy: event.altKey };
    const selectedIds = selectionLayerIds(frameSelection);
    const inSelection = Boolean(frameSelection && selectedIds.includes(layer.id) && frame >= frameSelection.from && frame <= frameSelection.to);
    const multiCell = Boolean(frameSelection && (selectedIds.length > 1 || frameSelection.to > frameSelection.from));
    const carry = () => setDrag({ ...base, mode: "move", active: false, delta: 0, carried: { layerIds: selectedIds, from: frameSelection!.from, to: frameSelection!.to } });
    if (!layer.locked && inSelection && multiCell) { carry(); return; }
    if (!layer.locked && row.spans.some((span) => span.i === frame)) { setDrag({ ...base, mode: "keyframe", active: false, targetFrame: frame }); return; }
    if (!layer.locked && inSelection) { carry(); return; }
    onSelectFrames?.({ layerId: layer.id, from: frame, to: frame });
    setDrag({ ...base, mode: "select", active: false, lane, anchorRow: rowIndex, lastCell: `${rowIndex}:${frame}` });
  };
  /** The pose row (not a folder) under the pointer, by its place in the list. */
  const poseRowAt = (clientY: number): number => {
    const rects = [...(tracksRef.current?.querySelectorAll<HTMLElement>(".cb-timeline-row:not(.cb-filler-row)") || [])].map((element) => element.getBoundingClientRect());
    const index = rects.findIndex((rect) => clientY >= rect.top && clientY < rect.bottom);
    return index >= 0 ? index : clientY < (rects[0]?.top ?? 0) ? 0 : rects.length - 1;
  };
  const poseDouble = (event: ReactMouseEvent<HTMLDivElement>, layer: TimelineLayer) => {
    const frame = frameAt(event.clientX, event.currentTarget);
    const span = layer.poseRow?.spans.find((item) => frame >= item.i && frame < item.i + item.d);
    if (span?.enter) pose?.onStepInto(layer.id, frame);
  };

  // Double-click on content selects the whole span (Animate).
  const selectLayerSpan = (event: ReactMouseEvent<HTMLDivElement>, layer: EditorObject) => {
    if ((event.target as HTMLElement).closest(".cb-ease-box, .cb-ease-input") || layer.type === "empty") return;
    const frame = frameAt(event.clientX, event.currentTarget);
    const span = layerSpan(layer, lastFrame);
    if (frame < span.startFrame || frame > span.endFrame) return;
    onSelectFrames?.({ layerId: layer.id, from: span.startFrame, to: span.endFrame });
  };

  /**
   * A frame selection held past the grid's right edge: the grid scrolls on and the selection grows with it, slowly at first
   * (6 frames a second for a second, so the place to stop can be seen), then speeding up to the timeline's own speed. One drag
   * reaches at most 25 seconds past where the grid ended when it began; the next drag can go 25 seconds further.
   */
  const edgeRef = useRef<{ x: number; y: number; since: number; last: number; carry: number; frame: number | null; raf: number } | null>(null);
  const stopEdgeRun = () => { if (edgeRef.current?.raf) window.cancelAnimationFrame(edgeRef.current.raf); edgeRef.current = null; };
  const edgeRunRef = useRef<(now: number) => void>(() => {});
  edgeRunRef.current = (now: number) => {
    const edge = edgeRef.current, tracks = tracksRef.current;
    if (!edge) return;
    edge.raf = 0;
    if (!tracks || !drag || drag.mode !== "select" || !drag.lane) { stopEdgeRun(); return; }
    const box = tracks.getBoundingClientRect();
    if (edge.x <= box.right - 16) { stopEdgeRun(); return; }
    const fps = Math.max(1, Math.round(labelFps));
    drag.reachLimit ??= cells - 1 + 25 * fps;
    const held = (now - edge.since) / 1000, dt = Math.min(0.1, Math.max(0, (now - edge.last) / 1000));
    edge.last = now;
    const speed = held < 1 ? 6 : held < 3 ? 6 + (fps - 6) * ((held - 1) / 2) : fps;
    edge.carry += speed * dt;
    const steps = Math.floor(edge.carry);
    if (steps > 0) {
      edge.carry -= steps;
      const lane = drag.lane.getBoundingClientRect();
      const from = edge.frame ?? Math.max(0, Math.floor((box.right - 17 - lane.left) / cell));
      const frame = Math.min(drag.reachLimit, from + steps);
      edge.frame = frame;
      if (frame + 2 > cells) setReachCells((now) => Math.max(now, frame + 2));
      // Keep the frame reached just inside the right edge.
      const overshoot = lane.left + (frame + 1) * cell - (box.right - 17);
      if (overshoot > 0) tracks.scrollLeft += overshoot;
      const rows = [...tracks.querySelectorAll<HTMLElement>(".cb-timeline-row:not(.cb-filler-row)")];
      let row = rows.findIndex((element) => { const rect = element.getBoundingClientRect(); return edge.y >= rect.top && edge.y < rect.bottom; });
      if (row < 0) row = rows.length && edge.y < rows[0].getBoundingClientRect().top ? 0 : Math.max(0, rows.length - 1);
      const cellKey = `${row}:${frame}`;
      if (cellKey !== drag.lastCell) {
        drag.lastCell = cellKey;
        drag.active = true;
        onSelectFrames?.(blockSelection(drag.anchorRow ?? row, row, drag.pressedFrame, frame));
      }
      if (frame >= drag.reachLimit) { stopEdgeRun(); return; }
    }
    edge.raf = window.requestAnimationFrame((t) => edgeRunRef.current(t));
  };
  useEffect(() => { if (!drag || drag.mode !== "select") stopEdgeRun(); }, [drag]);

  useEffect(() => {
    if (!drag) return;
    const releaseSelection = blockTextSelection();
    const handleMove = (event: PointerEvent) => {
      if (drag.mode === "select") {
        const tracks = tracksRef.current;
        if (!tracks || !drag.lane) return;
        // Scroll the frame grid when the pointer runs past its edges. Held at the right edge it runs on by itself (edgeRun).
        const box = tracks.getBoundingClientRect();
        if (event.clientX > box.right - 16) {
          edgeRef.current = { x: event.clientX, y: event.clientY, since: edgeRef.current?.since ?? performance.now(), last: edgeRef.current?.last ?? performance.now(), carry: edgeRef.current?.carry ?? 0, frame: edgeRef.current?.frame ?? null, raf: edgeRef.current?.raf ?? 0 };
          if (!edgeRef.current.raf) edgeRef.current.raf = window.requestAnimationFrame((now) => edgeRunRef.current(now));
          return;
        }
        stopEdgeRun();
        if (event.clientX < box.left + layerPanelWidth + 16 && tracks.scrollLeft > 0) tracks.scrollLeft -= cell;
        if (event.clientY > box.bottom - 12) tracks.scrollTop += ROW_HEIGHT / 2;
        else if (event.clientY < box.top + RULER_HEIGHT + 12 && tracks.scrollTop > 0) tracks.scrollTop -= ROW_HEIGHT / 2;
        const frame = Math.min(cells - 1, frameAt(event.clientX, drag.lane));
        const rows = [...tracks.querySelectorAll<HTMLElement>(".cb-timeline-row:not(.cb-filler-row)")];
        let row = rows.findIndex((element) => { const rect = element.getBoundingClientRect(); return event.clientY >= rect.top && event.clientY < rect.bottom; });
        if (row < 0) row = rows.length && event.clientY < rows[0].getBoundingClientRect().top ? 0 : Math.max(0, rows.length - 1);
        const cellKey = `${row}:${frame}`;
        if (cellKey === drag.lastCell) return;
        drag.lastCell = cellKey;
        drag.active = true;
        onSelectFrames?.(blockSelection(drag.anchorRow ?? row, row, drag.pressedFrame, frame));
        return;
      }
      const dx = event.clientX - drag.originX;
      const dy = event.clientY - (drag.originY ?? event.clientY);
      if (!drag.active) {
        if (Math.abs(dx) < 4 && (!(drag.range || (drag.pose && drag.copy)) || Math.abs(dy) < 6)) return;
        drag.active = true;
        if (drag.mode !== "keyframe") onClipDragChange?.(true);
      }
      const delta = Math.round(dx / cell);
      // Over another layer (or between layers): the frames would go there (Animate).
      const over = drag.range ? dropTargetAt(event.clientY, drag.sourceRow ?? -1, drag.range.whole) : null;
      if (over && drag.range) {
        if (!drag.vertical) {
          // Back to where it started in time, then show where it would land instead.
          setKeyframeGhost(null);
          if (drag.mode === "move" && drag.delta) { for (const item of drag.moves || []) onUpdateLayerTiming?.(item.id, { startTime: item.startFrame / FPS }); drag.delta = 0; }
          if (drag.mode === "resize-start") onUpdateLayerTiming?.(drag.layerId, { startTime: drag.startFrame / FPS, actionDurationMs: ((drag.endFrame - drag.startFrame + 1) / FPS) * 1000 });
        }
        const shift = Math.max(-drag.range.from, delta);
        drag.vertical = { target: over.target, shift, invalid: over.invalid };
        const preview = { row: over.row, gap: over.gap, from: drag.range.from + shift, to: drag.range.to + shift, invalid: over.invalid };
        setFrameDrop((current) => (current && current.row === preview.row && current.gap === preview.gap && current.from === preview.from && current.invalid === preview.invalid ? current : preview));
        return;
      }
      if (drag.vertical) { drag.vertical = null; setFrameDrop(null); }
      if (drag.mode === "keyframe") {
        drag.targetFrame = Math.max(0, drag.pressedFrame + delta);
        if (drag.pose && drag.copy) {
          const target = timelineLayers[poseRowAt(event.clientY)];
          drag.targetId = target && target.poseRow?.kind !== "folder" ? target.id : drag.layerId;
        }
        setKeyframeGhost({ layerId: drag.targetId ?? drag.layerId, frame: drag.targetFrame });
      } else if (drag.mode === "move" && drag.pose && drag.carried) {
        const carried = drag.carried;
        const shift = Math.max(-carried.from, delta);
        let ids = carried.layerIds;
        if (drag.copy) {
          // A copy can land on other layers: the block keeps its rows, moved by as many rows as the pointer is.
          const rows = carried.layerIds.map((id) => timelineLayers.findIndex((item) => item.id === id)).filter((row) => row >= 0);
          const by = Math.max(-Math.min(...rows), Math.min(timelineLayers.length - 1 - Math.max(...rows), poseRowAt(event.clientY) - (drag.sourceRow ?? 0)));
          ids = rows.map((row) => timelineLayers[row + by]?.id).filter((id): id is string => Boolean(id));
        }
        drag.delta = shift;
        drag.targetIds = ids;
        setPoseGhost({ ids, from: carried.from + shift, to: carried.to + shift });
      } else if (drag.mode === "move") {
        // Everything moves by the same number of frames, and nothing goes before frame 1.
        const earliest = Math.min(...(drag.moves || []).map((item) => item.startFrame), drag.carried ? drag.carried.from : Infinity);
        const shift = Math.max(-earliest, delta);
        if (shift === drag.delta) return;
        drag.delta = shift;
        for (const item of drag.moves || []) onUpdateLayerTiming?.(item.id, { startTime: (item.startFrame + shift) / FPS });
      } else if (drag.mode === "resize-start") {
        const startFrame = Math.max(0, Math.min(drag.endFrame, drag.startFrame + delta));
        onUpdateLayerTiming?.(drag.layerId, { startTime: startFrame / FPS, actionDurationMs: ((drag.endFrame - startFrame + 1) / FPS) * 1000 });
      } else {
        const endFrame = Math.max(drag.startFrame, drag.endFrame + delta);
        onUpdateLayerTiming?.(drag.layerId, { actionDurationMs: ((endFrame - drag.startFrame + 1) / FPS) * 1000 });
      }
    };
    const handleUp = () => {
      if (drag.pose) {
        setKeyframeGhost(null);
        setPoseGhost(null);
        const single = (layerId: string, frame: number) => onSelectFrames?.({ layerId, from: frame, to: frame });
        if (drag.mode === "keyframe") {
          const target = drag.targetFrame ?? drag.pressedFrame, targetId = drag.targetId ?? drag.layerId;
          if (drag.active && drag.copy) {
            if (targetId !== drag.layerId || target !== drag.pressedFrame) { pose?.onCopyKeyframe(drag.layerId, drag.pressedFrame, targetId, target); single(targetId, target); }
          } else if (drag.active && target !== drag.pressedFrame) { onMoveKeyframe?.(drag.layerId, drag.pressedFrame, target); single(drag.layerId, target); }
          else single(drag.layerId, drag.pressedFrame);
        } else if (drag.mode === "move" && drag.carried) {
          const carried = drag.carried, shift = drag.delta || 0, ids = drag.targetIds ?? carried.layerIds;
          const moved = shift !== 0 || (drag.copy && ids.join() !== carried.layerIds.join());
          if (drag.active && moved) {
            pose?.onMoveFrames(carried.layerIds, carried.from, carried.to, shift, drag.copy ? ids : undefined);
            onSelectFrames?.({ layerId: ids[0] ?? drag.layerId, ...(ids.length > 1 ? { layerIds: ids } : {}), from: carried.from + shift, to: carried.to + shift });
          } else if (!drag.active) single(drag.layerId, drag.pressedFrame);
        }
        setDrag(null);
        return;
      }
      if (drag.vertical && drag.range) {
        setFrameDrop(null);
        if (drag.mode !== "keyframe") onClipDragChange?.(false);
        onMoveFramesToLayer?.(drag.layerId, drag.range.from, drag.range.to, drag.vertical.shift, drag.vertical.target);
        setDrag(null);
        return;
      }
      if (drag.mode === "keyframe") {
        setKeyframeGhost(null);
        if (drag.active && drag.targetFrame != null && drag.targetFrame !== drag.pressedFrame) {
          onMoveKeyframe?.(drag.layerId, drag.pressedFrame, drag.targetFrame);
          onSelectFrames?.({ layerId: drag.layerId, from: drag.targetFrame, to: drag.targetFrame });
        } else onSelectFrames?.({ layerId: drag.layerId, from: drag.pressedFrame, to: drag.pressedFrame });
      } else if (drag.mode === "select") {
        // The selection was updated while dragging.
      } else if (drag.mode === "move" && drag.active) {
        onClipDragChange?.(false);
        // The selection travels with the moved frames.
        const carried = drag.carried;
        const shift = drag.delta || 0;
        if (carried) onSelectFrames?.({ layerId: drag.layerId, ...(carried.layerIds.length > 1 ? { layerIds: carried.layerIds } : {}), from: carried.from + shift, to: carried.to + shift });
      } else if (drag.active) onClipDragChange?.(false);
      else onSelectFrames?.({ layerId: drag.layerId, from: drag.pressedFrame, to: drag.pressedFrame });
      setDrag(null);
    };
    window.addEventListener("pointermove", handleMove);
    window.addEventListener("pointerup", handleUp, { once: true });
    return () => {
      releaseSelection();
      window.removeEventListener("pointermove", handleMove);
      window.removeEventListener("pointerup", handleUp);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cell, cells, drag, layerPanelWidth, onClipDragChange, onMoveFramesToLayer, onMoveKeyframe, onSelectFrames, onUpdateLayerTiming, timelineLayers]);

  // Right-click inside the selection keeps it (the menu acts on every selected layer).
  const openMenu = (event: ReactMouseEvent<HTMLDivElement>, layer: TimelineLayer) => {
    event.preventDefault();
    if (layer.poseRow?.kind === "folder") return;
    const frame = frameAt(event.clientX, event.currentTarget);
    const keep = Boolean(frameSelection && selectionLayerIds(frameSelection).includes(layer.id) && frame >= frameSelection.from && frame <= frameSelection.to);
    const selection = keep && frameSelection ? frameSelection : { layerId: layer.id, from: frame, to: frame };
    if (!keep) onSelectFrames?.(selection);
    setMenu({ x: event.clientX, y: event.clientY, layerIds: selectionLayerIds(selection), from: selection.from, to: selection.to });
  };

  /** The layer rows on screen, top to bottom. */
  const rowRects = () => [...(tracksRef.current?.querySelectorAll<HTMLElement>(".cb-timeline-row:not(.cb-filler-row)") || [])].map((element) => element.getBoundingClientRect());
  /** The gap (0 = above the top row … n = below the last) nearest the pointer. */
  const gapAt = (clientY: number) => {
    const rects = rowRects();
    const index = rects.findIndex((rect) => clientY < rect.top + rect.height / 2);
    return index < 0 ? rects.length : index;
  };
  // Scroll the layer list when a drag runs past its top or bottom.
  const autoScrollRows = (clientY: number) => {
    const tracks = tracksRef.current;
    if (!tracks) return;
    const box = tracks.getBoundingClientRect();
    if (clientY > box.bottom - 12) tracks.scrollTop += ROW_HEIGHT / 2;
    else if (clientY < box.top + RULER_HEIGHT + 12 && tracks.scrollTop > 0) tracks.scrollTop -= ROW_HEIGHT / 2;
  };
  /**
   * Frames dragged up or down: the layer under the pointer (its middle) or the gap between two
   * layers (near a row's edge, or below the last layer). Null on the layer they came from — and,
   * for a whole layer, on the gaps right next to it — where the drag moves frames in time instead.
   * A locked layer can't take them, nor can a character's layer (it holds just its character).
   */
  const dropTargetAt = (clientY: number, sourceRow: number, whole: boolean): { target: LayerDropTarget; row: number | null; gap: number | null; invalid: boolean } | null => {
    autoScrollRows(clientY);
    const rects = rowRects();
    if (!rects.length) return null;
    const EDGE = 6;
    let row: number | null = null;
    let gap: number | null = null;
    if (clientY < rects[0].top) gap = 0;
    else if (clientY >= rects[rects.length - 1].bottom) gap = rects.length;
    else {
      const index = rects.findIndex((rect) => clientY >= rect.top && clientY < rect.bottom);
      if (index < 0) return null;
      const rect = rects[index];
      if (clientY < rect.top + EDGE) gap = index;
      else if (clientY >= rect.bottom - EDGE) gap = index + 1;
      else row = index;
    }
    if (row === sourceRow) return null;
    if (gap != null && whole && (gap === sourceRow || gap === sourceRow + 1)) return null;
    if (row != null) {
      const layer = timelineLayers[row];
      // A layer that holds something takes the frames too (several objects per layer). A locked layer
      // refuses, and so does a character's layer, or a character's frames onto a non-empty layer:
      // a character layer holds just its character.
      // A group's row neither takes frames nor goes onto a layer that holds something.
      const source = timelineLayers[sourceRow];
      const clash = layer && layer.type !== "empty" && (isGroupRow(layer.id) || isGroupRow(source?.id) || !canShareLayer([layer, ...(source ? [source] : [])]));
      return layer ? { target: { kind: "layer", id: layer.id }, row, gap: null, invalid: Boolean(layer.locked || clash) } : null;
    }
    return { target: { kind: "gap", belowId: timelineLayers[gap!]?.id ?? null }, row: null, gap, invalid: false };
  };

  // Press on a layer's name and drag it up or down (Animate); a line shows where it will go.
  const beginLayerPress = (event: ReactPointerEvent<HTMLDivElement>, layerId: string) => {
    if (event.button !== 0 || (event.target as HTMLElement).closest(".cb-layer-flags, .cb-layer-delete")) return;
    setLayerDrag({ id: layerId, originY: event.clientY, active: false, gap: null });
  };
  useEffect(() => {
    if (!layerDrag) return;
    let release: (() => void) | null = null;
    const move = (event: PointerEvent) => {
      if (!layerDrag.active) {
        if (Math.abs(event.clientY - layerDrag.originY) < 5) return;
        release = blockTextSelection();
      }
      autoScrollRows(event.clientY);
      let gap: number | null = gapAt(event.clientY);
      // A pose's folder takes the layers dropped on its middle.
      let into: string | null = null;
      if (pose) {
        const rects = rowRects(), index = rects.findIndex((rect) => event.clientY >= rect.top && event.clientY < rect.bottom);
        const over = index >= 0 ? timelineLayers[index] : undefined, part = index >= 0 ? (event.clientY - rects[index].top) / rects[index].height : 0;
        if (over?.poseRow?.kind === "folder" && over.id !== layerDrag.id && part > 0.3 && part < 0.7) { into = over.id; gap = null; }
      }
      if (layerDrag.active && gap === layerDrag.gap && into === (layerDrag.into ?? null)) return;
      setLayerDrag({ ...layerDrag, active: true, gap, into });
    };
    const up = () => {
      const from = timelineLayers.findIndex((layer) => layer.id === layerDrag.id);
      const gap = layerDrag.gap;
      setLayerDrag(null);
      if (pose) {
        if (!layerDrag.active) return;
        const ids = pose.picked?.includes(layerDrag.id) ? pose.picked : [layerDrag.id];
        if (layerDrag.into) { if (!ids.includes(layerDrag.into)) pose.onMoveLayers(ids, layerDrag.into, "into"); return; }
        if (gap == null || !timelineLayers.length) return;
        const target = gap < timelineLayers.length ? timelineLayers[gap] : timelineLayers[timelineLayers.length - 1];
        if (!ids.includes(target.id)) pose.onMoveLayers(ids, target.id, gap < timelineLayers.length ? "before" : "after");
        return;
      }
      if (!layerDrag.active || gap == null || from < 0 || gap === from || gap === from + 1) return;
      const ids = timelineLayers.map((layer) => layer.id);
      ids.splice(from, 1);
      ids.splice(gap > from ? gap - 1 : gap, 0, layerDrag.id);
      onReorderLayers?.(ids);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up, { once: true });
    return () => {
      release?.();
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layerDrag, onReorderLayers, timelineLayers, pose]);

  // Menu items are available when they apply to at least one of the selected layers.
  const menuLayers = menu ? menu.layerIds.map((id) => layers.find((layer) => layer.id === id)).filter((layer): layer is TimelineLayer => Boolean(layer)) : [];
  const menuHasKeyframe = Boolean(menu && menuLayers.some((layer) => hasMotionKeys(layer) && (layer.keyframes || []).some((keyframe) => {
    const frame = Math.round(keyframe.time * FPS);
    return frame >= menu.from && frame <= menu.to;
  })));
  const menuSegments = menu ? menuLayers.map((layer) => {
    const keys = sortedKeys(layer);
    const left = [...keys].reverse().find((key) => frameOfTime(key.time) <= menu.from);
    const right = keys.find((key) => frameOfTime(key.time) > menu.from);
    return left && right ? { tweened: left.tween !== false } : null;
  }) : [];
  const menuCanTween = menuSegments.some((segment) => segment && !segment.tweened);
  // Shape tweens: drawing layers (each keyframe of one is its own drawing; the tween runs into the next).
  const menuShaped = Boolean(menu && menuLayers.some((layer) => (layer.rowShapeTweens || []).some((span) => menu.from >= span.from && menu.from <= span.to)));
  const menuCanShapeTween = Boolean(menu && !menuShaped && menuLayers.some((layer) => layer.type === "drawing"));
  const menuCanRemoveTween = menuSegments.some((segment) => segment?.tweened) || menuShaped;
  const runMenu = (action: FrameAction) => {
    if (menu) onFrameAction?.(action, menu.layerIds, menu.from, menu.to);
    setMenu(null);
  };

  // Rows get one stable handler object (calling the latest implementations), so memoized rows
  // don't redraw on every playback frame.
  // Layer names (Animate): a click selects the layer; Shift+click every layer from the last clicked
  // one to this one; ⌘ / Ctrl-click adds a layer to the selection or takes it out.
  const nameAnchorRef = useRef<string | null>(null);
  const clickLayerName = (id: string, how?: "range" | "toggle") => {
    const order = timelineLayers.map((layer) => layer.id);
    const current = frameSelection ? selectionLayerIds(frameSelection) : selectedObjectId ? [selectedObjectId] : [];
    const anchor = nameAnchorRef.current && order.includes(nameAnchorRef.current) ? nameAnchorRef.current : current[0];
    if (!how || !onSelectLayers || (how === "range" && !anchor)) {
      nameAnchorRef.current = id;
      onSelectLayer(id);
      return;
    }
    if (how === "range") {
      const [a, b] = [order.indexOf(anchor!), order.indexOf(id)].sort((x, y) => x - y);
      onSelectLayers(order.slice(a, b + 1));
      return;
    }
    nameAnchorRef.current = id;
    const next = current.includes(id) ? current.filter((key) => key !== id) : [...current, id];
    if (next.length) onSelectLayers(order.filter((key) => next.includes(key)));
  };
  // Right-click a layer's name: the layer menu, at the playhead.
  const openNameMenu = (event: ReactMouseEvent<HTMLDivElement>, id: string) => {
    event.preventDefault();
    onSelectLayer(id);
    setMenu({ x: event.clientX, y: event.clientY, layerIds: [id], from: playheadFrame, to: playheadFrame });
  };
  // A merged layer gets a name of its own; renaming a one-object layer renames its object.
  const finishRename = (id: string, value: string | null) => {
    setRenaming(null);
    if (value == null) return;
    const layer = layers.find((item) => item.id === id);
    if (!layer) return;
    const name = value.trim();
    if ((layerMemberCounts[id] || 1) > 1) { if (name !== (layer.layerName || "")) onRenameLayer?.(id, name); return; }
    if (name && (name !== layer.name || layer.layerName)) onRenameObject?.(id, name);
  };
  const latestRef = useRef({ clickLayerName, beginLanePress, selectLayerSpan, openMenu, openNameMenu, finishRename, beginLayerPress, onSelectLayer, onDeleteLayer, onToggleLayerLoop, onToggleLayerHidden, onSoloLayer, onToggleLayerLocked, onSetTweenEase, onEnterGroup, poseDouble, pose });
  latestRef.current = { clickLayerName, beginLanePress, selectLayerSpan, openMenu, openNameMenu, finishRename, beginLayerPress, onSelectLayer, onDeleteLayer, onToggleLayerLoop, onToggleLayerHidden, onSoloLayer, onToggleLayerLocked, onSetTweenEase, onEnterGroup, poseDouble, pose };
  const rowHandlers = useMemo<RowHandlers>(() => ({
    lanePress: (event, layer) => latestRef.current.beginLanePress(event, layer),
    laneDoubleClick: (event, layer) => ((layer as TimelineLayer).poseRow ? latestRef.current.poseDouble(event, layer) : isGroupRow(layer.id) ? latestRef.current.onEnterGroup?.(layer.id) : latestRef.current.selectLayerSpan(event, layer)),
    contextMenu: (event, layer) => latestRef.current.openMenu(event, layer),
    selectLayer: (id, how) => latestRef.current.clickLayerName(id, how),
    deleteLayer: (id) => latestRef.current.onDeleteLayer?.(id),
    toggleLoop: (id) => latestRef.current.onToggleLayerLoop?.(id),
    toggleHidden: (id) => latestRef.current.onToggleLayerHidden?.(id),
    soloLayer: (id) => latestRef.current.onSoloLayer?.(id),
    toggleLocked: (id) => latestRef.current.onToggleLayerLocked?.(id),
    enterGroup: (id) => latestRef.current.onEnterGroup?.(id),
    namePress: (event, id) => latestRef.current.beginLayerPress(event, id),
    nameMenu: (event, id) => latestRef.current.openNameMenu(event, id),
    startRename: (id) => setRenaming(id),
    finishRename: (id, value) => latestRef.current.finishRename(id, value),
    setEase: (layerId, keyframeId, easeIn, easeOut) => latestRef.current.onSetTweenEase?.(layerId, keyframeId, easeIn, easeOut),
    fold: (id) => latestRef.current.pose?.onFold(id),
    restore: (id) => latestRef.current.pose?.onRestore(id),
    poseEase: (id, frame, value) => latestRef.current.pose?.onEase(id, frame, value),
  }), []);
  const selectedFrameLayers = useMemo(() => new Set(selectionLayerIds(frameSelection)), [frameSelection]);
  const fillerCount = Math.max(1, Math.ceil((viewHeight - RULER_HEIGHT) / ROW_HEIGHT) - timelineLayers.length);
  const playheadX = layerPanelWidth + playheadFrame * cell + cell / 2 - 1;
  // The line where a dragged layer (or frames going to a new layer) would land.
  const dropGap = layerDrag?.active ? layerDrag.gap : frameDrop?.gap ?? null;
  const dropLineFor = (index: number): "above" | "below" | "into" | null =>
    layerDrag?.active && layerDrag.into && timelineLayers[index]?.id === layerDrag.into ? "into"
      : dropGap == null ? null : dropGap === index ? "above" : dropGap === timelineLayers.length && index === timelineLayers.length - 1 ? "below" : null;

  const [sceneMenuOpen, setSceneMenuOpen] = useState(false);
  const sceneMenuRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!sceneMenuOpen) return;
    const away = (event: PointerEvent) => { if (!sceneMenuRef.current?.contains(event.target as Node)) setSceneMenuOpen(false); };
    const esc = (event: KeyboardEvent) => { if (event.key === "Escape") setSceneMenuOpen(false); };
    window.addEventListener("pointerdown", away, true);
    window.addEventListener("keydown", esc);
    return () => { window.removeEventListener("pointerdown", away, true); window.removeEventListener("keydown", esc); };
  }, [sceneMenuOpen]);
  const activeScene = scenes.find((item) => item.id === activeId) ?? scenes[0];

  return (
    <section className="cb-timeline cb-frame-timeline" style={{ ["--cb-layer-panel-width" as string]: `${layerPanelWidth}px`, ["--cb-cell" as string]: `${cell}px`, ["--cb-lane-width" as string]: `${laneWidth}px` }}>
      <div ref={headRef} className={`cb-timeline-toolbar cb-head ${crumbs ? "has-crumbs" : ""}`}>
        {crumbs ? (
          <nav className="cb-symbol-crumbs cb-timeline-crumbs" aria-label="Where you are" title={crumbs.items.join(" › ")}>
            {crumbs.items.map((crumb, index) => (
              <span key={`${index}-${crumb}`}>
                {index > 0 && <i aria-hidden="true">›</i>}
                {index < crumbs.items.length - 1
                  ? <button type="button" onClick={() => crumbs.onCrumb(index)} title={index === 0 ? "Back to the scene (Esc steps out one level)" : `Back to ${crumb}`}>{crumb}</button>
                  : <b title={crumbs.title ?? crumb}>{crumb}</b>}
              </span>
            ))}
          </nav>
        ) : (
        <div className="cb-scene-menu" ref={sceneMenuRef}>
          <button type="button" className="cb-scene-menu-btn" aria-haspopup="menu" aria-expanded={sceneMenuOpen} title="Scenes" onClick={() => setSceneMenuOpen((open) => !open)}>
            {activeScene?.name ?? "Scene"}<i aria-hidden="true">▾</i>
          </button>
          {sceneMenuOpen && (
            <div className="cb-scene-menu-list" role="menu" aria-label="Scenes">
              {scenes.map((item) => (
                <div key={item.id} className={`cb-scene-menu-row ${item.id === activeId ? "active" : ""}`}>
                  <button type="button" role="menuitem" onClick={() => { setSceneMenuOpen(false); onSelect(item); }}>{item.name}</button>
                  {scenes.length > 1 && onDelete && <button type="button" className="del" aria-label={`Delete ${item.name}`} title="Delete this scene" onClick={() => { setSceneMenuOpen(false); onDelete(item); }}>×</button>}
                </div>
              ))}
              <button type="button" role="menuitem" className="cb-scene-menu-add" onClick={() => { setSceneMenuOpen(false); onAdd(); }}>＋ Add scene</button>
            </div>
          )}
        </div>
        )}
        {headExtra}
        <i className="cb-head-sep" aria-hidden="true" />
        <ZoomControl zoom={timelineZoom} setZoom={setTimelineZoom} defaultZoom={DEFAULT_ZOOM} onFit={fitFrames} />
        <i className="cb-head-sep cb-head-sep-short" aria-hidden="true" />
        <div className="cb-head-middle">
          {onHeadChange && <HeadSwitches state={head} onChange={onHeadChange} loopOnly={headLoopOnly} noMulti={headNoMulti} />}
        </div>
        <TransportControls playing={isPlaying} onFirst={() => goToFrame(0)} onPrev={() => goToFrame(playheadFrame - 1)}
          onPlay={() => { clearFrameSelection(); onPlay(); }} onNext={() => goToFrame(playheadFrame + 1)} onLast={() => goToFrame(lastFrame)}>{counter}</TransportControls>
        {/* The canvas zoom bar (drawn here by the editor): what the canvas shows, beside how it plays. */}
        <div className="cb-head-view" ref={holdSlot} />
      </div>

      <div className="cb-layer-panel-resizer" style={{ left: `${layerPanelWidth - 3}px` }} onMouseDown={beginLayerPanelResize} title="Drag left/right to resize Layers panel" />

      <div className="cb-timeline-tracks" ref={tracksRef} onPointerDown={(event) => {
        // A click on the timeline's empty space (below the layers, or the panel itself) clears the selected frames (Animate).
        const target = event.target as HTMLElement;
        if (event.button === 0 && frameSelection && (target === event.currentTarget || target.closest(".cb-filler-row"))) onSelectFrames?.(null);
      }}>
        <div className="cb-timeline-ruler-grid">
          <div className="cb-layer-tools">
            {layerTools ?? <>
            <button type="button" title="Layer menu" aria-label="Layer menu"><ToolIcon kind="menu" /></button>
            <button type="button" title="Project files" aria-label="Project files"><ToolIcon kind="folder" /></button>
            <button type="button" title="New layer (empty, with a blank keyframe)" aria-label="New layer" onClick={onAddLayer}><ToolIcon kind="add" /></button>
            <button type="button" className={selectedLayer?.hidden ? "active" : ""} title="Hide / show the selected layer in the editor" aria-label="Hide layer" aria-pressed={Boolean(selectedLayer?.hidden)} disabled={!selectedLayer} onClick={() => selectedLayer && onToggleLayerHidden?.(selectedLayer.id)}><ToolIcon kind="hide" /></button>
            <button type="button" className={selectedLayer?.locked ? "active" : ""} title="Lock / unlock the selected layer" aria-label="Lock layer" aria-pressed={Boolean(selectedLayer?.locked)} disabled={!selectedLayer} onClick={() => selectedLayer && onToggleLayerLocked?.(selectedLayer.id)}><ToolIcon kind="lock" /></button>
            <button type="button" title="Remove the selected layer from the scene (the library keeps it)" aria-label="Remove layer" onClick={() => selectedLayer && onDeleteLayer?.(selectedLayer.id)} disabled={!selectedLayer}><ToolIcon kind="trash" /></button>
            </>}
          </div>
          <div className="cb-frame-ruler" onPointerDown={beginScrub} onMouseDown={(event) => event.preventDefault()} role="slider" aria-label="Timeline ruler — click or drag to move the playhead" aria-valuemin={1} aria-valuemax={frameCount} aria-valuenow={playheadFrame + 1}>
            {labels.map((label) => (
              <span key={`${label.frame}-${label.text}`} className={label.second ? "second" : ""} style={{ left: `${(label.frame - 1) * cell + cell / 2}px` }}>{label.text}</span>
            ))}
            {labels.filter((label) => label.second).map((label) => <b key={`tab-${label.frame}`} className="cb-second-tab" style={{ left: `${(label.frame - 1) * cell}px`, width: `${cell}px` }} aria-hidden="true" />)}
            {multiSpan && (
              <div className="cb-multi-marks" style={{ left: `${multiSpan.from * cell}px`, width: `${(multiSpan.to - multiSpan.from + 1) * cell}px` }}>
                <b className="cb-multi-mark from" role="slider" aria-label="Edit multiple frames: first frame" aria-valuenow={multiSpan.from + 1}
                  title="Edit multiple frames: drag to set the first frame edited" onPointerDown={(event) => dragMultiMark(event, "from")} />
                <b className="cb-multi-mark to" role="slider" aria-label="Edit multiple frames: last frame" aria-valuenow={multiSpan.to + 1}
                  title="Edit multiple frames: drag to set the last frame edited" onPointerDown={(event) => dragMultiMark(event, "to")} />
              </div>
            )}
            <i ref={rulerHeadRef} className="cb-ruler-head" style={{ transform: `translateX(${playheadFrame * cell}px)`, width: `${cell}px` }} />
          </div>
        </div>

        {timelineLayers.map((layer, displayIndex) => (
          <LayerRow
            key={layer.id}
            layer={layer}
            cell={cell}
            lastFrame={lastFrame}
            selected={selectedObjectId === layer.id || selectedFrameLayers.has(layer.id)}
            dragging={Boolean(layerDrag?.active && layerDrag.id === layer.id)}
            dropLine={dropLineFor(displayIndex)}
            moveGhost={frameDrop?.row === displayIndex ? frameDrop : poseGhost?.ids.includes(layer.id) ? { from: poseGhost.from, to: poseGhost.to, invalid: false } : null}
            selection={selectedFrameLayers.has(layer.id) ? frameSelection : null}
            ghostFrame={keyframeGhost?.layerId === layer.id ? keyframeGhost.frame : null}
            spanEditing={Boolean(drag?.active && drag.mode !== "select" && (drag.mode === "move" ? drag.moves?.some((item) => item.id === layer.id) : drag.layerId === layer.id))}
            loopLength={sourceDurations[layer.id] ? Math.round(sourceDurations[layer.id] * FPS) : 0}
            memberCount={layerMemberCounts[layer.id] || 1}
            renaming={renaming === layer.id}
            handlers={rowHandlers}
          />
        ))}
        {/* empty rows fill the panel so the frame grid runs to the bottom (Animate) */}
        <FillerRows count={fillerCount} showHint={timelineLayers.length === 0} />
        {/* one playhead line over every row, moved on the GPU (no row redraws while playing) */}
        <i ref={playheadLineRef} className="cb-playhead-line" aria-hidden="true" style={{ height: `${(timelineLayers.length + fillerCount) * ROW_HEIGHT}px`, transform: `translateX(${playheadX}px)` }} />
      </div>

      {menu && pose && (() => {
        const run = (op: FrameOp) => { pose.onOp(op, menu.layerIds, menu.from, menu.to); setMenu(null); };
        const onKey = menuLayers.some((layer) => layer.poseRow?.spans.some((span) => span.i > 0 && span.i >= menu.from && span.i <= menu.to));
        return (
          <div ref={menuRef} className="cb-frame-menu" role="menu" style={{ left: `${menuPosition?.left ?? menu.x}px`, top: `${menuPosition?.top ?? menu.y}px`, visibility: menuPosition ? "visible" : "hidden" }} onPointerDown={(event) => event.stopPropagation()}>
            <button type="button" role="menuitem" onClick={() => run("insert-frame")}>Insert Frame<kbd>F5</kbd></button>
            <button type="button" role="menuitem" onClick={() => run("remove-frames")}>Remove Frames<kbd>⇧F5</kbd></button>
            <span className="cb-frame-menu-sep" aria-hidden="true" />
            <button type="button" role="menuitem" onClick={() => run("insert-keyframe")}>Insert Keyframe<kbd>F6</kbd></button>
            <button type="button" role="menuitem" onClick={() => run("blank-keyframe")}>Insert Blank Keyframe<kbd>F7</kbd></button>
            <button type="button" role="menuitem" disabled={!onKey} onClick={() => run("clear-keyframe")}>Clear Keyframe<kbd>⇧F6</kbd></button>
            <span className="cb-frame-menu-sep" aria-hidden="true" />
            <button type="button" role="menuitem" onClick={() => run("create-tween")}>Create Classic Tween</button>
            {pose.shapeTweens && <button type="button" role="menuitem" onClick={() => run("create-shape-tween")}>Create Shape Tween</button>}
            <button type="button" role="menuitem" onClick={() => run("remove-tween")}>Remove Tween</button>
            <span className="cb-frame-menu-sep" aria-hidden="true" />
            <button type="button" role="menuitem" onClick={() => run("copy")}>Copy Frames<kbd>⌥⌘C</kbd></button>
            <button type="button" role="menuitem" onClick={() => run("cut")}>Cut Frames<kbd>⌥⌘X</kbd></button>
            <button type="button" role="menuitem" disabled={!pose.canPaste} onClick={() => run("paste")}>Paste Frames<kbd>⌥⌘V</kbd></button>
            <span className="cb-frame-menu-sep" aria-hidden="true" />
            <button type="button" role="menuitem" onClick={() => run("reverse")} title="Reverse the order of the keyframes in the selected frames (Animate: Modify › Timeline › Reverse Frames)">Reverse Frames</button>
          </div>
        );
      })()}
      {menu && !pose && (
        <div ref={menuRef} className="cb-frame-menu" role="menu" style={{ left: `${menuPosition?.left ?? menu.x}px`, top: `${menuPosition?.top ?? menu.y}px`, visibility: menuPosition ? "visible" : "hidden" }} onPointerDown={(event) => event.stopPropagation()}>
          <button type="button" role="menuitem" onClick={() => runMenu("keyframe")}>Insert Keyframe<kbd>F6</kbd></button>
          <button type="button" role="menuitem" onClick={() => runMenu("blank")}>Insert Blank Keyframe<kbd>F7</kbd></button>
          <button type="button" role="menuitem" onClick={() => runMenu("insert-frame")}>Insert Frame<kbd>F5</kbd></button>
          <button type="button" role="menuitem" onClick={() => runMenu("remove-frames")}>Remove Frames<kbd>⇧F5</kbd></button>
          <button type="button" role="menuitem" disabled={!menuHasKeyframe} onClick={() => runMenu("clear-keyframe")}>Clear Keyframe<kbd>⇧F6</kbd></button>
          <span className="cb-frame-menu-sep" aria-hidden="true" />
          <button type="button" role="menuitem" disabled={!menuCanTween} onClick={() => runMenu("tween")}>Create Tween<kbd>⇧M</kbd></button>
          <button type="button" role="menuitem" disabled={!menuCanShapeTween} onClick={() => runMenu("shape-tween")}
            title="The drawing turns into the next keyframe's drawing (a keyframe is added at the end when there is none)">Create Shape Tween</button>
          <button type="button" role="menuitem" disabled={!menuCanRemoveTween} onClick={() => runMenu("remove-tween")}>Remove Tween<kbd>⌥⇧M</kbd></button>
          <span className="cb-frame-menu-sep" aria-hidden="true" />
          <button type="button" role="menuitem" disabled={!onMergeLayers || menu.layerIds.length < 2}
            onClick={() => { onMergeLayers?.(menu.layerIds); setMenu(null); }} title="Put the selected layers' objects on one layer">Merge Layers<kbd>⇧⌘M</kbd></button>
          <button type="button" role="menuitem" disabled={!onSplitLayers || !menu.layerIds.some((id) => (layerMemberCounts[id] || 1) > 1)}
            onClick={() => { onSplitLayers?.(menu.layerIds); setMenu(null); }} title="Each object of these layers on a layer of its own">Distribute to Layers<kbd>⇧⌘D</kbd></button>
          <span className="cb-frame-menu-sep" aria-hidden="true" />
          <button type="button" role="menuitem" disabled={!onRenameLayer || menu.layerIds.length !== 1}
            onClick={() => { setRenaming(menu.layerIds[0]); setMenu(null); }}>Rename Layer…<kbd>double-click</kbd></button>
        </div>
      )}
    </section>
  );
}
