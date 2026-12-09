"use client";

import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { EditorObject } from "@/types";
import PanelClose from "@/components/PanelClose";
import { pathsBounds } from "@/lib/drawing";
import { drawingShapes, MITER_LIMIT } from "@/lib/drawStroke";
import type { SymbolPlayer } from "@/lib/native/symbolPlayer";
import { PLAIN_DRAWING, usePickedSymbols } from "@/lib/pickedSymbols";
import DontShowAgain from "./DontShowAgain";

/** A symbol's drawings as one small picture (each drawing where it stands in the symbol). */
export function SymbolPreview({ children, size = 40 }: { children: EditorObject[]; size?: number }) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const parts = children.map((child) => {
    const paths = child.paths || [];
    const { shapes, pad } = drawingShapes(child, paths);
    const b = pathsBounds(paths), s = Math.abs(child.scale || 1);
    const r = (Math.hypot(b.width, b.height) / 2 + pad) * s;
    const cx = Number(child.x || 0) + (b.minX + b.width / 2) * s, cy = Number(child.y || 0) + (b.minY + b.height / 2) * s;
    x0 = Math.min(x0, cx - r); y0 = Math.min(y0, cy - r); x1 = Math.max(x1, cx + r); y1 = Math.max(y1, cy + r);
    return { child, shapes };
  });
  if (!parts.length || !Number.isFinite(x0)) return <svg width={size} height={size} aria-hidden="true" />;
  const w = Math.max(1, x1 - x0), h = Math.max(1, y1 - y0);
  return (
    <svg width={size} height={size} viewBox={`${x0} ${y0} ${w} ${h}`} preserveAspectRatio="xMidYMid meet" aria-hidden="true">
      {parts.map(({ child, shapes }, index) => (
        <g key={index} transform={`translate(${child.x || 0} ${child.y || 0}) rotate(${child.rotation || 0}) scale(${(child.scale || 1) * (child.flipX ? -1 : 1)} ${child.scale || 1})`} opacity={child.opacity ?? 1}>
          {shapes.map((shape, i) => <path key={i} d={shape.d} fill={shape.fill} stroke={shape.stroke} strokeWidth={shape.strokeWidth} strokeDasharray={shape.dash} strokeLinecap={shape.cap} strokeLinejoin={shape.join || "round"} strokeMiterlimit={MITER_LIMIT} opacity={shape.opacity} />)}
        </g>
      ))}
    </svg>
  );
}

/** Inside a character: its own symbols (the Animate file's library), drawn by the character's renderer. */
/** One library item as the panel shows it: `name` is the item's own name, `folder` the folder path it is in ("A/B" = B inside A). */
/** `readOnly`: browsed only (a character's pose in This project): double-clicking its name opens it instead of renaming it. */
export type LibraryEntry = { id: string; name: string; folder?: string; locked?: boolean; readOnly?: boolean };
/**
 * What the Library panel shows and does: the scene's symbols (EditorShell) or, inside a character, the character's own library
 * (NativePoseEditor, lib/native/libraryOps). The same panel, menu, shortcuts and dialogs for both.
 */
export type LibraryModel = {
  kind: "scene" | "character";
  /** Shown as the panel's title tooltip (the character's name inside a character). */
  title?: string;
  entries: LibraryEntry[];
  /** Folders (paths); the entries' own folders are added to them. */
  folders: string[];
  /** Instances of each item (worked out when asked: Select all unused, Delete, a row's tooltip). */
  usesOf: () => Map<string, number>;
  /** The thumbnail of an item, `size` px. */
  preview: (id: string, size?: number) => ReactNode;
  /** How an item plays in the preview at the top (null: its thumbnail, still). The same function until the library changes. */
  player?: (id: string) => SymbolPlayer | null;
  /** The parts picked in the open pose are ticked here (lib/pickedSymbols). */
  followsStage?: boolean;
  /** What a row carries when dragged (onto the canvas, or the pose inside a character). */
  dragType: string;
  /** Folders start closed (a character's library has many). */
  foldersStartClosed?: boolean;
  /** When given, New Symbol… asks for the name in the panel (this name first) and hands it to onNewSymbol. */
  newSymbolName?: () => string;
  onNewSymbol: (name?: string) => void;
  onEdit: (id: string) => void;
  /** A new own name (the folder stays). */
  onRename: (id: string, name: string) => void;
  onDuplicate: (ids: string[]) => void;
  /** Asks first when an item is used. */
  onDelete: (ids: string[]) => void;
  onLock: (ids: string[], locked: boolean) => void;
  /** A new folder in `parent` (the top when undefined); the ticked items move into it when given. */
  onNewFolder: (parent: string | undefined, moveIds?: string[]) => void;
  onMoveToFolder: (ids: string[], folder: string | undefined) => void;
  /** A folder's own name changed (its path's last part). */
  onRenameFolder: (path: string, name: string) => void;
  /** The folder goes; what is in it moves up to the folder that held it. */
  onDeleteFolder: (path: string) => void;
  /** Shown when there are no items. */
  emptyNote?: string;
  /** Browse only (a character's library seen from the scene): nothing is renamed, moved, made or deleted here. */
  readOnly?: boolean;
  /** Folders listed before the others (a character's Poses). */
  firstFolders?: string[];
  /** Folders open at the start even when folders start closed. */
  openFolders?: string[];
  /** What a dragged row carries as dragType (default: its id); null: the row is not dragged out. */
  dragData?: (id: string) => string | null;
  /** A row's own drag type, when the library mixes kinds (This project's symbols and the characters' poses; default: dragType). */
  dragTypeOf?: (id: string) => string;
  /** A row's tooltip (default, or when it gives null: its uses and what dragging / double-clicking does). */
  rowTitle?: (id: string) => string | null;
  /** A line above the list (e.g. while the library is still loading). */
  note?: string;
  /** Folders that are browsed only (a character's folder in This project): not renamed by double-clicking. */
  isReadOnlyFolder?: (path: string) => boolean;
};
/** One library the Library panel can show (Animate's document menu): the project's, or a character's. */
export type LibraryDocument = { id: string; label: string };
export type NativeLibrary = LibraryModel;

// Previews of a character's own symbols (often hundreds) are drawn only when their row is in view, a few per frame,
// so opening a pose with the Library open never waits for them (drawing them all at once froze the pose for seconds).
const previewQueue: Array<() => void> = [];
let previewRunning = false;
function runPreviews() {
  const start = performance.now();
  while (previewQueue.length && performance.now() - start < 8) previewQueue.shift()!();
  if (previewQueue.length) requestAnimationFrame(runPreviews);
  else previewRunning = false;
}
function queuePreview(job: () => void) {
  previewQueue.push(job);
  if (!previewRunning) { previewRunning = true; requestAnimationFrame(runPreviews); }
}

export function NativePreview({ item, draw, size = 34 }: { item: string; draw: (item: string, canvas: HTMLCanvasElement) => void; size?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  // Drawn again only at a few sizes, not at every step of the thumbnail slider.
  const res = [68, 136, 272].find((px) => px >= size * 2) ?? 400;
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    let done = false, queued = false, gone = false;
    const job = () => { if (gone || done) return; done = true; draw(item, canvas); };
    const observer = new IntersectionObserver((entries) => {
      if (done || queued || !entries.some((entry) => entry.isIntersecting)) return;
      queued = true;
      queuePreview(job);
      observer.disconnect();
    }, { root: canvas.closest(".cb-lib-list"), rootMargin: "120px 0px" });
    observer.observe(canvas);
    return () => { gone = true; observer.disconnect(); };
  }, [item, draw, res]);
  return <canvas ref={ref} width={res} height={res} style={{ width: size, height: size }} />;
}

const isTyping = (target: EventTarget | null) => {
  const el = target as HTMLElement | null;
  return Boolean(el && (/^(input|textarea|select)$/i.test(el.tagName) || el.isContentEditable));
};

const Tick = () => <svg className="cb-lib-tick" viewBox="0 0 14 11" aria-hidden="true"><polyline points="13.1 1.2 4.5 9.8 0.6 5.9" fill="none" stroke="#fff" strokeWidth="1.2" /></svg>;
const LockGlyph = () => <svg className="cb-lib-lock" viewBox="0 0 10 12" aria-hidden="true"><rect x="1" y="5" width="8" height="6.2" rx="1.2" fill="currentColor" /><path d="M2.8 5V3.4a2.2 2.2 0 0 1 4.4 0V5" fill="none" stroke="currentColor" strokeWidth="1.2" /></svg>;
const FolderGlyph = () => <svg viewBox="0 0 11.3 8.7" aria-hidden="true"><rect x=".4" y="2.8" width="10.49" height="5.45" fill="none" stroke="currentColor" strokeWidth=".81" /><polyline points=".4 2.8 .4 .4 5.16 .4 7.7 2.8" fill="none" stroke="currentColor" strokeWidth=".81" /></svg>;
const PlusGlyph = () => <svg viewBox="0 0 10 9" aria-hidden="true"><path d="M4.62.05v8.2M9.24 4.15H0" fill="none" stroke="currentColor" strokeWidth=".81" /></svg>;
const TrashGlyph = () => (
  <svg viewBox="0 0 9.4 9.6" aria-hidden="true">
    <path d="M.51 3.38h7.78c.28 0 .51-.25.51-.55v-.69c0-.3-.23-.55-.51-.55H.51c-.28 0-.51.25-.51.55v.69c0 .3.23.55.51.55Z" fill="currentColor" />
    <path d="M.97 2.75l.33 5.2c.05.7.59 1.23 1.29 1.23h3.62c.7 0 1.24-.53 1.29-1.23l.32-5.2Z" fill="currentColor" />
    <path d="M3.3 4.1l.25 3.9M5.6 4.1l-.25 3.9" stroke="#444343" strokeWidth=".55" strokeLinecap="round" />
    <path d="M3.63.2h1.54c.53 0 .96.43.96.96v1.2H2.67v-1.2C2.67.63 3.1.2 3.63.2Z" fill="none" stroke="currentColor" strokeWidth=".41" />
  </svg>
);

// ---- List view / Grid view and the size of the thumbnails, remembered.
type LibraryView = { view: "list" | "grid"; list: number; grid: number };
const VIEW_KEY = "cb-library-view";
const VIEW_DEFAULT: LibraryView = { view: "list", list: 39, grid: 92 };
const VIEW_SIZES = { list: [24, 140], grid: [56, 220] } as const;
const savedView = (): LibraryView | null => {
  try {
    const saved = JSON.parse(window.localStorage.getItem(VIEW_KEY) || "null");
    if (!saved) return null;
    const size = (which: "list" | "grid") => Math.max(VIEW_SIZES[which][0], Math.min(VIEW_SIZES[which][1], Number(saved[which]) || VIEW_DEFAULT[which]));
    return { view: saved.view === "grid" ? "grid" : "list", list: size("list"), grid: size("grid") };
  } catch { return null; }
};
const ListGlyph = () => <svg viewBox="0 0 14 12" aria-hidden="true"><path d="M1 1.5h2M1 6h2M1 10.5h2M5 1.5h8M5 6h8M5 10.5h8" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" /></svg>;
const GridGlyph = () => <svg viewBox="0 0 13 13" aria-hidden="true"><g fill="currentColor"><rect width="5.5" height="5.5" rx="1" /><rect x="7.5" width="5.5" height="5.5" rx="1" /><rect y="7.5" width="5.5" height="5.5" rx="1" /><rect x="7.5" y="7.5" width="5.5" height="5.5" rx="1" /></g></svg>;

/** The preview at the top (Animate's): the symbol picked below, with Play / Stop. It goes on playing from one symbol to the next. */
const NOTE_H = 20; // the line under the drawing (.cb-lib-stage padding-bottom)
function PreviewStage({ entry, model, drawing }: { entry: LibraryEntry | null; model: LibraryModel; drawing: boolean }) {
  const [playing, setPlaying] = useState(false);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const id = entry?.id ?? null, make = model.player;
  const player = useMemo(() => { try { return id && make ? make(id) : null; } catch { return null; } }, [id, make]);
  useEffect(() => {
    const box = stage.current;
    if (!box) return;
    const fit = () => setSize({ w: box.clientWidth, h: Math.max(0, box.clientHeight - NOTE_H) });
    const watch = new ResizeObserver(fit);
    watch.observe(box);
    fit();
    return () => watch.disconnect();
  }, []);
  const moves = Boolean(player && player.frames > 1), running = playing && moves;
  useEffect(() => {
    const target = canvas.current;
    if (!target || !player || !size.w || !size.h) return;
    target.width = Math.round(size.w * 2);
    target.height = Math.round(size.h * 2);
    player.draw(target, 0);
    if (!running) return;
    const start = performance.now();
    let last = 0, next = 0;
    const step = () => {
      const frame = Math.floor(((performance.now() - start) / 1000) * player.fps) % player.frames;
      if (frame !== last) { last = frame; target.dataset.frame = String(frame); player.draw(target, frame); }
      next = requestAnimationFrame(step);
    };
    next = requestAnimationFrame(step);
    return () => cancelAnimationFrame(next);
  }, [player, running, size.w, size.h]);
  const note = !entry ? (drawing ? "The part picked is a drawing, not a symbol" : "Pick a symbol to see it here") : !player ? "" : player.kind === "self" ? `Its own movement · ${player.frames} frames` : player.kind === "pose" ? `How it moves in the pose · ${player.frames} frames` : "Does not move";
  return (
    <div className="cb-lib-stage" ref={stage}>
      {player ? <canvas ref={canvas} data-kind={player.kind} /> : entry && <span className="cb-lib-stage-still">{model.preview(entry.id, Math.max(40, Math.min(size.w, size.h) - 24))}</span>}
      <span className="cb-lib-stage-note">{note}</span>
      <button type="button" className="cb-lib-play" disabled={!moves && !running} aria-pressed={running} aria-label={running ? "Stop" : "Play"}
        title={running ? "Stop" : moves ? "Play: see how this symbol moves" : "This symbol does not move"} onClick={() => setPlaying((now) => !now || !moves)}>
        <svg viewBox="0 0 12 12" aria-hidden="true">{running ? <rect x="2" y="2" width="8" height="8" rx="1" fill="currentColor" /> : <path d="M2.5 1.2v9.6L10.8 6z" fill="currentColor" />}</svg>
      </button>
    </div>
  );
}

type Geometry = { left: number; top: number; width: number; height: number };
const GEOMETRY_KEY = "cb-library-geometry";
const MIN_W = 250, MIN_H = 360;
/** Inside the window: not smaller than a usable panel, never wider or taller than the window, the title bar always reachable. */
function clampGeometry(g: Geometry): Geometry {
  const vw = typeof window === "undefined" ? 1600 : window.innerWidth, vh = typeof window === "undefined" ? 1000 : window.innerHeight;
  const width = Math.round(Math.max(MIN_W, Math.min(vw - 16, g.width)));
  const height = Math.round(Math.max(MIN_H, Math.min(vh - 16, g.height)));
  const left = Math.round(Math.max(60 - width, Math.min(vw - 60, g.left)));
  const top = Math.round(Math.max(0, Math.min(vh - 40, g.top)));
  return { left, top, width, height };
}

type MenuItem = { label: string; shortcut?: string; enabled: boolean; run?: () => void; submenu?: boolean };

/** Symbol Properties (Animate's dialog): Name, Type, and Edit / Cancel / OK. Also Convert to Symbol (F8) and New Symbol…, without Edit. */
export function SymbolPropertiesDialog({ title, initial, readOnly, onOk, onCancel, onEdit }: { title: string; initial: string; readOnly?: boolean; onOk: (name: string) => void; onCancel: () => void; onEdit?: (name: string) => void }) {
  const [name, setName] = useState(initial);
  const final = () => name.trim() || initial;
  return (
    <div className="cb-cp-modal" onPointerDown={(event) => { if (event.target === event.currentTarget) onCancel(); }}>
      <div className="cb-sym-props" role="dialog" aria-modal="true" aria-label={title}
        onKeyDown={(event) => { event.stopPropagation(); if (event.key === "Escape") { event.preventDefault(); onCancel(); } else if (event.key === "Enter" && !(event.target instanceof HTMLButtonElement)) { event.preventDefault(); onOk(final()); } }}>
        <header><PanelClose onClose={onCancel} label="Cancel" />{title}</header>
        <div className="cb-sym-props-body">
          <label className="cb-sym-props-label" htmlFor="cb-sym-props-name">Name</label>
          <input id="cb-sym-props-name" className="cb-sym-props-name" autoFocus={!readOnly} readOnly={readOnly} value={name}
            onChange={(event) => setName(event.target.value)} onFocus={(event) => event.currentTarget.select()} aria-label="Symbol name"
            title={readOnly ? "The symbol is locked (Unlock it in the Library menu to rename it)" : undefined} />
          <div className="cb-sym-props-row">
            <span className="cb-sym-props-type" title="Type: every symbol is a Symbol (drawings shared by all its instances)">
              <select aria-label="Type" defaultValue="symbol"><option value="symbol">Symbol</option></select>
              <i aria-hidden="true" />
              <svg viewBox="0 0 12 6.5" aria-hidden="true"><polyline points="1 1 6 5.6 11 1" fill="none" stroke="#fff" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.3" /></svg>
            </span>
            <span className="cb-sym-props-gap" />
            {onEdit && <button type="button" disabled={readOnly} onClick={() => onEdit(final())} title="Edit the symbol (every instance changes)">Edit</button>}
            <button type="button" onClick={onCancel}>Cancel</button>
            <button type="button" className="ok" onClick={() => onOk(final())}>OK</button>
          </div>
        </div>
      </div>
    </div>
  );
}

const folderOf = (path: string) => (path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : undefined);
const leafOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);

type Props = {
  left: number; top: number; onClose: () => void; model: LibraryModel;
  /** Animate's document menu above the list: the libraries there are to choose from, the one shown, and a change of it. */
  documents?: LibraryDocument[]; documentId?: string; onDocument?: (id: string) => void;
};

/** Library (⌘L, Animate's Library panel, from the design SVG): the scene's symbols, or a character's own library inside it. */
export default function LibraryPanel({ left, top, onClose, model, documents, documentId, onDocument }: Props) {
  const [selected, setSelected] = useState<string[]>([]);
  const [anchor, setAnchor] = useState<string | null>(null);
  const [pickedFolder, setPickedFolder] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renamingFolder, setRenamingFolder] = useState<string | null>(null);
  /** Folders opened (when they start closed) or closed (when they start open). */
  const [toggled, setToggled] = useState<Set<string>>(new Set());
  const [overFolder, setOverFolder] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ left: number; top: number } | null>(null);
  const [moveMenu, setMoveMenu] = useState<{ left: number; top: number } | null>(null);
  const [propsFor, setPropsFor] = useState<string | null>(null);
  const [naming, setNaming] = useState<string | null>(null);

  // A different library (the scene's, a character's): nothing of the other stays picked or opened.
  useEffect(() => { setSelected([]); setPickedFolder(null); setToggled(new Set()); setRenaming(null); setRenamingFolder(null); setPropsFor(null); }, [model.kind, model.title]);

  const [view, setView] = useState<LibraryView>(() => savedView() ?? VIEW_DEFAULT);
  useEffect(() => { try { window.localStorage.setItem(VIEW_KEY, JSON.stringify(view)); } catch { /* private window */ } }, [view]);
  const [geom, setGeom] = useState(() => {
    let saved: Geometry | null = null;
    try { saved = JSON.parse(window.localStorage.getItem(GEOMETRY_KEY) || "null"); } catch { saved = null; }
    const at = saved && [saved.left, saved.top, saved.width, saved.height].every(Number.isFinite) ? saved : { left, top, width: 300, height: 560 };
    // The first time with the preview: room for it above the list.
    return clampGeometry(savedView() ? at : { ...at, height: Math.max(560, at.height) });
  });
  // No bigger than leaves room for the name in this panel (a wider panel: bigger thumbnails).
  const grid = view.view === "grid", [smallest, most] = VIEW_SIZES[view.view], largest = Math.max(smallest + 10, Math.min(most, geom.width - (grid ? 78 : 205)));
  const thumb = Math.min(largest, view[view.view]);

  const { entries } = model;
  const byId = useMemo(() => new Map(entries.map((e) => [e.id, e])), [entries]);
  const folders = useMemo(() => {
    const out = new Set<string>();
    const add = (path: string | undefined) => { let p = path; while (p) { out.add(p); p = folderOf(p); } };
    model.folders.forEach(add);
    entries.forEach((e) => add(e.folder));
    const first = model.firstFolders || [];
    const rank = (f: string) => { const i = first.indexOf(f); return i < 0 ? first.length : i; };
    return [...out].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
  }, [model.folders, entries, model.firstFolders]);
  /** A folder's state before any click: open, unless folders start closed and it is not one of the folders open at the start. */
  const openAtStart = (path: string) => !model.foldersStartClosed || Boolean(model.openFolders?.includes(path));
  const isOpen = (path: string) => (openAtStart(path) ? !toggled.has(path) : toggled.has(path));
  const subfolders = (parent: string | undefined) => folders.filter((f) => folderOf(f) === parent);
  const entriesIn = (folder: string | undefined) => entries.filter((e) => (e.folder || undefined) === folder);
  /** The rows in the order they are shown (for ⇧-click ranges). */
  const order = useMemo(() => {
    const out: string[] = [];
    const walk = (folder: string | undefined) => {
      for (const sub of folders.filter((f) => folderOf(f) === folder)) if (openAtStart(sub) ? !toggled.has(sub) : toggled.has(sub)) walk(sub);
      for (const e of entries) if ((e.folder || undefined) === folder) out.push(e.id);
    };
    walk(undefined);
    return out;
  }, [folders, entries, toggled, model.foldersStartClosed, model.openFolders]); // eslint-disable-line react-hooks/exhaustive-deps

  // Ticks only on items that still exist (a deleted or undone item drops out).
  useEffect(() => { setSelected((list) => { const next = list.filter((id) => byId.has(id)); return next.length === list.length ? list : next; }); }, [byId]);
  useEffect(() => { if (pickedFolder && !folders.includes(pickedFolder)) setPickedFolder(null); }, [folders, pickedFolder]);

  // Inside a pose: the parts picked on the stage are ticked here, their folders opened, the first one scrolled to.
  const stagePicked = usePickedSymbols();
  const follow = model.followsStage ? stagePicked.filter((id) => byId.has(id)) : [];
  const drawing = Boolean(model.followsStage) && stagePicked === PLAIN_DRAWING;
  const followKey = follow.join("\n");
  const list = useRef<HTMLDivElement>(null);
  const scrollTo = useRef<string | null>(null);
  useEffect(() => {
    if (drawing) { setPickedFolder(null); setSelected([]); return; }
    if (!follow.length) return;
    setPickedFolder(null);
    setSelected(follow);
    setAnchor(follow[0]);
    const paths = new Set<string>();
    for (const id of follow) for (let path = byId.get(id)?.folder; path; path = folderOf(path)) paths.add(path);
    setToggled((set) => { const next = new Set(set); for (const path of paths) if (openAtStart(path)) next.delete(path); else next.add(path); return next; });
    scrollTo.current = follow[0];
  }, [stagePicked, followKey]); // eslint-disable-line react-hooks/exhaustive-deps
  // Another view or size: what is picked stays in sight.
  useEffect(() => { if (selected[0]) scrollTo.current = selected[0]; }, [grid, thumb]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const id = scrollTo.current, found = id && list.current?.querySelector(`[data-lib-id="${CSS.escape(id)}"]`);
    if (!found) return;
    scrollTo.current = null;
    found.scrollIntoView({ block: "nearest" });
  });

  const ticked = selected.map((id) => byId.get(id)).filter((e): e is LibraryEntry => Boolean(e));
  const anyLocked = ticked.some((e) => e.locked);
  const allLocked = ticked.length > 0 && ticked.every((e) => e.locked);
  const folderTarget = pickedFolder || (ticked.length === 1 ? ticked[0].folder || null : null);

  const pick = (id: string, event: { metaKey: boolean; ctrlKey: boolean; shiftKey: boolean }) => {
    setPickedFolder(null);
    if (event.shiftKey && anchor && order.includes(anchor) && order.includes(id)) {
      const [a, b] = [order.indexOf(anchor), order.indexOf(id)].sort((x, y) => x - y);
      setSelected(order.slice(a, b + 1));
      return;
    }
    if (event.metaKey || event.ctrlKey) setSelected((list) => (list.includes(id) ? list.filter((item) => item !== id) : [...list, id]));
    else setSelected([id]);
    setAnchor(id);
  };
  const setOpen = (path: string, open: boolean) => setToggled((set) => {
    const next = new Set(set);
    if (open !== openAtStart(path)) next.add(path); else next.delete(path);
    return next;
  });

  // ---- the ☰ menu's actions (also its shortcuts and the bottom bar)
  const newSymbol = () => { if (model.newSymbolName) setNaming(model.newSymbolName()); else model.onNewSymbol(); };
  const ro = Boolean(model.readOnly);
  const canDelete = !ro && ((ticked.length > 0 && !anyLocked) || (!ticked.length && Boolean(pickedFolder)));
  const run = {
    selectUnused: () => { const uses = model.usesOf(); setPickedFolder(null); setSelected(entries.filter((e) => !(uses.get(e.id) || 0)).map((e) => e.id)); },
    duplicate: () => { if (ticked.length) model.onDuplicate(ticked.map((e) => e.id)); },
    newSymbol,
    remove: () => {
      if (ticked.length && !anyLocked) model.onDelete(ticked.map((e) => e.id));
      else if (!ticked.length && pickedFolder) model.onDeleteFolder(pickedFolder);
    },
    edit: () => { if (ticked.length === 1 && !ticked[0].locked) model.onEdit(ticked[0].id); },
    properties: () => { if (ticked.length === 1) setPropsFor(ticked[0].id); },
    toggleAll: () => { const open = !folders.every(isOpen); setToggled(new Set(folders.filter((f) => open !== openAtStart(f)))); },
    toggleFolder: () => { if (folderTarget) setOpen(folderTarget, !isOpen(folderTarget)); },
    lock: () => { if (ticked.length) model.onLock(ticked.map((e) => e.id), !allLocked); },
  };
  const allOpen = folders.length > 0 && folders.every(isOpen);
  const items: MenuItem[] = [
    { label: "Select all unused", shortcut: "cmd + alt + A", enabled: !ro && entries.length > 0, run: run.selectUnused },
    { label: "Duplicate", shortcut: "alt + shift + D", enabled: !ro && ticked.length > 0, run: run.duplicate },
    { label: "New Symbol...", shortcut: "alt + N", enabled: !ro, run: run.newSymbol },
    { label: "Delete", shortcut: "alt + Delete", enabled: canDelete, run: run.remove },
    { label: "Move to", enabled: !ro && ticked.length > 0 && !anyLocked, submenu: true },
    { label: "Edit", shortcut: "alt + D", enabled: ticked.length === 1 && !anyLocked, run: run.edit },
    { label: "Properties", shortcut: "alt + P", enabled: ticked.length === 1, run: run.properties },
    { label: allOpen ? "Collapse all folders" : "Expand all folders", enabled: folders.length > 0, run: run.toggleAll },
    { label: folderTarget && isOpen(folderTarget) ? "Collapse folder" : "Expand folder", enabled: Boolean(folderTarget), run: run.toggleFolder },
    { label: allLocked ? "Unlock" : "Lock", shortcut: "cmd + alt + 2", enabled: !ro && ticked.length > 0, run: run.lock },
  ];

  // Shortcuts while the Library is open (not while typing in a box or a dialog is up).
  const runRef = useRef(run);
  runRef.current = run;
  const readOnlyRef = useRef(ro);
  readOnlyRef.current = ro;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (isTyping(event.target) || document.querySelector(".cb-sym-props") || !event.altKey) return;
      if (readOnlyRef.current && !(event.code === "KeyD" && !event.shiftKey) && event.code !== "KeyP") return;
      const cmd = event.metaKey || event.ctrlKey;
      const r = runRef.current;
      let action: (() => void) | null = null;
      if (cmd && !event.shiftKey && event.code === "KeyA") action = r.selectUnused;
      else if (cmd && !event.shiftKey && event.code === "Digit2") action = r.lock;
      else if (!cmd && event.shiftKey && event.code === "KeyD") action = r.duplicate;
      else if (!cmd && !event.shiftKey && event.code === "KeyN") action = r.newSymbol;
      else if (!cmd && !event.shiftKey && (event.code === "Backspace" || event.code === "Delete")) action = r.remove;
      else if (!cmd && !event.shiftKey && event.code === "KeyD") action = r.edit;
      else if (!cmd && !event.shiftKey && event.code === "KeyP") action = r.properties;
      if (!action) return;
      event.preventDefault();
      event.stopPropagation();
      setMenu(null); setMoveMenu(null);
      action();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  // ---- Where the panel stands and how big it is (Animate: drag the title bar to move it, an edge or a corner to size it); kept for next time.
  useEffect(() => {
    const fit = () => setGeom((g) => clampGeometry(g));
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, []);
  const startGeometryDrag = (event: React.PointerEvent, edges: string) => {
    if (event.button !== 0) return;
    event.preventDefault();
    const start = { x: event.clientX, y: event.clientY, g: geom };
    let latest = geom;
    const move = (e: PointerEvent) => {
      const dx = e.clientX - start.x, dy = e.clientY - start.y, g = start.g;
      let { left: l, top: t, width: w, height: h } = g;
      if (edges === "move") { l += dx; t += dy; latest = clampGeometry({ left: l, top: t, width: w, height: h }); setGeom(latest); return; }
      if (edges.includes("e")) w = g.width + dx;
      if (edges.includes("s")) h = g.height + dy;
      if (edges.includes("w")) { w = Math.max(MIN_W, g.width - dx); l = g.left + g.width - w; }
      if (edges.includes("n")) { h = Math.max(MIN_H, g.height - dy); t = g.top + g.height - h; }
      latest = clampGeometry({ left: l, top: t, width: w, height: h });
      setGeom(latest);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      document.body.style.cursor = "";
      try { window.localStorage.setItem(GEOMETRY_KEY, JSON.stringify(latest)); } catch { /* private window */ }
    };
    document.body.style.cursor = edges === "move" ? "grabbing" : getComputedStyle(event.currentTarget as Element).cursor;
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };
  const onHeaderDown = (event: React.PointerEvent) => { if (!(event.target as HTMLElement).closest("button")) startGeometryDrag(event, "move"); };

  const menuButton = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const moveRef = useRef<HTMLDivElement>(null);
  // The menus close on a press outside them, or Esc.
  useEffect(() => {
    if (!menu) return;
    const down = (event: PointerEvent) => {
      const target = event.target as Node;
      if (menuRef.current?.contains(target) || moveRef.current?.contains(target) || menuButton.current?.contains(target)) return;
      setMenu(null); setMoveMenu(null);
    };
    const key = (event: KeyboardEvent) => { if (event.key === "Escape") { event.stopPropagation(); setMenu(null); setMoveMenu(null); } };
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("keydown", key, true);
    return () => { window.removeEventListener("pointerdown", down, true); window.removeEventListener("keydown", key, true); };
  }, [menu]);
  const openMenu = () => {
    if (menu) { setMenu(null); setMoveMenu(null); return; }
    const box = menuButton.current?.getBoundingClientRect();
    if (!box) return;
    setMenu({ left: Math.max(8, Math.min(window.innerWidth - 195 - 8, box.left)), top: box.bottom + 6 });
  };
  const choose = (item: MenuItem) => { if (!item.enabled || item.submenu) return; setMenu(null); setMoveMenu(null); item.run?.(); };
  const showMove = (row: HTMLElement) => {
    const box = row.getBoundingClientRect(), width = 220;
    const right = box.right + 4 + width < window.innerWidth;
    setMoveMenu({ left: right ? box.right + 4 : box.left - width - 4, top: Math.max(8, Math.min(window.innerHeight - 320, box.top - 10)) });
  };
  const moveTo = (folder: string | undefined) => { setMenu(null); setMoveMenu(null); model.onMoveToFolder(ticked.map((e) => e.id), folder); };

  const dragIds = (id: string) => (selected.includes(id) ? selected : [id]);
  const folderDrop = (folder: string | undefined) => ({
    onDragOver: (event: React.DragEvent) => { if (!ro && event.dataTransfer.types.includes("application/x-cb-library-items")) { event.preventDefault(); event.stopPropagation(); setOverFolder(folder ?? ""); } },
    onDragLeave: () => setOverFolder(null),
    onDrop: (event: React.DragEvent) => {
      setOverFolder(null);
      const list = event.dataTransfer.getData("application/x-cb-library-items");
      const moving: string[] = list ? JSON.parse(list) : [];
      if (moving.length) { event.preventDefault(); event.stopPropagation(); model.onMoveToFolder(moving, folder); }
    },
  });

  const indent = (depth: number) => ({ paddingLeft: 11 + depth * 16 });
  const row = (entry: LibraryEntry, depth: number) => {
    const on = selected.includes(entry.id);
    const carried = model.dragData ? model.dragData(entry.id) : entry.id;
    return (
      <div key={entry.id} data-lib-id={entry.id} className={`cb-lib-row ${on ? "on" : ""}`} style={grid ? undefined : indent(depth)} draggable={renaming !== entry.id && carried != null}
        onClick={(event) => { event.stopPropagation(); pick(entry.id, event); }}
        onDoubleClick={(event) => { event.stopPropagation(); if (!entry.locked) model.onEdit(entry.id); }}
        onDragStart={(event) => { if (carried == null) { event.preventDefault(); return; } event.dataTransfer.setData(model.dragTypeOf?.(entry.id) ?? model.dragType, carried); if (!ro) event.dataTransfer.setData("application/x-cb-library-items", JSON.stringify(dragIds(entry.id))); event.dataTransfer.effectAllowed = ro ? "copy" : "copyMove"; }}
        onMouseEnter={(event) => { const own = model.rowTitle?.(entry.id); if (own) { event.currentTarget.title = own; return; } const uses = model.usesOf().get(entry.id) || 0; event.currentTarget.title = `${entry.name} · ${uses} instance${uses === 1 ? "" : "s"}${entry.locked ? " · locked" : ""} — ${model.kind === "character" ? "drag onto the pose to add it as a layer" : "drag onto the canvas to place it"}; double-click to edit it`; }}>
        <span className="cb-lib-check">{on && <Tick />}</span>
        <span className="cb-lib-thumb">{model.preview(entry.id, thumb - 5)}</span>
        {renaming === entry.id
          ? <input className="cb-lib-rename" autoFocus defaultValue={entry.name} aria-label="Symbol name"
              onClick={(event) => event.stopPropagation()} onDoubleClick={(event) => event.stopPropagation()}
              onKeyDown={(event) => { event.stopPropagation(); if (event.key === "Enter") { const v = event.currentTarget.value.trim(); setRenaming(null); if (v && v !== entry.name) model.onRename(entry.id, v); } else if (event.key === "Escape") setRenaming(null); }}
              onBlur={(event) => { const v = event.currentTarget.value.trim(); setRenaming(null); if (v && v !== entry.name) model.onRename(entry.id, v); }} />
          : <span className="cb-lib-name" onDoubleClick={(event) => { if (ro || entry.readOnly) return; event.stopPropagation(); if (!entry.locked) setRenaming(entry.id); }}>{entry.name}</span>}
        {entry.locked ? <LockGlyph /> : <span />}
      </div>
    );
  };
  const folderRow = (path: string, depth: number) => {
    const open = isOpen(path);
    return (
      <div key={`folder:${path}`} className={`cb-lib-folder ${overFolder === path ? "drop" : ""}`} {...folderDrop(path)}>
        <div className={`cb-lib-folder-head ${pickedFolder === path ? "on" : ""}`} style={indent(depth)}
          onClick={(event) => { event.stopPropagation(); setSelected([]); setPickedFolder(path); }}
          onDoubleClick={(event) => { event.stopPropagation(); if (!ro && !model.isReadOnlyFolder?.(path)) setRenamingFolder(path); }}>
          <button type="button" className="cb-lib-disclose" aria-label={open ? "Collapse folder" : "Expand folder"}
            onClick={(event) => { event.stopPropagation(); setOpen(path, !open); }}>
            <svg viewBox="0 0 8 8" aria-hidden="true"><path d={open ? "M1 2.2h6L4 6.2Z" : "M2.4 1l4 3-4 3Z"} fill="currentColor" /></svg>
          </button>
          <span className="cb-lib-folder-icon"><FolderGlyph /></span>
          {renamingFolder === path
            ? <input className="cb-lib-rename" autoFocus defaultValue={leafOf(path)} aria-label="Folder name"
                onClick={(event) => event.stopPropagation()} onDoubleClick={(event) => event.stopPropagation()}
                onKeyDown={(event) => { event.stopPropagation(); if (event.key === "Enter") { const v = event.currentTarget.value.trim(); setRenamingFolder(null); if (v && v !== leafOf(path)) model.onRenameFolder(path, v); } else if (event.key === "Escape") setRenamingFolder(null); }}
                onBlur={(event) => { const v = event.currentTarget.value.trim(); setRenamingFolder(null); if (v && v !== leafOf(path)) model.onRenameFolder(path, v); }} />
            : <span className="cb-lib-name" title={ro || model.isReadOnlyFolder?.(path) ? leafOf(path) : "Double-click to rename"}>{leafOf(path)}</span>}
        </div>
        {open && renderLevel(path, depth + 1)}
      </div>
    );
  };
  const renderLevel = (folder: string | undefined, depth: number): ReactNode => (
    <>
      {subfolders(folder).map((sub) => folderRow(sub, depth))}
      {grid ? entriesIn(folder).length > 0 && <div className="cb-lib-grid" style={{ paddingLeft: depth * 16 }}>{entriesIn(folder).map((e) => row(e, depth))}</div> : entriesIn(folder).map((e) => row(e, depth))}
    </>
  );

  const props = propsFor ? byId.get(propsFor) : null;
  const panelStyle = { left: geom.left, top: geom.top, width: geom.width, height: geom.height };
  return (
    <Fragment>
      <div className="cb-symbol-library" style={panelStyle} role="dialog" aria-label="Library" data-own-drag="" data-library-kind={model.kind}>
        {["n", "s", "e", "w", "ne", "nw", "se", "sw"].map((edge) => <div key={edge} className={`cb-lib-resize ${edge}`} aria-hidden="true" onPointerDown={(event) => startGeometryDrag(event, edge)} />)}
        <header onPointerDown={onHeaderDown} title={`${model.title ? `${model.title} — ` : ""}drag to move the Library; drag an edge or a corner to size it`}>
          <PanelClose onClose={onClose} label="Close Library" />
          <span>Library</span>
          <button ref={menuButton} type="button" className={`cb-lib-menu-btn ${menu ? "on" : ""}`} aria-label="Library menu" aria-haspopup="menu" aria-expanded={Boolean(menu)} onClick={openMenu}>
            <svg viewBox="0 0 14 14" aria-hidden="true"><path d="M3 3.7h7.8M3 6.8h7.8M3 9.9h7.8" stroke="#fff" strokeWidth=".86" /></svg>
          </button>
        </header>
        {documents && documents.length > 1 && (
          <label className="cb-lib-doc" title="Which library to show: this project's symbols, or a character's own library (Animate's document menu)">
            <select value={documentId} onChange={(event) => onDocument?.(event.target.value)} aria-label="Library of">
              {documents.map((doc) => <option key={doc.id} value={doc.id}>{doc.label}</option>)}
            </select>
            <svg viewBox="0 0 10 6" aria-hidden="true"><path d="M1 1l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </label>
        )}
        {model.note && <p className="cb-lib-note">{model.note}</p>}
        <PreviewStage entry={ticked[0] ?? null} model={model} drawing={drawing} />
        <div ref={list} className={`cb-lib-list ${grid ? "grid" : thumb > 55 ? "tall" : ""} ${overFolder === "" ? "drop" : ""}`} style={{ ["--lib-thumb" as string]: `${thumb}px` }} {...folderDrop(undefined)} onClick={() => { setSelected([]); setPickedFolder(null); }}>
          {renderLevel(undefined, 0)}
          {!entries.length && !folders.length && <p className="cb-lib-empty">{model.emptyNote || "Select drawings and press F8 (or +) to make a symbol."}</p>}
        </div>
        <footer className="cb-lib-bar">
          <button type="button" disabled={ro} onClick={() => model.onNewFolder(pickedFolder || undefined, ticked.length ? ticked.map((e) => e.id) : undefined)} title="New Folder (the ticked items move into it)" aria-label="New Folder"><FolderGlyph /></button>
          <button type="button" disabled={ro} onClick={newSymbol} title="New Symbol… (⌥N)" aria-label="New Symbol"><PlusGlyph /></button>
          <button type="button" disabled={!canDelete} onClick={run.remove} title="Delete (⌥Delete)" aria-label="Delete"><TrashGlyph /></button>
          <span className="cb-lib-views">
            <button type="button" className={grid ? "" : "on"} aria-pressed={!grid} onClick={() => setView((now) => ({ ...now, view: "list" }))} title="List view" aria-label="List view"><ListGlyph /></button>
            <button type="button" className={grid ? "on" : ""} aria-pressed={grid} onClick={() => setView((now) => ({ ...now, view: "grid" }))} title="Grid view" aria-label="Grid view"><GridGlyph /></button>
            <input type="range" min={smallest} max={largest} value={thumb} aria-label="Thumbnail size" title="Thumbnail size"
              onChange={(event) => { const px = Number(event.target.value); setView((now) => ({ ...now, [now.view]: px })); }} onPointerUp={(event) => event.currentTarget.blur()} />
          </span>
        </footer>
        <DontShowAgain id="library" />
      </div>
      {menu && (
        <div ref={menuRef} className="cb-lib-menu" role="menu" style={{ left: menu.left, top: menu.top }}>
          {items.map((item) => (
            <button key={item.label} type="button" role="menuitem" disabled={!item.enabled} className={item.submenu && moveMenu ? "on" : ""}
              onMouseEnter={(event) => { if (item.submenu && item.enabled) showMove(event.currentTarget); else setMoveMenu(null); }}
              onClick={(event) => { if (item.submenu && item.enabled) showMove(event.currentTarget); else choose(item); }}>
              <span>{item.label}</span>
              {item.shortcut && <small>{item.shortcut}</small>}
              {item.submenu && <svg className="cb-lib-sub-arrow" viewBox="0 0 6 9" aria-hidden="true"><polyline points="1 1 4.6 4.5 1 8" fill="none" stroke="currentColor" strokeWidth="1.1" /></svg>}
            </button>
          ))}
        </div>
      )}
      {menu && moveMenu && (
        <div ref={moveRef} className="cb-lib-menu cb-lib-move" role="menu" style={{ left: moveMenu.left, top: moveMenu.top }}>
          <button type="button" role="menuitem" onClick={() => moveTo(undefined)}><span>Library root</span></button>
          {folders.map((folder) => <button key={folder} type="button" role="menuitem" title={folder} onClick={() => moveTo(folder)}><span style={{ paddingLeft: (folder.split("/").length - 1) * 10 }}>{leafOf(folder)}</span></button>)}
          <button type="button" role="menuitem" onClick={() => { setMenu(null); setMoveMenu(null); model.onNewFolder(pickedFolder || undefined, ticked.map((e) => e.id)); }}><span>New folder…</span></button>
        </div>
      )}
      {props && (
        <SymbolPropertiesDialog title="Properties" initial={props.name} readOnly={props.locked || ro}
          onCancel={() => setPropsFor(null)}
          onOk={(name) => { setPropsFor(null); if (!props.locked && name !== props.name) model.onRename(props.id, name); }}
          onEdit={(name) => { setPropsFor(null); if (props.locked) return; if (name !== props.name) model.onRename(props.id, name); model.onEdit(props.id); }} />
      )}
      {naming != null && (
        <SymbolPropertiesDialog title="New Symbol" initial={naming} onCancel={() => setNaming(null)}
          onOk={(name) => { setNaming(null); model.onNewSymbol(name); }} />
      )}
    </Fragment>
  );
}
