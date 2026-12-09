"use client";

/**
 * The Library (⌘L) of a character placed on the scene, as Animate shows another document's library: its poses first (drag one
 * onto the canvas to place it), then every symbol in its Animate file, drawn by the native renderer.
 *
 * Read-only here: a character's own symbols are edited inside one of its poses (double-click the character), where the same panel
 * shows the editable library of that pose (NativePoseEditor, lib/native/libraryOps).
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { EditorObject } from "@/types";
import type { Html5CharacterLibraryCharacter } from "@/lib/html5CharacterCatalog";
import { NativePreview, type LibraryModel } from "./LibraryPanel";
import { resolvePoseSource } from "@/lib/native/resolve";
import { loadNativeDoc, type NativeLoaded } from "@/lib/native/loadDoc";
import { NativeRenderer } from "@/lib/native/render";
import { symbolPlayer, type SymbolPlayer } from "@/lib/native/symbolPlayer";
import { registerLibrary } from "@/lib/native/library";
import { applyEdits } from "@/lib/native/store";
import { libraryItems, folderOf, leafOf } from "@/lib/native/libraryOps";
import type { Timeline } from "@/lib/fla/xfl";
import { endingOf, namesOfPose, withEnding } from "@/lib/rig";

/** The folder the poses are listed in, shown before the file's own folders. */
export const POSES_FOLDER = "Poses";
const POSE_PREFIX = "pose:";
const ITEM_PREFIX = "item:";
export const REFERENCE_CHARACTER_TYPE = "application/x-cb-reference-character";

const readable = (name: string) => name.replace(/&#0*(\d+);?/g, (_, code: string) => String.fromCharCode(Number(code))).replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

/** Where a drawing's ink lies (found on a scratch canvas at half size); null when nothing is drawn. */
function inkBox(draw: (ctx: OffscreenCanvasRenderingContext2D) => void): { x: number; y: number; w: number; h: number } | null {
  const SIZE = 1400, S = 0.5;
  const scratch = new OffscreenCanvas(SIZE, SIZE), ctx = scratch.getContext("2d", { willReadFrequently: true })!;
  ctx.setTransform(S, 0, 0, S, SIZE / 2, SIZE / 2);
  draw(ctx);
  const data = ctx.getImageData(0, 0, SIZE, SIZE).data;
  let x0 = SIZE, y0 = SIZE, x1 = -1, y1 = -1;
  for (let y = 0; y < SIZE; y += 1) for (let x = 0; x < SIZE; x += 1) if (data[(y * SIZE + x) * 4 + 3] > 8) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  return x1 < 0 ? null : { x: (x0 - SIZE / 2) / S, y: (y0 - SIZE / 2) / S, w: (x1 - x0) / S, h: (y1 - y0) / S };
}

/** poses: each pose (action id) and the library item it plays, for its thumbnail. */
type Loaded = { key: string; renderer: NativeRenderer; items: string[]; poses: Map<string, string> };

/**
 * The model for `object` (a character on the scene) and the library character it was placed from, or null when there is none.
 * While its Animate file loads, the poses are listed already (the symbols follow).
 */
const poseKey = (character: Html5CharacterLibraryCharacter | null) => (character ? character.actions.map((a) => `${a.id}=${a.assetUrl}`).join("|") : "");

export function useSceneCharacterLibrary(object: EditorObject | null, character: Html5CharacterLibraryCharacter | null, actions: {
  /** Double-click: open the character (its pose) to edit it. */
  onOpen: (objectId: string) => void;
  onNotice: (text: string) => void;
}): LibraryModel | null {
  const assetUrl = object?.type === "character" ? object.assetUrl : undefined;
  const editsKey = object?.nativePose ? JSON.stringify(Object.keys(object.nativePose)) : "";
  const key = `${assetUrl || ""}|${editsKey}|${poseKey(character)}`;
  const characterRef = useRef(character);
  characterRef.current = character;
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const objectRef = useRef(object);
  objectRef.current = object;
  const actionsRef = useRef(actions);
  actionsRef.current = actions;

  useEffect(() => {
    if (!assetUrl) { setLoaded(null); setFailed(null); return; }
    let alive = true;
    setFailed(null);
    (async () => {
      const source = await resolvePoseSource(assetUrl);
      if (!source) throw new Error("no-fla");
      const shared: NativeLoaded = await loadNativeDoc(source.flaUrl);
      const edits = Object.values(objectRef.current?.nativePose || {});
      for (const edit of edits) await registerLibrary(shared, edit.library);
      // Its own renderer over the shared document (the scene's characters keep theirs), with the character's colours.
      const renderer = new NativeRenderer(shared.doc, shared.renderer.assets);
      await renderer.loadBrushes();
      renderer.setColourRules(objectRef.current?.colorReplacements);
      const working = new Map<string, Timeline>();
      for (const edit of edits) applyEdits(shared.doc, edit, working);
      for (const [name, timeline] of working) if (shared.doc.symbols.has(name)) renderer.overrides.set(name, timeline);
      const items = libraryItems(shared.doc, working).sort((a, b) => readable(leafOf(a)).localeCompare(readable(leafOf(b))));
      // Each pose's library item (from its export), drawn as its thumbnail: the same .fla as this character's.
      const poses = new Map<string, string>();
      for (const action of characterRef.current?.actions || []) {
        const pose = action.assetUrl ? await resolvePoseSource(action.assetUrl) : null;
        if (pose && pose.flaUrl === source.flaUrl && shared.doc.symbols.has(pose.item)) poses.set(action.id, pose.item);
      }
      if (alive) setLoaded({ key, renderer, items, poses });
    })().catch((error: unknown) => {
      if (!alive) return;
      setLoaded(null);
      setFailed(error instanceof Error && error.message === "no-fla" ? "This character has no Animate file (.fla), so only its poses are listed." : "The character's symbols could not be loaded.");
    });
    return () => { alive = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  const ready = loaded?.key === key ? loaded : null;
  const draw = useMemo(() => (item: string, target: HTMLCanvasElement) => {
    if (ready?.renderer) drawFitted(ready.renderer, item, target);
  }, [ready]);

  return useMemo<LibraryModel | null>(() => {
    if (!object || object.type !== "character" || !character) return null;
    const poses = character.actions.map((action) => ({ id: `${POSE_PREFIX}${action.id}`, name: action.actionName.replace(/_/g, " "), folder: POSES_FOLDER }));
    // Auto rig: a pose's symbols by the names given to them, with the code.
    const titles = new Map<string, string>();
    if (ready && character.rig?.code) for (const action of character.actions) {
      const pose = ready.poses.get(action.id), ending = endingOf(character.rig, action.id);
      if (!pose || !ending) continue;
      const names = namesOfPose((item) => ready.renderer.overrides.get(item) ?? ready.renderer.doc.symbols.get(item)?.timeline, pose, character.rig.poses[action.id].names || {});
      for (const [item, name] of names.items) if (!titles.has(item)) titles.set(item, withEnding(name, ending));
    }
    const items = (ready?.items || []).map((name) => ({ id: `${ITEM_PREFIX}${name}`, name: titles.get(name) ?? readable(leafOf(name)), folder: folderOf(name) }));
    const readOnly = () => actionsRef.current.onNotice("To change this character's symbols, double-click the character to open its pose.");
    return {
      kind: "character",
      title: character.name,
      readOnly: true,
      firstFolders: [POSES_FOLDER],
      openFolders: [POSES_FOLDER],
      entries: [...poses, ...items],
      folders: [POSES_FOLDER],
      usesOf: () => new Map(),
      player: ready ? (id) => {
        const item = id.startsWith(POSE_PREFIX) ? ready.poses.get(id.slice(POSE_PREFIX.length)) : id.slice(ITEM_PREFIX.length);
        return item ? symbolPlayer(ready.renderer, item) : null;
      } : undefined,
      preview: (id, size) => {
        const item = id.startsWith(POSE_PREFIX) ? ready?.poses.get(id.slice(POSE_PREFIX.length)) : id.slice(ITEM_PREFIX.length);
        return ready && item ? <NativePreview item={item} draw={draw} size={size} /> : null;
      },
      dragType: REFERENCE_CHARACTER_TYPE,
      // Only a pose goes onto the canvas (a new placed character in that pose); a symbol of the file stays in it.
      dragData: (id) => (id.startsWith(POSE_PREFIX) ? JSON.stringify({ characterId: character.id, actionId: id.slice(POSE_PREFIX.length) }) : null),
      rowTitle: (id) => (id.startsWith(POSE_PREFIX) ? "Pose — drag onto the canvas to place it; double-click to open this character's pose" : "Double-click to open this character's pose and edit its symbols there"),
      foldersStartClosed: true,
      emptyNote: failed || "Loading the character's library…",
      note: ready ? undefined : failed || "Loading the character's symbols…",
      onNewSymbol: readOnly,
      onEdit: () => { const current = objectRef.current; if (current) actionsRef.current.onOpen(current.id); },
      onRename: readOnly,
      onDuplicate: readOnly,
      onDelete: readOnly,
      onLock: readOnly,
      onNewFolder: readOnly,
      onMoveToFolder: readOnly,
      onRenameFolder: readOnly,
      onDeleteFolder: readOnly,
    };
  }, [object?.id, object?.type, character, ready, draw, failed]); // eslint-disable-line react-hooks/exhaustive-deps
}

// ---- Stage C4c: the characters in "This project" (Animate: a symbol placed from another document's library is in this document's
// library too). Each character on the scene is a folder named after it, holding the poses the scene uses, read-only.

/** The id of a used pose in "This project": the character and its pose (action). */
export const PROJECT_POSE_PREFIX = "cpose:";
const projectPoseId = (characterId: string, actionId: string) => `${PROJECT_POSE_PREFIX}${characterId}:${actionId}`;
export const isProjectPose = (id: string) => id.startsWith(PROJECT_POSE_PREFIX);
const sceneCharacterOf = (object: EditorObject) => (object.type === "character" && object.characterId?.startsWith("html5:") ? object.characterId.slice(6) : null);

/** Draws `item` with `renderer` fitted into `target` (the Library's thumbnails). */
function drawFitted(renderer: NativeRenderer, item: string, target: HTMLCanvasElement) {
  const ctx = target.getContext("2d");
  if (!ctx) return;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, target.width, target.height);
  const box = inkBox((scratch) => renderer.drawSymbol(scratch as unknown as CanvasRenderingContext2D, item, 0));
  if (!box || box.w <= 0 || box.h <= 0) return;
  const s = Math.min(target.width / box.w, target.height / box.h) * 0.9;
  ctx.setTransform(s, 0, 0, s, target.width / 2 - (box.x + box.w / 2) * s, target.height / 2 - (box.y + box.h / 2) * s);
  renderer.drawSymbol(ctx, item, 0);
}

export type ProjectCharacterPose = { id: string; characterId: string; actionId: string; name: string; folder: string; objectIds: string[] };
export type ProjectCharacterPoses = {
  poses: ProjectCharacterPose[];
  /** The characters' folders (paths). */
  folders: string[];
  isFolder: (path: string) => boolean;
  preview: (id: string, size?: number) => ReactNode;
  player: (id: string) => SymbolPlayer | null;
};

/**
 * The poses the scene uses, by character (`objects`: the scene's objects; null while the Library does not show "This project").
 * `takenFolders`: the project's own folders (a character's folder never takes one of their names).
 */
export function useProjectCharacterPoses(objects: EditorObject[] | null, findCharacter: (id: string) => Html5CharacterLibraryCharacter | null | undefined,
  takenFolders: readonly string[]): ProjectCharacterPoses {
  const list = useMemo(() => {
    const byPose = new Map<string, ProjectCharacterPose>();
    const names = new Map<string, string>();
    const taken = new Set(takenFolders);
    for (const object of objects || []) {
      const characterId = sceneCharacterOf(object);
      const character = characterId ? findCharacter(characterId) : null;
      if (!characterId || !character) continue;
      const action = character.actions.find((item) => item.assetUrl === object.assetUrl)
        || character.actions.find((item) => item.actionName === object.actionName);
      if (!action) continue;
      if (!names.has(characterId)) {
        let folder = character.name || "Character";
        if (taken.has(folder)) folder = `${folder} (character)`;
        names.set(characterId, folder);
      }
      const id = projectPoseId(characterId, action.id);
      const pose = byPose.get(id) || { id, characterId, actionId: action.id, name: action.actionName.replace(/_/g, " "), folder: names.get(characterId)!, objectIds: [] };
      pose.objectIds.push(object.id);
      byPose.set(id, pose);
    }
    return [...byPose.values()];
  }, [objects, findCharacter, takenFolders.join("\n")]); // eslint-disable-line react-hooks/exhaustive-deps

  // Each pose's thumbnail: its library item in the character's Animate file, drawn by the native renderer with the colours and pose
  // edits of the first object that uses it.
  const [thumbs, setThumbs] = useState<Map<string, { renderer: NativeRenderer; item: string }>>(new Map());
  const objectsRef = useRef(objects);
  objectsRef.current = objects;
  const want = list.map((pose) => `${pose.id}@${pose.objectIds[0]}`).join("|");
  useEffect(() => {
    if (!want) return;
    let alive = true;
    (async () => {
      const next = new Map<string, { renderer: NativeRenderer; item: string }>();
      const renderers = new Map<string, NativeRenderer>();
      for (const pose of list) {
        const object = objectsRef.current?.find((item) => item.id === pose.objectIds[0]);
        if (!object?.assetUrl) continue;
        try {
          const source = await resolvePoseSource(object.assetUrl);
          if (!source) continue;
          const key = `${source.flaUrl}@${object.id}`;
          let renderer = renderers.get(key);
          if (!renderer) {
            const shared = await loadNativeDoc(source.flaUrl);
            const edits = Object.values(object.nativePose || {});
            for (const edit of edits) await registerLibrary(shared, edit.library);
            renderer = new NativeRenderer(shared.doc, shared.renderer.assets);
            await renderer.loadBrushes();
            renderer.setColourRules(object.colorReplacements);
            const working = new Map<string, Timeline>();
            for (const edit of edits) applyEdits(shared.doc, edit, working);
            for (const [name, timeline] of working) if (shared.doc.symbols.has(name)) renderer.overrides.set(name, timeline);
            renderers.set(key, renderer);
          }
          if (renderer.doc.symbols.has(source.item)) next.set(pose.id, { renderer, item: source.item });
        } catch { /* no thumbnail: the row shows without one */ }
      }
      if (alive) setThumbs(next);
    })();
    return () => { alive = false; };
  }, [want]); // eslint-disable-line react-hooks/exhaustive-deps

  const draw = useMemo(() => (id: string, target: HTMLCanvasElement) => {
    const thumb = thumbs.get(id);
    if (thumb) drawFitted(thumb.renderer, thumb.item, target);
  }, [thumbs]);
  return useMemo(() => {
    const folders = [...new Set(list.map((pose) => pose.folder))];
    return {
      poses: list,
      folders,
      isFolder: (path: string) => folders.some((folder) => path === folder || path.startsWith(`${folder}/`)),
      preview: (id: string, size?: number) => (thumbs.has(id) ? <NativePreview item={id} draw={draw} size={size} /> : null),
      player: (id: string) => { const thumb = thumbs.get(id); return thumb ? symbolPlayer(thumb.renderer, thumb.item) : null; },
    };
  }, [list, thumbs, draw]);
}
