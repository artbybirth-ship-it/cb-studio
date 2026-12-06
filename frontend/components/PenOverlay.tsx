"use client";

import { useEffect, useRef, useState } from "react";
import type { DrawAnchor, DrawPath, EditorObject } from "@/types";
import { AI_BLUE, CURSORS, type CursorKind, type OverlayInput } from "@/lib/drawCursors";
import { PENCIL_DEFAULTS, pencilRecorder, type PencilReach } from "@/lib/pencilOptions";
import { closeFitted, continuePath, convertAnchor, cornerAnchor, deleteAnchor, dragBox, dragOutHandle, dragSegment, hasHandles, segmentEnds, drawingToWorld, fitCurve, hitAnchor, hitSegment, insertAnchor, isEndAnchor, pathD, reshapePath, reversePath, smoothAdd, smoothResult, smoothStart, worldToDrawing, type Pt, type SmoothDrag } from "@/lib/drawing";

export type PenMode = "pen" | "add" | "delete" | "convert" | "pencil" | "circle" | "rect" | "polygon" | "star" | "grid" | "line" | "direct";
/** The Shapes tools (Circle, Rectangle, Polygon, Star, Rectangle Grid, Line): a drag draws a shape in a box. */
export const isShapeMode = (mode: PenMode | null) => mode === "circle" || mode === "rect" || mode === "polygon" || mode === "star" || mode === "grid" || mode === "line";
/** How a Shapes-tool drag becomes its box: from the press to the pointer, with Shift and Option held or not. */
export type ShapeDrag = (start: Pt, world: Pt, shift: boolean, alt: boolean) => ShapeBox;
export type ShapeBox = { x0: number; y0: number; x1: number; y1: number };



type Props = {
  mode: PenMode;
  width: number;
  height: number;
  /** Stage zoom, so handles keep their size on screen. */
  zoom: number;
  clientToWorld: (clientX: number, clientY: number) => Pt;
  drawings: EditorObject[];
  selectedId: string | null;
  strokeColor: string;
  strokeWidth: number;
  /** Pencil smoothness 0-100 (how far the curve may stray from the freehand line). */
  smooth?: number;
  /** Pencil Tool Options: closing and editing distances (screen px). */
  pencil?: PencilReach;
  onSelect: (id: string) => void;
  onMode: (mode: PenMode) => void;
  /** The finished path of the Pen tool (stage coordinates): one new drawing layer, one undo step. */
  onCreate: (anchors: DrawAnchor[], closed: boolean) => void;
  /** An edit of a drawing's paths (null: the last point was deleted, so the layer goes), one undo step. */
  onEdit: (id: string, paths: DrawPath[] | null) => void;
  /** While dragging: the paths to show for this layer instead of the saved ones. */
  onLive: (live: { id: string; paths: DrawPath[] } | null) => void;
  /** Circle: the paths for a dragged box (stage coordinates), shown while dragging. */
  shapePaths?: (box: ShapeBox) => DrawPath[];
  /** Circle: the dragged box when let go (one new drawing layer). */
  onShape?: (box: ShapeBox) => void;
  /** How a drag makes the box (default: Shift = square, Option = from the centre); the Line and Polygon / Star tools have their own. */
  shapeDrag?: ShapeDrag;
  /** Circle: a click on the empty canvas (no drag) — the size box opens there; Option: centred on it. */
  onShapeClick?: (at: Pt, fromCentre: boolean) => void;
  fillColor?: string;
  /** The Brush tool (it paints through the pencil mode): a crosshair, not the pencil cursor. */
  brush?: boolean;
  /** ⌘ held: Direct Selection lies over this layer for the moment (the path being drawn is kept). */
  inactive?: boolean;
  /** Fed from outside (inside a pose): the layer does not catch the pointer; its handlers go here, and its cursor to onCursor. */
  inputRef?: React.MutableRefObject<OverlayInput | null>;
  onCursor?: (cursor: string) => void;
  /** Inside a pose: the line Alt smooths (the drawn shape picked there), as the Pencil and Brush otherwise smooth the selected drawing. */
  smoothTarget?: EditorObject | null;
};

type Drag =
  | { kind: "new"; index: number }
  /** Closing the path on its first point: a drag pulls that point's handles (the closing curve) before it closes on release. */
  | { kind: "close"; origin: DrawAnchor; moved: boolean }
  | { kind: "stroke"; origin: "free" | "continue" | "reshape" | "select"; id?: string; pathIndex?: number; index?: number }
  | { kind: "anchor"; id: string; pathIndex: number; index: number; start: Pt; origin: DrawAnchor; moved: boolean }
  | { kind: "handle"; id: string; pathIndex: number; index: number; side: "in" | "out" }
  | { kind: "pull"; id: string; pathIndex: number; index: number; start: Pt; moved: boolean }
  /** Convert Anchor: a drag on the line between two points bends it. */
  | { kind: "bend"; id: string; pathIndex: number; index: number; t: number; start: Pt; origin: DrawPath; moved: boolean }
  | { kind: "shape"; start: Pt; box: ShapeBox | null }
  /** Alt with the Pencil or the Brush: Illustrator's Smooth tool over the selected line (one SmoothDrag per path of it). */
  | { kind: "smooth"; id: string; item: EditorObject; drags: SmoothDrag[]; last: Pt; frame: number };

/** Samples per piece of the Pencil's live line (see strokeGroup). */
const LIVE_CHUNK = 128;
/** The pointer samples behind one move event: all of them where the browser keeps them (a tablet gives several per frame), else the event's own. */
const samplesOf = (event: React.PointerEvent<Element>): { clientX: number; clientY: number; timeStamp?: number }[] => {
  const native = event.nativeEvent as PointerEvent | undefined;
  const list = native?.getCoalescedEvents?.();
  return list && list.length ? list : [native ?? event];
};

/** The Pen tool's layer over the stage: draws the path being made, and edits the points of the selected drawing. */
export default function PenOverlay({ mode, width, height, zoom, clientToWorld, drawings, selectedId, strokeColor, strokeWidth, smooth = 50, pencil = PENCIL_DEFAULTS, onSelect, onMode, onCreate, onEdit, onLive, shapePaths, onShape, shapeDrag, onShapeClick, fillColor, brush = false, inactive = false, inputRef, onCursor, smoothTarget = null }: Props) {
  const [draft, setDraft] = useState<DrawAnchor[]>([]);
  const draftRef = useRef<DrawAnchor[]>([]);
  const drag = useRef<Drag | null>(null);
  const live = useRef<{ id: string; paths: DrawPath[] } | null>(null);
  const pxOf = (px: number) => px / Math.max(0.02, zoom);
  // Illustrator's sizes on screen: 5px points (hollow, or filled when selected), 5px handle dots, 1px lines.
  const grip = pxOf(2.5), dot = pxOf(2.6), hitRadius = pxOf(8);
  // Pencil Tool Options: how near the selected line a Pencil stroke must start to edit it (0 when editing is off).
  const editRadius = pencil.edit ? pxOf(Math.max(1, pencil.editWithin)) : 0;
  const [hover, setHover] = useState<CursorKind | null>(null);
  /** The press on the first point that closes the path is held: it is drawn closed, with that point's handles. */
  const [closing, setClosing] = useState(false);
  // The anchor last pressed on a finished drawing is the "selected" one: drawn as a filled box, the others hollow (Illustrator).
  const [selAnchor, setSelAnchor] = useState<{ id: string; pathIndex: number; index: number } | null>(null);
  const penFamily = mode === "pen" || mode === "add" || mode === "delete" || mode === "convert";
  /** Illustrator shows (and lets you drag) only the selected point's handles and the handles of the segments next to it. */
  const handleShown = (id: string, pathIndex: number, path: DrawPath, index: number, side: "in" | "out") => {
    if (!selAnchor || selAnchor.id !== id || selAnchor.pathIndex !== pathIndex) return false;
    const n = path.anchors.length, at = selAnchor.index;
    if (index === at) return true;
    const next = path.closed ? (at + 1) % n : at + 1, prev = path.closed ? (at - 1 + n) % n : at - 1;
    return (index === next && side === "in") || (index === prev && side === "out");
  };
  const hitShownHandle = (id: string, pathIndex: number, path: DrawPath, p: Pt, radius: number): { index: number; side: "in" | "out" } | null => {
    for (let i = 0; i < path.anchors.length; i += 1) {
      const a = path.anchors[i];
      if ((a.outX !== a.x || a.outY !== a.y) && handleShown(id, pathIndex, path, i, "out") && Math.hypot(a.outX - p.x, a.outY - p.y) <= radius) return { index: i, side: "out" };
      if ((a.inX !== a.x || a.inY !== a.y) && handleShown(id, pathIndex, path, i, "in") && Math.hypot(a.inX - p.x, a.inY - p.y) <= radius) return { index: i, side: "in" };
    }
    return null;
  };

  const setDraftNow = (next: DrawAnchor[]) => { draftRef.current = next; setDraft(next); };
  /** Points taken back with ⌘Z while drawing the path, for ⇧⌘Z (cleared when a new point is placed). */
  const redoPoints = useRef<DrawAnchor[]>([]);
  // A path being drawn owns ⌘Z (EditorShell leaves it alone while this is set).
  useEffect(() => {
    if (draft.length) document.body.dataset.cbPenDraft = "1";
    else delete document.body.dataset.cbPenDraft;
  }, [draft.length]);
  useEffect(() => () => { delete document.body.dataset.cbPenDraft; }, []);
  // Illustrator: ⌘Z while drawing a path takes back its last point (then the one before, down to no path); ⇧⌘Z puts it back.
  useEffect(() => {
    if (mode !== "pen") return;
    const key = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.key.toLowerCase() !== "z") return;
      if (!draftRef.current.length) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.shiftKey) {
        const back = redoPoints.current.pop();
        if (back) setDraftNow([...draftRef.current, back]);
        return;
      }
      const list = draftRef.current.slice();
      const gone = list.pop() as DrawAnchor;
      redoPoints.current.push(gone);
      // Carrying on an existing path: taking back past its own points leaves it as it was.
      if (cont.current && list.length < (JSON.parse(cont.current.before) as unknown[]).length) { cont.current = null; redoPoints.current = []; setDraftNow([]); return; }
      setDraftNow(list);
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [mode]);
  // A path carried on from an existing drawing (Pen) is written back into that drawing; otherwise it is a new layer.
  const cont = useRef<{ id: string; pathIndex: number; before: string } | null>(null);
  // The Pencil's live line, written straight into the page once per frame (no React render per pointer move). It is a run
  // of short SVG paths of LIVE_CHUNK samples: a finished piece is never touched again, so a long stroke costs no more per
  // frame than a short one (one path redrawn as a whole would be re-read in full every frame).
  const strokeGroup = useRef<SVGGElement | null>(null);
  const strokePiece = useRef<{ el: SVGPathElement; d: string; count: number } | null>(null);
  const strokeFrame = useRef(0);
  const paintStroke = () => {
    strokeFrame.current = 0;
    const piece = strokePiece.current;
    if (piece) piece.el.setAttribute("d", piece.d);
  };
  const queueStrokePaint = () => { if (!strokeFrame.current) strokeFrame.current = requestAnimationFrame(paintStroke); };
  const newPiece = (from: Pt) => {
    const el = document.createElementNS("http://www.w3.org/2000/svg", "path");
    strokeGroup.current?.appendChild(el);
    strokePiece.current = { el, d: `M${from.x} ${from.y}`, count: 1 };
  };
  const addToLine = (p: Pt) => {
    const piece = strokePiece.current;
    if (!piece) return;
    piece.d += ` L${p.x} ${p.y}`;
    piece.count += 1;
    if (piece.count >= LIVE_CHUNK) { piece.el.setAttribute("d", piece.d); newPiece(p); }
  };
  const clearLine = () => {
    if (strokeFrame.current) { cancelAnimationFrame(strokeFrame.current); strokeFrame.current = 0; }
    strokePiece.current = null;
    strokeGroup.current?.replaceChildren();
  };
  useEffect(() => () => { if (strokeFrame.current) cancelAnimationFrame(strokeFrame.current); }, []);
  const [shapeBox, setShapeBox] = useState<ShapeBox | null>(null);
  const lastPointer = useRef<{ world: Pt; shift: boolean; alt: boolean } | null>(null);
  /** Circle: the box of the drag so far (nothing until it has moved 3px on screen). */
  const sizeShape = (state: Extract<Drag, { kind: "shape" }>, world: Pt, shift: boolean, alt: boolean) => {
    if (!state.box && Math.hypot(world.x - state.start.x, world.y - state.start.y) < pxOf(3)) return;
    state.box = (shapeDrag || dragBox)(state.start, world, shift, alt);
    setShapeBox(state.box);
  };
  // Shift / Option pressed or let go while dragging changes the box at once (Animate).
  useEffect(() => {
    if (!isShapeMode(mode)) return;
    const key = (event: KeyboardEvent) => {
      const current = drag.current, last = lastPointer.current;
      if (event.key !== "Shift" && event.key !== "Alt") return;
      if (current?.kind !== "shape" || !last) return;
      sizeShape(current, last.world, event.shiftKey, event.altKey);
    };
    window.addEventListener("keydown", key);
    window.addEventListener("keyup", key);
    return () => { window.removeEventListener("keydown", key); window.removeEventListener("keyup", key); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);
  const strokeRef = useRef<Pt[]>([]);
  /** Record strokes: when each sample came (ms since the stroke began), beside strokeRef. */
  const strokeTimes = useRef<{ start: number; list: number[] }>({ start: 0, list: [] });
  const commit = (anchors: DrawAnchor[], closed: boolean) => {
    const carry = cont.current;
    cont.current = null;
    if (!carry) { onCreate(anchors, closed); return; }
    const item = drawings.find((entry) => entry.id === carry.id);
    if (!item || (!closed && JSON.stringify(anchors) === carry.before)) return;
    const local = anchors.map((a) => { const p = worldToDrawing(item, a), i = worldToDrawing(item, { x: a.inX, y: a.inY }), o = worldToDrawing(item, { x: a.outX, y: a.outY }); return { x: p.x, y: p.y, inX: i.x, inY: i.y, outX: o.x, outY: o.y }; });
    onEdit(item.id, (item.paths || []).map((path, i) => (i === carry.pathIndex ? { ...path, anchors: local, closed } : path)));
  };
  const commitRef = useRef(commit);
  commitRef.current = commit;
  const finish = (closed: boolean) => {
    const anchors = draftRef.current;
    setDraftNow([]);
    if (anchors.length >= 2) commit(anchors, closed);
    else cont.current = null;
  };
  const finishRef = useRef(finish);
  finishRef.current = finish;

  // + adds, - deletes, Shift+C converts anchors (Illustrator).
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const el = event.target as HTMLElement | null;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
      if (isShapeMode(mode)) return;
      if (mode === "pencil") { if (event.key.toLowerCase() === "p" && !event.shiftKey) { event.preventDefault(); onMode("pen"); } return; }
      if (event.key === "+" || event.key === "=") { event.preventDefault(); onMode("add"); }
      else if (event.key === "-" || event.key === "_") { event.preventDefault(); onMode("delete"); }
      else if (event.shiftKey && event.key.toLowerCase() === "c") { event.preventDefault(); onMode("convert"); }
      else if (event.key.toLowerCase() === "p" && !event.shiftKey) { event.preventDefault(); onMode("pen"); }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onMode, mode]);

  // Return / Escape ends the path; leaving the tool with a path half made keeps it too.
  useEffect(() => {
    if (mode !== "pen") return;
    const key = (event: KeyboardEvent) => {
      if (event.key !== "Enter" && event.key !== "Escape") return;
      if (!draftRef.current.length) return;
      event.preventDefault();
      event.stopPropagation();
      finishRef.current(false);
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [mode]);
  useEffect(() => () => { if (draftRef.current.length >= 2) commitRef.current(draftRef.current, false); draftRef.current = []; onLive(null); },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []);
  useEffect(() => { if (mode !== "pen" && draftRef.current.length) finishRef.current(false); }, [mode]);

  const target = drawings.find((item) => item.id === selectedId) || null;
  const livePaths = (item: EditorObject) => (live.current?.id === item.id ? live.current.paths : item.paths) || [];

  const setLive = (id: string, paths: DrawPath[]) => { live.current = { id, paths }; onLive({ id, paths }); };
  const endLive = (commit: boolean) => {
    const current = live.current;
    live.current = null;
    onLive(null);
    if (commit && current) onEdit(current.id, current.paths);
  };

  // ---- Alt with the Pencil or the Brush: Illustrator's Smooth tool. A drag along the selected line smooths the stretch it passes
  // over (12px either side on screen, fading out), as strongly as Pencil Tool Options' Fidelity says; the rest keeps its points.
  // Nothing selected: nothing happens (no new line). One undo step per drag.
  const [altHeld, setAltHeld] = useState(false);
  useEffect(() => {
    if (mode !== "pencil") { setAltHeld(false); return; }
    const key = (event: KeyboardEvent) => { if (event.key === "Alt") setAltHeld(event.type === "keydown"); };
    const lost = () => setAltHeld(false);
    window.addEventListener("keydown", key);
    window.addEventListener("keyup", key);
    window.addEventListener("blur", lost);
    return () => { window.removeEventListener("keydown", key); window.removeEventListener("keyup", key); window.removeEventListener("blur", lost); };
  }, [mode]);
  const smoothLevel = () => Math.round(Math.max(0, Math.min(100, smooth)) / 25);
  const smoothRadius = (item: EditorObject) => pxOf(12) / (item.scale || 1);
  const paintSmooth = () => {
    const current = drag.current;
    if (current?.kind !== "smooth") return;
    current.frame = 0;
    setLive(current.id, current.drags.map((entry) => smoothResult(entry, smoothRadius(current.item), smoothLevel())));
  };
  const pressSmooth = (world: Pt) => {
    const item = smoothTarget ?? drawings.find((entry) => entry.id === selectedId && !entry.locked) ?? null;
    if (!item) return;
    const paths = livePaths(item);
    if (!paths.length) return;
    const local = worldToDrawing(item, world);
    const drags = paths.map((path) => smoothStart(path, pxOf(1) / (item.scale || 1)));
    drags.forEach((entry) => smoothAdd(entry, local, local));
    drag.current = { kind: "smooth", id: item.id, item, drags, last: local, frame: 0 };
    paintSmooth();
  };
  const endSmooth = (current: Extract<Drag, { kind: "smooth" }>) => {
    if (current.frame) cancelAnimationFrame(current.frame);
    const result = current.drags.map((entry) => smoothResult(entry, smoothRadius(current.item), smoothLevel()));
    const changed = result.some((path, i) => path !== current.drags[i].path);
    if (changed) setLive(current.id, result);
    endLive(changed);
  };

  const anchorTool = mode === "add" || mode === "delete" || mode === "convert";
  /**
   * What an anchor tool would act on at `world` (Illustrator: any line, selected or not, at the first click): a shown handle
   * (Convert), then a point, then the line between two points; the selected drawing before the others.
   */
  const anchorHit = (world: Pt) => {
    const order = [...(target ? [target] : []), ...drawings.filter((item) => item.id !== target?.id && !item.locked)];
    const at = (item: EditorObject) => ({ local: worldToDrawing(item, world), radius: hitRadius / (item.scale || 1), paths: livePaths(item) });
    if (mode === "convert" && target) {
      const { local, radius, paths } = at(target);
      for (let pathIndex = 0; pathIndex < paths.length; pathIndex += 1) {
        const shown = hitShownHandle(target.id, pathIndex, paths[pathIndex], local, radius);
        if (shown) return { kind: "handle" as const, item: target, pathIndex, ...shown };
      }
    }
    if (mode !== "add") {
      for (const item of order) {
        const { local, radius, paths } = at(item);
        for (let pathIndex = 0; pathIndex < paths.length; pathIndex += 1) {
          const index = hitAnchor(paths[pathIndex], local, radius);
          if (index >= 0) return { kind: "point" as const, item, pathIndex, index, local };
        }
      }
    }
    for (const item of order) {
      const { local, radius, paths } = at(item);
      for (let pathIndex = 0; pathIndex < paths.length; pathIndex += 1) {
        // Add Anchor on a point already there does nothing.
        if (mode === "add" && hitAnchor(paths[pathIndex], local, radius) >= 0) return null;
        const spot = hitSegment(paths[pathIndex], local, radius);
        if (spot) return { kind: "line" as const, item, pathIndex, ...spot, local };
      }
    }
    return null;
  };
  /** A press with Add, Delete or Convert Anchor. */
  const pressAnchorTool = (world: Pt) => {
    const hit = anchorHit(world);
    if (!hit) return;
    const { item, pathIndex } = hit, paths = livePaths(item), path = paths[pathIndex];
    if (item.id !== selectedId) onSelect(item.id);
    if (hit.kind === "handle") { drag.current = { kind: "handle", id: item.id, pathIndex, index: hit.index, side: hit.side }; setHover("arrow"); setLive(item.id, paths); return; }
    if (hit.kind === "point") {
      if (mode === "delete") {
        setSelAnchor(null);
        const next = deleteAnchor(path, hit.index);
        const left = next ? paths.map((entry, i) => (i === pathIndex ? next : entry)) : paths.filter((_, i) => i !== pathIndex);
        onEdit(item.id, left.length ? left : null);
        return;
      }
      setSelAnchor({ id: item.id, pathIndex, index: hit.index });
      drag.current = { kind: "pull", id: item.id, pathIndex, index: hit.index, start: hit.local, moved: false };
      setLive(item.id, paths);
      return;
    }
    if (mode === "add") { onEdit(item.id, paths.map((entry, i) => (i === pathIndex ? insertAnchor(entry, hit.index, hit.t) : entry))); return; }
    if (mode === "convert") {
      // A straight stretch gets handles a third along, so that it can bend.
      const [i, j] = segmentEnds(path, hit.index);
      const a = path.anchors[i], b = path.anchors[j], straight = !hasHandles(a) && !hasHandles(b);
      const anchors = path.anchors.map((entry) => ({ ...entry }));
      if (straight) {
        anchors[i] = { ...anchors[i], outX: a.x + (b.x - a.x) / 3, outY: a.y + (b.y - a.y) / 3 };
        anchors[j] = { ...anchors[j], inX: b.x + (a.x - b.x) / 3, inY: b.y + (a.y - b.y) / 3 };
      }
      setSelAnchor({ id: item.id, pathIndex, index: i });
      drag.current = { kind: "bend", id: item.id, pathIndex, index: hit.index, t: hit.t, start: hit.local, origin: { ...path, anchors }, moved: false };
      setLive(item.id, paths);
    }
  };

  const press = (event: React.PointerEvent<Element>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const world = clientToWorld(event.clientX, event.clientY);
    (event.currentTarget as Element).setPointerCapture?.(event.pointerId);
    if (isShapeMode(mode)) { drag.current = { kind: "shape", start: world, box: null }; lastPointer.current = { world, shift: event.shiftKey, alt: event.altKey }; return; }
    if (mode === "pencil" && event.altKey) { pressSmooth(world); return; }

    // The path being made: a press on its first point closes it; any other press adds a point (drag pulls its handles).
    if (mode === "pen" && draftRef.current.length) {
      const list = draftRef.current;
      if (list.length === 1 && Math.hypot(list[0].x - world.x, list[0].y - world.y) <= hitRadius) {
        const first = list[0];
        setDraftNow([{ ...first, inX: first.x, inY: first.y }]);
        return;
      }
      if (list.length >= 2 && Math.hypot(list[0].x - world.x, list[0].y - world.y) <= hitRadius) { drag.current = { kind: "close", origin: { ...list[0] }, moved: false }; setClosing(true); return; }
      // A click on the point just placed (or the very first one) takes away its handle that no curve uses (Illustrator).
      const lastIndex = list.length - 1;
      if (Math.hypot(list[lastIndex].x - world.x, list[lastIndex].y - world.y) <= hitRadius) {
        const last = list[lastIndex];
        if (last.outX !== last.x || last.outY !== last.y) setDraftNow(list.map((item, i) => (i === lastIndex ? { ...item, outX: item.x, outY: item.y } : item)));
        return;
      }
      redoPoints.current = [];
      setDraftNow([...list, cornerAnchor(world.x, world.y)]);
      drag.current = { kind: "new", index: list.length };
      return;
    }

    if (anchorTool) { pressAnchorTool(world); return; }

    // The selected drawing: its handles and points first, then its line.
    if (target && (mode !== "pencil" || editRadius)) {
      const local = worldToDrawing(target, world);
      const paths = livePaths(target);
      // The Pencil edits the selected line from as near as its options say (Edit selected paths within).
      const reach = (mode === "pencil" ? editRadius : hitRadius) / (target.scale || 1);
      for (let pathIndex = 0; pathIndex < paths.length; pathIndex += 1) {
        const path = paths[pathIndex];
        const shown = penFamily ? hitShownHandle(target.id, pathIndex, path, local, hitRadius / (target.scale || 1)) : null;
        if (shown) { drag.current = { kind: "handle", id: target.id, pathIndex, index: shown.index, side: shown.side }; setHover("arrow"); setLive(target.id, paths); return; }
        const index = hitAnchor(path, local, reach);
        // The Pencil reshapes through a point in the middle of the line (its points are not shown); only an end point carries it on.
        if (index >= 0 && !(mode === "pencil" && !isEndAnchor(path, index))) {
          if (mode === "pencil") { beginStroke({ kind: "stroke", origin: "continue", id: target.id, pathIndex, index }, world); return; }
          // Pen over a point (Illustrator): a click deletes it, except an end point of an open path (the path carries on from it);
          // Option converts it, Command (the Direct Selection tool for a moment) selects and drags it.
          const penDeletes = mode === "pen" && !event.metaKey && !event.ctrlKey && !event.altKey && !isEndAnchor(path, index);
          if (penDeletes) { setSelAnchor(null); const next = deleteAnchor(path, index); onEdit(target.id, next ? paths.map((item, i) => (i === pathIndex ? next : item)) : null); return; }
          setSelAnchor({ id: target.id, pathIndex, index });
          if (mode === "pen" && event.altKey) { drag.current = { kind: "pull", id: target.id, pathIndex, index, start: local, moved: false }; setLive(target.id, paths); return; }
          setHover("arrow");
          drag.current = { kind: "anchor", id: target.id, pathIndex, index, start: local, origin: { ...path.anchors[index] }, moved: false };
          setLive(target.id, paths);
          return;
        }
        if (mode === "pencil" && hitSegment(path, local, reach)) { beginStroke({ kind: "stroke", origin: "reshape", id: target.id, pathIndex }, world); return; }
        if (mode === "pen") {
          const spot = hitSegment(path, local, hitRadius / (target.scale || 1));
          if (spot) { onEdit(target.id, paths.map((item, i) => (i === pathIndex ? insertAnchor(item, spot.index, spot.t) : item))); return; }
        }
      }
    }

    // Another drawing's line selects it.
    for (const item of drawings) {
      if (item.id === selectedId || item.locked) continue;
      const local = worldToDrawing(item, world);
      if ((item.paths || []).some((path) => hitSegment(path, local, hitRadius / (item.scale || 1)))) {
        if (mode === "pencil") { beginStroke({ kind: "stroke", origin: "select", id: item.id }, world); return; } // a click selects it, a drag draws
        onSelect(item.id);
        return;
      }
    }

    if (mode === "pencil") { beginStroke({ kind: "stroke", origin: "free" }, world); return; }
    if (mode === "pen") {
      redoPoints.current = [];
      setDraftNow([cornerAnchor(world.x, world.y)]);
      drag.current = { kind: "new", index: 0 };
    }
  };

  const beginStroke = (state: Extract<Drag, { kind: "stroke" }>, world: Pt) => {
    drag.current = state;
    strokeRef.current = [world];
    strokeTimes.current = { start: performance.now(), list: [0] };
    clearLine();
    newPiece(world);
    queueStrokePaint();
  };
  /** How far the fitted curve may stray from the freehand line: Smooth 0 hugs it, 100 is very smooth. */
  const tolerance = () => pxOf(0.6 + (Math.max(0, Math.min(100, smooth)) / 100) * 9);
  const endStroke = (state: Extract<Drag, { kind: "stroke" }>) => {
    const pts = strokeRef.current, times = strokeTimes.current.list;
    strokeRef.current = [];
    strokeTimes.current = { start: 0, list: [] };
    clearLine();
    const record = (anchors: DrawAnchor[], closed: boolean) => {
      if (!pencilRecorder.isOn()) return;
      const round = (n: number) => Math.round(n * 1000) / 1000;
      pencilRecorder.add({
        tool: brush ? "brush" : "pencil", origin: state.origin === "free" || state.origin === "select" ? "new" : state.origin, zoom, level: Math.round(smooth / 25), closed,
        points: pts.map((p, i) => [round(p.x), round(p.y), Math.round((times[i] ?? 0) * 10) / 10]), anchors, at: new Date().toISOString(),
      });
    };
    let length = 0;
    for (let i = 1; i < pts.length; i += 1) length += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    if (length < pxOf(3)) { if (state.origin === "select" && state.id) onSelect(state.id); return; }
    const item = state.id ? drawings.find((entry) => entry.id === state.id) : undefined;
    if (item && (state.origin === "continue" || state.origin === "reshape") && state.pathIndex != null) {
      const scale = item.scale || 1, paths = item.paths || [], path = paths[state.pathIndex];
      const local = pts.map((p) => worldToDrawing(item, p));
      const next = path ? (state.origin === "continue" ? continuePath(path, state.index ?? 0, local, tolerance() / scale, pxOf(1) / scale) : reshapePath(path, local, tolerance() / scale, (hitRadius * 2) / scale, pxOf(1) / scale)) : null;
      if (next) { record([], false); onEdit(item.id, paths.map((entry, i) => (i === state.pathIndex ? next : entry))); return; }
      if (state.origin === "continue") return;
    }
    // A new line; letting go near where it began closes it.
    const closed = pencil.close && Math.hypot(pts[0].x - pts[pts.length - 1].x, pts[0].y - pts[pts.length - 1].y) <= pxOf(Math.max(1, pencil.closeWithin)) && length > pxOf(24);
    const fitted = pts.slice();
    if (closed) fitted[fitted.length - 1] = { ...pts[0] };
    const anchors = fitCurve(fitted, tolerance(), { unit: pxOf(1), hooks: !closed });
    if (closed && anchors.length >= 3) { const ring = closeFitted(anchors); record(ring, true); onCreate(ring, true); }
    else if (anchors.length >= 2) { record(anchors, false); onCreate(anchors, false); }
  };

  /** Which of Illustrator's cursors the pointer shows here (nothing pressed). */
  const hoverAt = (world: Pt, alt: boolean, meta: boolean): CursorKind => {
    if (isShapeMode(mode)) return "crosshair";
    const near = (a: Pt) => Math.hypot(a.x - world.x, a.y - world.y) <= hitRadius;
    if (mode === "pencil") {
      if (brush) return "crosshair";
      if (target && editRadius) {
        const local = worldToDrawing(target, world), radius = editRadius / (target.scale || 1);
        // Near the selected line: drawing from an end carries it on, across it reshapes it (no new path: no sign).
        if (livePaths(target).some((path) => { const i = hitAnchor(path, local, radius); return (i >= 0 && isEndAnchor(path, i)) || hitSegment(path, local, radius); })) return "pencil";
      }
      return "pencil-new";
    }
    if (mode === "add") return "pen-add";
    if (mode === "delete") return "pen-delete";
    if (mode === "convert") { const hit = anchorHit(world); return hit?.kind === "handle" ? "arrow" : hit?.kind === "line" ? "direct-path" : "pen-convert"; }
    const list = draftRef.current;
    if (list.length) {
      if (list.length >= 2 && near(list[0])) return "pen-close";
      if (near(list[list.length - 1])) return "pen-convert";
      return "pen";
    }
    if (target) {
      const local = worldToDrawing(target, world), radius = hitRadius / (target.scale || 1);
      const paths = livePaths(target);
      for (let pathIndex = 0; pathIndex < paths.length; pathIndex += 1) {
        const path = paths[pathIndex];
        if (hitShownHandle(target.id, pathIndex, path, local, radius)) return "arrow";
        const index = hitAnchor(path, local, radius);
        if (index >= 0) return meta ? "arrow" : alt ? "pen-convert" : isEndAnchor(path, index) ? "pen-continue" : "pen-delete";
        if (hitSegment(path, local, radius)) return meta ? "arrow" : "pen-add";
      }
    }
    if (drawings.some((item) => item.id !== selectedId && !item.locked && (item.paths || []).some((path) => hitSegment(path, worldToDrawing(item, world), hitRadius / (item.scale || 1))))) return "arrow";
    return "pen-new";
  };
  useEffect(() => { setHover(null); }, [mode]);

  const move = (event: React.PointerEvent<Element>) => {
    const world = clientToWorld(event.clientX, event.clientY);
    const current = drag.current;
    if (!current) {
      if (mode === "pencil" && event.altKey !== altHeld) setAltHeld(event.altKey);
      const next = hoverAt(world, event.altKey, event.metaKey || event.ctrlKey); if (next !== hover) setHover(next); return;
    }
    if (current.kind === "smooth") {
      for (const sample of samplesOf(event)) {
        const p = worldToDrawing(current.item, sample === event.nativeEvent ? world : clientToWorld(sample.clientX, sample.clientY));
        current.drags.forEach((entry) => smoothAdd(entry, current.last, p));
        current.last = p;
      }
      if (!current.frame) current.frame = requestAnimationFrame(paintSmooth);
      return;
    }
    if (current.kind === "shape") { lastPointer.current = { world, shift: event.shiftKey, alt: event.altKey }; sizeShape(current, world, event.shiftKey, event.altKey); return; }
    if (current.kind === "stroke") {
      // Every sample the pen gave since the last event (a tablet gives several per frame), down to a quarter pixel apart.
      const list = strokeRef.current, near = pxOf(0.25);
      let added = false;
      for (const sample of samplesOf(event)) {
        const p = sample === event.nativeEvent ? world : clientToWorld(sample.clientX, sample.clientY);
        const last = list[list.length - 1];
        if (last && Math.hypot(p.x - last.x, p.y - last.y) < near) continue;
        list.push(p);
        strokeTimes.current.list.push((sample.timeStamp ?? performance.now()) - strokeTimes.current.start);
        addToLine(p);
        added = true;
      }
      if (added) queueStrokePaint();
      return;
    }
    if (current.kind === "close") {
      // Illustrator: dragging on the first point while closing shapes only the closing curve (its handle mirrors the
      // pointer, as when placing a point); the path's first segment stays as it was.
      const o = current.origin;
      if (!current.moved && Math.hypot(world.x - o.x, world.y - o.y) < pxOf(3)) return;
      current.moved = true;
      const list = draftRef.current.slice();
      list[0] = { ...o, inX: 2 * o.x - world.x, inY: 2 * o.y - world.y };
      setDraftNow(list);
      return;
    }
    if (current.kind === "new") {
      const list = draftRef.current.slice();
      const anchor = list[current.index];
      if (!anchor || Math.hypot(world.x - anchor.x, world.y - anchor.y) < pxOf(3)) return;
      list[current.index] = dragOutHandle(anchor, world.x, world.y);
      setDraftNow(list);
      return;
    }
    const item = drawings.find((entry) => entry.id === current.id);
    if (!item) return;
    const local = worldToDrawing(item, world);
    if (current.kind === "bend") {
      const dx = local.x - current.start.x, dy = local.y - current.start.y;
      if (!current.moved && Math.hypot(dx, dy) * (item.scale || 1) < pxOf(3)) return;
      current.moved = true;
      setLive(item.id, (live.current?.paths || item.paths || []).map((entry, i) => (i === current.pathIndex ? dragSegment(current.origin, current.index, current.t, dx, dy) : entry)));
      return;
    }
    const paths = (live.current?.paths || item.paths || []).map((path) => ({ ...path, anchors: path.anchors.map((a) => ({ ...a })) }));
    const path = paths[current.pathIndex];
    const anchor = path?.anchors[current.index];
    if (!path || !anchor) return;
    if (current.kind === "anchor") {
      const dx = local.x - current.start.x, dy = local.y - current.start.y;
      if (!current.moved && Math.hypot(dx, dy) * (item.scale || 1) < pxOf(3)) return;
      current.moved = true;
      const o = current.origin;
      path.anchors[current.index] = { x: o.x + dx, y: o.y + dy, inX: o.inX + dx, inY: o.inY + dy, outX: o.outX + dx, outY: o.outY + dy };
    } else if (current.kind === "pull") {
      if (!current.moved && Math.hypot(local.x - current.start.x, local.y - current.start.y) * (item.scale || 1) < pxOf(3)) return;
      current.moved = true;
      path.anchors[current.index] = dragOutHandle(cornerAnchor(anchor.x, anchor.y), local.x, local.y);
    } else {
      // Convert Anchor (and Option) moves one handle alone, breaking the pair.
      const alone = event.altKey || mode === "convert";
      path.anchors[current.index] = current.side === "out"
        ? (alone ? { ...anchor, outX: local.x, outY: local.y } : dragOutHandle(anchor, local.x, local.y))
        : (alone ? { ...anchor, inX: local.x, inY: local.y } : dragOutHandle(anchor, 2 * anchor.x - local.x, 2 * anchor.y - local.y));
    }
    setLive(item.id, paths);
  };

  const release = (event: React.PointerEvent<Element>) => {
    (event.currentTarget as Element).releasePointerCapture?.(event.pointerId);
    const current = drag.current;
    drag.current = null;
    setHover(null);
    if (!current || current.kind === "new") return;
    if (current.kind === "close") { setClosing(false); finish(true); return; }
    if (current.kind === "stroke") { endStroke(current); return; }
    if (current.kind === "smooth") { endSmooth(current); return; }
    if (current.kind === "shape") {
      setShapeBox(null);
      lastPointer.current = null;
      if (current.box) { onShape?.(current.box); return; }
      // A click: on a drawing it selects it, on the empty canvas it opens the size box.
      const at = current.start;
      const hit = drawings.find((item) => !item.locked && (item.paths || []).some((path) => hitSegment(path, worldToDrawing(item, at), hitRadius / (item.scale || 1))));
      if (hit) onSelect(hit.id);
      else onShapeClick?.(at, event.altKey);
      return;
    }
    if (current.kind === "pull" && !current.moved) {
      const item = drawings.find((entry) => entry.id === current.id);
      const base = live.current?.paths || item?.paths || [];
      live.current = null;
      onLive(null);
      // Illustrator: a click makes a smooth point a corner; a click on a corner changes nothing (a drag pulls its handles).
      const anchor = base[current.pathIndex]?.anchors[current.index];
      if (item && anchor && hasHandles(anchor)) onEdit(item.id, base.map((path, i) => (i === current.pathIndex ? convertAnchor(path, current.index) : path)));
      return;
    }
    if (current.kind === "anchor" && !current.moved && mode === "pen" && !draftRef.current.length) {
      const item = drawings.find((entry) => entry.id === current.id);
      const base = live.current?.paths || item?.paths || [];
      live.current = null;
      onLive(null);
      const path = base[current.pathIndex];
      if (item && path && isEndAnchor(path, current.index)) {
        // Clicking an end point carries the line on from it: its unused handle goes (Illustrator) and the next clicks add points to this same path.
        const ordered = current.index === 0 ? reversePath(path) : path;
        const world = ordered.anchors.map((a) => { const p = drawingToWorld(item, a), i = drawingToWorld(item, { x: a.inX, y: a.inY }), o = drawingToWorld(item, { x: a.outX, y: a.outY }); return { x: p.x, y: p.y, inX: i.x, inY: i.y, outX: o.x, outY: o.y }; });
        cont.current = { id: item.id, pathIndex: current.pathIndex, before: JSON.stringify(world) };
        const end = world[world.length - 1];
        world[world.length - 1] = { ...end, outX: end.x, outY: end.y };
        setDraftNow(world);
      }
      return;
    }
    endLive(current.kind === "handle" || current.moved);
  };

  const doubleClick = (event: React.MouseEvent) => {
    if (mode === "pen" && draftRef.current.length) { event.preventDefault(); event.stopPropagation(); finish(false); return true; }
    return false;
  };
  // The window losing focus mid-stroke (another app, a system dialog) ends the Pencil line there, kept, as lifting the pen would.
  const abandon = useRef<() => void>(() => undefined);
  abandon.current = () => {
    const current = drag.current;
    if (current?.kind === "smooth") { drag.current = null; endSmooth(current); return; }
    if (current?.kind !== "stroke") return;
    drag.current = null;
    endStroke(current);
  };
  useEffect(() => {
    const lost = () => abandon.current();
    window.addEventListener("blur", lost);
    return () => window.removeEventListener("blur", lost);
  }, []);
  // This layer's own handlers (latest each render); on unmount it lets go only of its own (a tool that replaced it keeps the input).
  const ownInput = useRef<OverlayInput | null>(null);
  ownInput.current = { press, move, release, doubleClick, leave: () => setHover(null) };
  if (inputRef) inputRef.current = ownInput.current;

  const showing = target ? livePaths(target) : [];
  const toWorld = (p: Pt) => (target ? drawingToWorld(target, p) : p);
  const line = pxOf(1);
  /** A point: hollow (white, 1px blue edge) or filled blue when selected; 5px on screen. */
  const point = (x: number, y: number, filled: boolean) => (filled
    ? <rect x={x - grip} y={y - grip} width={grip * 2} height={grip * 2} fill={AI_BLUE} />
    : <rect x={x - grip + line / 2} y={y - grip + line / 2} width={grip * 2 - line} height={grip * 2 - line} fill="#fff" stroke={AI_BLUE} strokeWidth={line} />);
  const handle = (x: number, y: number, hx: number, hy: number) => <><line x1={x} y1={y} x2={hx} y2={hy} stroke={AI_BLUE} strokeWidth={line} /><circle cx={hx} cy={hy} r={dot} fill={AI_BLUE} /></>;
  const lastIndex = draft.length - 1;
  const cursorKind: CursorKind = mode === "pencil" && altHeld ? "smooth" : hover ?? (isShapeMode(mode) ? "crosshair" : mode === "pencil" ? (brush ? "crosshair" : "pencil-new") : mode === "add" ? "pen-add" : mode === "delete" ? "pen-delete" : mode === "convert" ? "pen-convert" : draft.length ? "pen" : "pen-new");
  const cursorCss = CURSORS[cursorKind];
  useEffect(() => { onCursor?.(cursorCss); }, [cursorCss, onCursor]);
  useEffect(() => () => { if (inputRef && inputRef.current === ownInput.current) inputRef.current = null; }, [inputRef]);

  return (
    <svg className="cb-pen-overlay" data-pen-mode={mode} data-cursor={cursorKind} style={{ position: "absolute", left: 0, top: 0, width, height, overflow: "visible", zIndex: 5000, cursor: CURSORS[cursorKind], touchAction: "none", pointerEvents: inactive || inputRef ? "none" : undefined }}
      {...(inputRef ? {} : { onPointerDown: press, onPointerMove: move, onPointerUp: release, onPointerCancel: release, onDoubleClick: doubleClick, onPointerLeave: () => setHover(null) })}>
      <rect x={-6000} y={-6000} width={width + 12000} height={height + 12000} fill="transparent" />
      {draft.length > 0 && (
        // The path being made (Illustrator, no rubber band): its own stroke traced in blue, the points placed so far
        // (the last one filled) and the last point's handles.
        <g>
          {strokeColor !== "none" && <path d={pathD({ anchors: draft, closed: closing })} fill="none" stroke={strokeColor} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" />}
          <path d={pathD({ anchors: draft, closed: closing })} fill="none" stroke={AI_BLUE} strokeWidth={line} />
          {draft.map((a, i) => (
            <g key={i}>
              {i === (closing ? 0 : lastIndex) && (a.outX !== a.x || a.outY !== a.y) && handle(a.x, a.y, a.outX, a.outY)}
              {i === (closing ? 0 : lastIndex) && (a.inX !== a.x || a.inY !== a.y) && handle(a.x, a.y, a.inX, a.inY)}
              {point(a.x, a.y, i === (closing ? 0 : lastIndex))}
            </g>
          ))}
        </g>
      )}
      {/* the Pencil's live line: its pieces are added here directly (see strokeGroup), React keeps no children in it */}
      <g ref={strokeGroup} className="cb-pencil-live" fill="none" stroke={strokeColor === "none" ? AI_BLUE : strokeColor} strokeWidth={strokeColor === "none" ? line : strokeWidth} strokeLinecap="round" strokeLinejoin="round" />
      {shapeBox && shapePaths && (
        <g>
          {fillColor && fillColor !== "none" && <path d={shapePaths(shapeBox).map(pathD).join(" ")} fill={fillColor} stroke="none" />}
          {strokeColor !== "none" && shapePaths(shapeBox).map((path, index) => <path key={`s${index}`} d={pathD(path)} fill="none" stroke={strokeColor} strokeWidth={strokeWidth} strokeLinejoin="round" />)}
          {shapePaths(shapeBox).map((path, index) => <path key={index} d={pathD(path)} fill="none" stroke={AI_BLUE} strokeWidth={line} />)}
        </g>
      )}
      {target && penFamily && !draft.length && showing.map((path, pathIndex) => (
        // The selected path with the Pen tools: traced in blue, its points (the selected one filled), and the handles of
        // the selected point and of the segments next to it only (Illustrator).
        <g key={pathIndex}>
          <path d={pathD({ ...path, anchors: path.anchors.map((a) => { const p = toWorld(a), i = toWorld({ x: a.inX, y: a.inY }), o = toWorld({ x: a.outX, y: a.outY }); return { x: p.x, y: p.y, inX: i.x, inY: i.y, outX: o.x, outY: o.y }; }) })} fill="none" stroke={AI_BLUE} strokeWidth={line} />
          {path.anchors.map((a, i) => {
            const p = toWorld(a), hi = toWorld({ x: a.inX, y: a.inY }), ho = toWorld({ x: a.outX, y: a.outY });
            return (
              <g key={`h${i}`}>
                {(a.inX !== a.x || a.inY !== a.y) && handleShown(target.id, pathIndex, path, i, "in") && handle(p.x, p.y, hi.x, hi.y)}
                {(a.outX !== a.x || a.outY !== a.y) && handleShown(target.id, pathIndex, path, i, "out") && handle(p.x, p.y, ho.x, ho.y)}
              </g>
            );
          })}
          {path.anchors.map((a, i) => { const p = toWorld(a); return <g key={`p${i}`}>{point(p.x, p.y, Boolean(selAnchor && selAnchor.id === target.id && selAnchor.pathIndex === pathIndex && selAnchor.index === i))}</g>; })}
        </g>
      ))}
    </svg>
  );
}
