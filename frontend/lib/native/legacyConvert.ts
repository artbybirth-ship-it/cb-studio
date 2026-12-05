/**
 * A placed character's old pose-view edits (symbolKeys / symbolEases / symbolValues / symbolLayers, made before the native editor) as
 * native edits of its Animate file. The pose editor converts them when a pose with no native edits opens (NativePoseInPlace), and the
 * scene engine (lib/scene/render.ts) converts them to draw such a character natively. Nothing is saved here: the old edits stay
 * what is saved until the person edits the pose.
 *
 * All or nothing, as before: the native drawing replaces the player for the whole character, so it is used only when every old edit
 * converted (`left` lists the ones that did not).
 */
import type { NativeLoaded } from "./loadDoc";
import { editsOf, type NativeEdits } from "./store";
import { convertLegacy, symbolOfClass, type LegacyFields } from "./legacy";
import { buildClones, numberingFor, numberingOfDocument, pastedClassMap } from "./legacyClones";
import type { PieceNumbering } from "./pieces";

/** The old edits of a placed character, when it has any. */
export function legacyFieldsOf(object: { symbolKeys?: unknown; symbolEases?: unknown; symbolValues?: unknown; symbolLayers?: unknown }): LegacyFields | undefined {
  const o = object as { symbolKeys?: LegacyFields["keys"]; symbolEases?: LegacyFields["eases"]; symbolValues?: LegacyFields["values"]; symbolLayers?: LegacyFields["layers"] };
  return o.symbolKeys || o.symbolEases || o.symbolValues || o.symbolLayers ? { keys: o.symbolKeys, eases: o.symbolEases, values: o.symbolValues, layers: o.symbolLayers } : undefined;
}

/**
 * Converts `legacy` for pose `item` (published as class `js`) of the document `loaded` read from `flaUrl`.
 * `edits` is null when nothing converted or something was left.
 */
export async function convertLegacyEdits(loaded: NativeLoaded, legacy: LegacyFields, flaUrl: string, item: string, js: string): Promise<{ edits: NativeEdits | null; converted: string[]; left: string[] }> {
  // Pictures, library symbols and parts of other characters the old editor placed as layers are built first (they load files).
  const prepared: Record<string, Awaited<ReturnType<typeof buildClones>>> = {};
  for (const [cls, edit] of Object.entries(legacy.layers || {})) {
    if (!edit.clones?.some((c) => c.symbol || c.image)) continue;
    // The symbol this class names: the pose itself, or one nested in it (its clones are built in that symbol's own space).
    const at = cls === js ? item : symbolOfClass(loaded.doc.symbols.keys(), cls, { [js]: item });
    if (at) prepared[cls] = await buildClones(loaded, edit, item, loaded.doc.symbols.get(at)?.timeline.length || 1, at);
  }
  // Edits made inside a part pasted from another character name its copy in this library ("<tag>~<class>").
  const classes = [...new Set([...Object.keys(legacy.keys || {}), ...Object.keys(legacy.eases || {}), ...Object.keys(legacy.values || {}), ...Object.keys(legacy.layers || {})])];
  const pasted = await pastedClassMap(loaded, legacy.layers || {}, classes.filter((c) => c.includes("~")));
  // Drawn pieces edited on their own are found by the export's numbering of them (pieces.ts): this file's, and each pasted part's source's.
  const own = classes.some((c) => !c.includes("~")) ? await numberingOfDocument(loaded.doc, flaUrl.replace(/\.fla(\?.*)?$/i, ".js")) : null;
  const numbering: Record<string, PieceNumbering | null> = { ...pasted.numbering };
  for (const c of classes) if (!c.includes("~")) numbering[c] = numberingFor(own, c);
  const made = convertLegacy(loaded.doc.symbols, legacy, { [js]: item, ...pasted.known }, prepared, numbering);
  const edits = Object.keys(made.symbols).length && !made.left.length ? editsOf(loaded.doc, new Map(Object.entries(made.symbols))) : null;
  return { edits, converted: made.converted, left: made.left };
}
