"use client";

/**
 * A pose's timeline in the scene's own timeline panel (C4d-2: one timeline): the pose open inside a character shows its layers in
 * components/Timeline.tsx, as the scene's layers are shown, and the panel's commands run on the pose. It takes PoseTimelineProps
 * (components/poseTimelineParts; the native pose editor and the older player pose view pass them) and turns the symbol's layers (as arranged: order, folders, names,
 * hidden, locked, deleted) into the panel's rows: keyframes, blank keyframes, held frames, classic and shape tweens with their ease,
 * labels and sounds, folders that open and close, masked and guided layers indented under their mask or guide.
 */
import { useEffect, useMemo, useRef, useState } from "react";
// The panel counts time in the scene's frames: one of them is one frame of the pose.
import { sceneFps as FPS } from "@/lib/frameRate";
import Timeline, { EaseControl, selectionLayerIds, type FrameOp, type FrameSelection, type PoseActions, type PoseSpan, type TimelineLayer } from "./Timeline";
import { PoseLibraryPictures, ValueField, type FlaFrame, type FlaLayer, type PoseTimelineProps } from "./poseTimelineParts";
import { useTimelineHead } from "./TimelineHead";
import { addLayer, descendants, EXTRA_BASE, layerRows, lockedTogether, moveLayers, toggled } from "@/lib/symbolLayers";
import { fileAnchors, isUnchanged, moveAnchor } from "@/lib/symbolKeys";
import { stablePanel } from "@/lib/stablePanel";
import type { SymbolValueKey } from "@/types";

type Props = PoseTimelineProps;

const idOf = (index: number) => `L${index}`;
const indexOf = (id: string) => Number(id.slice(1));
const short = (name: string) => name.split("/").pop() || name;
/** The file's ease as the Ease box shows it: the .fla stores −100 for a tween that ends slowly (ease out 100). */
const easeValue = (ease: FlaFrame["ease"]) => (typeof ease === "number" ? -ease : 0);
const valueText = (value: number) => (value < 0 ? `ease in ${-value}` : `ease out ${value}`);
const easeText = (ease: FlaFrame["ease"]) =>
  ease == null ? "" : ease === "custom" ? "custom ease" : typeof ease === "number" ? valueText(easeValue(ease)) : `ease ${ease}`;
const holds = (frame: FlaFrame) => [
  ...(frame.symbols || []).map((symbol) => short(symbol.name)),
  ...(frame.shapes ? [`${frame.shapes} shape${frame.shapes > 1 ? "s" : ""}`] : []),
  ...(frame.texts ? [`${frame.texts} text`] : []),
  ...(frame.bitmaps ? [`${frame.bitmaps} bitmap${frame.bitmaps > 1 ? "s" : ""}`] : []),
  ...(frame.sound ? [`sound ${frame.sound}`] : []),
].join(", ");
const ToolSvg = ({ d, children }: { d?: string; children?: React.ReactNode }) => (
  <svg viewBox="0 0 16 16" aria-hidden="true">{d ? <path d={d} fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" /> : children}</svg>
);

function PoseTimelineView(props: Props) {
  const { crumbs, layerTitles, symbol, frame, playing, layerEdit, onLayerEdit, onDuplicateLayers, onListLibrary, onAddSymbol, onAddPicture, onUploadPicture, onNotice,
    editable, keyValues, pickedProp, pickedProps, pickedLayers, onPickLayers, onFrameOp, canPaste, shapeTweens, onSelectLayer, onSelectKey, onSetValue, onSeek, onPlay,
    onCrumb, onStepInto, onSetEase, onPreviewEase, onSetKeys, onCopyKey } = props;
  const [head, changeHead] = useTimelineHead();
  const [closed, setClosed] = useState<Set<number>>(new Set());
  const [frameSel, setFrameSel] = useState<FrameSelection>(null);
  // The pose editor's Edit multiple frames ("Selected frames") hears which frames are selected here.
  useEffect(() => {
    const range = frameSel ? { from: Math.min(frameSel.from, frameSel.to), to: Math.max(frameSel.from, frameSel.to) } : null;
    window.dispatchEvent(new CustomEvent("cb-pose-frames", { detail: range }));
  }, [frameSel]);
  const [layerSel, setLayerSel] = useState<number | null>(null);
  const [layerPick, setLayerPick] = useState<number[]>([]);
  const [keySel, setKeySel] = useState<{ layer: number; frame: number } | null>(null);
  const [libMenu, setLibMenu] = useState<{ x: number; y: number } | null>(null);
  const [libNames, setLibNames] = useState<string[]>([]);
  const [libFilter, setLibFilter] = useState("");
  const last = Math.max(0, symbol.frames - 1);

  // ---- The rows: the layers as arranged, with their folder depth; a closed folder hides what is in it.
  const viewRows = useMemo(() => layerRows(symbol.layers, layerEdit), [symbol.layers, layerEdit]);
  const layerAt = (id: number): FlaLayer | undefined => (id < EXTRA_BASE ? symbol.layers[id] : viewRows.find((row) => row.id === id)?.layer);
  const hiddenSet = new Set(layerEdit?.hidden || []), lockedSet = new Set(layerEdit?.locked || []);
  const parentById = new Map(viewRows.map((row) => [row.id, row.parent] as const));
  const typeById = new Map(viewRows.map((row) => [row.id, row.type] as const));
  const hiddenByFolder = (index: number) => {
    for (let parent = parentById.get(index) ?? null; parent != null; parent = parentById.get(parent) ?? null) if (hiddenSet.has(parent)) return true;
    return false;
  };
  const lit = new Set(pickedProps || (pickedProp ? [pickedProp] : []));
  const litLayers = new Set(pickedLayers || []);
  // A part picked on the stage inside a closed folder opens the folder, so its row shows (Animate).
  const pickedLayersKey = (pickedLayers || []).join(",");
  useEffect(() => {
    if (!pickedLayersKey) return;
    const opens = new Set<number>();
    for (const id of pickedLayersKey.split(",").map(Number)) for (let parent = parentById.get(id) ?? null, n = 0; parent != null && n < 20; parent = parentById.get(parent) ?? null, n++) opens.add(parent);
    if (![...opens].some((id) => closed.has(id))) return;
    setClosed((current) => new Set([...current].filter((id) => !opens.has(id))));
  }, [pickedLayersKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const rows = viewRows.map((row) => {
    let depth = 0, folded = false;
    for (let parent = row.parent; parent != null && depth < 20; parent = parentById.get(parent) ?? null) {
      if (typeById.get(parent) === "folder") { depth += 1; if (closed.has(parent)) folded = true; }
    }
    if (row.parent != null && ["mask", "guide"].includes(typeById.get(row.parent) || "")) depth += 1;
    return { ...row, depth, folded };
  }).filter((row) => !row.folded);
  const layers: TimelineLayer[] = rows.map((row) => {
    const layer = row.layer, folder = layer.type === "folder";
    const easeable = (frame: FlaFrame) => (frame.tween === "shape" ? Boolean(shapeTweens) : (frame.tween === "classic" || frame.tween === "motion") && Boolean(layer.props?.length));
    const spans: PoseSpan[] = folder ? [] : layer.frames.map((item) => {
      const kind = item.tween === "classic" || item.tween === "motion" ? "classic" : item.tween === "shape" ? "shape" : item.blank ? "blank" : "frames";
      const info = `Frame ${item.i + 1}${item.d > 1 ? `–${item.i + item.d}` : ""}${item.tween ? ` · ${item.tween === "shape" ? "shape" : "classic"} tween${item.ease != null ? `, ${easeText(item.ease)}` : ""}` : ""}${item.blank ? " · blank keyframe" : holds(item) ? ` · ${holds(item)}` : ""}${item.symbols?.some((s) => s.js) ? " · double-click to step inside" : ""}`;
      return { i: item.i, d: item.d, kind, info, ...(item.tween && easeable(item) ? { ease: easeValue(item.ease) } : {}), ...(item.label ? { label: item.label } : {}), ...(item.sound ? { sound: item.sound } : {}), ...(item.symbols?.some((s) => s.js) ? { enter: true } : {}) };
    });
    const gone = (layerEdit?.deletedProps || []).filter((prop) => (layer.props || []).includes(prop));
    return {
      id: idOf(row.id), type: "drawing", name: layerTitles?.[row.id] ?? row.name, x: 0, y: 0,
      hidden: hiddenSet.has(row.id), locked: lockedSet.has(row.id),
      poseRow: {
        kind: layer.type, depth: row.depth, open: !closed.has(row.id), spans,
        lit: layerPick.includes(row.id) || litLayers.has(row.id) || Boolean(layer.props?.some((prop) => lit.has(prop))),
        dimmed: hiddenByFolder(row.id),
        ...(layer.color ? { color: layer.color } : {}),
        ...(keySel?.layer === row.id ? { chosen: keySel.frame } : {}),
        ...(gone.length ? { restore: { count: gone.length, label: `${gone.length} ${gone.length === 1 ? "shape" : "shapes"} of this layer removed with Delete: click to bring ${gone.length === 1 ? "it" : "them"} back` } } : {}),
      },
    };
  });
  // The panel lists the bottom layer first (as the scene's layers are kept); the pose lists its top layer first.
  const bottomFirst = useMemo(() => [...layers].reverse(), [JSON.stringify(layers)]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- Layers
  const pickLayers = (ids: number[], main: number | null) => {
    setLayerPick(ids);
    setLayerSel(main);
    if (ids.length > 1 && onPickLayers) onPickLayers(ids);
    else onSelectLayer(ids.length && main != null && typeById.get(main) !== "folder" ? main : null);
  };
  const idsFor = (index: number) => (layerPick.includes(index) ? layerPick : [index]);
  const deleteLayers = (picked: number[]) => {
    if (!picked.length) return;
    if (picked.some((id) => lockedTogether(symbol.layers, layerEdit, id))) { onNotice?.("A mask and the layers it masks go together: delete them as a block."); return; }
    const all = new Set<number>(picked);
    picked.forEach((id) => descendants(symbol.layers, layerEdit, id).forEach((below) => all.add(below)));
    onLayerEdit((current) => ({ ...current, deleted: [...new Set([...(current.deleted || []), ...all])] }));
    setLayerPick([]);
    setLayerSel(null);
    onSelectLayer(null);
  };
  const renameLayer = (id: number, value: string) => {
    const text = value.trim(), fileName = id < EXTRA_BASE ? symbol.layers[id]?.name || "" : "";
    onLayerEdit((current) => {
      const names = { ...(current.names || {}) };
      if (!text || (text === fileName && id < EXTRA_BASE)) delete names[String(id)]; else names[String(id)] = text;
      const extras = id >= EXTRA_BASE ? (current.extras || []).map((extra) => (extra.id === id && text ? { ...extra, name: text } : extra)) : current.extras;
      return { ...current, names, extras };
    });
  };

  // ---- Frames: a click picks the layer's part on the stage and the keyframe (its ease and opacity in the head); the playhead goes there.
  const selectFrames = (sel: FrameSelection) => {
    setFrameSel(sel);
    if (!sel) return;
    const ids = selectionLayerIds(sel).map(indexOf);
    if (ids.length > 1) { onPickLayers?.(ids); return; }
    if (sel.from !== sel.to) return;
    const index = ids[0], layer = layerAt(index);
    onSeek(Math.max(0, sel.from)); // a frame past the pose's end too (Animate: the playhead stands there, nothing shown)
    if (!layer || layer.type === "folder") return;
    setLayerSel(index);
    setLayerPick([index]);
    onSelectLayer(index);
    const key = layer.frames.find((item) => sel.from >= item.i && sel.from < item.i + item.d);
    setKeySel(key ? { layer: index, frame: key.i } : null);
    onSelectKey(index, key ? key.i : null);
  };
  const runOp = (op: FrameOp, sel: { layers: number[]; from: number; to: number }, by?: number) => {
    const done = onFrameOp(op, sel, by);
    if (op === "remove-frames" && sel.to >= last) setFrameSel(null);
    return done;
  };
  const moveKey = (index: number, from: number, to: number) => {
    const layer = layerAt(index);
    if (!layer || !editable?.[index] || lockedSet.has(index)) return;
    const anchors = fileAnchors(layer), k = anchors.findIndex((anchor, n) => n < anchors.length - 1 && anchor[1] === from);
    // The first keyframe dragged later leaves a blank keyframe on frame 1 (Animate): the frame commands do that, the key list can't.
    if (k === 0 && to > from) { void runOp("move", { layers: [index], from, to: from }, to - from); return; }
    if (k <= 0) return;
    const next = moveAnchor(anchors, k, to);
    if (next) onSetKeys(index, isUnchanged(layer, next) ? null : next);
  };
  const pose: PoseActions = {
    canPaste, shapeTweens: Boolean(shapeTweens), picked: layerPick.map(idOf),
    onOp: (op, ids, from, to) => void runOp(op, { layers: ids.map(indexOf), from, to }),
    onMoveFrames: (ids, from, to, shift, copyTo) => {
      const sel = { layers: ids.map(indexOf), from, to };
      if (copyTo) void (async () => { await runOp("copy", sel); await runOp("paste", { layers: copyTo.map(indexOf), from: from + shift, to: to + shift }); })();
      else void runOp("move", sel, shift);
    },
    onCopyKeyframe: (fromId, fromFrame, toId, toFrame) => {
      const from = indexOf(fromId), layer = layerAt(from), key = layer?.frames.find((item) => fromFrame >= item.i && fromFrame < item.i + item.d);
      if (key) onCopyKey?.(from, key.i, indexOf(toId), toFrame);
    },
    onFold: (id) => setClosed((current) => { const next = new Set(current), index = indexOf(id); if (next.has(index)) next.delete(index); else next.add(index); return next; }),
    onMoveLayers: (ids, targetId, where) => {
      const next = moveLayers(symbol.layers, layerEdit, ids.map(indexOf), indexOf(targetId), where);
      if (!next) onNotice?.("A mask and the layers it masks stay together: they can't be moved, or dropped into, one by one.");
      else onLayerEdit(() => next);
    },
    onStepInto: (id, at) => {
      const index = indexOf(id), key = layerAt(index)?.frames.find((item) => at >= item.i && at < item.i + item.d);
      const target = key?.symbols?.find((item) => item.js);
      if (target?.js) onStepInto(index, at, target.js);
    },
    onRestore: (id) => {
      const layer = layerAt(indexOf(id));
      const gone = (layerEdit?.deletedProps || []).filter((prop) => (layer?.props || []).includes(prop));
      onLayerEdit((current) => ({ ...current, deletedProps: (current.deletedProps || []).filter((prop) => !gone.includes(prop)) }));
    },
    onEase: (id, at, value) => { const index = indexOf(id), key = layerAt(index)?.frames.find((item) => item.i === at); if (key) onSetEase(index, key, value); },
  };

  // ---- Animate's frame shortcuts while frames are selected: F5 / ⇧F5 insert / remove frames, F6 / ⇧F6 insert / clear a keyframe, F7 a blank
  // keyframe, Delete clears the selected keyframes' drawing, ⌘C / ⌘V (⌥⌘C / ⌥⌘X / ⌥⌘V) copy, paste (in place with ⇧), cut.
  // Nothing selected on the timeline (a part picked on the stage instead): F5 / F6 / F7 work on the picked parts' layers at the playhead,
  // as Animate's do on the current layer.
  const pickedRows = layers.filter((layer) => layer.poseRow?.lit && !layer.locked && layer.poseRow.kind !== "folder").map((layer) => indexOf(layer.id));
  const keysRef = useRef({ frameSel, runOp, pickedRows, frame });
  keysRef.current = { frameSel, runOp, pickedRows, frame };
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null, tag = target?.tagName?.toLowerCase();
      if (tag === "input" || tag === "textarea" || tag === "select" || target?.isContentEditable) return;
      const sel = keysRef.current.frameSel;
      if (!sel) {
        const { pickedRows: rows, frame: at } = keysRef.current;
        if (!rows.length || event.metaKey || event.ctrlKey || event.altKey || !/^F[567]$/.test(event.key)) return;
        const op: FrameOp = event.key === "F5" ? (event.shiftKey ? "remove-frames" : "insert-frame") : event.key === "F6" ? (event.shiftKey ? "clear-keyframe" : "insert-keyframe") : "blank-keyframe";
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        void keysRef.current.runOp(op, { layers: rows, from: at, to: at });
        return;
      }
      const command = event.metaKey || event.ctrlKey;
      let op: FrameOp | null = null;
      if (event.key === "F5") op = event.shiftKey ? "remove-frames" : "insert-frame";
      else if (event.key === "F6") op = event.shiftKey ? "clear-keyframe" : "insert-keyframe";
      else if (event.key === "F7") op = "blank-keyframe";
      else if ((event.key === "Delete" || event.key === "Backspace") && !command) op = "delete-drawing";
      else if (command && !event.altKey && !event.shiftKey && event.code === "KeyC") op = "copy";
      else if (command && !event.altKey && event.code === "KeyV") op = event.shiftKey ? "paste-place" : "paste";
      else if (command && event.altKey && event.code === "KeyC") op = "copy";
      else if (command && event.altKey && event.code === "KeyX") op = "cut";
      else if (command && event.altKey && event.code === "KeyV") op = "paste";
      if (!op) return;
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      void keysRef.current.runOp(op, { layers: selectionLayerIds(sel).map(indexOf), from: sel.from, to: sel.to });
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);
  // Animate's , and . : the playhead steps one frame back / forward and stops there.
  const stepRef = useRef({ frame, last, playing, onSeek, onPlay });
  stepRef.current = { frame, last, playing, onSeek, onPlay };
  useEffect(() => {
    const onStep = (event: KeyboardEvent) => {
      if ((event.key !== "," && event.key !== ".") || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null, tag = target?.tagName?.toLowerCase();
      if (tag === "input" || tag === "textarea" || tag === "select" || target?.isContentEditable) return;
      const now = stepRef.current;
      event.preventDefault();
      event.stopPropagation();
      if (now.playing) now.onPlay();
      now.onSeek(Math.max(0, Math.min(now.last, now.frame + (event.key === "," ? -1 : 1))));
    };
    window.addEventListener("keydown", onStep, true);
    return () => window.removeEventListener("keydown", onStep, true);
  }, []);

  // ---- The head: the picked keyframe's ease (a tween) and opacity.
  const picked = keySel ? layerAt(keySel.layer) : undefined;
  const pickedKey = picked?.frames.find((item) => item.i === keySel?.frame);
  const pickedEase = Boolean(pickedKey?.tween && (pickedKey.tween === "shape" ? shapeTweens : picked?.props?.length));
  const values = keySel && keyValues && keyValues.layer === keySel.layer && keyValues.frame === keySel.frame ? keyValues.values : null;
  const round = (value: number, digits: number) => Math.round(value * 10 ** digits) / 10 ** digits;
  const headExtra = keySel && picked && pickedKey && (pickedEase || values) ? (
    <div className="cb-symbol-ease">
      <span className="cb-symbol-ease-where" title={picked.name}>{picked.name} · {pickedKey.i + 1}–{pickedKey.i + pickedKey.d}</span>
      {pickedEase && <>
        <span className="cb-symbol-ease-label">Ease</span>
        <EaseControl key={`${keySel.layer}:${pickedKey.i}`} value={easeValue(pickedKey.ease)} onCommit={(value) => onSetEase(keySel.layer, pickedKey, value)} onPreview={(value) => onPreviewEase(keySel.layer, pickedKey, value)} />
        {typeof pickedKey.ease === "string" && <span className="cb-symbol-ease-custom">{easeText(pickedKey.ease)}</span>}
      </>}
      {values && <ValueField label="Opacity" unit="%" value={round((values.alpha ?? 1) * 100, 1)} decimals={0} min={0} max={100}
        onChange={(v) => onSetValue(keySel.layer, keySel.frame, { alpha: round(v / 100, 3) } as Partial<Record<SymbolValueKey, number>>)} />}
    </div>
  ) : null;

  // ---- The layer tools: new layer, from the library, duplicate, new folder, hide, lock, delete, reset.
  const target = layerPick.length ? layerPick : layerSel != null ? [layerSel] : [];
  const anyHidden = target.some((id) => hiddenSet.has(id)), anyLocked = target.some((id) => lockedSet.has(id));
  const layerTools = (
    <>
      <button type="button" title="New layer (an empty one, above the layer picked)" aria-label="New layer" onClick={() => onLayerEdit((current) => addLayer(symbol.layers, current, "normal", layerSel))}><ToolSvg d="M8 2.5v11M2.5 8h11" /></button>
      {onAddSymbol && onListLibrary && <button type="button" title="New layer from the library (a symbol of this pose, placed in the middle of the stage)" aria-label="New layer from library" onClick={(event) => {
        const box = event.currentTarget.getBoundingClientRect();
        setLibMenu((open) => (open ? null : { x: box.left, y: box.bottom + 4 }));
        setLibFilter("");
        void onListLibrary().then(setLibNames);
      }}><ToolSvg><rect x="2.5" y="3" width="8" height="10" rx="1.2" fill="none" stroke="currentColor" strokeWidth="1.3" /><path d="M13 5.5v5M10.5 8h5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" /></ToolSvg></button>}
      {onDuplicateLayers && <button type="button" title="Duplicate layer (a copy of the picked layers, just above them)" aria-label="Duplicate layer" disabled={!target.length} onClick={() => onDuplicateLayers(target)}><ToolSvg><rect x="5" y="5" width="8" height="8" rx="1.2" fill="none" stroke="currentColor" strokeWidth="1.3" /><path d="M3 10.5V4a1 1 0 0 1 1-1h6.5" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" /></ToolSvg></button>}
      <button type="button" title="New folder (drag layers into it)" aria-label="New folder" onClick={() => onLayerEdit((current) => addLayer(symbol.layers, current, "folder", layerSel))}><ToolSvg d="M2 3.6h4.3l1.5 1.8H14v7.2H2z" /></button>
      <button type="button" className={anyHidden ? "active" : ""} title="Hide / show the picked layers (saved with the character, also in exports)" aria-label="Hide layer" aria-pressed={anyHidden} disabled={!target.length}
        onClick={() => onLayerEdit((current) => ({ ...current, hidden: toggled(current.hidden, target) }))}><ToolSvg><path d="M1.5 8s2.4-4.3 6.5-4.3S14.5 8 14.5 8s-2.4 4.3-6.5 4.3S1.5 8 1.5 8z" fill="none" stroke="currentColor" strokeWidth="1.5" /><circle cx="8" cy="8" r="2" fill="currentColor" /><path d="M3 13.2 13 2.8" stroke="currentColor" strokeWidth="1.5" /></ToolSvg></button>
      <button type="button" className={anyLocked ? "active" : ""} title="Lock / unlock the picked layers: their parts and keyframes can't be edited" aria-label="Lock layer" aria-pressed={anyLocked} disabled={!target.length}
        onClick={() => onLayerEdit((current) => ({ ...current, locked: toggled(current.locked, target) }))}><ToolSvg><rect x="3.5" y="7" width="9" height="6.5" rx="1.2" fill="currentColor" /><path d="M5.5 7V5.2a2.5 2.5 0 0 1 5 0V7" fill="none" stroke="currentColor" strokeWidth="1.4" /></ToolSvg></button>
      <button type="button" title="Delete the picked layers (Undo brings them back)" aria-label="Delete layer" disabled={!target.length} onClick={() => deleteLayers(target)}><ToolSvg d="M3.5 4.5h9M6.5 4.5V3h3v1.5M5 4.5l.5 8.5h5l.5-8.5" /></button>
      {layerEdit && <button type="button" title="Put the layers back as the .fla has them" aria-label="Reset layers" onClick={() => onLayerEdit(() => null)}>↺</button>}
    </>
  );

  return (
    <>
      <Timeline
        scenes={[]} activeId="" onSelect={() => {}} onAdd={() => {}}
        layers={bottomFirst}
        selectedObjectId={layerSel != null ? idOf(layerSel) : null}
        isPlaying={playing}
        playhead={frame / FPS}
        activeDuration={Math.max(1, symbol.frames) / FPS}
        onSelectLayer={(id) => pickLayers([indexOf(id)], indexOf(id))}
        onSelectLayers={(ids) => pickLayers(ids.map(indexOf), indexOf(ids[ids.length - 1]))}
        onPlay={onPlay}
        onSeek={(seconds) => onSeek(Math.max(0, Math.round(seconds * FPS)))}
        onDeleteLayer={(id) => deleteLayers(idsFor(indexOf(id)))}
        frameSelection={frameSel}
        onSelectFrames={selectFrames}
        onToggleLayerHidden={(id) => onLayerEdit((current) => ({ ...current, hidden: toggled(current.hidden, idsFor(indexOf(id))) }))}
        onToggleLayerLocked={(id) => onLayerEdit((current) => ({ ...current, locked: toggled(current.locked, idsFor(indexOf(id))) }))}
        onSoloLayer={(id) => {
          // ⌥-click an eye: only this layer shows (again: every layer shows).
          const index = indexOf(id), others = viewRows.filter((row) => row.id !== index && row.type !== "folder").map((row) => row.id);
          const solo = !hiddenSet.has(index) && others.every((other) => hiddenSet.has(other));
          onLayerEdit((current) => ({ ...current, hidden: solo ? [] : others }));
        }}
        onRenameObject={(id, name) => renameLayer(indexOf(id), name)}
        onRenameLayer={(id, name) => renameLayer(indexOf(id), name)}
        onMoveKeyframe={(id, from, to) => moveKey(indexOf(id), from, to)}
        head={head}
        onHeadChange={changeHead}
        crumbs={{ items: crumbs, title: symbol.name, onCrumb }}
        headExtra={headExtra}
        counter={<span className="cb-symbol-counter">{frame + 1} / {symbol.frames}</span>}
        layerTools={layerTools}
        labelFps={symbol.fps || FPS}
        pose={pose}
      />
      {libMenu && onAddSymbol && (
        <>
          <div className="cb-symbol-lib-shade" onPointerDown={() => setLibMenu(null)} />
          <div className="cb-frame-menu cb-symbol-lib" role="menu" style={{ left: libMenu.x, top: libMenu.y }}>
            <input autoFocus value={libFilter} onChange={(event) => setLibFilter(event.target.value)} placeholder="Find a symbol" onKeyDown={(event) => { if (event.key === "Escape") setLibMenu(null); event.stopPropagation(); }} />
            <div className="cb-symbol-lib-list">
              {libNames.filter((name) => name.toLowerCase().includes(libFilter.toLowerCase())).map((name) => (
                <button key={name} type="button" role="menuitem" onClick={() => { setLibMenu(null); onAddSymbol(name, layerSel); }}>{name}</button>
              ))}
              {!libNames.length && <span className="cb-symbol-lib-empty">No symbols in this pose&apos;s library.</span>}
            </div>
            {onUploadPicture && (
              <label className="cb-symbol-lib-upload">
                Upload a picture…
                <input type="file" accept="image/*" hidden onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) { setLibMenu(null); onUploadPicture(file, layerSel); } }} />
              </label>
            )}
            {onAddPicture && <PoseLibraryPictures filter={libFilter} onPick={(item) => { setLibMenu(null); onAddPicture(item, layerSel); }} />}
          </div>
        </>
      )}
    </>
  );
}

/** Drawn again only when what it shows changes (the native pose editor redraws on every pan and zoom of the scene's view). */
const PoseTimeline = stablePanel(PoseTimelineView, ["symbol"]);
export default PoseTimeline;
