"use client";

/**
 * Rigging mode (Auto rig): over the open pose, a name tag with an arrow for each of its parts. A click on a tag (or on the part) names it;
 * the number on a tag is how many symbols are inside that part, and opens it. After the user's "Auto rig" design.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

export type RigTag = {
  key: string;
  /** With the code, as the tag shows it; `base` is what is typed over. */
  name: string; base: string;
  /** How many symbols are inside. */
  inside: number;
  /** Where the arrow points, on the stage (CSS pixels). */
  x: number; y: number;
  /** It has a name given in Auto rig (darker); some part inside it has one (the badge turns green). */
  named?: boolean; innerNamed?: boolean;
  /** Where the part is, in its symbol (for tests). */
  box?: string;
};

const TAG_H = 27, GAP = 8, TOP = 62, EDGE = 12, REACH = 54;
let measure: CanvasRenderingContext2D | null = null;
const widthOf = (text: string) => {
  measure ||= document.createElement("canvas").getContext("2d");
  if (!measure) return text.length * 7 + 34;
  measure.font = "400 12px system-ui, sans-serif";
  return Math.max(80, Math.ceil(measure.measureText(text).width) + 34);
};

type Placed = RigTag & { left: number; top: number; width: number; side: "l" | "r" };
/** The tags in two columns beside the pose, each as near its part's height as the others allow. */
function layOut(tags: RigTag[], pose: { x0: number; x1: number }, w: number, h: number): Placed[] {
  const mid = (pose.x0 + pose.x1) / 2, near = (pose.x1 - pose.x0) * 0.08;
  const sides: Record<"l" | "r", RigTag[]> = { l: tags.filter((t) => t.x < mid - near), r: tags.filter((t) => t.x > mid + near) };
  for (const tag of tags.filter((t) => Math.abs(t.x - mid) <= near).sort((a, b) => a.y - b.y)) sides[sides.l.length < sides.r.length ? "l" : "r"].push(tag);
  const out: Placed[] = [];
  for (const side of ["l", "r"] as const) {
    const column = [...sides[side]].sort((a, b) => a.y - b.y);
    const room = Math.max(TAG_H, h - TOP - EDGE);
    const step = Math.min(TAG_H + GAP, room / Math.max(1, column.length));
    const tops = column.map((tag) => tag.y - TAG_H / 2);
    for (let i = 0; i < tops.length; i += 1) tops[i] = Math.max(i ? tops[i - 1] + step : TOP, tops[i]);
    for (let i = tops.length - 1; i >= 0; i -= 1) tops[i] = Math.max(TOP + i * step, Math.min(i === tops.length - 1 ? h - EDGE - TAG_H : tops[i + 1] - step, tops[i]));
    column.forEach((tag, i) => {
      const width = widthOf(tag.name);
      const left = side === "l" ? Math.max(EDGE, Math.min(pose.x0 - REACH - width, w - EDGE - width)) : Math.min(w - EDGE - width, Math.max(pose.x1 + REACH, EDGE));
      out.push({ ...tag, left, top: tops[i], width, side });
    });
  }
  return out;
}

export default function RigOverlay({ width, height, pose, tags, title, level, selected, asking, unused, removed, autoNamed, moveAsk, moved, onSelect, onHover, onRename, onOpen, onAuto, onAutoName, onTitle, onExit, outline, outlineKey }: {
  width: number; height: number;
  /** The pose's left and right on the stage (CSS pixels). */
  pose: { x0: number; x1: number };
  tags: RigTag[];
  title: string;
  /** The part stepped into (its name), if any. */
  level?: string;
  selected: string | null;
  /** Not sure which part is the other side: asks. */
  asking: { key: string; name: string; question?: string; onAnswer: (yes: boolean) => void } | null;
  /** Symbols the pose does not use: take them out of its Library? */
  unused: { count: number; pose: string; onAnswer: (remove: boolean) => void } | null;
  /** Symbols taken out of the pose's Library earlier: they can be put back. */
  removed: { count: number; onPutBack: () => void } | null;
  /** What Auto name just did: it can be undone. */
  autoNamed: { named: number; left: number; onUndo: () => void } | null;
  onAutoName: () => void;
  /** Parts inside other parts that should be parts of their own: move them up (one click for all)? */
  moveAsk: { list: Array<{ name: string; from: string }>; busy: boolean; onAnswer: (yes: boolean) => void } | null;
  /** Parts just moved up: they can be put back. */
  moved: { text: string; onPutBack: () => void } | null;
  onSelect: (key: string | null) => void;
  onHover: (key: string | null) => void;
  /** Answers a message when the name cannot be used. */
  onRename: (key: string, name: string) => string | null;
  onOpen: (key: string) => void;
  onAuto: () => void;
  onTitle: () => void;
  onExit: () => void;
  /** Draws the yellow outline of the part being named. */
  outline: (canvas: HTMLCanvasElement) => void;
  outlineKey: string;
}) {
  const placed = useMemo(() => layOut(tags, pose, width, height), [tags, pose, width, height]);
  const [text, setText] = useState("");
  const [problem, setProblem] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const chosen = placed.find((tag) => tag.key === selected);
  const opened = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (opened.current === selected) return;
    opened.current = selected;
    setProblem("");
    if (!selected) return;
    setText(tags.find((tag) => tag.key === selected)?.base || "");
    requestAnimationFrame(() => { input.current?.focus({ preventScroll: true }); input.current?.select(); });
  }, [selected, tags]);
  const done = (keep: boolean) => {
    if (!chosen) return;
    const name = text.replace(/\s+/g, " ").trim();
    if (keep && name && name !== chosen.base) {
      const wrong = onRename(chosen.key, name);
      if (wrong) { setProblem(wrong); requestAnimationFrame(() => input.current?.focus({ preventScroll: true })); return; }
    }
    onSelect(null);
  };
  const doneRef = useRef(done);
  doneRef.current = done;
  // A press anywhere else keeps the name.
  useEffect(() => {
    if (!selected) return;
    const press = (event: PointerEvent) => { if (event.target !== input.current) doneRef.current(true); };
    window.addEventListener("pointerdown", press, true);
    return () => window.removeEventListener("pointerdown", press, true);
  }, [selected]);
  const ring = useRef<HTMLCanvasElement>(null);
  useEffect(() => { if (ring.current) outline(ring.current); }, [outlineKey]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="cb-rig" data-testid="rig-overlay">
      <canvas ref={ring} className="cb-rig-ring" data-testid="rig-outline" aria-hidden="true" />
      <svg className="cb-rig-lines" width={width} height={height} aria-hidden="true">
        <defs><marker id="cb-rig-arrow" viewBox="0 0 10 8" refX="9.5" refY="4" markerWidth="8" markerHeight="6.4" orient="auto-start-reverse"><path d="M0 0L10 4L0 8L2 4Z" fill="#000" /></marker></defs>
        {placed.map((tag) => <line key={tag.key} x1={tag.side === "l" ? tag.left + tag.width : tag.left} y1={tag.top + TAG_H / 2} x2={tag.x} y2={tag.y} stroke="#000" strokeWidth="1" markerEnd="url(#cb-rig-arrow)" />)}
      </svg>
      {placed.map((tag) => (
        <div key={tag.key} className={`cb-rig-tag ${tag.key === selected ? "on" : ""} ${asking?.key === tag.key ? "asked" : ""} ${tag.named ? "named" : ""}`} data-rig-key={tag.key} data-rig-box={tag.box} style={{ left: tag.left, top: tag.top, width: tag.width, height: TAG_H }}
          onPointerEnter={() => onHover(tag.key)} onPointerLeave={() => onHover(null)}>
          {tag.key === selected
            ? <input ref={input} value={text} aria-label="Part name" spellCheck={false} autoComplete="off" maxLength={80} onChange={(event) => { setText(event.target.value); setProblem(""); }}
                onKeyDown={(event) => {
                  event.stopPropagation();
                  if (event.key === "Enter") { event.preventDefault(); done(true); }
                  else if (event.key === "Escape") { event.preventDefault(); event.nativeEvent.stopImmediatePropagation(); done(false); }
                }} />
            : <button type="button" className="cb-rig-name" title="Click to name this part" onClick={() => onSelect(tag.key)}>{tag.name}</button>}
          {tag.inside > 0 && <button type="button" className={`cb-rig-badge ${tag.innerNamed ? "named" : ""}`} title={`${tag.inside} ${tag.inside === 1 ? "symbol" : "symbols"} inside: click to open`} onClick={() => onOpen(tag.key)}>{tag.inside}</button>}
          {tag.key === selected && problem && <span className="cb-rig-problem" role="alert">{problem}</span>}
        </div>
      ))}
      <div className="cb-rig-pills">
        <button type="button" className="cb-rig-pill cb-rig-mode" title="Leave rigging mode (Esc)" onClick={onExit}>Rigging mode Activated</button>
        <button type="button" className="cb-rig-pill" title="Change the name code" onClick={onTitle}>{title}</button>
        <button type="button" className="cb-rig-pill cb-rig-auto" title="Names the other side of every part named Left or Right" onClick={onAuto}>Auto rig</button>
        <button type="button" className="cb-rig-pill cb-rig-auto" data-testid="rig-auto-name" title="Names every part it can recognise (head, torso, arms, legs, face…); the rest stay light grey for you to name" onClick={onAutoName}>Auto Name</button>
        {level && <span className="cb-rig-pill cb-rig-level">Inside {level} · Esc to go back</span>}
        {unused && (
          <span className="cb-rig-pill cb-rig-ask" role="alertdialog" aria-label="Remove unused symbols?" data-testid="rig-unused">
            <span>{`${unused.pose} does not use ${unused.count} ${unused.count === 1 ? "symbol" : "symbols"} in its Library. Remove ${unused.count === 1 ? "it" : "them"} from this pose's Library? (Other poses and the .fla keep them.)`}</span>
            <button type="button" onClick={() => unused.onAnswer(true)}>Remove</button><button type="button" onClick={() => unused.onAnswer(false)}>Keep</button>
          </span>
        )}
        {moveAsk && (
          <span className="cb-rig-pill cb-rig-ask" role="alertdialog" aria-label="Move parts up?" data-testid="rig-move-ask">
            <span>{`Auto rig found ${moveAsk.list.length === 1 ? "a part" : `${moveAsk.list.length} parts`} inside another part: ${moveAsk.list.map((wish) => `${wish.name} inside ${wish.from}`).join(", ")}. Move ${moveAsk.list.length === 1 ? "it" : "them"} up as ${moveAsk.list.length === 1 ? "a part" : "parts"} of ${moveAsk.list.length === 1 ? "its" : "their"} own (with what is drawn with ${moveAsk.list.length === 1 ? "it" : "them"})? The animation stays the same.`}</span>
            <button type="button" disabled={moveAsk.busy} onClick={() => moveAsk.onAnswer(true)}>{moveAsk.busy ? "Checking…" : "Move up"}</button><button type="button" disabled={moveAsk.busy} onClick={() => moveAsk.onAnswer(false)}>No</button>
          </span>
        )}
        {moved && (
          <span className="cb-rig-pill cb-rig-removed" data-testid="rig-moved"><span>{moved.text}</span>
            <button type="button" title="Put it back inside the part it came from" onClick={moved.onPutBack}>Put back</button>
          </span>
        )}
        {asking && (
          <span className="cb-rig-pill cb-rig-ask" role="alertdialog" aria-label={asking.question ? "Rename the part?" : "Name the other side?"} data-testid="rig-ask"><span>{asking.question || `Is the yellow part “${asking.name}”?`}</span>
            <button type="button" onClick={() => asking.onAnswer(true)}>Yes</button><button type="button" onClick={() => asking.onAnswer(false)}>No</button>
          </span>
        )}
        {autoNamed && (
          <span className="cb-rig-pill cb-rig-removed" data-testid="rig-auto-named"><span>{`Named ${autoNamed.named} ${autoNamed.named === 1 ? "part" : "parts"}${autoNamed.left ? ` · ${autoNamed.left} not recognised` : ""}`}</span>
            <button type="button" title="Put the names back as they were before Auto name" onClick={autoNamed.onUndo}>Undo</button>
          </span>
        )}
        {removed && (
          <span className="cb-rig-pill cb-rig-removed" data-testid="rig-removed"><span>{`${removed.count} unused ${removed.count === 1 ? "symbol" : "symbols"} removed from the Library`}</span>
            <button type="button" title="Put them back in this pose's Library" onClick={removed.onPutBack}>Put back</button>
          </span>
        )}
      </div>
    </div>
  );
}
