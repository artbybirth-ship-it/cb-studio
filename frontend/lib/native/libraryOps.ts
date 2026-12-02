/**
 * The Library (⌘L) inside a character: the character's own library items for one pose, Animate's way.
 *
 * The Animate document is shared by every character placed from the same file, so nothing here takes anything out of it: what one pose
 * does to the library is kept in that pose's edits (lib/native/store NativeLibraryState).
 * - Delete: the item is listed as deleted and its instances are taken out of the timelines (so it is never drawn, also in MP4 export).
 * - New Symbol / Duplicate: a new library item is made (registered with the document as an imported item, so the edits save it).
 * - Rename / Move to: the item is made again under its new name (its full name is its folder path), every instance is pointed at the new
 *   name, and the old one is listed as deleted.
 * All of them return the new working map: one commit, one undo step.
 */
import type { FlaDocument, Timeline } from "../fla/xfl";
import { importedOf, libraryUsedBy } from "./library";
import { LIBRARY_STATE_KEY, libraryStateOf, withLibraryState, type NativeLibraryState } from "./store";

type Working = ReadonlyMap<string, Timeline>;

export const leafOf = (name: string) => name.slice(name.lastIndexOf("/") + 1);
export const folderOf = (name: string) => (name.includes("/") ? name.slice(0, name.lastIndexOf("/")) : undefined);
const join = (folder: string | undefined, leaf: string) => (folder ? `${folder}/${leaf}` : leaf);

const timelineOf = (doc: FlaDocument, working: Working, name: string) => working.get(name) ?? doc.symbols.get(name)?.timeline;

/** The pose's library items: the file's own and those this pose brought in or made, without the ones it deleted. */
export function libraryItems(doc: FlaDocument, working: Working): string[] {
  const state = libraryStateOf(working);
  const deleted = new Set(state.deleted || []), added = new Set(state.added || []);
  const imported = importedOf(doc).symbols;
  // Items pasted in from other characters: those this pose's timelines use.
  const edited = [...working].filter(([name]) => name !== LIBRARY_STATE_KEY).map(([, timeline]) => timeline);
  const used = new Set(Object.keys(libraryUsedBy(doc, edited)?.symbols || {}));
  return [...doc.symbols.keys()].filter((name) => !deleted.has(name) && (!imported[name] || added.has(name) || used.has(name)));
}

/** Every folder of the pose's library: the items' paths and the folders made here. */
export function libraryFolders(items: string[], state: NativeLibraryState): string[] {
  const out = new Set<string>();
  const addPath = (path: string | undefined) => { let p = path; while (p) { out.add(p); p = folderOf(p); } };
  for (const name of items) addPath(folderOf(name));
  for (const folder of state.folders || []) addPath(folder);
  return [...out].sort((a, b) => a.localeCompare(b));
}

/** How many times each item is placed (in every timeline of the pose's library). */
export function libraryUses(doc: FlaDocument, working: Working, items: string[]): Map<string, number> {
  const uses = new Map<string, number>();
  for (const name of items) {
    const timeline = timelineOf(doc, working, name);
    if (!timeline) continue;
    for (const layer of timeline.layers) for (const key of layer.frames) for (const el of key.elements) if (el.k === "instance") uses.set(el.item, (uses.get(el.item) || 0) + 1);
  }
  return uses;
}

/** Every timeline that places `from`: its instances pointed at `to`, or taken out (to = null). Returns the changed working map. */
function replaceInstances(doc: FlaDocument, working: Working, items: string[], from: Set<string>, to: (name: string) => string | null): Map<string, Timeline> {
  const next = new Map(working);
  for (const name of items) {
    const timeline = timelineOf(doc, next, name);
    if (!timeline || !timeline.layers.some((layer) => layer.frames.some((key) => key.elements.some((el) => el.k === "instance" && from.has(el.item))))) continue;
    next.set(name, {
      ...timeline,
      layers: timeline.layers.map((layer) => (!layer.frames.some((key) => key.elements.some((el) => el.k === "instance" && from.has(el.item))) ? layer : {
        ...layer,
        frames: layer.frames.map((key) => (!key.elements.some((el) => el.k === "instance" && from.has(el.item)) ? key : {
          ...key,
          elements: key.elements.flatMap((el) => {
            if (el.k !== "instance" || !from.has(el.item)) return [el];
            const target = to(el.item);
            return target ? [{ ...el, item: target }] : [];
          }),
        })),
      })),
    });
  }
  return next;
}

/** A name no item of the document has: "<leaf>", else "<leaf> 2", … in the same folder. */
export function freeName(doc: FlaDocument, folder: string | undefined, leaf: string): string {
  let name = join(folder, leaf);
  for (let n = 2; doc.symbols.has(name); n += 1) name = join(folder, `${leaf} ${n}`);
  return name;
}

/** A new item in the document (kept as imported, so the pose's edits save it). */
function makeItem(doc: FlaDocument, name: string, timeline: Timeline, type: string) {
  const item = { name, type, timeline: { ...timeline, name }, warnings: [] as string[] };
  doc.symbols.set(name, item);
  importedOf(doc).symbols[name] = item;
}

const listWith = (list: string[] | undefined, add: string[], remove: string[] = []) => [...(list || []).filter((x) => !remove.includes(x)), ...add];

/** New Symbol: an empty item with one empty layer. */
export function newLibraryItem(doc: FlaDocument, working: Working, name: string): { working: Map<string, Timeline>; name: string } {
  const full = freeName(doc, folderOf(name), leafOf(name) || "Symbol");
  makeItem(doc, full, { name: full, length: 1, layers: [{ name: "Layer 1", type: "normal", parent: null, hidden: false, fileName: "", frames: [{ i: 0, d: 1, elements: [] }] }] }, "graphic");
  const state = libraryStateOf(working);
  return { working: withLibraryState(working, { ...state, added: listWith(state.added, [full]) }), name: full };
}

/** Duplicate: a copy of each item next to it ("<name> copy"). Answers the copies' names. */
export function duplicateLibraryItems(doc: FlaDocument, working: Working, names: string[]): { working: Map<string, Timeline>; made: string[] } {
  const made: string[] = [];
  for (const name of names) {
    const timeline = timelineOf(doc, working, name);
    if (!timeline) continue;
    const copy = freeName(doc, folderOf(name), `${leafOf(name)} copy`);
    makeItem(doc, copy, timeline, doc.symbols.get(name)?.type || "graphic");
    made.push(copy);
  }
  const state = libraryStateOf(working);
  return { working: withLibraryState(working, { ...state, added: listWith(state.added, made) }), made };
}

/** Delete: the items go from the pose's library and their instances from its timelines. */
export function deleteLibraryItems(doc: FlaDocument, working: Working, names: string[]): Map<string, Timeline> {
  const gone = new Set(names);
  const items = libraryItems(doc, working);
  const next = replaceInstances(doc, working, items, gone, () => null);
  const state = libraryStateOf(working);
  const added = (state.added || []).filter((name) => !gone.has(name));
  return withLibraryState(next, {
    ...state, added,
    deleted: listWith(state.deleted, names.filter((name) => !(state.added || []).includes(name))),
    locked: (state.locked || []).filter((name) => !gone.has(name)),
  });
}

/** Rename / Move to: each item made again under its new full name; its instances follow; the old name is deleted. */
export function renameLibraryItems(doc: FlaDocument, working: Working, renames: Array<[string, string]>): { working: Map<string, Timeline>; names: Map<string, string> } {
  const names = new Map<string, string>();
  let next: Map<string, Timeline> = new Map(working);
  for (const [from, wanted] of renames) {
    if (!wanted || wanted === from) continue;
    const timeline = timelineOf(doc, next, from);
    if (!timeline) continue;
    const to = doc.symbols.has(wanted) ? freeName(doc, folderOf(wanted), leafOf(wanted)) : wanted;
    makeItem(doc, to, timeline, doc.symbols.get(from)?.type || "graphic");
    next.delete(from);
    names.set(from, to);
  }
  if (!names.size) return { working: next, names };
  const items = [...libraryItems(doc, next).filter((name) => !names.has(name)), ...names.values()];
  next = replaceInstances(doc, next, items, new Set(names.keys()), (name) => names.get(name) ?? name);
  const state = libraryStateOf(working);
  const olds = [...names.keys()], news = [...names.values()];
  return {
    working: withLibraryState(next, {
      ...state,
      added: listWith(state.added, news, olds),
      deleted: listWith(state.deleted, olds.filter((name) => !(state.added || []).includes(name))),
      locked: (state.locked || []).map((name) => names.get(name) ?? name),
    }),
    names,
  };
}

export function lockLibraryItems(working: Working, names: string[], locked: boolean): Map<string, Timeline> {
  const state = libraryStateOf(working);
  return withLibraryState(working, { ...state, locked: locked ? listWith(state.locked, names) : (state.locked || []).filter((name) => !names.includes(name)) });
}

export function setLibraryFolders(working: Working, folders: string[]): Map<string, Timeline> {
  return withLibraryState(working, { ...libraryStateOf(working), folders });
}
