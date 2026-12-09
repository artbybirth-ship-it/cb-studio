import { randomUUID } from "crypto";
import { promises as fs } from "fs";
import path from "path";
import type { Html5CharacterLibraryCharacter } from "@/lib/html5CharacterCatalog";
import { localMediaRoot, updateStore, type LocalCharacterPackage } from "@/lib/server/localStore";

/**
 * Auto rig: a character's name code ("SR") and the names given to its parts. Mirrors backend/projects/character_rig.py (see there): the
 * folders are renamed on a copy that takes the package's place only when every link has been changed; the original is kept as the backup.
 */
export type RigMoves = Array<[string, string]>;
export const MOVES_FILE = "cb-moved.json";
export const BACKUPS_DIR = ".rig-backups";
const KEEP_BACKUPS = 3;
const REWRITE = new Set([".html", ".htm", ".json", ".svg", ".css", ".js"]);

/** A name that is safe as a real folder on every system and in a web address. */
export function folderName(value: unknown): string {
  const trim = (text: string) => text.replace(/^[ .]+|[ .]+$/g, "");
  // eslint-disable-next-line no-control-regex
  return trim(trim(String(value ?? "").replace(/[\\/:*?"<>|#%&+\x00-\x1f]+/g, " ").replace(/\s+/g, " ")).slice(0, 80));
}

/** Where a path inside the package is after `moves`. */
export function movePath(inside: string, moves: RigMoves): string {
  for (const [from, to] of moves) if (inside === from || inside.startsWith(`${from}/`)) return to + inside.slice(from.length);
  return inside;
}

const readBatches = async (root: string): Promise<RigMoves[]> => {
  try {
    const { batches } = JSON.parse(await fs.readFile(path.join(root, MOVES_FILE), "utf8")) as { batches?: RigMoves[] };
    return Array.isArray(batches) ? batches : [];
  } catch { return []; }
};

/** The present place of a file asked for at an address from before its folder was renamed; null when it has not moved. */
export async function movedPath(packageRoot: string, inside: string): Promise<string | null> {
  const now = (await readBatches(packageRoot)).reduce(movePath, inside);
  return now !== inside ? now : null;
}

const encodePath = (value: string) => value.split("/").map(encodeURIComponent).join("/");
/** As Python's quote(): what encodeURIComponent leaves (!'()*) is encoded too. */
const encodeMore = (value: string) => encodeURIComponent(value).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
const encodePathMore = (value: string) => value.split("/").map(encodeMore).join("/");

/** Every address of a moved folder in `text`, however it was written (plain, %-encoded, or inside another address's query). */
export function rewriteLinks(text: string, packageId: string, moves: RigMoves): string {
  if (!moves.length || !text.includes(packageId)) return text;
  const base = `/media/character_libraries/${packageId}/`;
  const pairs = new Map<string, string>();
  const add = (from: string, to: string) => { if (!pairs.has(from)) pairs.set(from, to); };
  for (const [from, to] of moves) {
    const target = `${base}${encodePath(to)}/`;
    for (const spelled of [from, encodePathMore(from), encodePath(from)]) {
      const source = `${base}${spelled}/`;
      add(source, target);
      add(encodeMore(source), encodeMore(target));
      add(encodeURIComponent(source), encodeURIComponent(target));
    }
  }
  const keys = [...pairs.keys()].sort((a, b) => b.length - a.length).map((key) => key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return text.replace(new RegExp(keys.join("|"), "g"), (found) => pairs.get(found)!);
}

const insideOf = (url: unknown, packageId: string): string | null => {
  const prefix = `/media/character_libraries/${packageId}/`;
  let plain = String(url ?? "").split(/[?#]/)[0];
  try { plain = decodeURIComponent(plain); } catch { /* as it is */ }
  return plain.startsWith(prefix) ? plain.slice(prefix.length) : null;
};
const parentOf = (value: string) => value.slice(0, value.lastIndexOf("/"));
const isDir = (target: string) => fs.stat(target).then((s) => s.isDirectory(), () => false);
const exists = (target: string) => fs.stat(target).then(() => true, () => false);

/** The folders to rename: the pose folders, the folder that holds them, and the folder the character was uploaded in. The deepest first. */
async function planMoves(root: string, packageId: string, catalog: Html5CharacterLibraryCharacter[], character: Html5CharacterLibraryCharacter, name: string, poseNames: Map<string, string>): Promise<RigMoves> {
  const moves = new Map<string, string>();
  const poses = new Map<string, { holder: string; name: string }>();
  for (const action of character.actions) {
    const inside = insideOf(action.assetUrl, packageId);
    if (!inside?.endsWith("/player.html")) continue;
    const folder = parentOf(inside);
    if (folder.split("/").length < 3 || !folder.startsWith("cb-isolated-symbols/")) continue;
    poses.set(folder, { holder: parentOf(folder), name: poseNames.get(action.id) || "" });
  }
  const holders = [...new Set([...poses.values()].map((pose) => pose.holder))];
  const newHolder = new Map(holders.map((holder) => [holder, holders.length === 1 ? `${parentOf(holder)}/${name}` : holder]));
  for (const [folder, pose] of poses) {
    const target = `${newHolder.get(pose.holder)}/${pose.name || folder.slice(folder.lastIndexOf("/") + 1)}`;
    if (target !== folder) moves.set(folder, target);
  }
  for (const [holder, target] of newHolder) if (target !== holder) moves.set(holder, target);
  // The uploaded folder, unless another character of the package shares it.
  const clean = (value: unknown) => String(value ?? "").replace(/^\/+|\/+$/g, "");
  const source = clean(character.sourceFolder);
  const shared = catalog.some((other) => other !== character && clean(other.sourceFolder) === source);
  if (source && source !== "." && !source.split("/").includes("..") && !shared && await isDir(path.join(root, source))) {
    const target = source.includes("/") ? `${parentOf(source)}/${name}` : name;
    if (target !== source && !target.startsWith("cb-")) moves.set(source, target);
  }
  if (new Set([...moves.values()].map((value) => value.toLowerCase())).size !== moves.size) throw new Error("Two poses would get the same folder name");
  for (const [from, target] of moves) if (target.toLowerCase() !== from.toLowerCase() && await exists(path.join(root, target))) throw new Error(`There is already a folder named “${target}”`);
  return [...moves].sort(([a], [b]) => b.split("/").length - a.split("/").length || b.length - a.length);
}

async function applyMoves(root: string, moves: RigMoves) {
  for (const [from, to] of moves) {
    const here = path.join(root, from), wanted = to.slice(to.lastIndexOf("/") + 1);
    if (path.basename(here) === wanted) continue;
    const step = path.join(path.dirname(here), `${wanted}.cb-${randomUUID().slice(0, 8)}`);
    await fs.rename(here, step); // (through another name: a change of capitals alone is no change on a Mac)
    await fs.rename(step, path.join(path.dirname(here), wanted));
  }
}

async function rewriteFiles(dir: string, packageId: string, moves: RigMoves): Promise<void> {
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) { await rewriteFiles(full, packageId, moves); continue; }
    if (!entry.isFile() || !REWRITE.has(path.extname(entry.name).toLowerCase()) || entry.name === MOVES_FILE) continue;
    const text = await fs.readFile(full, "utf8");
    const changed = rewriteLinks(text, packageId, moves);
    if (changed !== text) await fs.writeFile(full, changed, "utf8");
  }
}

/** Scene objects that show one of the poses take its new name. */
function renamePoses(value: unknown, names: Map<string, string>): void {
  if (Array.isArray(value)) { value.forEach((item) => renamePoses(item, names)); return; }
  if (!value || typeof value !== "object") return;
  const item = value as Record<string, unknown>;
  if (typeof item.assetUrl === "string" && "actionName" in item) {
    const name = names.get(item.assetUrl.split("?")[0]);
    if (name) item.actionName = name;
  }
  Object.values(item).forEach((child) => renamePoses(child, names));
}

const packageOf = (packages: LocalCharacterPackage[], id: string) => {
  const pkg = packages.find((item) => item.id === id);
  if (!pkg) throw new Error("Character library package not found");
  return pkg;
};
const characterOf = (pkg: LocalCharacterPackage, id: string) => {
  const character = pkg.characters.find((item) => item.id === id);
  if (!character) throw new Error("Character not found");
  return character;
};

export type RigCodeRequest = { characterId?: string; rigCode?: string; name?: string; plainName?: string; poses?: Array<{ id: string; no: number; plain: string; name: string }> };

export async function setRigCode(packageId: string, data: RigCodeRequest): Promise<{ characters: Html5CharacterLibraryCharacter[]; scenesUpdated: number }> {
  const code = String(data.rigCode || "").trim().toUpperCase();
  if (!/^[A-Z]{2,4}$/.test(code)) throw new Error("The name code is 2 to 4 letters");
  if (!/^[a-f0-9]{32}$/.test(packageId)) throw new Error("Character library package not found");
  const name = folderName(data.name);
  const wanted = new Map((Array.isArray(data.poses) ? data.poses : []).map((pose) => [String(pose.id), pose]));
  const poseNames = new Map([...wanted].map(([id, pose]) => [id, folderName(pose.name)]));
  if (!name.endsWith(code) || [...poseNames.values()].some((value) => !value.endsWith(code))) throw new Error("Every name has to end with the name code");

  const media = localMediaRoot(), backups = path.join(media, BACKUPS_DIR);
  const root = path.join(media, "character_libraries", packageId);
  const staging = path.join(backups, `working-${randomUUID()}`);
  let swapped = "";
  try {
    return await updateStore(async (store) => {
      const pkg = packageOf(store.characterPackages, packageId);
      const owner = store.characterPackages.flatMap((item) => item.characters).find((item) => item.id !== data.characterId && item.rig?.code === code);
      if (owner) throw new Error(`${owner.name} already has the name code ${code}`);
      const old = characterOf(pkg, String(data.characterId || ""));
      if (poseNames.size !== old.actions.length || old.actions.some((action) => !poseNames.has(action.id))) throw new Error("The character's poses have changed — reload and try again");
      if (!await isDir(root)) throw new Error("The character's files are missing");
      const moves = await planMoves(root, packageId, pkg.characters, old, name, poseNames);

      await fs.mkdir(backups, { recursive: true });
      await fs.cp(root, staging, { recursive: true, verbatimSymlinks: true });
      await applyMoves(staging, moves);
      await rewriteFiles(staging, packageId, moves);
      if (moves.length) await fs.writeFile(path.join(staging, MOVES_FILE), JSON.stringify({ batches: [...await readBatches(staging), moves] }), "utf8");

      const before = { package: structuredClone(pkg), scenes: [] as Array<{ id: string; editor_data: unknown }> };
      const characters = JSON.parse(rewriteLinks(JSON.stringify(pkg.characters), packageId, moves)) as Html5CharacterLibraryCharacter[];
      const character = characters[pkg.characters.indexOf(old)];
      const oldPoses = old.rig?.poses || {};
      character.name = name;
      character.userNamed = true;
      character.sourceFolder = movePath(character.sourceFolder, moves);
      for (const action of character.actions) {
        action.actionName = poseNames.get(action.id)!;
        action.characterName = name;
        action.sourceFolder = movePath(action.sourceFolder, moves);
      }
      character.rig = {
        code, plainName: String(data.plainName || "").slice(0, 200),
        poses: Object.fromEntries(character.actions.map((action) => [action.id, { no: Number(wanted.get(action.id)!.no) || 0, plain: String(wanted.get(action.id)!.plain || "").slice(0, 200), names: oldPoses[action.id]?.names || {}, ...(oldPoses[action.id]?.removed ? { removed: oldPoses[action.id]!.removed } : {}) }])),
        moves: [...(old.rig?.moves || []), ...(moves.length ? [moves] : [])],
      };
      const namesByUrl = new Map(character.actions.map((action) => [action.assetUrl.split("?")[0], action.actionName]));
      for (const project of store.projects) for (const scene of project.scenes) {
        const text = JSON.stringify(scene.editor_data);
        if (!text.includes(packageId)) continue;
        before.scenes.push({ id: scene.id, editor_data: scene.editor_data });
        const fresh = JSON.parse(rewriteLinks(text, packageId, moves));
        renamePoses(fresh, namesByUrl);
        scene.editor_data = fresh;
      }
      const backup = path.join(backups, `${packageId}-${new Date().toISOString().replace(/[:.]/g, "-")}`);
      await fs.mkdir(backup, { recursive: true });
      await fs.writeFile(path.join(backup, "before.json"), JSON.stringify(before), "utf8");
      if (characters.length === 1) { pkg.name = name; pkg.userNamed = true; }
      pkg.characters = characters;
      // The files last, so that anything that failed above has changed nothing.
      await fs.rename(root, path.join(backup, "files"));
      swapped = path.join(backup, "files");
      await fs.rename(staging, root);
      return { characters, scenesUpdated: before.scenes.length };
    });
  } catch (error) {
    if (swapped) {
      await fs.rm(root, { recursive: true, force: true });
      await fs.rename(swapped, root);
    }
    throw error;
  } finally {
    await fs.rm(staging, { recursive: true, force: true }).catch(() => undefined);
    const kept = (await fs.readdir(backups).catch(() => [] as string[])).filter((item) => item.startsWith(`${packageId}-`)).sort();
    for (const item of kept.slice(0, -KEEP_BACKUPS)) await fs.rm(path.join(backups, item), { recursive: true, force: true }).catch(() => undefined);
  }
}

export function cleanNames(value: unknown): Record<string, Record<string, string>> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("rigNames must be an object");
  const out: Record<string, Record<string, string>> = {};
  let total = 0;
  for (const [symbol, parts] of Object.entries(value)) {
    if (!parts || typeof parts !== "object" || Array.isArray(parts)) throw new Error("rigNames must be an object of objects");
    for (const [place, name] of Object.entries(parts)) {
      // eslint-disable-next-line no-control-regex
      const text = String(name ?? "").replace(/[\\/\x00-\x1f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
      if (!text) continue;
      total += 1;
      if (total > 3000) throw new Error("Too many names");
      (out[symbol.slice(0, 300)] ||= {})[place.slice(0, 300)] = text;
    }
  }
  return out;
}

/** The library symbols taken out of a pose's Library (Auto rig, the ones it does not use). */
export function cleanRemoved(value: unknown): string[] {
  if (!Array.isArray(value)) throw new Error("rigRemoved must be a list");
  if (value.length > 5000) throw new Error("Too many symbols");
  return [...new Set(value.map((item) => String(item ?? "").slice(0, 300)).filter(Boolean))];
}

/** The names given to the parts of one pose (rigNames), and / or the symbols taken out of its Library (rigRemoved). */
export async function setRigNames(packageId: string, data: { characterId?: string; actionId?: string; rigNames?: unknown; rigRemoved?: unknown }) {
  const names = data.rigNames !== undefined ? cleanNames(data.rigNames) : undefined;
  const removed = data.rigRemoved !== undefined ? cleanRemoved(data.rigRemoved) : undefined;
  return updateStore((store) => {
    const character = characterOf(packageOf(store.characterPackages, packageId), String(data.characterId || ""));
    const pose = character.rig?.poses?.[String(data.actionId || "")];
    if (!character.rig?.code || !pose) throw new Error("This character has no name code yet");
    if (names) pose.names = names;
    if (removed) pose.removed = removed;
    return { characterId: character.id, actionId: data.actionId, rigNames: pose.names, rigRemoved: pose.removed };
  });
}

/** A duplicated character: the parts keep their names, but it gets a code of its own (no two characters share one). */
export function withoutCode(characters: Html5CharacterLibraryCharacter[]): Html5CharacterLibraryCharacter[] {
  for (const character of characters) {
    if (!character.rig) continue;
    for (const action of character.actions) action.actionName = character.rig.poses?.[action.id]?.plain || action.actionName;
    character.rig = { ...character.rig, code: "", plainName: "" };
  }
  return characters;
}

// ---------- Auto rig "Move up": a character's fixes, kept next to its .fla (frontend/lib/native/fixes.ts). Mirrors set_rig_fixes.
export const FIXES_FILE = "cb-fixes.json";
type CleanFix = { id: string; kind: "moveUp"; symbol: string; place: string; item: string; name: string; where: "above" | "below"; parents: string[] };
export function cleanFixes(value: unknown): CleanFix[] {
  if (!Array.isArray(value) || value.length > 200) throw new Error("rigFixes.fixes must be a list");
  return value.map((fix) => {
    const f = fix as Record<string, unknown>;
    if (!f || typeof f !== "object" || f.kind !== "moveUp" || (f.where !== "above" && f.where !== "below")) throw new Error("Not a Move up fix");
    const item = Object.fromEntries((["id", "symbol", "place", "item", "name"] as const).map((key) => [key, String(f[key] ?? "").slice(0, 300)])) as Record<"id" | "symbol" | "place" | "item" | "name", string>;
    if (Object.values(item).some((v) => !v)) throw new Error("A Move up fix needs its symbol, place, part and name");
    const parents = f.parents ?? [];
    if (!Array.isArray(parents) || parents.length > 5000) throw new Error("rigFixes parents must be a list");
    return { ...item, kind: "moveUp" as const, where: f.where, parents: parents.map((name) => String(name).slice(0, 300)) };
  });
}

/** Writes the fixes next to the character's .fla (none: the file goes). */
export async function setRigFixes(packageId: string, data: { rigFixes?: unknown }) {
  const body = data.rigFixes as { flaUrl?: unknown; fixes?: unknown } | undefined;
  if (!body || typeof body !== "object") throw new Error("rigFixes must be an object");
  const fixes = cleanFixes(body.fixes);
  if (!/^[a-f0-9]{32}$/.test(packageId)) throw new Error("Character library package not found");
  const root = path.resolve(localMediaRoot(), "character_libraries", packageId);
  const prefix = `/media/character_libraries/${packageId}/`;
  let address = String(body.flaUrl || "").split(/[?#]/)[0];
  try { address = decodeURIComponent(address); } catch { /* as written */ }
  if (!address.startsWith(prefix) || !address.toLowerCase().endsWith(".fla")) throw new Error("That is not this character's Animate file");
  let inside = address.slice(prefix.length);
  if (!(await fs.stat(path.join(root, inside)).then((s) => s.isFile(), () => false))) inside = (await movedPath(root, inside)) || inside; // an address from before the folders were renamed
  const fla = path.resolve(root, inside);
  if (!fla.startsWith(root + path.sep) || !(await fs.stat(fla).then((s) => s.isFile(), () => false))) throw new Error("That is not this character's Animate file");
  const target = path.join(path.dirname(fla), FIXES_FILE);
  if (fixes.length) {
    const staging = path.join(path.dirname(fla), `.${FIXES_FILE}.${randomUUID()}`);
    await fs.writeFile(staging, JSON.stringify({ version: 1, fixes }), "utf8");
    await fs.rename(staging, target);
  } else await fs.rm(target, { force: true });
  return { flaUrl: body.flaUrl, fixes };
}
