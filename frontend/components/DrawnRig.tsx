"use client";

/**
 * Auto rig for a character drawn in CB Studio (step 3 of the user's Auto rig): the scene's drawings, not an Animate file. The same rigging
 * screen as a pose's (RigOverlay): the scene whitened, the drawn character shown over it, a tag with an arrow on each of its parts. A part
 * is a drawing, or a ⌘G group of drawings; a piece drawn mostly inside a bigger one (an eye on the face) is part of it, and its badge opens
 * it. Names are the drawings' (or groups') own names, saved in the scene (lib/rig nameDrawn suggests them; Undo with ⌘Z too).
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { EditorObject } from "@/types";
import RigOverlay, { type RigTag } from "./RigOverlay";
import { drawnTree, nameDrawn, oppositeName, pairsOf, bodyNameOf, sideOf, sideless, type PartBox } from "@/lib/rig";
import { useEscClose } from "@/lib/escClose";

export type DrawnUnit = { key: string; ids: string[]; group?: string; name: string };

/** The parts of a drawn character: each ⌘G group, else each drawing. */
export function drawnUnits(objects: EditorObject[], ids: string[]): DrawnUnit[] {
  const out: DrawnUnit[] = [], groups = new Map<string, DrawnUnit>();
  for (const object of objects) {
    if (!ids.includes(object.id) || object.type !== "drawing") continue;
    if (object.group) {
      const unit = groups.get(object.group);
      if (unit) { unit.ids.push(object.id); continue; }
      const made = { key: `g:${object.group}`, ids: [object.id], group: object.group, name: object.groupName || object.name };
      groups.set(object.group, made);
      out.push(made);
    } else out.push({ key: object.id, ids: [object.id], name: object.name });
  }
  return out;
}

type Placed = { unit: DrawnUnit; box: PartBox; paths: SVGPathElement[] };

export default function DrawnRig({ objects, ids, onRename, onExit }: {
  objects: EditorObject[];
  /** The drawings of the character (its groups' drawings included). */
  ids: string[];
  /** Gives names to parts (several at once: one undo step). */
  onRename: (names: Array<{ unit: DrawnUnit; name: string }>) => void;
  onExit: () => void;
}) {
  const units = useMemo(() => drawnUnits(objects, ids), [objects, ids]);
  // Where everything is on the screen: read from the drawn paths, again when the view moves.
  const [host, setHost] = useState<DOMRect | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let last = "";
    const look = () => {
      const element = document.querySelector<HTMLElement>(".studio-stage-host");
      const first = units[0] && document.querySelector(`[data-editor-object-id="${CSS.escape(units[0].ids[0])}"]`)?.getBoundingClientRect();
      const r = element?.getBoundingClientRect();
      const sign = r && first ? [r.x, r.y, r.width, r.height, first.x, first.y, first.width].map((n) => n.toFixed(1)).join() : "";
      if (sign !== last) { last = sign; setHost(r || null); setTick((t) => t + 1); }
    };
    look();
    const timer = window.setInterval(look, 250);
    return () => window.clearInterval(timer);
  }, [units]);
  const placed = useMemo((): Placed[] => {
    if (!host) return [];
    return units.flatMap((unit) => {
      const paths = unit.ids.flatMap((id) => [...document.querySelectorAll<SVGPathElement>(`[data-editor-object-id="${CSS.escape(id)}"] path.cb-drawing-shape`)]);
      const rects = paths.map((path) => path.getBoundingClientRect()).filter((r) => r.width > 0 || r.height > 0);
      if (!rects.length) return [];
      return [{ unit, paths, box: { x0: Math.min(...rects.map((r) => r.left)) - host.left, y0: Math.min(...rects.map((r) => r.top)) - host.top, x1: Math.max(...rects.map((r) => r.right)) - host.left, y1: Math.max(...rects.map((r) => r.bottom)) - host.top } }];
    });
  }, [units, host, tick]); // eslint-disable-line react-hooks/exhaustive-deps
  const parent = useMemo(() => drawnTree(placed.map((p) => p.box)), [placed]);

  const [level, setLevel] = useState<string | null>(null);
  const [pick, setPick] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [asks, setAsks] = useState<Array<{ key: string; name: string }>>([]);
  const [note, setNote] = useState("");
  const [undo, setUndo] = useState<{ names: Array<{ unit: DrawnUnit; name: string }>; named: number; left: number } | null>(null);
  const levelIndex = level ? placed.findIndex((p) => p.unit.key === level) : -1;
  const shown = placed.map((p, i) => ({ p, i })).filter(({ i }) => parent[i] === levelIndex);
  const inside = (i: number) => parent.filter((q) => q === i).length;
  const byKey = (key: string) => placed.find((p) => p.unit.key === key);
  const nameOf = (key: string) => byKey(key)?.unit.name || "";
  useEscClose(true, onExit);
  useEscClose(level !== null, () => setLevel((at) => { const i = placed.findIndex((p) => p.unit.key === at); return i >= 0 && parent[i] >= 0 ? placed[parent[i]].unit.key : null; }));
  useEscClose(asks.length > 0, () => setAsks((list) => list.slice(1)));
  useEffect(() => { setPick(null); setAsks([]); }, [level]);
  const say = (text: string) => { setNote(text); window.setTimeout(() => setNote((now) => (now === text ? "" : now)), 6000); };

  /** Typed names: not twice; "Left X" names the other side "Right X" (asked when not sure). */
  const rename = (key: string, typed: string): string | null => {
    const name = typed.replace(/[\\/]+/g, " ").replace(/\s+/g, " ").trim();
    if (!name) return "Type a name";
    if (placed.some((p) => p.unit.key !== key && p.unit.name.toLowerCase() === name.toLowerCase())) return `Another part is already “${name}”`;
    const me = byKey(key);
    if (!me) return null;
    const list = [{ unit: me.unit, name }];
    const other = oppositeName(name), index = shown.findIndex(({ p }) => p.unit.key === key);
    if (other && index >= 0 && !placed.some((p) => p.unit.name.toLowerCase() === other.toLowerCase())) {
      const pair = pairsOf(shown.map(({ p }) => p.box)).get(index), partner = pair && shown[pair.other].p;
      // The other side follows when it was this one's pair ("Right Wrist" for "Left Wrist") or has no body name yet.
      const was = oppositeName(me.unit.name), paired = partner && was && partner.unit.name.toLowerCase() === was.toLowerCase();
      if (partner && (paired || (pair.sure && !bodyNameOf(partner.unit.name)))) { list.push({ unit: partner.unit, name: other }); say(`The other side is now “${other}”`); }
      else if (partner && !bodyNameOf(partner.unit.name)) setAsks([{ key: partner.unit.key, name: other }]);
      else if (!partner) say("No part was found on the other side: name it yourself");
    }
    setUndo(null);
    onRename(list);
    return null;
  };
  const answer = (yes: boolean) => {
    const ask = asks[0];
    setAsks((list) => list.slice(1));
    const p = ask && byKey(ask.key);
    if (yes && p && !placed.some((q) => q.unit.name.toLowerCase() === ask.name.toLowerCase())) onRename([{ unit: p.unit, name: ask.name }]);
  };
  /** The blue Auto rig: every part named Left or Right gives its name to the part on the other side. */
  const autoRig = () => {
    const pairs = pairsOf(shown.map(({ p }) => p.box));
    const list: Array<{ unit: DrawnUnit; name: string }> = [], ask: typeof asks = [];
    const taken = new Set(placed.map((p) => p.unit.name.toLowerCase()));
    shown.forEach(({ p }, i) => {
      const other = oppositeName(p.unit.name), pair = pairs.get(i), partner = pair && shown[pair.other].p;
      if (!other || !partner || taken.has(other.toLowerCase()) || bodyNameOf(partner.unit.name)) return;
      taken.add(other.toLowerCase());
      if (pair!.sure) list.push({ unit: partner.unit, name: other }); else ask.push({ key: partner.unit.key, name: other });
    });
    if (list.length) onRename(list);
    setAsks(ask);
    say(list.length ? `Named ${list.length} ${list.length === 1 ? "part" : "parts"} on the other side` : ask.length ? "Please check the yellow part" : "Name a part “Left …” first: the other side is then named too");
  };
  /** Auto Name: every part not called by a body word yet gets one when it can be told what it is (lib/rig nameDrawn). */
  const autoName = () => {
    const suggested = nameDrawn(placed.map((p) => ({ box: p.box, name: p.unit.name })), parent);
    const taken = new Set(placed.filter((p) => bodyNameOf(p.unit.name)).map((p) => p.unit.name.toLowerCase()));
    const list: Array<{ unit: DrawnUnit; name: string }> = [];
    // (A body word given without its side, "shoulder", gets the side.)
    const sideOnly = (i: number) => { const own = bodyNameOf(placed[i].unit.name), name = suggested[i]; return Boolean(own && name && !sideOf(own) && sideOf(name) && sideless(own).toLowerCase() === sideless(name).toLowerCase()); };
    placed.forEach((p, i) => { if (sideOnly(i)) taken.delete(p.unit.name.toLowerCase()); });
    placed.forEach((p, i) => {
      const name = suggested[i];
      if ((bodyNameOf(p.unit.name) && !sideOnly(i)) || !name || taken.has(name.toLowerCase())) return;
      taken.add(name.toLowerCase());
      list.push({ unit: p.unit, name });
    });
    const left = placed.filter((p) => !bodyNameOf(p.unit.name)).length - list.filter(({ unit }) => !bodyNameOf(unit.name)).length;
    if (list.length) { setUndo({ names: list.map(({ unit }) => ({ unit, name: unit.name })), named: list.length, left }); onRename(list); }
    say(list.length ? `Auto name named ${list.length} ${list.length === 1 ? "part" : "parts"}.${left ? ` ${left} ${left === 1 ? "part was" : "parts were"} not recognised: please name ${left === 1 ? "it" : "them"} yourself.` : ""}` : left ? "No part could be recognised: please name them yourself." : "Every part already has a name");
  };

  if (!host) return null;
  const tags: RigTag[] = shown.map(({ p, i }) => ({
    key: p.unit.key, name: p.unit.name, base: p.unit.name, inside: inside(i), x: (p.box.x0 + p.box.x1) / 2, y: (p.box.y0 + p.box.y1) / 2,
    named: Boolean(bodyNameOf(p.unit.name)), innerNamed: placed.some((q, j) => parent[j] === i && bodyNameOf(q.unit.name)), box: [p.box.x0, p.box.y0, p.box.x1, p.box.y1].map(Math.round).join(","),
  }));
  const xs = shown.flatMap(({ p }) => [p.box.x0, p.box.x1]);
  const pose = xs.length ? { x0: Math.min(...xs), x1: Math.max(...xs) } : { x0: 0, x1: host.width };
  const lit = asks[0]?.key ?? pick ?? over;
  const micro = parent.filter((q) => q >= 0).length, tops = parent.filter((q) => q < 0).length;
  /** The character over the whitened scene, its parts drawn again as they are; the yellow line round the part being named. */
  const paint = (canvas: HTMLCanvasElement, only: string | null, yellow: boolean) => {
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(host.width * dpr); canvas.height = Math.round(host.height * dpr);
    const ctx = canvas.getContext("2d")!;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    for (const p of placed) {
      if (only && p.unit.key !== only) continue;
      for (const path of p.paths) {
        const m = path.getScreenCTM(), d = path.getAttribute("d");
        if (!m || !d) continue;
        ctx.setTransform(dpr * m.a, dpr * m.b, dpr * m.c, dpr * m.d, dpr * (m.e - host.left), dpr * (m.f - host.top));
        const shape = new Path2D(d), scale = Math.sqrt(Math.abs(m.a * m.d - m.b * m.c)) || 1;
        if (yellow) {
          ctx.lineJoin = "round"; ctx.strokeStyle = "#e6dc3c"; ctx.lineWidth = 2.5 / scale + Number(path.getAttribute("stroke-width") || 0);
          ctx.stroke(shape);
          continue;
        }
        const style = getComputedStyle(path), fill = path.getAttribute("fill"), stroke = path.getAttribute("stroke");
        ctx.globalAlpha = Number(path.getAttribute("opacity") ?? style.opacity ?? 1) || 1;
        if (fill && fill !== "none") { ctx.fillStyle = fill; ctx.fill(shape, "evenodd"); }
        if (stroke && stroke !== "none") {
          ctx.strokeStyle = stroke; ctx.lineWidth = Number(path.getAttribute("stroke-width") || 1);
          ctx.lineCap = (path.getAttribute("stroke-linecap") as CanvasLineCap) || "round"; ctx.lineJoin = (path.getAttribute("stroke-linejoin") as CanvasLineJoin) || "round";
          const dash = path.getAttribute("stroke-dasharray"); ctx.setLineDash(dash ? dash.split(/[ ,]+/).map(Number) : []);
          ctx.stroke(shape);
        }
        ctx.globalAlpha = 1; ctx.setLineDash([]);
      }
    }
  };
  return createPortal(
    <div className="cb-drawn-rig" data-testid="drawn-rig" style={{ position: "fixed", left: host.left, top: host.top, width: host.width, height: host.height, zIndex: 60 }}>
      <div style={{ position: "absolute", inset: 0, background: "rgba(255,255,255,.66)" }}
        onPointerDown={(event) => {
          // A click on a part names it (the smallest one there, of the level shown).
          const r = event.currentTarget.getBoundingClientRect(), x = event.clientX - r.left, y = event.clientY - r.top;
          const hit = shown.filter(({ p }) => x >= p.box.x0 && x <= p.box.x1 && y >= p.box.y0 && y <= p.box.y1).sort((a, b) => (a.p.box.x1 - a.p.box.x0) * (a.p.box.y1 - a.p.box.y0) - (b.p.box.x1 - b.p.box.x0) * (b.p.box.y1 - b.p.box.y0))[0];
          setPick(hit ? hit.p.unit.key : null);
        }} />
      <canvas ref={(canvas) => { if (canvas) paint(canvas, null, false); }} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", pointerEvents: "none" }} aria-hidden="true" data-tick={tick} />
      <RigOverlay width={host.width} height={host.height} pose={pose} tags={tags}
        title={`Drawn character (${tops} ${tops === 1 ? "part" : "parts"})${micro ? ` + ${micro} micro ${micro === 1 ? "part" : "parts"}` : ""}`}
        level={level ? nameOf(level) : undefined} selected={pick} onSelect={setPick} onHover={setOver}
        asking={asks[0] ? { key: asks[0].key, name: asks[0].name, onAnswer: answer } : null}
        unused={null} removed={null} moveAsk={null} moved={null}
        autoNamed={undo && !asks.length ? { named: undo.named, left: undo.left, onUndo: () => { onRename(undo.names); setUndo(null); say("Auto name was undone"); } } : null}
        onRename={rename} onOpen={(key) => setLevel(key)} onAuto={autoRig} onAutoName={autoName}
        onTitle={() => say("A drawn character has no name code: its parts are named in this scene")} onExit={onExit}
        outlineKey={`${lit || ""}|${tick}`} outline={(canvas) => { if (lit) paint(canvas, lit, true); else { const ctx = canvas.getContext("2d"); ctx?.clearRect(0, 0, canvas.width, canvas.height); } }} />
      {note && <div className="cb-drawn-rig-note" role="status">{note}</div>}
    </div>,
    document.body,
  );
}
