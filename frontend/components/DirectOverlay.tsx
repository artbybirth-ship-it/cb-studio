"use client";

import { useEffect, useRef, useState } from "react";
import type { DrawPath, EditorObject, RectOptions } from "@/types";
import { AI_BLUE, CURSORS, type CursorKind, type OverlayInput } from "@/lib/drawCursors";
import { copiedPieces, deleteAnchorsSplit, dragSegment, drawingLineScale, drawingToWorld, hitAnchor, hitSegment, liveCornerKnobs, moveHandle, pathD, pathsBounds, segmentEnds, segmentsInBox, shiftAnchor, worldToDrawing, type Pt } from "@/lib/drawing";
import { SCRUB_END, SCRUB_START } from "@/lib/scrub";
import { isTypingTarget } from "@/lib/typingTarget";

/** A selected point or segment (segment i starts at point i): `${drawing id}|${path index}|${index}`. */
const keyOf = (id: string, p: number, i: number) => `${id}|${p}|${i}`;
const parseKey = (key: string) => {
  const b = key.lastIndexOf("|"), a = key.lastIndexOf("|", b - 1);
  return { id: key.slice(0, a), p: Number(key.slice(a + 1, b)), i: Number(key.slice(b + 1)) };
};
type Box = { x0: number; y0: number; x1: number; y1: number };

/** The Direct Selections on screen (the scene's, and a pose's inside it), the one picked in last at the end, for Copy. */
const shownSelections = new Set<() => Array<{ drawing: EditorObject; paths: DrawPath[] }>>();
/**
 * What ⌘C takes of the Direct Selection on screen (Illustrator): each picked drawing with the paths copied from it (lib/drawing
 * copiedPieces: whole paths, or runs of the picked segments as open paths). Null when the A tool has nothing picked.
 */
/** Drawings to show with every point picked once they are on screen (Illustrator: what was just pasted is picked, its points filled). */
let pickAllWhenShown: Set<string> | null = null;
export function pickAllPointsOf(ids: string[]) { pickAllWhenShown = ids.length ? new Set(ids) : null; }

export function directCopyNow(): Array<{ drawing: EditorObject; paths: DrawPath[] }> | null {
  for (const read of [...shownSelections].reverse()) {
    const pieces = read().filter((piece) => piece.paths.length);
    if (pieces.length) return pieces;
  }
  return null;
}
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
  /**
   * What is painted under this point (inside a character, where shapes are not page elements; else the page is asked): the drawings
   * that make up the filled shape there, or the one drawing whose line it is.
   */
  hitShape?: (world: Pt) => { inside: string[] } | { line: string } | null;
  /** Whether this spot of a drawing's line (on the stage) is hidden behind other art: a click there is the other art's (Illustrator). */
  covered?: (id: string, at: Pt) => boolean;
  /** Fed from outside (inside a pose): the layer does not catch the pointer; its handlers go here, and its cursor to onCursor. */
  inputRef?: React.MutableRefObject<OverlayInput | null>;
  onCursor?: (cursor: string) => void;
  /**
   * Option+drag (Illustrator): these drawings are copied first, the copies left where they were, just below them; the drag then
   * changes the drawings themselves. Gives back new ids for drawings whose id changed by the copy (inside a pose).
   */
  onCopy?: (ids: string[]) => Record<string, string> | void;
};

type Drag =
  | { kind: "points"; start: Pt; base: Record<string, DrawPath[]>; keys: Set<string>; only?: string; moved: boolean; delta: Pt }
  | { kind: "handle"; id: string; p: number; i: number; side: "in" | "out"; start: Pt; base: DrawPath[]; moved: boolean }
  | { kind: "segment"; id: string; p: number; i: number; t: number; start: Pt; base: Record<string, DrawPath[]>; keys: Set<string>; segs: Set<string>; alone: boolean; moved: boolean }
  | { kind: "marquee"; start: Pt; additive: boolean; box: Box | null }
  | { kind: "corner"; id: string; index: number; start: Pt; startLocal: Pt; startRadius: number; sign: number; single: boolean; limit: number; dx: number; dy: number; radii: Radii; moved: boolean }
  | { kind: "forwarded"; target: Element; start: Pt; moved: boolean; alt: boolean };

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
 * Illustrator's Direct Selection tool (A) over the stage: click a point (filled when selected) or a segment (anywhere on its
 * painted line), Shift adds, a marquee on the empty canvas picks the points inside it and the segments it crosses, a click on
 * a shape's fill picks all its points. Drag points to
 * move them, a handle to bend (a smooth point's other handle turns with it; Option breaks it), a segment to reshape it.
 * Arrows nudge, Delete removes points with their segments (the path splits) or a segment (the path opens).
 * Characters, pictures and text under the pointer still select and move as before.
 */
export default function DirectOverlay({ width, height, zoom, clientToWorld, drawings, selectedIds, onSelectIds, onEdit, onLive, onRectCorners, onMoveMany, forwardClicks = true, paintedUnder, hitShape, covered, inputRef, onCursor, onCopy }: Props) {
  const pxOf = (px: number) => px / Math.max(0.02, zoom);
  const grip = pxOf(2.5), dot = pxOf(2.6), line = pxOf(1), hitRadius = pxOf(7);
  const [points, setPoints] = useState<Set<string>>(new Set());
  const [segments, setSegments] = useState<Set<string>>(new Set());
  const [live, setLiveState] = useState<Record<string, DrawPath[]> | null>(null);
  const [marquee, setMarquee] = useState<Box | null>(null);
  const [hover, setHover] = useState<{ cursor: CursorKind; id: string | null }>({ cursor: "direct", id: null });
  const [picked, setPicked] = useState<{ id: string; index: number } | null>(null);
  const drag = useRef<Drag | null>(null);
  /** Option held during a drag that copies (the double arrow). */
  const [copying, setCopying] = useState(false);
  const copies = (d: Drag | null) => Boolean(d && (d.kind === "points" || d.kind === "segment" ? onCopy : d.kind === "forwarded"));
  useEffect(() => {
    const key = (event: KeyboardEvent) => { if (event.key === "Alt" && copies(drag.current)) setCopying(event.altKey || (drag.current?.kind === "forwarded" && drag.current.alt)); };
    window.addEventListener("keydown", key);
    window.addEventListener("keyup", key);
    return () => { window.removeEventListener("keydown", key); window.removeEventListener("keyup", key); };
  });
  /** Over a fill the cursor shows the black box: worked out once a frame (it asks what is painted there). */
  const fillCheck = useRef<{ target: Element; x: number; y: number; world: Pt } | null>(null);
  const fillFrame = useRef(0);
  useEffect(() => () => cancelAnimationFrame(fillFrame.current), []);
  /** The drag as it now is, for the release: a quick one ends before its last move has been drawn. */
  const liveNow = useRef<Record<string, DrawPath[]> | null>(null);

  const drawingsRef = useRef(drawings);
  drawingsRef.current = drawings;
  // Copy (⌘C) reads the selection as it is now.
  const pickRef = useRef({ ids: selectedIds, points, segments });
  pickRef.current = { ids: selectedIds, points, segments };
  useEffect(() => {
    const read = () => pickRef.current.ids.flatMap((id) => {
      const drawing = drawingsRef.current.find((item) => item.id === id);
      if (!drawing) return [];
      const { points: pts, segments: segs } = pickRef.current;
      return [{ drawing, paths: copiedPieces(drawing.paths || [], (p, i) => pts.has(keyOf(id, p, i)), (p, i) => segs.has(keyOf(id, p, i))) }];
    });
    readRef.current = read;
    shownSelections.add(read);
    return () => { shownSelections.delete(read); };
  }, []);
  // Just pasted (pickAllPointsOf): once those drawings are here and picked, all their points are picked.
  useEffect(() => {
    const want = pickAllWhenShown;
    if (!want) return;
    const here = drawings.filter((item) => want.has(item.id) && selectedIds.includes(item.id));
    if (!here.length) return;
    pickAllWhenShown = null;
    setPoints(new Set(here.flatMap((item) => (item.paths || []).flatMap((path, p) => path.anchors.map((_, i) => keyOf(item.id, p, i))))));
    setSegments(new Set());
  }, [drawings, selectedIds]);
  // Picking here makes this the selection Copy reads first.
  const readRef = useRef<(() => Array<{ drawing: EditorObject; paths: DrawPath[] }>) | null>(null);
  useEffect(() => {
    const read = readRef.current;
    if (!read || (!points.size && !segments.size)) return;
    shownSelections.delete(read);
    shownSelections.add(read);
  }, [points, segments]);
  // Read through a ref: the key handler is set up once and must see the drawings as they are now.
  const byId = (id: string) => drawingsRef.current.find((item) => item.id === id);
  const pathsOf = (item: EditorObject): DrawPath[] => live?.[item.id] ?? item.paths ?? [];
  const shown = drawings.filter((item) => selectedIds.includes(item.id));
  // Points and segments of layers that are no longer selected (or no longer there) drop out of the selection.
  const there = (key: string, segmentKey: boolean) => {
    const { id, p, i } = parseKey(key), path = selectedIds.includes(id) ? byId(id)?.paths?.[p] : undefined;
    return Boolean(path && path.anchors[i] && (!segmentKey || path.closed || i < path.anchors.length - 1));
  };
  const valid = new Set([...points].filter((key) => there(key, false)));
  const segs = new Set([...segments].filter((key) => there(key, true)));
  const state = useRef({ valid, segs, drawings, onEdit, onMoveMany });
  state.current = { valid, segs, drawings, onEdit, onMoveMany };
  // Drawings picked whole (every point): they show no handles (Illustrator).
  const whole = new Set(shown.filter((item) => (item.paths || []).every((path, p) => path.anchors.every((_, i) => valid.has(keyOf(item.id, p, i))))).map((item) => item.id));

  const setLive = (next: Record<string, DrawPath[]> | null) => { liveNow.current = next; setLiveState(next); onLive(next); };
  useEffect(() => () => onLive(null), []); // eslint-disable-line react-hooks/exhaustive-deps

  // Inside a character an edited curve can come back as several (Animate's quadratics): what was picked is found again by its place.
  const refind = useRef<Record<string, DrawPath[]> | null>(null);
  useEffect(() => {
    const was = refind.current;
    refind.current = null;
    if (!was) return;
    const changed = Object.keys(was).filter((id) => byId(id)?.paths?.some((path, p) => path.anchors.length !== was[id][p]?.anchors.length));
    if (!changed.length) return;
    const spotOf = (id: string, p: number, i: number) => {
      const at = was[id]?.[p]?.anchors[i];
      const path = byId(id)?.paths?.[p];
      return at && path ? hitAnchor(path, at, 0.01) : -1;
    };
    const move = (keys: Set<string>, each: (id: string, p: number, i: number) => number[]) => new Set([...keys].flatMap((key) => {
      const { id, p, i } = parseKey(key);
      return changed.includes(id) ? each(id, p, i).map((to) => keyOf(id, p, to)) : [key];
    }));
    setPoints((keys) => move(keys, (id, p, i) => [spotOf(id, p, i)].filter((to) => to >= 0)));
    setSegments((keys) => move(keys, (id, p, i) => {
      const before = was[id]?.[p], path = byId(id)?.paths?.[p];
      if (!before || !path) return [];
      const from = spotOf(id, p, i), to = spotOf(id, p, segmentEnds(before, i)[1]), n = path.anchors.length;
      if (from < 0 || to < 0) return [];
      const run: number[] = [];
      for (let k = from; k !== to && run.length < n; k = (k + 1) % n) run.push(k);
      return run;
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drawings]);

  // While points or a segment are selected, Delete and the arrows are theirs, not the layers' (see EditorShell).
  const owns = valid.size > 0 || segs.size > 0;
  useEffect(() => {
    if (owns) document.body.dataset.cbPoints = "1";
    else delete document.body.dataset.cbPoints;
    return () => { delete document.body.dataset.cbPoints; };
  }, [owns]);

  /** Which drawing points the selection moves (a selected segment moves its two points). */
  const movingKeys = (keys: Set<string>, segKeys: Set<string>) => {
    const out = new Set(keys);
    segKeys.forEach((key) => { const { id, p, i } = parseKey(key); const path = byId(id)?.paths?.[p]; if (path) segmentEnds(path, i).forEach((end) => out.add(keyOf(id, p, end))); });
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
      const { valid: keys, segs: segNow, drawings: list, onEdit: edit, onMoveMany: moveMany } = state.current;
      if (!keys.size && !segNow.size) return;
      const steps: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
      if (event.key === "Delete" || event.key === "Backspace") {
        event.preventDefault();
        event.stopImmediatePropagation();
        const ids = new Set([...keys, ...segNow].map((k) => parseKey(k).id));
        const edits: [string, DrawPath[] | null][] = [];
        ids.forEach((id) => {
          const item = list.find((entry) => entry.id === id);
          if (!item) return;
          const next: DrawPath[] = [];
          (item.paths || []).forEach((path, p) => {
            const of = (set: Set<string>) => new Set(path.anchors.map((_, i) => i).filter((i) => set.has(keyOf(id, p, i))));
            next.push(...deleteAnchorsSplit(path, of(keys), of(segNow)));
          });
          edits.push([id, next.length ? next : null]);
        });
        setPoints(new Set());
        setSegments(new Set());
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
    const [from, to] = side === "out" ? [i, path.closed ? (i + 1) % n : i + 1] : [path.closed ? (i - 1 + n) % n : i - 1, i];
    if (!whole.has(id) && valid.has(keyOf(id, p, i))) return true;
    if (from < 0 || to >= n) return false; // an open path's end has no segment there
    if (segs.has(keyOf(id, p, from))) return true;
    // Illustrator: a selected point's handles, and the handles facing it across its two segments; a drawing picked whole shows just
    // its filled squares.
    return !whole.has(id) && (valid.has(keyOf(id, p, from)) || valid.has(keyOf(id, p, to)));
  };
  const knobsOf = (item: EditorObject) => (item.rect && shown.length === 1 && shown[0].id === item.id && !live ? liveCornerKnobs(item.rect, pxOf(12) / (item.scale || 1)) : []);

  const worldPath = (item: EditorObject, path: DrawPath): DrawPath => ({
    ...path,
    anchors: path.anchors.map((a) => { const p = drawingToWorld(item, a), i = drawingToWorld(item, { x: a.inX, y: a.inY }), o = drawingToWorld(item, { x: a.outX, y: a.outY }); return { x: p.x, y: p.y, inX: i.x, inY: i.y, outX: o.x, outY: o.y }; }),
  });
  /** A drawing's segment nearest to a point on the stage, within `reach` of it. */
  type LineHit = Extract<Hit, { kind: "segment" }> & { d: number; at: Pt };
  const nearestSegment = (item: EditorObject, world: Pt, reach: number): LineHit | null => {
    let best: LineHit | null = null;
    pathsOf(item).forEach((path, p) => {
      const spot = hitSegment(worldPath(item, path), world, best ? best.d : reach);
      if (spot && (!best || spot.d < best.d)) best = { kind: "segment", id: item.id, p, i: spot.index, t: spot.t, d: spot.d, at: { x: spot.x, y: spot.y } };
    });
    return best;
  };
  const hitAt = (world: Pt): Hit | null => {
    // On the drawings already picked: the nearest of their points and the handles that show (on a tie, the point).
    let near: { hit: Hit; d: number } | null = null;
    for (const item of shown) {
      const local = worldToDrawing(item, world), radius = hitRadius / (item.scale || 1);
      const knob = knobsOf(item).findIndex((k) => Math.hypot(k.x - local.x, k.y - local.y) <= radius);
      if (knob >= 0) return { kind: "corner", id: item.id, index: knob };
      const paths = pathsOf(item);
      const take = (x: number, y: number, hit: Hit) => { const at = drawingToWorld(item, { x, y }), d = Math.hypot(at.x - world.x, at.y - world.y); if (d <= hitRadius && (!near || d < near.d)) near = { hit, d }; };
      paths.forEach((path, p) => path.anchors.forEach((a, i) => take(a.x, a.y, { kind: "point", id: item.id, p, i })));
      paths.forEach((path, p) => path.anchors.forEach((a, i) => {
        if ((a.outX !== a.x || a.outY !== a.y) && handleShown(item.id, p, path, i, "out")) take(a.outX, a.outY, { kind: "handle", id: item.id, p, i, side: "out" });
        if ((a.inX !== a.x || a.inY !== a.y) && handleShown(item.id, p, path, i, "in")) take(a.inX, a.inY, { kind: "handle", id: item.id, p, i, side: "in" });
      }));
    }
    if (near) return (near as { hit: Hit }).hit;
    // Then the nearest line (one already picked wins unless another is clearly nearer; one hidden behind other art is passed over);
    // on another drawing's line, its point there.
    const lines: { hit: LineHit; item: EditorObject; score: number }[] = [];
    for (const item of [...shown, ...drawings.filter((entry) => !selectedIds.includes(entry.id) && !entry.locked)]) {
      const hit = nearestSegment(item, world, hitRadius);
      if (hit) lines.push({ hit, item, score: hit.d - (selectedIds.includes(item.id) ? pxOf(3) : 0) });
    }
    const line = lines.sort((a, b) => a.score - b.score).find(({ hit, item }) => selectedIds.includes(item.id) || !covered?.(item.id, hit.at));
    if (!line) return null;
    const { hit, item } = line;
    const i = hitAnchor(worldPath(item, pathsOf(item)[hit.p]), world, hitRadius);
    return i >= 0 ? { kind: "point", id: hit.id, p: hit.p, i } : hit;
  };
  /** A drawing painted under the pointer, away from its path: the segment whose line it is, or null on its fill. */
  const lineAt = (item: EditorObject, world: Pt): Hit | null => {
    const spot = nearestSegment(item, world, Infinity);
    if (!spot) return null;
    const filled = Boolean(item.fillColor && item.fillColor !== "none" && item.fillColor !== "transparent");
    const half = item.strokeColor && item.strokeColor !== "none" ? (Number(item.strokeWidth || 0) / 2) * drawingLineScale(item) : 0;
    if (!filled || spot.d <= half) return spot;
    const ctx = document.createElement("canvas").getContext("2d");
    const inFill = ctx?.isPointInPath(new Path2D(pathsOf(item).map((path) => pathD(worldPath(item, path))).join(" ")), world.x, world.y);
    return inFill ? null : spot;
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

  /** Whether a fill of a drawing is painted here (not its line). */
  const fillAt = (at: { target: Element; x: number; y: number; world: Pt }) => {
    if (hitShape) { const shape = hitShape(at.world); return Boolean(shape && "inside" in shape && shape.inside.length); }
    const found = elementUnder(at.target as HTMLElement | SVGElement, at.x, at.y);
    const under = paintedUnder ? paintedUnder(at.x, at.y, found) : found;
    const drawingEl = under?.closest<HTMLElement>(".cb-stage-drawing");
    const item = drawingEl ? drawingsRef.current.find((entry) => entry.id === drawingEl.dataset.editorObjectId && !entry.locked) : undefined;
    return Boolean(item && !lineAt(item, at.world));
  };
  const press = (event: React.PointerEvent<Element>) => {
    if (event.button !== 0) return;
    const svg = event.currentTarget;
    const world = clientToWorld(event.clientX, event.clientY);
    const shift = event.shiftKey;
    let hit = hitAt(world);
    lastForward.current = null;
    let painted: EditorObject | undefined;
    let under: Element | null = null;
    let inside: string[] | null = null;
    if (!hit && hitShape) {
      const shape = hitShape(world);
      if (shape && "line" in shape) { const item = byId(shape.line); hit = item ? nearestSegment(item, world, Infinity) : null; }
      else inside = shape?.inside ?? null;
    } else if (!hit) {
      // Picked by what is painted, never by a layer's box (Illustrator).
      const found = elementUnder(svg as HTMLElement | SVGElement, event.clientX, event.clientY);
      under = paintedUnder ? paintedUnder(event.clientX, event.clientY, found) : found;
      const drawingEl = under?.closest<HTMLElement>(".cb-stage-drawing");
      painted = drawingEl ? drawings.find((entry) => entry.id === drawingEl.dataset.editorObjectId && !entry.locked) : undefined;
      // Anywhere on a thick line is that line's segment, not the whole drawing.
      if (painted) hit = lineAt(painted, world);
    }
    if (!hit) {
      if (inside?.length) {
        // Inside a shape: all its points, and a drag moves them (Illustrator).
        event.preventDefault();
        event.stopPropagation();
        const all = new Set<string>(shift ? valid : []);
        inside.forEach((id) => { const item = byId(id); (item?.paths || []).forEach((path, p) => path.anchors.forEach((_, i) => all.add(keyOf(id, p, i)))); });
        setPoints(all);
        setSegments(new Set());
        select(shift ? union(selectedIds, inside) : inside);
        beginPoints(svg, event, world, all);
        return;
      }
      const item = painted;
      if (item) {
        // Inside a shape (its fill): all its points, and a drag moves them (Illustrator).
        event.preventDefault();
        event.stopPropagation();
        const all = new Set<string>(shift ? valid : []);
        (item.paths || []).forEach((path, p) => path.anchors.forEach((_, i) => all.add(keyOf(item.id, p, i))));
        setPoints(all);
        setSegments(new Set());
        select(shift ? union(selectedIds, [item.id]) : [item.id]);
        beginPoints(svg, event, world, all);
        return;
      }
      const layer = forwardClicks ? under?.closest("[data-editor-object-id]") : null;
      if (under && layer) {
        // A character, picture or text: it selects and moves as with the Selection tools.
        setPoints(new Set());
        setSegments(new Set());
        drag.current = { kind: "forwarded", target: under, start: world, moved: false, alt: event.altKey };
        if (event.altKey) setCopying(true);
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
      drag.current = { kind: "handle", id: hit.id, p: hit.p, i: hit.i, side: hit.side, start: world, base: pathsOf(item), moved: false };
      return;
    }
    if (hit.kind === "point") {
      const key = keyOf(hit.id, hit.p, hit.i);
      let next = new Set(valid);
      if (shift) { if (next.has(key)) next.delete(key); else next.add(key); }
      else if (!next.has(key)) next = new Set([key]);
      setPoints(next);
      setSegments(new Set());
      select(shift || valid.has(key) ? union(selectedIds, [hit.id]) : [hit.id]);
      if (next.has(key)) beginPoints(svg, event, world, next, shift ? undefined : key);
      return;
    }
    // A segment: it is selected (its handles show); a drag bends it, or moves a straight one, along with whatever else is picked.
    const key = keyOf(hit.id, hit.p, hit.i);
    let keys = valid;
    let picks = new Set(segs);
    if (shift) { if (picks.has(key)) picks.delete(key); else picks.add(key); }
    else if (!picks.has(key)) { picks = new Set([key]); keys = new Set(); }
    setSegments(picks);
    setPoints(keys);
    select(shift || segs.has(key) ? union(selectedIds, [hit.id]) : [hit.id]);
    if (!picks.has(key)) return;
    const base: Record<string, DrawPath[]> = {};
    [...keys, ...picks].forEach((k) => { const { id } = parseKey(k), entry = byId(id); if (entry) base[id] = pathsOf(entry); });
    drag.current = { kind: "segment", id: hit.id, p: hit.p, i: hit.i, t: hit.t, start: world, base, keys, segs: picks, alone: !shift, moved: false };
  };
  const beginPoints = (svg: Element, event: React.PointerEvent, world: Pt, keys: Set<string>, only?: string) => {
    svg.setPointerCapture?.(event.pointerId);
    const base: Record<string, DrawPath[]> = {};
    keys.forEach((key) => { const { id } = parseKey(key); const item = byId(id); if (item) base[id] = pathsOf(item); });
    drag.current = { kind: "points", start: world, base, keys, only, moved: false, delta: { x: 0, y: 0 } };
  };

  const far = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y) >= pxOf(3);
  const move = (event: React.PointerEvent<Element>) => {
    const world = clientToWorld(event.clientX, event.clientY);
    const current = drag.current;
    if (!current) {
      const hit = hitAt(world);
      if (!hit) {
        // Nothing to pick by a point or a line: the black box when over a fill (looked at once a frame).
        fillCheck.current = { target: event.currentTarget, x: event.clientX, y: event.clientY, world };
        if (!fillFrame.current) fillFrame.current = requestAnimationFrame(() => {
          fillFrame.current = 0;
          const at = fillCheck.current;
          fillCheck.current = null;
          if (!at || drag.current) return;
          const cursor: CursorKind = fillAt(at) ? "direct-fill" : "direct";
          setHover((was) => (was.cursor === cursor && was.id === null ? was : { cursor, id: null }));
        });
        return;
      }
      fillCheck.current = null;
      const cursor: CursorKind = hit.kind === "point" ? "direct-point" : hit.kind === "segment" ? "direct-path" : "direct";
      const id = !selectedIds.includes(hit.id) ? hit.id : null;
      if (cursor !== hover.cursor || id !== hover.id) setHover({ cursor, id });
      return;
    }
    const copyNow = copies(current) && (event.altKey || (current.kind === "forwarded" && current.alt));
    if (copyNow !== copying) setCopying(copyNow);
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
      if (!current.moved && Math.hypot(world.x - current.start.x, world.y - current.start.y) < pxOf(1)) return;
      current.moved = true;
      // It moves by as much as the pointer, so it does not jump to where it was grabbed.
      const held = current.base[current.p].anchors[current.i], from = worldToDrawing(item, current.start);
      const x = (current.side === "out" ? held.outX : held.inX) + local.x - from.x, y = (current.side === "out" ? held.outY : held.inY) + local.y - from.y;
      const paths = current.base.map((path, p) => (p !== current.p ? path : { ...path, anchors: path.anchors.map((a, i) => (i === current.i ? moveHandle(a, current.side, x, y, event.altKey) : a)) }));
      setLive({ [item.id]: paths });
      return;
    }
    if (!current.moved && !far(world, current.start)) return;
    current.moved = true;
    // The picked points and the ends of the straight segments move; the curved segments bend (one whose two ends move goes with them).
    const ends = (key: string) => { const { id, p, i } = parseKey(key); return segmentEnds(current.base[id][p], i).map((end) => keyOf(id, p, end)); };
    const moving = new Set(current.keys);
    const curved: string[] = [];
    current.segs.forEach((key) => {
      const { id, p, i } = parseKey(key), path = current.base[id][p], [from, to] = segmentEnds(path, i), a = path.anchors[from], b = path.anchors[to];
      if (a.outX === a.x && a.outY === a.y && b.inX === b.x && b.inY === b.y) ends(key).forEach((end) => moving.add(end));
      else curved.push(key);
    });
    const dx = world.x - current.start.x, dy = world.y - current.start.y;
    const next = movedPaths(moving, current.base, current.start, dx, dy);
    curved.filter((key) => !ends(key).every((end) => moving.has(end))).forEach((key) => {
      const { id, p, i } = parseKey(key), owner = byId(id);
      if (!owner || !next[id]) return;
      const from = worldToDrawing(owner, current.start), to = worldToDrawing(owner, world);
      const grabbed = id === current.id && p === current.p && i === current.i;
      next[id] = next[id].map((path, index) => (index === p ? dragSegment(path, i, grabbed ? current.t : 0.5, to.x - from.x, to.y - from.y, Boolean(hitShape)) : path));
    });
    setLive(next);
  };

  const release = (event: React.PointerEvent<Element>) => {
    event.currentTarget.releasePointerCapture?.(event.pointerId);
    const current = drag.current;
    drag.current = null;
    setCopying(false);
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
        if (!current.additive) { setPoints(new Set()); setSegments(new Set()); select([]); }
        return;
      }
      // The points inside the box, and the segments it crosses between points outside it (Illustrator).
      const b = current.box, lx = Math.min(b.x0, b.x1), hx = Math.max(b.x0, b.x1), ly = Math.min(b.y0, b.y1), hy = Math.max(b.y0, b.y1);
      const inside = new Set<string>(current.additive ? valid : []);
      const crossed = new Set<string>(current.additive ? segs : []);
      const ids: string[] = [];
      const took = (id: string) => { if (!ids.includes(id)) ids.push(id); };
      drawings.filter((item) => !item.locked).forEach((item) => {
        (item.paths || []).forEach((path, p) => {
          const world = worldPath(item, path);
          const held = new Set<number>();
          world.anchors.forEach((w, i) => { if (w.x >= lx && w.x <= hx && w.y >= ly && w.y <= hy) { held.add(i); inside.add(keyOf(item.id, p, i)); took(item.id); } });
          segmentsInBox(world, b).forEach((i) => { if (!segmentEnds(path, i).some((end) => held.has(end))) { crossed.add(keyOf(item.id, p, i)); took(item.id); } });
        });
      });
      setPoints(inside);
      setSegments(crossed);
      select(current.additive ? union(selectedIds, ids) : ids);
      return;
    }
    if (current.kind === "corner") {
      if (current.moved) window.setTimeout(() => window.dispatchEvent(new Event(SCRUB_END)), 60);
      else setPicked(current.single ? null : { id: current.id, index: current.index });
      return;
    }
    const result = liveNow.current;
    setLive(null);
    if (!current.moved && current.kind === "segment" && current.alone) {
      // A click (no drag) on one of several picked segments leaves just that one.
      setSegments(new Set([keyOf(current.id, current.p, current.i)]));
      setPoints(new Set());
      select([current.id]);
    }
    if (!current.moved && current.kind === "points" && current.only) {
      // And a click on one of several picked points leaves just that point.
      setPoints(new Set([current.only]));
      select([parseKey(current.only).id]);
    }
    if (!current.moved || !result) return;
    if (event.altKey && onCopy) {
      // Option+drag: the drawings are copied where they were, then the drag changes them (one undo step).
      window.dispatchEvent(new Event(SCRUB_START));
      const renames = onCopy(Object.keys(result)) || {};
      if (current.kind === "points") {
        const { moves, edits } = splitWhole(current.keys, result, drawings, current.delta.x, current.delta.y);
        if (moves.length) onMoveMany?.(moves);
        edits.forEach(([id, paths]) => onEdit(id, paths));
      } else Object.entries(result).forEach(([id, paths]) => onEdit(id, paths));
      window.setTimeout(() => window.dispatchEvent(new Event(SCRUB_END)), 60);
      const renamed = (key: string) => { const { id, p, i } = parseKey(key); return renames[id] ? keyOf(renames[id], p, i) : key; };
      if (Object.keys(renames).length) {
        setPoints((was) => new Set([...was].map(renamed)));
        setSegments((was) => new Set([...was].map(renamed)));
        if (hitShape) refind.current = Object.fromEntries(Object.entries(result).map(([id, paths]) => [renames[id] ?? id, paths]));
      } else if (hitShape) refind.current = result;
      return;
    }
    if (hitShape) refind.current = result;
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
  const leave = () => { fillCheck.current = null; setHover({ cursor: "direct", id: null }); };
  ownInput.current = { press, move, release, doubleClick, leave };
  if (inputRef) inputRef.current = ownInput.current;
  const cursorKind: CursorKind = copying ? "direct-copy" : hover.cursor;
  const cursorCss = CURSORS[cursorKind];
  useEffect(() => { onCursor?.(cursorCss); }, [cursorCss, onCursor]);
  useEffect(() => () => { if (inputRef && inputRef.current === ownInput.current) inputRef.current = null; }, [inputRef]);

  const point = (x: number, y: number, filled: boolean) => (filled
    ? <rect x={x - grip} y={y - grip} width={grip * 2} height={grip * 2} fill={AI_BLUE} />
    : <rect x={x - grip + line / 2} y={y - grip + line / 2} width={grip * 2 - line} height={grip * 2 - line} fill="#fff" stroke={AI_BLUE} strokeWidth={line} />);
  const hovered = hover.id ? byId(hover.id) : undefined;

  return (
    <svg className="cb-direct-overlay" data-cursor={cursorKind} style={{ position: "absolute", left: 0, top: 0, width, height, overflow: "visible", zIndex: 5001, cursor: cursorCss, touchAction: "none", pointerEvents: inputRef ? "none" : undefined }}
      {...(inputRef ? {} : { onPointerDown: press, onPointerMove: move, onPointerUp: release, onPointerCancel: release, onDoubleClick: doubleClick, onPointerLeave: leave })}>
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
