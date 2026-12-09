/**
 * Native save format for pose edits. A pose's edits are the whole edited timelines of the library
 * symbols the user changed, by library name; opening replays them over the imported .fla document.
 * There is no per-feature patch language: a timeline is saved as the timeline it now is, so every
 * command (F5/F6/F7, Remove Frames, move, tween…) saves and reloads the same way.
 */
import type { FlaDocument, Timeline } from "../fla/xfl";
import { libraryUsedBy, type ImportedLibrary } from "./library";
import { fixesOf, settleFixes } from "./fixes";

export const NATIVE_FORMAT = "cb-native-pose-edits";
export const NATIVE_VERSION = 2;

/**
 * The pose's own Library (⌘L inside a character, lib/native/libraryOps): what was done to the character's library items for this pose.
 * deleted: items taken out (their instances were removed from the timelines too); added: items made here (New Symbol, Duplicate, Rename,
 * Move to), saved in `library` even while unused; folders: folders made here (others come from the items' paths); locked: items that
 * cannot be edited, renamed or deleted.
 */
export type NativeLibraryState = { deleted?: string[]; added?: string[]; folders?: string[]; locked?: string[] };

/** library: symbols (and their pictures and brushes) pasted in from other characters, which the edited timelines use. */
export type NativeEdits = { format: typeof NATIVE_FORMAT; version: number; source: string; symbols: Record<string, Timeline>; library?: ImportedLibrary; /** The library item of the pose these edits belong to (what the player calls its class): lets colour rules made for that pose find it. */ pose?: string; libraryState?: NativeLibraryState };

/**
 * The library state rides in the editor's working map (so every library action is one undo step with the timelines) under a key no
 * library item can have; editsOf / applyEdits move it to and from `libraryState`.
 */
export const LIBRARY_STATE_KEY = "\u0001cb-library-state";
type StateCarrier = Timeline & { state: NativeLibraryState };
export const libraryStateOf = (working: ReadonlyMap<string, Timeline>): NativeLibraryState => (working.get(LIBRARY_STATE_KEY) as StateCarrier | undefined)?.state ?? {};
export function withLibraryState(working: ReadonlyMap<string, Timeline>, state: NativeLibraryState): Map<string, Timeline> {
  const next = new Map(working);
  const clean: NativeLibraryState = {};
  for (const key of ["deleted", "added", "folders", "locked"] as const) { const list = [...new Set(state[key] || [])]; if (list.length) clean[key] = list; }
  if (Object.keys(clean).length) next.set(LIBRARY_STATE_KEY, { name: LIBRARY_STATE_KEY, layers: [], length: 0, state: clean } as StateCarrier);
  else next.delete(LIBRARY_STATE_KEY);
  return next;
}

export const emptyEdits = (source: string): NativeEdits => ({ format: NATIVE_FORMAT, version: NATIVE_VERSION, source, symbols: {} });

/** The edited timelines of `working` that differ from the document's own. */
export function editsOf(doc: FlaDocument, working: Map<string, Timeline>): NativeEdits {
  const out = emptyEdits(doc.name);
  for (const [name, timeline] of working) if (name !== LIBRARY_STATE_KEY && doc.symbols.get(name)?.timeline !== timeline) out.symbols[name] = timeline;
  const state = libraryStateOf(working);
  // Items made in the Library are saved even while nothing uses them (with what they use).
  const added = (state.added || []).map((name) => ({ name, timeline: working.get(name) ?? doc.symbols.get(name)?.timeline })).filter((a): a is { name: string; timeline: Timeline } => Boolean(a.timeline));
  const library = libraryUsedBy(doc, [...Object.values(out.symbols), ...added.map((a) => a.timeline)], added.map((a) => a.name));
  if (library) out.library = library;
  if (Object.keys(state).length) out.libraryState = state;
  return out;
}

export const serializeEdits = (edits: NativeEdits) => JSON.stringify(edits);

export function parseEdits(text: string): NativeEdits {
  const data = JSON.parse(text) as Partial<NativeEdits>;
  if (data.format !== NATIVE_FORMAT || typeof data.symbols !== "object" || !data.symbols) throw new Error("This is not a CB pose-edits file.");
  if ((data.version ?? 0) > NATIVE_VERSION) throw new Error("This file was saved by a newer CB Studio.");
  return { format: NATIVE_FORMAT, version: data.version ?? 1, source: String(data.source ?? ""), symbols: data.symbols as Record<string, Timeline>, ...(data.library ? { library: data.library } : {}), ...(typeof data.pose === "string" ? { pose: data.pose } : {}), ...(data.libraryState && typeof data.libraryState === "object" ? { libraryState: data.libraryState } : {}) };
}

/** Puts saved edits into a working copy; symbols the document no longer has are skipped and returned. */
export function applyEdits(doc: FlaDocument, edits: NativeEdits, working: Map<string, Timeline>): string[] {
  const missing: string[] = [];
  const own = new Map<string, Timeline>();
  for (const [name, timeline] of Object.entries(edits.symbols)) {
    if (!doc.symbols.has(name)) { missing.push(name); continue; }
    own.set(name, timeline);
  }
  // Saved before the character's fixes (or after one was taken back): brought in line with them.
  settleFixes(own, fixesOf(doc), (name) => doc.symbols.get(name)?.timeline);
  for (const [name, timeline] of own) working.set(name, timeline);
  if (edits.libraryState) { const next = withLibraryState(working, edits.libraryState); working.clear(); for (const [k, v] of next) working.set(k, v); }
  return missing;
}
