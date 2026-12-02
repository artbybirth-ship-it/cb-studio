/**
 * Library (⌘L) and Convert to Symbol (F8), Animate's way, for drawn shapes on the scene.
 *
 * A symbol keeps its drawings in its own space (EditorData.library). An instance on the stage is a ⌘G group of ordinary drawings, each
 * pointing at the symbol drawing it shows (symbolId / symbolChild) and carrying where the instance stands (symbolTf: a move, uniform
 * scale, turn and flip). So selecting, moving, keyframing, Direct Selection and MP4 export work on instances as on any drawing.
 *
 * syncSymbols runs after every change of the scene: an instance whose drawings all moved together just stands somewhere else (only its
 * symbolTf changes); an instance whose drawings changed (edited inside, a drawing added, one deleted) is the symbol's new drawing, and
 * every other instance of that symbol is drawn again from it.
 */
import type { EditorData, EditorObject, LibrarySymbol, SymbolPlacement } from "@/types";

const IDENTITY: SymbolPlacement = { x: 0, y: 0, scale: 1, rotation: 0, flipX: false };
/** What says where an object stands (and on which layer, in which group, for how long), as opposed to what it looks like. */
const PLACEMENT_KEYS = new Set(["id", "x", "y", "scale", "rotation", "flipX", "group", "groupName", "groupMotion", "layer", "layerName", "startTime", "actionDurationMs",
  "symbolId", "symbolChild", "symbolTf", "locked", "hidden", "shapeGroup", "keyframes", "name"]);

const placementOf = (o: { x?: number; y?: number; scale?: number; rotation?: number; flipX?: boolean }): SymbolPlacement =>
  ({ x: Number(o.x || 0), y: Number(o.y || 0), scale: Number(o.scale || 1), rotation: Number(o.rotation || 0), flipX: Boolean(o.flipX) });

/** A symbol drawing placed by an instance's placement (the flip is innermost, as the stage draws a layer). */
export function compose(tf: SymbolPlacement, c: SymbolPlacement): SymbolPlacement {
  const a = (tf.rotation * Math.PI) / 180, cx = (tf.flipX ? -c.x : c.x) * tf.scale, cy = c.y * tf.scale;
  return { x: tf.x + cx * Math.cos(a) - cy * Math.sin(a), y: tf.y + cx * Math.sin(a) + cy * Math.cos(a), scale: tf.scale * c.scale, rotation: tf.rotation + (tf.flipX ? -c.rotation : c.rotation), flipX: tf.flipX !== c.flipX };
}
/** Where a drawing on the stage stands in the symbol's own space (the way back from compose). */
export function relative(tf: SymbolPlacement, m: SymbolPlacement): SymbolPlacement {
  const a = (-tf.rotation * Math.PI) / 180, dx = m.x - tf.x, dy = m.y - tf.y;
  let x = (dx * Math.cos(a) - dy * Math.sin(a)) / tf.scale;
  const y = (dx * Math.sin(a) + dy * Math.cos(a)) / tf.scale;
  if (tf.flipX) x = -x;
  return { x, y, scale: m.scale / tf.scale, rotation: tf.flipX ? tf.rotation - m.rotation : m.rotation - tf.rotation, flipX: m.flipX !== tf.flipX };
}
/** The instance placement that puts symbol drawing `c` where stage drawing `m` is. */
function placementFrom(m: SymbolPlacement, c: SymbolPlacement): SymbolPlacement {
  const flipX = m.flipX !== c.flipX, scale = m.scale / (c.scale || 1), rotation = flipX ? m.rotation + c.rotation : m.rotation - c.rotation;
  const a = (rotation * Math.PI) / 180, cx = (flipX ? -c.x : c.x) * scale, cy = c.y * scale;
  return { x: m.x - (cx * Math.cos(a) - cy * Math.sin(a)), y: m.y - (cx * Math.sin(a) + cy * Math.cos(a)), scale, rotation, flipX };
}
const samePlacement = (a: SymbolPlacement, b: SymbolPlacement) =>
  Math.abs(a.x - b.x) < 0.01 && Math.abs(a.y - b.y) < 0.01 && Math.abs(a.scale - b.scale) < 1e-4 && Math.abs((((a.rotation - b.rotation) % 360) + 540) % 360 - 180) < 0.01 && a.flipX === b.flipX;

/** What a drawing looks like (its paths and style), for "is this still the symbol's drawing?". */
const contentKey = (o: EditorObject) => JSON.stringify(Object.keys(o).filter((k) => !PLACEMENT_KEYS.has(k)).sort().map((k) => [k, (o as Record<string, unknown>)[k]]));
/** A stage drawing as a symbol drawing (its look, and where it stands in the symbol). */
function asChild(m: EditorObject, id: string, tf: SymbolPlacement): EditorObject {
  const child: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(m)) if (!PLACEMENT_KEYS.has(k) || k === "name") child[k] = v;
  return { ...(child as EditorObject), id, ...relative(tf, placementOf(m)) };
}
const newId = (prefix: string) => `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const unlink = (o: EditorObject) => { delete o.symbolId; delete o.symbolChild; delete o.symbolTf; };

/** The stage drawings of one instance, from the symbol, placed by `tf`, in `group`, on the frames and layer of `template`. */
export function instanceMembers(def: LibrarySymbol, tf: SymbolPlacement, group: string, template: Partial<EditorObject>, keep?: Map<string, EditorObject>): EditorObject[] {
  return def.children.map((c) => {
    const old = keep?.get(c.id);
    const placed = compose(tf, placementOf(c));
    const member: EditorObject = {
      ...c, id: old?.id ?? `${group}-${c.id}`, name: c.name, ...placed,
      group, groupName: template.groupName ?? def.name, layer: template.layer, layerName: template.layerName, startTime: template.startTime ?? 0,
      symbolId: def.id, symbolChild: c.id, symbolTf: { ...tf },
    };
    if (template.groupMotion) member.groupMotion = template.groupMotion; else delete member.groupMotion;
    if (template.actionDurationMs) member.actionDurationMs = template.actionDurationMs; else delete member.actionDurationMs;
    if (template.locked) member.locked = true; else delete member.locked;
    if (template.hidden) member.hidden = true; else delete member.hidden;
    if (!template.layer) delete member.layer;
    if (!template.layerName) delete member.layerName;
    return member;
  });
}

/** Keeps the library and its instances in step after a change of the scene (see the top of this file). Changes `data` in place. */
export function syncSymbols(data: EditorData) {
  const symbols = data.library?.symbols || [];
  const byId = new Map(symbols.map((s) => [s.id, s]));
  // A drawing whose symbol is gone, or that left its instance's group (⇧⌘G: Break Apart), is a plain drawing again.
  for (const o of data.objects) if (o.symbolId && (!byId.has(o.symbolId) || !o.group)) unlink(o);
  if (!symbols.length) return;
  const instances = new Map<string, EditorObject[]>();
  for (const o of data.objects) if (o.symbolId && o.group) instances.set(o.group, [...(instances.get(o.group) || []), o]);
  // A drawing made inside an instance (its group entered) joins the symbol.
  for (const o of data.objects) if (!o.symbolId && o.group && o.type === "drawing" && instances.has(o.group)) instances.get(o.group)!.push(o);
  const changedBy = new Map<string, string>();
  /** Instances of locked symbols whose drawings were changed: drawn again from the symbol. */
  const reverted = new Set<string>();
  for (const [group, members] of instances) {
    const sid = members.find((m) => m.symbolId)!.symbolId!;
    const def = byId.get(sid);
    if (!def) continue;
    const stored = members.find((m) => m.symbolTf)?.symbolTf || IDENTITY;
    const childOf = (m: EditorObject) => def.children.find((c) => c.id === m.symbolChild);
    const intact = members.length === def.children.length && members.every((m) => m.symbolId === sid && childOf(m) && contentKey(m) === contentKey(childOf(m)!))
      && new Set(members.map((m) => m.symbolChild)).size === members.length;
    if (intact) {
      const placements = members.map((m) => placementFrom(placementOf(m), placementOf(childOf(m)!)));
      // All of it moved together (or nothing changed): the instance just stands where it now is.
      if (placements.every((p) => samePlacement(p, placements[0]))) { members.forEach((m) => { m.symbolTf = placements[0]; }); continue; }
    }
    // A locked symbol keeps its drawing: the instance is drawn again from it.
    if (def.locked) { reverted.add(group); continue; }
    if (changedBy.has(sid)) continue;
    // Its drawing changed: that is the symbol's drawing now.
    const used = new Set<string>();
    def.children = members.filter((m) => m.type === "drawing").map((m) => {
      const id = m.symbolChild && !used.has(m.symbolChild) ? m.symbolChild : newId("c");
      used.add(id);
      m.symbolId = sid; m.symbolChild = id; m.symbolTf = { ...stored };
      return asChild(m, id, stored);
    });
    changedBy.set(sid, group);
  }
  const redraw = (def: LibrarySymbol, group: string, members: EditorObject[]) => {
    const tf = members.find((m) => m.symbolTf)?.symbolTf || IDENTITY;
    const keep = new Map(members.filter((m) => m.symbolChild).map((m) => [m.symbolChild!, m]));
    const template = members.find((m) => m.symbolId) || members[0];
    const fresh = instanceMembers(def, tf, group, template, keep);
    const at = data.objects.indexOf(members[0]);
    data.objects = data.objects.filter((o) => !members.includes(o));
    data.objects.splice(Math.max(0, Math.min(at, data.objects.length)), 0, ...fresh);
  };
  // Every other instance of a changed symbol is drawn again from it, where it stands.
  for (const [sid, from] of changedBy) {
    const def = byId.get(sid)!;
    for (const [group, members] of instances) if (group !== from && members[0].symbolId === sid) redraw(def, group, members);
  }
  for (const group of reverted) {
    const members = instances.get(group)!;
    const def = byId.get(members.find((m) => m.symbolId)!.symbolId!);
    if (def && def.children.length) redraw(def, group, members);
  }
}

/** Convert to Symbol (F8): these drawings become a new symbol and, where they stand, its first instance. Returns the symbol (null: no drawings). */
export function makeSymbol(data: EditorData, ids: string[], name: string): LibrarySymbol | null {
  const members = data.objects.filter((o) => ids.includes(o.id) && o.type === "drawing");
  if (!members.length) return null;
  const xs = members.map((m) => Number(m.x || 0)), ys = members.map((m) => Number(m.y || 0));
  // The registration point: the middle of the drawings (Animate's centre registration).
  const tf: SymbolPlacement = { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2, scale: 1, rotation: 0, flipX: false };
  const def: LibrarySymbol = { id: newId("sym-"), name, children: [] };
  const group = newId("group-");
  def.children = members.map((m) => {
    const id = newId("c");
    const child = asChild(m, id, tf);
    m.group = group; m.groupName = name; delete m.groupMotion; delete m.shapeGroup;
    m.symbolId = def.id; m.symbolChild = id; m.symbolTf = { ...tf };
    return child;
  });
  data.library = { ...(data.library || { symbols: [] }), symbols: [...(data.library?.symbols || []), def] };
  return def;
}

/** A new instance of a symbol at a stage point (its registration point there), on the frames and layer of `template`. */
export function newInstance(def: LibrarySymbol, at: { x: number; y: number }, template: Partial<EditorObject> = {}): EditorObject[] {
  return instanceMembers(def, { x: at.x, y: at.y, scale: 1, rotation: 0, flipX: false }, newId("group-"), { ...template, groupName: def.name });
}

/** How many instances of each symbol are on the scene. */
export function usesOf(data: EditorData): Map<string, number> {
  const groups = new Map<string, Set<string>>();
  for (const o of data.objects) if (o.symbolId && o.group) { if (!groups.has(o.symbolId)) groups.set(o.symbolId, new Set()); groups.get(o.symbolId)!.add(o.group); }
  return new Map([...groups].map(([id, set]) => [id, set.size]));
}
