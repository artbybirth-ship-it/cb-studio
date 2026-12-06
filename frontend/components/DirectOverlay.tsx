"use client";

import { useEffect, useRef, useState } from "react";
import type { DrawPath, EditorObject, RectOptions } from "@/types";
import { AI_BLUE, CURSORS, type CursorKind, type OverlayInput } from "@/lib/drawCursors";
import { deleteAnchorsSplit, deleteSegment, dragSegment, drawingToWorld, hitAnchor, hitSegment, liveCornerKnobs, moveHandle, pathD, pathsBounds, segmentEnds, shiftAnchor, worldToDrawing, type Pt } from "@/lib/drawing";
import { SCRUB_END, SCRUB_START } from "@/lib/scrub";
import { isTypingTarget } from "@/lib/typingTarget";

/** A selected point: `${drawing id}|${path index}|${point index}`. */
const keyOf = (id: string, p: number, i: number) => `${id}|${p}|${i}`;
const parseKey = (key: string) => {
  const b = key.lastIndexOf("|"), a = key.lastIndexOf("|", b - 1);
  return { id: key.slice(0, a), p: Number(key.slice(a + 1, b)), i: Number(key.slice(b + 1)) };
};
type Seg = { id: string; p: number; i: number };
type Box = { x0: number; y0: number; x1: number; y1: number };
type Radii = RectOptions["radii"];

type Props = {
  width: number;
  height: number;
  /** Stage zoom, so points and handles keep their size on screen. */
  zoom: number;
  clientToWorld: (clientX: number, clientY: number) => Pt;
  drawings: EditorObject[];
  selectedIds: string[];
  onSelectIds: (ids: string[]) => void;
  /** An edit of one drawing's paths (null: nothing is left, the layer goes); several at once are one undo step. */
  onEdit: (id: string, paths: DrawPath[] | null) => void;
  /** The element a press goes to by what is painted at the point (null: nothing painted), given the one the page found there. */
  paintedUnder?: (clientX: number, clientY: number, found: Element | null) => Element | null;
  /** While dragging: the paths to show for these layers instead of the saved ones. */
  onLive: (live: Record<string, DrawPath[]> | null) => void;
  onRectCorners?: (id: string, radii: Radii, single: boolean) => void;
  /** Whole layers moved (all their points selected): a move, so a Circle or Rectangle stays one. */
  onMoveMany?: (moves: Move[]) => void;
  /** A click on a character, picture or text below goes on to it (the scene); off inside a character, where there is nothing below. */
  forwardClicks?: boolean;
  /** Which drawings make up the filled shape under this point (inside a character, where shapes are not page elements); else the page is asked. */
  hitShape?: (world: Pt) => string[] | null;
  /** Fed from outside (inside a pose): the layer does not catch the pointer; its handlers go here, and its cursor to onCursor. */
  inputRef?: React.MutableRefObject<OverlayInput | null>;
  onCursor?: (cursor: string) => void;
};

type Drag =
  | { kind: "points"; start: Pt; base: Record<string, DrawPath[]>; keys: Set<string>; moved: boolean; delta: Pt }
  | { kind: "handle"; id: string; p: number; i: number; side: "in" | "out"; base: DrawPath[]; moved: boolean }
  | { kind: "segment"; id: string; p: number; i: number; t: number; start: Pt; base: DrawPath[]; moved: boolean }
  | { kind: "marquee"; start: Pt; additive: boolean; box: Box | null }
  | { kind: "corner"; id: string; index: number; start: Pt; startLocal: Pt; startRadius: number; sign: number; single: boolean; limit: number; dx: number; dy: number; radii: Radii; moved: boolean }
  | { kind: "forwarded"; target: Element; start: Pt; moved: boolean };

type Hit =
  | { kind: "corner"; id: string; index: number }
  | { kind: "handle"; id: string; p: number; i: number; side: "in" | "out" }
  | { kind: "point"; id: string; p: number; i: number }
  | { kind: "segment"; id: string; p: number; i: number; t: number };

type Move = { id: string; x: number; y: number };
/** Several layers changed by one action are one undo step (the editor groups the changes between these two events). */
const commitMany = (edits: [string, DrawPath[] | null][], onEdit: Props["onEdit"], moves: Move[] = [], onMoveMany?: Props["onMoveMany"]) => {
  const count = edits.length + (moves.length ? 1 : 0);
  if (!count) return;
  if (count > 1) window.dispatchEvent(new Event(SCRUB_START));
  if (moves.length) onMoveMany?.(moves);
  edits.forEach(([id, paths]) => onEdit(id, paths));
  if (count > 1) window.setTimeout(() => window.dispatchEvent(new Event(SCRUB_END)), 60);
};
/** Split a move of points into whole layers that just move (a Circle / Rectangle stays one) and drawings whose shape changes. */
const splitWhole = (keys: Set<string>, moved: Record<string, DrawPath[]>, list: EditorObject[], dx: number, dy: number) => {
  const moves: Move[] = [];
  const edits: [string, DrawPath[] | null][] = [];
  Object.entries(moved).forEach(([id, paths]) => {
    const item = list.find((entry) => entry.id === id);
    const whole = item && (item.paths || []).every((path, p) => path.anchors.every((_, i) => keys.has(keyOf(id, p, i))));
    if (item && whole) moves.push({ id, x: item.x + dx, y: item.y + dy });
    else edits.push([id, paths]);
  });
  return { moves, edits };
};

/**
 * Illustrator's Direct Selection tool (A) over the stage: click a point (filled when selected) or a segment, Shift adds,
 * a marquee on the empty canvas picks the points inside it, a click inside a shape picks all its points. Drag points to
 * move them, a handle to bend (a smooth point's other handle turns with it; Option breaks it), a segment to reshape it.
 * Arrows nudge, Delete removes points with their segments (the path splits) or a segment (the path opens).
 * Characters, pictures and text under the pointer still select and move as before.
 */
export default function DirectOverlay({ width, height, zoom, clientToWorld, drawings, selectedIds, onSelectIds, onEdit, onLive, onRectCorners, onMoveMany, forwardClicks = true, paintedUnder, hitShape, inputRef, onCursor }: Props) {
  const pxOf = (px: number) => px / Math.max(0.02, zoom);
  const grip = pxOf(2.5), dot = pxOf(2.6), line = pxOf(1), hitRadius = pxOf(7);
  const [points, setPoints] = useState<Set<string>>(new Set());
  const [segment, setSegment] = useState<Seg | null>(null);
  const [live, setLiveState] = useState<Record<string, DrawPath[]> | null>(null);
  const [marquee, setMarquee] = useState<Box | null>(null);
  const [hover, setHover] = useState<{ cursor: CursorKind; id: string | null }>({ cursor: "direct", id: null });
  const [picked, setPicked] = useState<{ id: string; index: number } | null>(null);
  const drag = useRef<Drag | null>(null);

  const drawingsRef = useRef(drawings);
  drawingsRef.current = drawings;
  // Read through a ref: the key handler is set up once and must see the drawings as they are now.
  const byId = (id: string) => drawingsRef.current.find((item) => item.id === id);
  const pathsOf = (item: EditorObject): DrawPath[] => live?.[item.id] ?? item.paths ?? [];
  const shown = drawings.filter((item) => selectedIds.includes(item.id));
  // Points of layers that are no longer selected (or no longer there) drop out of the selection.
  const valid = new Set([...points].filter((key) => { const { id, p, i } = parseKey(key); const item = byId(id); return Boolean(item && selectedIds.includes(id) && item.paths?.[p]?.anchors[i]); }));
  const seg = segment && selectedIds.includes(segment.id) && byId(segment.id)?.paths?.[segment.p] ? segment : null;
  const state = useRef({ valid, seg, drawings, onEdit, onMoveMany });
  state.current = { valid, seg, drawings, onEdit, onMoveMany };

  const setLive = (next: Record<string, DrawPath[]> | null) => { setLiveState(next); onLive(next); };
  useEffect(() => () => onLive(null), []); // eslint-disable-line react-hooks/exhaustive-deps

  // While points or a segment are selected, Delete and the arrows are theirs, not the layers' (see EditorShell).
  const owns = valid.size > 0 || Boolean(seg);
  useEffect(() => {
    if (owns) document.body.dataset.cbPoints = "1";
    else delete document.body.dataset.cbPoints;
    return () => { delete document.body.dataset.cbPoints; };
  }, [owns]);

  /** Which drawing points the selection moves (a selected segment moves its two points). */
  const movingKeys = (keys: Set<string>, segNow: Seg | null) => {
    const out = new Set(keys);
    if (segNow) { const item = byId(segNow.id); const path = item?.paths?.[segNow.p]; if (path) segmentEnds(path, segNow.i).forEach((i) => out.add(keyOf(segNow.id, segNow.p, i))); }
    return out;
  };
  /** The paths of each drawing with these points moved by a world-space step. */
  const movedPaths = (keys: Set<string>, base: Record<string, DrawPath[]>, from: Pt, dx: number, dy: number) => {
    const out: Record<string, DrawPath[]> = {};
    for (const id of Object.keys(base)) {
      const item = byId(id);
      if (!item) continue;
      const a = worldToDrawing(item, from), b = worldToDrawing(item, { x: from.x + dx, y: from.y + dy });
      const lx = b.x - a.x, ly = b.y - a.y;
      out[id] = base[id].map((path, p) => ({ ...path, anchors: path.anchors.map((anchor, i) => (keys.has(keyOf(id, p, i)) ? shiftAnchor(anchor, lx, ly) : anchor)) }));
    }
    return out;
  };

  // Delete and arrow keys for the selected points / segment.
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (isTypingTarget(event.target)) return;
      const { valid: keys, seg: segNow, drawings: list, onEdit: edit, onMoveMany: moveMany } = state.current;
      if (!keys.size && !segNow) return;
      const steps: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
      if (event.key === "Delete" || event.key === "Backspace") {
        event.preventDefault();
        event.stopImmediatePropagation();
        const ids = new Set([...keys].map((k) => parseKey(k).id));
        if (segNow) ids.add(segNow.id);
        const edits: [string, DrawPath[] | null][] = [];
        ids.forEach((id) => {
          const item = list.find((entry) => entry.id === id);
          if (!item) return;
          const next: DrawPath[] = [];
          (item.paths || []).forEach((path, p) => {
            if (segNow && segNow.id === id && segNow.p === p && !keys.size) { next.push(...deleteSegment(path, segNow.i)); return; }
            const gone = new Set(path.anchors.map((_, i) => i).filter((i) => keys.has(keyOf(id, p, i))));
            next.push(...(gone.size ? deleteAnchorsSplit(path, gone) : [path]));
          });
          edits.push([id, next.length ? next : null]);
        });
        setPoints(new Set());
        setSegment(null);
        commitMany(edits, edit);
        return;
      }
      if (steps[event.key] && !event.metaKey && !event.ctrlKey && !event.altKey) {
        event.preventDefault();
        event.stopImmediatePropagation();
        const step = event.shiftKey ? 10 : 1, [sx, sy] = steps[event.key];
        const moving = movingKeys(keys, segNow);
        const base: Record<string, DrawPath[]> = {};
        moving.forEach((k) => { const { id } = parseKey(k); const item = list.find((entry) => entry.id === id); if (item) base[id] = item.paths || []; });
        const moved = movedPaths(moving, base, { x: 0, y: 0 }, sx * step, sy * step);
        const { moves, edits } = splitWhole(moving, moved, list, sx * step, sy * step);
        commitMany(edits, edit, moves, moveMany);
      }
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Is this handle shown (and so draggable)? The selected points' handles, the handles facing them, and a selected segment's. */
  const handleShown = (id: string, p: number, path: DrawPath, i: number, side: "in" | "out") => {
    const n = path.anchors.length;
    // Illustrator: a point's handles (and the near handles of its two segments) show only while it is the one point selected;
    // a whole shape or several points show just their filled squares.
    if (valid.size === 1) {
      if (valid.has(keyOf(id, p, i))) return true;
      const next = path.closed ? (i + 1) % n : i + 1, prev = path.closed ? (i - 1 + n) % n : i - 1;
      if (side === "out" && next < n && valid.has(keyOf(id, p, next))) return true;
      if (side === "in" && prev >= 0 && valid.has(keyOf(id, p, prev))) return true;
    }
    if (seg && seg.id === id && seg.p === p) { const [a, b] = segmentEnds(path, seg.i); return (i === a && side === "out") || (i === b && side === "in"); }
    return false;
  };
  const knobsOf = (item: EditorObject) => (item.rect && shown.length === 1 && shown[0].id === item.id && !live ? liveCornerKnobs(item.rect, pxOf(12) / (item.scale || 1)) : []);

  const hitAt = (world: Pt): Hit | null => {
    for (const item of shown) {
      const local = worldToDrawing(item, world), radius = hitRadius / (item.scale || 1);
      const knob = knobsOf(item).findIndex((k) => Math.hypot(k.x - local.x, k.y - local.y) <= radius);
      if (knob >= 0) return { kind: "corner", id: item.id, index: knob };
      const paths = pathsOf(item);
      for (let p = 0; p < paths.length; p += 1) {
        const path = paths[p];
        for (let i = 0; i < path.anchors.length; i += 1) {
          const a = path.anchors[i];
          if ((a.outX !== a.x || a.outY !== a.y) && handleShown(item.id, p, path, i, "out") && Math.hypot(a.outX - local.x, a.outY - local.y) <= radius) return { kind: "handle", id: item.id, p, i, side: "out" };
          if ((a.inX !== a.x || a.inY !== a.y) && handleShown(item.id, p, path, i, "in") && Math.hypot(a.inX - local.x, a.inY - local.y) <= radius) return { kind: "handle", id: item.id, p, i, side: "in" };
        }
      }
    }
    // Points, then segments: the selected drawings first, then any other (a click on another path's point picks it at once).
    const order = [...shown, ...drawings.filter((item) => !selectedIds.includes(item.id) && !item.locked)];
    for (const item of order) {
      const local = worldToDrawing(item, world), radius = hitRadius / (item.scale || 1);
      const paths = pathsOf(item);
      for (let p = 0; p < paths.length; p += 1) { const i = hitAnchor(paths[p], local, radius); if (i >= 0) return { kind: "point", id: item.id, p, i }; }
    }
    for (const item of order) {
      const local = worldToDrawing(item, world), radius = hitRadius / (item.scale || 1);
      const paths = pathsOf(item);
      for (let p = 0; p < paths.length; p += 1) { const spot = hitSegment(paths[p], local, radius); if (spot) return { kind: "segment", id: item.id, p, i: spot.index, t: spot.t }; }
    }
    return null;
  };

  /** What is under the pointer beneath this layer (a shape's fill, a character, the empty stage). */
  const elementUnder = (svg: HTMLElement | SVGElement, x: number, y: number) => {
    const before = svg.style.pointerEvents;
    svg.style.pointerEvents = "none";
    const element = document.elementFromPoint(x, y);
    svg.style.pointerEvents = before;
    return element;
  };
  const eventInit = (event: React.PointerEvent | React.MouseEvent | PointerEvent) => ({
    bubbles: true, cancelable: true, composed: true, clientX: event.clientX, clientY: event.clientY, screenX: event.screenX, screenY: event.screenY,
    button: 0, buttons: 1, shiftKey: event.shiftKey, altKey: event.altKey, metaKey: event.metaKey, ctrlKey: event.ctrlKey, detail: event.detail,
  });
  const lastForward = useRef<Element | null>(null);

  const union = (a: string[], b: string[]) => [...new Set([...a, ...b])];
  const select = (ids: string[]) => { if (ids.join("|") !== selectedIds.join("|")) onSelectIds(ids); };

  const press = (event: React.PointerEvent<Element>) => {
    if (event.button !== 0) return;
    const svg = event.currentTarget;
    const world = clientToWorld(event.clientX, event.clientY);
    const shift = event.shiftKey;
    const hit = hitAt(world);
    lastForward.current = null;
    if (!hit) {
      const inside = hitShape?.(world);
      if (inside?.length) {
        // Inside a shape: all its points, and a drag moves them (Illustrator).
        event.preventDefault();
        event.stopPropagation();
        const all = new Set<string>(shift ? valid : []);
        inside.forEach((id) => { const item = byId(id); (item?.paths || []).forEach((path, p) => path.anchors.forEach((_, i) => all.add(keyOf(id, p, i)))); });
        setPoints(all);
        setSegment(null);
        select(shift ? union(selectedIds, inside) : inside);
        beginPoints(svg, event, world, all);
        return;
      }
      // Picked by what is painted, never by a layer's box (Illustrator).
      const found = hitShape ? null : elementUnder(svg as HTMLElement | SVGElement, event.clientX, event.clientY);
      const under = !hitShape && paintedUnder ? paintedUnder(event.clientX, event.clientY, found) : found;
      const drawingEl = under?.closest<HTMLElement>(".cb-stage-drawing");
      const item = drawingEl ? drawings.find((entry) => entry.id === drawingEl.dataset.editorObjectId && !entry.locked) : undefined;
      if (item) {
        // Inside a shape (its fill or a thick stroke): all its points, and a drag moves them (Illustrator).
        event.preventDefault();
        event.stopPropagation();
        const all = new Set<string>(shift ? valid : []);
        (item.paths || []).forEach((path, p) => path.anchors.forEach((_, i) => all.add(keyOf(item.id, p, i))));
        setPoints(all);
        setSegment(null);
        select(shift ? union(selectedIds, [item.id]) : [item.id]);
        beginPoints(svg, event, world, all);
        return;
      }
      const layer = forwardClicks ? under?.closest("[data-editor-object-id]") : null;
      if (under && layer) {
        // A character, picture or text: it selects and moves as with the Selection tools.
        setPoints(new Set());
        setSegment(null);
        drag.current = { kind: "forwarded", target: under, start: world, moved: false };
        lastForward.current = under;
        under.dispatchEvent(new PointerEvent("pointerdown", { ...eventInit(event), pointerId: event.pointerId, pointerType: event.pointerType, isPrimary: true }));
        under.dispatchEvent(new MouseEvent("mousedown", eventInit(event)));
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      svg.setPointerCapture?.(event.pointerId);
      drag.current = { kind: "marquee", start: world, additive: shift, box: null };
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    svg.setPointerCapture?.(event.pointerId);
    const item = byId(hit.id);
    if (!item) return;
    if (hit.kind === "corner") {
      if (!item.rect) return;
      const knobs = liveCornerKnobs(item.rect, pxOf(12) / (item.scale || 1));
      const knob = knobs[hit.index];
      drag.current = { kind: "corner", id: item.id, index: hit.index, start: world, startLocal: worldToDrawing(item, world), startRadius: knob.radius, sign: item.rect.radii[hit.index] < 0 ? -1 : 1,
        single: picked?.id === item.id && picked.index === hit.index, limit: knob.limit, dx: knob.dx, dy: knob.dy, radii: item.rect.radii, moved: false };
      return;
    }
    if (hit.kind === "handle") {
      drag.current = { kind: "handle", id: hit.id, p: hit.p, i: hit.i, side: hit.side, base: pathsOf(item), moved: false };
      return;
    }
    if (hit.kind === "point") {
      const key = keyOf(hit.id, hit.p, hit.i);
      let next = new Set(valid);
      if (shift) { if (next.has(key)) next.delete(key); else next.add(key); }
      else if (!next.has(key)) next = new Set([key]);
      setPoints(next);
      setSegment(null);
      select(shift || valid.has(key) ? union(selectedIds, [hit.id]) : [hit.id]);
      if (next.has(key)) beginPoints(svg, event, world, next);
      return;
    }
    // A segment: it is selected (its handles show); a drag bends it, or moves a straight one.
    setSegment({ id: hit.id, p: hit.p, i: hit.i });
    if (!shift) setPoints(new Set());
    select(shift ? union(selectedIds, [hit.id]) : [hit.id]);
    drag.current = { kind: "segment", id: hit.id, p: hit.p, i: hit.i, t: hit.t, start: world, base: pathsOf(item), moved: false };
  };
  const beginPoints = (svg: Element, event: React.PointerEvent, world: Pt, keys: Set<string>) => {
    svg.setPointerCapture?.(event.pointerId);
    const base: Record<string, DrawPath[]> = {};
    keys.forEach((key) => { const { id } = parseKey(key); const item = byId(id); if (item) base[id] = pathsOf(item); });
    drag.current = { kind: "points", start: world, base, keys, moved: false, delta: { x: 0, y: 0 } };
  };

  const far = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y) >= pxOf(3);
  const move = (event: React.PointerEvent<Element>) => {
    const world = clientToWorld(event.clientX, event.clientY);
    const current = drag.current;
    if (!current) {
      const hit = hitAt(world);
      const cursor: CursorKind = !hit ? "direct" : hit.kind === "point" ? "direct-point" : hit.kind === "segment" ? "direct-path" : "direct";
      const id = hit && !selectedIds.includes(hit.id) ? hit.id : null;
      if (cursor !== hover.cursor || id !== hover.id) setHover({ cursor, id });
      return;
    }
    if (current.kind === "forwarded") return;
    if (current.kind === "marquee") {
      if (!current.box && !far(world, current.start)) return;
      current.box = { x0: current.start.x, y0: current.start.y, x1: world.x, y1: world.y };
      setMarquee(current.box);
      return;
    }
    if (current.kind === "corner") {
      if (!current.moved && !far(world, current.start)) return;
      if (!current.moved) { current.moved = true; window.dispatchEvent(new Event(SCRUB_START)); }
      const item = byId(current.id);
      if (!item) return;
      const local = worldToDrawing(item, world);
      const inward = ((local.x - current.startLocal.x) * current.dx + (local.y - current.startLocal.y) * current.dy) / 2;
      const radius = current.sign * Math.round(Math.max(0, Math.min(current.limit, Math.abs(current.startRadius) + inward)));
      const radii = (current.single ? current.radii.map((value, i) => (i === current.index ? radius : value)) : [radius, radius, radius, radius]) as Radii;
      onRectCorners?.(current.id, radii, current.single);
      return;
    }
    if (current.kind === "points") {
      if (!current.moved && !far(world, current.start)) return;
      current.moved = true;
      let dx = world.x - current.start.x, dy = world.y - current.start.y;
      if (event.shiftKey) {
        // Shift keeps the move to 45° steps (Illustrator).
        const angle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4), length = Math.hypot(dx, dy);
        dx = Math.cos(angle) * length; dy = Math.sin(angle) * length;
      }
      current.delta = { x: dx, y: dy };
      setLive(movedPaths(current.keys, current.base, current.start, dx, dy));
      return;
    }
    const item = byId(current.id);
    if (!item) return;
    const local = worldToDrawing(item, world);
    if (current.kind === "handle") {
      current.moved = true;
      const paths = current.base.map((path, p) => (p !== current.p ? path : { ...path, anchors: path.anchors.map((a, i) => (i === current.i ? moveHandle(a, current.side, local.x, local.y, event.altKey) : a)) }));
      setLive({ [item.id]: paths });
      return;
    }
    if (!current.moved && !far(world, current.start)) return;
    current.moved = true;
    const from = worldToDrawing(item, current.start);
    const paths = current.base.map((path, p) => (p !== current.p ? path : dragSegment(path, current.i, current.t, local.x - from.x, local.y - from.y)));
    setLive({ [item.id]: paths });
  };

  const release = (event: React.PointerEvent<Element>) => {
    event.currentTarget.releasePointerCapture?.(event.pointerId);
    const current = drag.current;
    drag.current = null;
    if (!current) return;
    if (current.kind === "forwarded") {
      const moved = far(clientToWorld(event.clientX, event.clientY), current.start);
      current.target.dispatchEvent(new PointerEvent("pointerup", { ...eventInit(event), buttons: 0, pointerId: event.pointerId, pointerType: event.pointerType, isPrimary: true }));
      current.target.dispatchEvent(new MouseEvent("mouseup", { ...eventInit(event), buttons: 0 }));
      if (!moved) current.target.dispatchEvent(new MouseEvent("click", { ...eventInit(event), buttons: 0 }));
      return;
    }
    if (current.kind === "marquee") {
      setMarquee(null);
      if (!current.box) {
        // A click on the empty canvas lets go of everything.
        if (!current.additive) { setPoints(new Set()); setSegment(null); select([]); }
        return;
      }
      const b = current.box, lx = Math.min(b.x0, b.x1), hx = Math.max(b.x0, b.x1), ly = Math.min(b.y0, b.y1), hy = Math.max(b.y0, b.y1);
      const inside = new Set<string>(current.additive ? valid : []);
      const ids: string[] = [];
      drawings.filter((item) => !item.locked).forEach((item) => {
        (item.paths || []).forEach((path, p) => path.anchors.forEach((a, i) => {
          const w = drawingToWorld(item, a);
          if (w.x >= lx && w.x <= hx && w.y >= ly && w.y <= hy) { inside.add(keyOf(item.id, p, i)); if (!ids.includes(item.id)) ids.push(item.id); }
        }));
      });
      setPoints(inside);
      setSegment(null);
      select(current.additive ? union(selectedIds, ids) : ids);
      return;
    }
    if (current.kind === "corner") {
      if (current.moved) window.setTimeout(() => window.dispatchEvent(new Event(SCRUB_END)), 60);
      else setPicked(current.single ? null : { id: current.id, index: current.index });
      return;
    }
    const result = live;
    setLive(null);
    if (!current.moved || !result) return;
    if (current.kind === "points") {
      const { moves, edits } = splitWhole(current.keys, result, drawings, current.delta.x, current.delta.y);
      commitMany(edits, onEdit, moves, onMoveMany);
      return;
    }
    commitMany(Object.entries(result), onEdit);
  };

  const doubleClick = (event: React.MouseEvent<Element>) => {
    // A double-click on a character goes inside it, as with the Selection tools.
    if (lastForward.current) { lastForward.current.dispatchEvent(new MouseEvent("dblclick", { ...eventInit(event), buttons: 0, detail: 2 })); return true; }
    return false;
  };
  // This layer's own handlers (latest each render); on unmount it lets go only of its own (a tool that replaced it keeps the input).
  const ownInput = useRef<OverlayInput | null>(null);
  ownInput.current = { press, move, release, doubleClick, leave: () => setHover({ cursor: "direct", id: null }) };
  if (inputRef) inputRef.current = ownInput.current;
  const cursorCss = CURSORS[hover.cursor];
  useEffect(() => { onCursor?.(cursorCss); }, [cursorCss, onCursor]);
  useEffect(() => () => { if (inputRef && inputRef.current === ownInput.current) inputRef.current = null; }, [inputRef]);

  const point = (x: number, y: number, filled: boolean) => (filled
    ? <rect x={x - grip} y={y - grip} width={grip * 2} height={grip * 2} fill={AI_BLUE} />
    : <rect x={x - grip + line / 2} y={y - grip + line / 2} width={grip * 2 - line} height={grip * 2 - line} fill="#fff" stroke={AI_BLUE} strokeWidth={line} />);
  const worldPath = (item: EditorObject, path: DrawPath): DrawPath => ({
    ...path,
    anchors: path.anchors.map((a) => { const p = drawingToWorld(item, a), i = drawingToWorld(item, { x: a.inX, y: a.inY }), o = drawingToWorld(item, { x: a.outX, y: a.outY }); return { x: p.x, y: p.y, inX: i.x, inY: i.y, outX: o.x, outY: o.y }; }),
  });
  const hovered = hover.id ? byId(hover.id) : undefined;

  return (
    <svg className="cb-direct-overlay" data-cursor={hover.cursor} style={{ position: "absolute", left: 0, top: 0, width, height, overflow: "visible", zIndex: 5001, cursor: CURSORS[hover.cursor], touchAction: "none", pointerEvents: inputRef ? "none" : undefined }}
      {...(inputRef ? {} : { onPointerDown: press, onPointerMove: move, onPointerUp: release, onPointerCancel: release, onDoubleClick: doubleClick, onPointerLeave: () => setHover({ cursor: "direct", id: null }) })}>
      <rect x={-6000} y={-6000} width={width + 12000} height={height + 12000} fill="transparent" />
      {/* A path under the pointer is traced in blue before it is picked (Illustrator). */}
      {hovered && pathsOf(hovered).map((path, p) => <path key={`hv${p}`} d={pathD(worldPath(hovered, path))} fill="none" stroke={AI_BLUE} strokeWidth={line} />)}
      {shown.map((item) => {
        const paths = pathsOf(item);
        return (
          <g key={item.id}>
            {paths.map((path, p) => <path key={`l${p}`} d={pathD(worldPath(item, path))} fill="none" stroke={AI_BLUE} strokeWidth={line} />)}
            {paths.map((path, p) => path.anchors.map((a, i) => {
              const at = drawingToWorld(item, a), hi = drawingToWorld(item, { x: a.inX, y: a.inY }), ho = drawingToWorld(item, { x: a.outX, y: a.outY });
              return (
                <g key={`h${p}-${i}`}>
                  {(a.inX !== a.x || a.inY !== a.y) && handleShown(item.id, p, path, i, "in") && <><line x1={at.x} y1={at.y} x2={hi.x} y2={hi.y} stroke={AI_BLUE} strokeWidth={line} /><circle cx={hi.x} cy={hi.y} r={dot} fill={AI_BLUE} /></>}
                  {(a.outX !== a.x || a.outY !== a.y) && handleShown(item.id, p, path, i, "out") && <><line x1={at.x} y1={at.y} x2={ho.x} y2={ho.y} stroke={AI_BLUE} strokeWidth={line} /><circle cx={ho.x} cy={ho.y} r={dot} fill={AI_BLUE} /></>}
                </g>
              );
            }))}
            {paths.map((path, p) => path.anchors.map((a, i) => { const at = drawingToWorld(item, a); return <g key={`p${p}-${i}`}>{point(at.x, at.y, valid.has(keyOf(item.id, p, i)))}</g>; }))}
            {/* Illustrator's centre point (a small circle with a dot) on a closed shape; an open path has none. */}
            {paths.some((path) => path.closed && path.anchors.length > 2) && (() => {
              const b = pathsBounds(paths), at = drawingToWorld(item, { x: b.minX + b.width / 2, y: b.minY + b.height / 2 });
              return <g style={{ pointerEvents: "none" }}><circle cx={at.x} cy={at.y} r={pxOf(3.4)} fill="#fff" fillOpacity={0.6} stroke={AI_BLUE} strokeWidth={line} /><circle cx={at.x} cy={at.y} r={pxOf(1.2)} fill={AI_BLUE} /></g>;
            })()}
            {knobsOf(item).map((knob, index) => {
              const at = drawingToWorld(item, knob), on = picked?.id === item.id && picked.index === index;
              return (
                <g key={`k${index}`}>
                  <circle cx={at.x} cy={at.y} r={pxOf(3.6)} fill={on ? AI_BLUE : "#fff"} stroke={AI_BLUE} strokeWidth={line} />
                  <circle cx={at.x} cy={at.y} r={pxOf(1.3)} fill={on ? "#fff" : AI_BLUE} />
                </g>
              );
            })}
          </g>
        );
      })}
      {marquee && <rect x={Math.min(marquee.x0, marquee.x1)} y={Math.min(marquee.y0, marquee.y1)} width={Math.abs(marquee.x1 - marquee.x0)} height={Math.abs(marquee.y1 - marquee.y0)}
        fill="none" stroke="#5a5a5a" strokeWidth={line} strokeDasharray={`${pxOf(2)} ${pxOf(2)}`} />}
    </svg>
  );
}
