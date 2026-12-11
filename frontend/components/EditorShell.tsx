"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { createPortal } from "react-dom";
import { useHeadSlot } from "@/lib/headSlot";
import { exportHere, exportsHere, lastExportSummary } from "@/lib/export/exportHere";
import { createPlaybackClock } from "@/lib/playbackClock";
import { api } from "@/lib/api";
import { SCRUB_END, SCRUB_START, scrubProps } from "@/lib/scrub";
import { useEscClose } from "@/lib/escClose";
import { compileAnimationPlan } from "@/lib/animationCompiler";
import { resolveCharacterTransformAtTime, sortKeyframes, upsertCharacterKeyframe, withKeyedLook } from "@/lib/keyframes";
import { composeGroupChange, groupPivotAtTime, isRestPose, movePivot, removeGroupPose, resolveGroupPose, resolveObjectTransformAtTime, sortGroupKeyframes } from "@/lib/groupMotion";
import { extractFrames, newLayerId, shiftObjectTimes } from "@/lib/layerSplit";
import { fromScene, toScene } from "@/lib/scene/document";
import { blankKeyframe as blankOnLayer, clearKeyframe as clearOnLayer, insertFrames as insertOnLayer, keyframe as keyframeOn, layerOf, removeFrames as removeOnLayer, type FrameEdit } from "@/lib/scene/edit";
import { canShareLayer, mixesSound, groupOfRow, inLayerSpan, isGroupRow, layerKeyOf, layerMembers, orderByLayers, retagCopies, rowKeyOf, rowMembersOf, timelineRows } from "@/lib/layerRows";
import { groupForPart, isMultiPartKey, joinPartKeys, parentPartKey, partMembers, partTitle, togglePartKey } from "@/lib/partSelection";
import { exportSourceOfPlayer, symbolPlayerUrl } from "@/lib/partVariants";
import { partEditMatrix, resolvePartTransformAtTime, resolveSourceSeekMs, upsertPartKeyframe } from "@/lib/partKeyframes";
import { useCharacterLibrary } from "@/lib/characterLibrary";
import { useEditorStore } from "@/store/editor";
import { directCopyNow, pickAllPointsOf } from "@/components/DirectOverlay";
// The timeline's frames a second: the project's frame rate (a live value, set when the project is loaded).
import { sceneFps as TIMELINE_FPS } from "@/lib/frameRate";
import { addAnchor, clearKeyframe, fileAnchors, fileOf, insertFrames, isUnchanged, grownBlanks, grownTweens, keyframeAt, moveAnchor, removeAnchor, removeFrames, shownFrames, spanAt, type Anchor, type Tween } from "@/lib/symbolKeys";
import { EXTRA_BASE, addSymbolLayer, arrangeSymbolLayers, duplicateLayers, groupLayers, parentOf, ungroupLayer, isLayerEditEmpty, playerSpec, toggled, withClones, qualifySymbol, splitClass } from "@/lib/symbolLayers";
import { ReflectDialog, RotateDialog, ScaleDialog } from "./TransformDialogs";
import { cornersApply, isNothing, keepLook, layerPatches, strokesApply, wrapAngle, type DialogSpec, type LayerNow } from "@/lib/scaleRotate";
import { affinePart, canTransform, flipPart, stageRectOf, isSound, localToParent, partBox, rotatePart, scalePart, skewPart, stageToLocal, type PartInfo, type Pt, type ScaleHandle, type SkewEdge } from "@/lib/partTransform";
import type { AnimationPlan, ArrowHead, CharacterKeyframe, BrushTip, DrawAnchor, DrawPath, GridOptions, OvalOptions, PolygonOptions, RectOptions, StarOptions, CharacterPartDescriptor, CharacterPartKey, ColorReplacement, EditorData, EditorObject, GroupKeyframe, GroupMotion, LibrarySymbol, PoseForeign, Project, RenderJob, Scene, StrokeProfile, SymbolEaseEdit, SymbolKeyEdit, SymbolLayerEdit, SymbolValueEdit, SymbolValueKey } from "@/types";
import AssetPanel, { LibraryCompactStrip, showLibrariesHome } from "./AssetPanel";
import { changePoseStroke } from "@/lib/poseNumbers";
import StageCanvas, { type CharacterPartsAccess, type PosePainter, type StageViewApi, type TransformPatch } from "./StageCanvas";
import { readOpenProjects, recentProjectsOf, removeOpenProject, upsertOpenProject, type OpenProjectTab } from "@/lib/openProjects";
import { buildProjectFile, formatEditedAgo, openProjectFileAsNew, saveProjectFile } from "@/lib/projectFile";
import type { FlaSymbol } from "./poseTimelineParts";
import PoseTimeline from "./PoseTimeline";
import Timeline, { selectionLayerIds, type FrameAction, type FrameSelection, type LayerDropTarget } from "./Timeline";
import { useTimelineHead } from "./TimelineHead";
import { multiFrameSkinAt, onionSkinAt } from "@/lib/scene/onion";
import CharacterEditPanel from "./CharacterEditPanel";
import NativePoseInPlace from "./NativePoseInPlace";
import type { NativeColourFrame, NativeDrawTool, NativeStageTool, NativeTransform } from "./NativePoseEditor";
import { findFlaUrl } from "@/lib/native/loadDoc";
import { partNameOfClass } from "@/lib/native/colour";
import { playerFitOf } from "@/lib/native/character";
import FindReplaceDialog from "./FindReplaceDialog";
import { editsUseColour, addColorRule, addCounts, applyToEditorData, charactersUsingColour, objectsUsingColourInSwaps, swappedScriptsOf, describeCounts, emptyCounts, libraryIdOf, normalizeHex, totalCount, visibleAt, type FindRequest } from "@/lib/findReplace";
import { followColour, shiftLightness, shiftLike } from "@/lib/color";
import ColourPicker from "./ColourPicker";
import ColourStateIcon from "./ColourStateIcon";
import DrawOptionsBar from "./DrawOptionsBar";
import ControlBar, { type ControlBarProps } from "./ControlBar";
import PanelClose from "./PanelClose";
import DontShowAgain from "./DontShowAgain";
import { isDontShow, type DontShowId } from "@/lib/dontShow";
import { AddAnchorIcon, BrushToolIcon, ConvertAnchorIcon, DeleteAnchorIcon, LibraryToolIcon, PenPanelIcon, PencilToolIcon, PenToolIcon, ShapesToolIcon, ShiftGlyph, StrokeToolIcon } from "./drawIcons";
import { aspectBox, cutPath, dragBox, drawingToWorld, pathD, pathsBounds, GRID_DEFAULTS, gridPaths, joinOpenPaths, lineBox, linePaths, makeDrawing, OVAL_DEFAULTS, ovalPaths, plainShape, POLYGON_DEFAULTS, polygonAspect, polygonPaths, RECT_DEFAULTS, rectPaths, recentre, regularBox, STAR_DEFAULTS, starAspect, starPaths, worldToDrawing, SHAPE_KEYS } from "@/lib/drawing";
import ShapesDialog, { type ShapeTool } from "./ShapesDialog";
import { GridPanel, PolygonPanel, ShapeNumbersDialog, StarPanel, type NumberSpec } from "./ShapePanels";
import CirclePanel, { CircleSizeDialog } from "./CirclePanel";
import RectanglePanel from "./RectanglePanel";
import LibraryPanel, { SymbolPreview, SymbolPropertiesDialog, type LibraryModel, type NativeLibrary } from "./LibraryPanel";
import { REFERENCE_CHARACTER_TYPE, isProjectPose, useProjectCharacterPoses, useSceneCharacterLibrary } from "./useSceneCharacterLibrary";
import { makeSymbol, newInstance, syncSymbols, usesOf } from "@/lib/symbols";
import type { ShapeBox, ShapeDrag } from "./PenOverlay";
import { capOf, joinOf, plainEnds, type StrokeCap, type StrokeJoin } from "@/lib/drawStroke";
import { applyAppearance, applyColour, colourAppearance, DROPPER_DEFAULTS, normalizeDropperPrefs, readAppearance, readsAppearance, takesAppearance, type Appearance, type DropperPrefs } from "@/lib/eyedropper";
import PencilStrokePanel, { type DashState } from "./PencilStrokePanel";
import PencilOptionsDialog from "./PencilOptionsDialog";
import EyedropperOptionsDialog from "./EyedropperOptionsDialog";
import { PENCIL_DEFAULTS, loadPencilPrefs, savePencilPrefs, type PencilPrefs } from "@/lib/pencilOptions";
import BrushStrokePanel from "./BrushStrokePanel";
import { BRUSH_LIBRARY, defaultBrushPrefs, loadBrushPrefs, saveBrushPrefs, type BrushPrefs } from "@/lib/brushes";
import type { PenMode } from "./PenOverlay";
import AdjustColourDialog from "./AdjustColourDialog";
import { sampleStageColour } from "./CanvasEyedropper";
import { adjustHex, isIdentity, type AdjustSettings } from "@/lib/adjustColour";
import { partLabel } from "@/lib/partLabels";
import { axisInsideCharacter, reflectMatrix, reflectOrientation, wrapDegrees } from "@/lib/reflect";
import AIAnimatePanel from "./AIAnimatePanel";
import HeaderUserIcon from "./HeaderUserIcon";
import Popover from "./Popover";
import { renderProjectThumbnail } from "@/lib/projectThumbnail";
import ScaleRotateDialog from "./ScaleRotateDialog";
import AlignPanel from "@/components/AlignPanel";
import ToolGroup from "./ToolGroup";
import {
  AlignBottomIcon, AlignHCenterIcon, AlignIcon, AlignLeftIcon, AlignRightIcon, AlignTopIcon, AlignVCenterIcon, AdjustColourIcon, ColourIcon, DrawIcon, DistributeHIcon, DistributeVIcon,
  EyedropperIcon, PaintBucketIcon, ScissorsIcon, ExportIcon, FileIcon, FindReplaceIcon, ImportIcon, LightDarkIcon, NewFileIcon, OpenFileIcon, ReflectIcon, RotateIcon, DirectSelectIcon, SaveAsIcon, SaveIcon, ScaleIcon, SelectIcon, TextIcon, TransformIcon,
} from "./toolIcons";
import TextPanel, { type TextValues } from "./TextPanel";
import PaintBucketDialog, { type BucketWithin } from "./PaintBucketDialog";
import { enclosedRegion } from "@/lib/fillRegion";
import type { ColourHit } from "@/lib/native/character";
import TextColourPalette from "./TextColourPalette";
import { keepTextAnchor, textStrokeWidth } from "@/lib/textStyle";
import { centred, orientPiece, strokeOutline, strokeParts } from "@/lib/expand";
import { prepareLocalFonts, textOutlines } from "@/lib/textOutline";
import ExpandDialog, { type ExpandOptions } from "./ExpandDialog";
import LargePictureDialog from "./LargePictureDialog";
import DrawnRig, { drawnUnits, type DrawnUnit } from "./DrawnRig";
import RigCodeDialog from "./RigCodeDialog";
import { endingOf, withMovedPoses, type CodeChange } from "@/lib/rig";
import type { PartFix } from "@/lib/native/fixes";
import type { RigNames } from "@/lib/html5CharacterCatalog";
import { DROP_STEP, LARGE_PICTURE_BYTES, filesOver, refusedMessage, sortPictures, watchFileDrags } from "@/lib/pictureFiles";
import { renderStage, setStageRenderer } from "@/lib/stageSnapshot";
import { DEFAULT_FONT, fontCss, BUILTIN_FAMILIES, ensureFontFace, type FontFaceInfo, type FontFamilyInfo } from "@/lib/fonts";
import { teamFamilies, uploadSystemFont, type TeamFont } from "@/lib/localFonts";
import ExportPanel, { exportExtension, exportFormatLabel, type ExportFormat, type ExportResolution } from "./ExportPanel";
import { deliverExport, pickExportTarget, type ExportTarget } from "@/lib/exportFile";
import { playChime, unlockChime } from "@/lib/chime";
import TransformPanel, { spacedShortcut, type TransformField, type TransformReading } from "./TransformPanel";
import { alignMoves, localReference, positionFor, stageBounds, toStage, type AlignAction, type LayerGeometry, type Orientation } from "@/lib/layerTransform";
import type { MediaLibraryItem } from "@/lib/mediaLibrary";
import { isTypingTarget } from "@/lib/typingTarget";

const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
/** Inside a character, while its pose is opening: an empty Library (its own items come when the editor has loaded them). */
const openingLibraryModel: LibraryModel = {
  kind: "character", title: "Opening…", entries: [], folders: [], usesOf: () => new Map(), preview: () => null, dragType: "application/x-cb-native-symbol",
  emptyNote: "Opening the character's library…",
  onNewSymbol: () => {}, onEdit: () => {}, onRename: () => {}, onDuplicate: () => {}, onDelete: () => {}, onLock: () => {},
  onNewFolder: () => {}, onMoveToFolder: () => {}, onRenameFolder: () => {}, onDeleteFolder: () => {},
};
/**
 * A copy of the scene for an edit or an undo step. Everything is copied except the characters' native pose edits
 * (often hundreds of KB each), which are shared between versions: they are only ever replaced as a whole (saveNativePose),
 * never changed in place, and the pose operations never change a timeline they are given (lib/native/ops). So an edit
 * copies only the scene itself, and 100 undo steps don't hold 100 copies of every character's pose edits.
 */
const cloneScene = (data: EditorData): EditorData => {
  const poses = data.objects.map((item) => item.nativePose);
  if (!poses.some(Boolean)) return clone(data);
  const copy = clone({ ...data, objects: data.objects.map((item) => (item.nativePose ? { ...item, nativePose: undefined } : item)) });
  copy.objects.forEach((item, index) => { if (poses[index]) item.nativePose = poses[index]; });
  return copy;
};

// The timeline ends at the last frame of the longest timed layer (Animate): layers without
// their own clip length (text, shapes) just run to that end. 0 = nothing timed.
/** A layer's saved keyframe edit: its keyframes (null: the file's), the tweens made here and its blank keyframes; null when nothing is left to save. */
const keyEntry = (props: string[], file: Parameters<typeof fileAnchors>[0] | undefined, anchors: Anchor[] | null, tweens?: Tween[], blanks?: number[], cut?: number): SymbolKeyEdit | null => {
  const marks = { ...(tweens?.length ? { tweens } : {}), ...(blanks?.length ? { blanks } : {}), ...(cut != null ? { cut } : {}) }, marked = Boolean(tweens?.length || blanks?.length || cut != null);
  if (anchors && !(file && !marked && isUnchanged(file, anchors))) return { props, anchors, ...marks };
  return marked && file ? { props, anchors: fileAnchors(file), ...marks } : null;
};
const timedContentEnd = (objects: EditorObject[]) => objects.reduce((end, object) => (
  object.actionDurationMs && object.actionDurationMs > 0
    ? Math.max(end, Math.max(0, Number(object.startTime || 0)) + object.actionDurationMs / 1000)
    : end
), 0);
const DEFAULT_SCENE_SECONDS = 5;


/** Animate: moving a keyframed character never creates a keyframe. The change goes into the
 *  keyframe on this frame, or else the keyframe that controls it (the previous one). */
const moveKeyframedPosition = (item: EditorObject, time: number, x: number, y: number) => {
  const frames = sortKeyframes(item.keyframes || []);
  if (!frames.length) { item.x = x; item.y = y; return; }
  const current = resolveCharacterTransformAtTime(item, time);
  const dx = x - current.x;
  const dy = y - current.y;
  const frame = Math.round(time * TIMELINE_FPS);
  const target = frames.find((key) => Math.round(key.time * TIMELINE_FPS) === frame)
    || [...frames].reverse().find((key) => key.time <= time + 1e-6)
    || frames[0];
  item.keyframes = frames.map((key) => (key.id === target.id ? { ...key, x: key.x + dx, y: key.y + dy } : key));
};

/** Sizing, turning or stretching a keyframed character (Animate's classic tween sizes and turns too): the change goes into the keyframe
 *  on this frame, or else the one that controls it, as a move does; every keyframe then keeps its own look (lib/keyframes). */
const setKeyframedLook = (item: EditorObject, time: number, patch: { scale?: number; rotation?: number; stretchX?: number; stretchY?: number }) => {
  const frames = withKeyedLook(item);
  const frame = Math.round(time * TIMELINE_FPS);
  const target = frames.find((key) => Math.round(key.time * TIMELINE_FPS) === frame)
    || [...frames].reverse().find((key) => key.time <= time + 1e-6)
    || frames[0];
  item.keyframes = frames.map((key) => (key.id === target.id ? { ...key, ...patch } : key));
};

// ---- ⌘G group motion (lib/groupMotion.ts). Every member carries the same groupMotion.
const groupMotionIn = (objects: EditorObject[], group: string) => objects.find((item) => item.group === group && item.groupMotion)?.groupMotion;
const writeGroupMotion = (objects: EditorObject[], group: string, motion: GroupMotion | undefined) => objects.forEach((item) => {
  if (item.group !== group) return;
  if (motion) item.groupMotion = JSON.parse(JSON.stringify(motion)); else delete item.groupMotion;
});
type PlacePatch = { x?: number; y?: number; rotation?: number; scale?: number };
/** A position / turn / size given where the object is drawn → its own (its group's motion taken off). */
const toOwnPatch = <P extends PlacePatch>(item: EditorObject, patch: P, time: number): P => {
  if (!item.group || !item.groupMotion) return patch;
  const pose = resolveGroupPose(item.groupMotion, time);
  if (isRestPose(pose)) return patch;
  const drawn = resolveObjectTransformAtTime(item, time);
  const own = removeGroupPose({ x: patch.x ?? drawn.x, y: patch.y ?? drawn.y, rotation: patch.rotation ?? drawn.rotation, scale: patch.scale ?? drawn.scale }, item.groupMotion, pose);
  return {
    ...patch,
    ...(patch.x != null || patch.y != null ? { x: own.x, y: own.y } : {}),
    ...(patch.rotation != null ? { rotation: own.rotation } : {}),
    ...(patch.scale != null ? { scale: own.scale } : {}),
  };
};
/**
 * An edit that moves, turns or sizes every object of a ⌘G group alike belongs to the group. With
 * motion it goes into the group's keyframe at the playhead (else the one before it, as with a
 * character); without, the objects change as usual and the registration point goes along.
 * Returns the ids it took care of.
 */
const applyWholeGroupEdits = (data: EditorData, entries: Array<{ id: string; patch: TransformPatch }>, time: number, enteredGroup: string | null) => {
  const handled = new Set<string>();
  const byId = new Map(entries.map((entry) => [entry.id, entry.patch]));
  const groups = new Set(entries.map((entry) => data.objects.find((item) => item.id === entry.id)?.group).filter((group): group is string => Boolean(group)));
  for (const group of groups) {
    if (group === enteredGroup) continue;
    const members = data.objects.filter((item) => item.group === group && !item.locked);
    if (!members.length || !members.every((item) => byId.has(item.id))) continue;
    const patch = byId.get(members[0].id)!;
    if (patch.skewX != null || patch.skewY != null || patch.stretchX != null || patch.stretchY != null || patch.pivotX != null || patch.pivotY != null) continue;
    const motion = groupMotionIn(data.objects, group);
    if (!motion) continue;
    const drawn = resolveObjectTransformAtTime(members[0], time);
    const after = { x: patch.x ?? drawn.x, y: patch.y ?? drawn.y };
    // The turn the short way round (rotations come wrapped to ±180°), so tweens don't spin backwards.
    const dRotation = patch.rotation != null ? ((((patch.rotation - drawn.rotation) % 360) + 540) % 360) - 180 : 0;
    const dScale = patch.scale != null ? patch.scale / Math.max(0.0001, drawn.scale) : 1;
    const pose = resolveGroupPose(motion, time);
    const next = composeGroupChange(motion, pose, dRotation, dScale, drawn, after);
    const frames = sortGroupKeyframes(motion.keyframes || []);
    if (!frames.length) {
      if (motion.pivotX != null && motion.pivotY != null) writeGroupMotion(data.objects, group, { ...motion, pivotX: motion.pivotX + next.x, pivotY: motion.pivotY + next.y });
      continue;
    }
    const frame = Math.round(time * TIMELINE_FPS);
    const target = frames.find((key) => Math.round(key.time * TIMELINE_FPS) === frame) || [...frames].reverse().find((key) => key.time <= time + 1e-6) || frames[0];
    const keyframes = frames.map((key) => (key.id !== target.id ? key : {
      ...key, x: key.x + next.x - pose.x, y: key.y + next.y - pose.y, rotation: key.rotation + next.rotation - pose.rotation, scale: Math.max(0.02, key.scale * (next.scale / pose.scale)),
    }));
    writeGroupMotion(data.objects, group, { ...motion, keyframes });
    members.forEach((item) => handled.add(item.id));
  }
  return handled;
};

// ---- Edit multiple frames (item 27c, Animate): a move of the selection on the current frame goes to every keyframe in the range.
type FrameRange = { from: number; to: number };
const inRange = (frame: number, range: FrameRange) => frame >= range.from && frame <= range.to;
const startFrameOf = (item: EditorObject) => Math.round(Math.max(0, Number(item.startTime || 0)) * TIMELINE_FPS);
/**
 * Moves `item` to (x, y) (its own position at `time`) and every keyframe of its layer in `range` by as much: a keyframed character's
 * keys in the range; else the objects that start the layer's other keyframes in the range (the ones being moved themselves aside).
 */
const moveAcrossFrames = (data: EditorData, item: EditorObject, x: number, y: number, time: number, range: FrameRange, moving: Map<string, unknown>) => {
  const keys = sortKeyframes(item.keyframes || []);
  if (item.type === "character" && keys.length) {
    const current = resolveCharacterTransformAtTime(item, time);
    const dx = x - current.x, dy = y - current.y;
    const reached = keys.filter((key) => inRange(Math.round(key.time * TIMELINE_FPS), range));
    if (!reached.length) { moveKeyframedPosition(item, time, x, y); return; }
    const ids = new Set(reached.map((key) => key.id));
    item.keyframes = keys.map((key) => (ids.has(key.id) ? { ...key, x: key.x + dx, y: key.y + dy } : key));
    return;
  }
  const dx = x - Number(item.x || 0), dy = y - Number(item.y || 0);
  item.x = x; item.y = y;
  const layer = layerKeyOf(item), own = startFrameOf(item);
  for (const other of data.objects) {
    if (other === item || moving.has(other.id) || other.locked || layerKeyOf(other) !== layer) continue;
    const start = startFrameOf(other);
    if (start === own || !inRange(start, range)) continue;
    const otherKeys = sortKeyframes(other.keyframes || []);
    if (other.type === "character" && otherKeys.length) {
      other.keyframes = otherKeys.map((key) => (inRange(Math.round(key.time * TIMELINE_FPS), range) ? { ...key, x: key.x + dx, y: key.y + dy } : key));
    } else { other.x = Number(other.x || 0) + dx; other.y = Number(other.y || 0) + dy; }
  }
};
/** Each ⌘G group's motion keyframes as they are (before a move). */
const snapshotGroupMotions = (objects: EditorObject[]) => {
  const motions = new Map<string, Array<{ id: string; x: number; y: number }>>();
  for (const item of objects) if (item.group && item.groupMotion && !motions.has(item.group)) motions.set(item.group, (item.groupMotion.keyframes || []).map((key) => ({ id: key.id, x: key.x, y: key.y })));
  return motions;
};
/** A group whose keyframe the move changed: its other keyframes in the range move as much. */
const spreadGroupMoves = (objects: EditorObject[], before: Map<string, Array<{ id: string; x: number; y: number }>>, range: FrameRange) => {
  for (const [group, old] of before) {
    const motion = groupMotionIn(objects, group);
    if (!motion?.keyframes?.length) continue;
    const changed = motion.keyframes.find((key) => { const was = old.find((item) => item.id === key.id); return was && (was.x !== key.x || was.y !== key.y); });
    if (!changed) continue;
    const was = old.find((item) => item.id === changed.id)!;
    const dx = changed.x - was.x, dy = changed.y - was.y;
    const keyframes = motion.keyframes.map((key) => (key.id !== changed.id && inRange(Math.round(key.time * TIMELINE_FPS), range) ? { ...key, x: key.x + dx, y: key.y + dy } : key));
    writeGroupMotion(objects, group, { ...motion, keyframes });
  }
};

/** A keyframe made by the user. It holds (no tween) unless it splits an existing tween, which
 *  then continues on both sides. The layer's very first keyframe also fixes its first frame,
 *  so the frames before it keep their original position. */
const insertManualKeyframe = (item: EditorObject, time: number) => {
  const transform = resolveCharacterTransformAtTime(item, time);
  const start = Math.max(0, Number(item.startTime || 0));
  let keyframes = sortKeyframes(item.keyframes || []);
  if (!keyframes.length && Math.round(time * TIMELINE_FPS) !== Math.round(start * TIMELINE_FPS)) {
    keyframes = upsertCharacterKeyframe({ ...item, keyframes }, start, resolveCharacterTransformAtTime(item, start), "manual", false);
  }
  const previous = [...keyframes].reverse().find((key) => key.time < time - 1e-6);
  const next = keyframes.find((key) => key.time > time + 1e-6);
  const tween = previous && next && previous.tween !== false ? (previous.tween ? { ...previous.tween } : { easeIn: 0, easeOut: 0 }) : false;
  item.keyframes = upsertCharacterKeyframe({ ...item, keyframes }, time, transform, "manual", tween);
};

/** Writes a part's edit at `time`: a keyframe when the part is keyed, otherwise its base edit. */
type PartPatch = Partial<{ offsetX: number; offsetY: number; rotation: number; scale: number; stretchX: number; stretchY: number; flipX: boolean; skewX: number; skewY: number }>;
const writePartTransform = (item: EditorObject, partKey: CharacterPartKey, patch: PartPatch, time: number) => {
  const current = resolvePartTransformAtTime(item, partKey, time);
  const next = {
    ...current,
    ...patch,
    scale: Math.max(0.02, Number(patch.scale ?? current.scale ?? 1)),
    flipX: typeof patch.flipX === "boolean" ? patch.flipX : Boolean(current.flipX),
  };
  const keyed = (item.partKeyframes?.[partKey] || []).length > 0;
  if (keyed) {
    const base = item.partOverrides?.[partKey] || {};
    const baseScale = Math.max(0.02, Number(base.scale ?? 1));
    item.partKeyframes = item.partKeyframes || {};
    item.partKeyframes[partKey] = upsertPartKeyframe(item, partKey, time, {
      offsetX: next.offsetX - Number(base.offsetX || 0),
      offsetY: next.offsetY - Number(base.offsetY || 0),
      rotation: next.rotation - Number(base.rotation || 0),
      scale: next.scale / baseScale,
      flipX: next.flipX,
      skewX: Number(next.skewX || 0) - Number(base.skewX || 0),
      skewY: Number(next.skewY || 0) - Number(base.skewY || 0),
      stretchX: Number(next.stretchX ?? 1) / Math.max(0.02, Number(base.stretchX ?? 1)),
      stretchY: Number(next.stretchY ?? 1) / Math.max(0.02, Number(base.stretchY ?? 1)),
    });
  } else {
    item.partOverrides = {
      ...(item.partOverrides || {}),
      [partKey]: {
        ...(item.partOverrides?.[partKey] || {}),
        offsetX: next.offsetX,
        offsetY: next.offsetY,
        rotation: next.rotation,
        scale: next.scale,
        flipX: next.flipX,
        skewX: Number(next.skewX || 0),
        skewY: Number(next.skewY || 0),
        // Width / height stretch (side handles); kept off the data while it is 1.
        stretchX: Math.abs(Number(next.stretchX ?? 1) - 1) > 1e-6 ? Number(next.stretchX) : undefined,
        stretchY: Math.abs(Number(next.stretchY ?? 1) - 1) > 1e-6 ? Number(next.stretchY) : undefined,
      },
    };
  }
};

// Layer clipboard (Copy / Cut / Paste): kept in memory and in this browser's session storage, so
// it survives switching scenes and projects while CB Studio is open.
type LayerClipboard = {
  objects: EditorObject[];
  centre: { x: number; y: number };
  /** Copied body parts (⌘C with parts selected): the part layer in `objects`, and which parts of
   *  which character, so ⌘V onto a selected part of another character can replace that part. */
  parts?: { keys: CharacterPartKey[]; assetUrl?: string; characterName: string; symbol?: string };
};
const LAYER_CLIPBOARD_KEY = "cb-layer-clipboard";
let layerClipboard: LayerClipboard | null = null;
const writeLayerClipboard = (clip: LayerClipboard) => {
  layerClipboard = clip;
  try { window.sessionStorage.setItem(LAYER_CLIPBOARD_KEY, JSON.stringify(clip)); } catch { /* too large or blocked: memory only */ }
};
const readLayerClipboard = (): LayerClipboard | null => {
  if (layerClipboard) return layerClipboard;
  try {
    const saved = JSON.parse(window.sessionStorage.getItem(LAYER_CLIPBOARD_KEY) || "null");
    if (saved && Array.isArray(saved.objects) && saved.objects.length && saved.centre) layerClipboard = saved;
  } catch { /* nothing saved */ }
  return layerClipboard;
};

const CHARACTER_LAYER_NOTICE = "A character's layer holds just its character — drop these frames on an empty layer or between layers.";
const AUDIO_LAYER_NOTICE = "The Audio layer holds only sound — drawings, objects and characters go on other layers.";
const GROUP_DROP_NOTICE = "A group's layers stay in the group — drop it between layers, or double-click it to work inside.";
/** Text, images and shapes (drawn ones too) can share a layer; characters, backgrounds and sound each have their own. */
const sharesLayers = (item: EditorObject) => item.type === "text" || item.type === "prop" || item.type === "drawing";
/**
 * Where a new object goes (Animate: into the selected layer). It fills a selected empty layer's
 * blank keyframe; text, images and shapes join a selected layer of text / images / shapes, on its
 * frames; anything else, or onto a character's layer (it holds just its character), is a new layer.
 */
const placeInLayer = (data: EditorData, object: EditorObject, targetId: string | null | undefined) => {
  const target = targetId ? data.objects.find((item) => item.id === targetId) : undefined;
  if (target?.type === "empty") { data.objects.splice(data.objects.indexOf(target), 1, object); return; }
  if (!target || !joinLayer(data, [object], layerKeyOf(target))) data.objects.push(object);
};
/** Puts objects on a layer of text / images / shapes, sharing its frames, just above its top object.
 *  False (nothing changed) when they or the layer can't share. */
const joinLayer = (data: EditorData, objects: EditorObject[], key: string, at?: number) => {
  const members = layerMembers(data.objects, key);
  if (!members.length || !objects.every(sharesLayers) || !members.every(sharesLayers) || members.some((item) => item.locked)) return false;
  // At a time (drawing, Animate): the objects go on the keyframe shown then, with its frames; else on the layer's whole span.
  const showing = at == null ? [] : members.filter((item) => inLayerSpan(item, at));
  const spanOf = showing.length ? showing : members;
  const starts = spanOf.map((item) => Math.max(0, Number(item.startTime || 0)));
  const start = Math.min(...starts);
  const openEnded = spanOf.some((item) => !item.actionDurationMs);
  const end = Math.max(...spanOf.map((item, index) => starts[index] + Number(item.actionDurationMs || 0) / 1000));
  const name = members[members.length - 1].layerName;
  for (const item of [...members, ...objects]) {
    item.layer = key;
    if (name) item.layerName = name; else delete item.layerName;
  }
  const top = (showing.length ? showing : members)[(showing.length ? showing : members).length - 1];
  for (const item of objects) {
    item.startTime = start;
    if (openEnded) delete item.actionDurationMs; else item.actionDurationMs = (end - start) * 1000;
    // A layer inside a ⌘G group: the new objects are in the group too.
    if (top.group) { item.group = top.group; if (top.groupName) item.groupName = top.groupName; }
  }
  data.objects.splice(data.objects.indexOf(top) + 1, 0, ...objects);
  return true;
};

// Per-scene safety copy in this browser, kept until the autosave reaches the server.
type SceneBackup = { savedAt: number; duration: number; editor_data: EditorData };
const sceneBackupKey = (sceneId: string) => `cb-scene-backup:${sceneId}`;
const readSceneBackup = (sceneId: string): SceneBackup | null => {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(sceneBackupKey(sceneId)) || "null");
    return parsed && typeof parsed.savedAt === "number" && parsed.editor_data ? parsed : null;
  } catch { return null; }
};
const writeSceneBackup = (sceneId: string, backup: SceneBackup) => {
  try { window.localStorage.setItem(sceneBackupKey(sceneId), JSON.stringify(backup)); } catch { /* storage full or blocked */ }
};
const clearSceneBackup = (sceneId: string) => {
  try { window.localStorage.removeItem(sceneBackupKey(sceneId)); } catch { /* storage blocked */ }
};

const normalizeEditorData = (value: EditorData | null | undefined): EditorData => {
  const objects = Array.isArray(value?.objects) ? value!.objects.filter((item) => {
    if (item.type !== "character") return true;
    return item.assetKind === "animate-createjs"
      && String(item.characterId || "").startsWith("html5:")
      && Boolean(item.assetUrl);
  }) : [];
  const storedBackground = value?.background || "#ffffff";
  return {
    background: storedBackground === "#172033" && objects.length === 0 ? "#ffffff" : storedBackground,
    backgroundImage: value?.backgroundImage || null,
    objects,
    // The project's Library (⌘L): its symbols, kept with the scene.
    ...(value?.library && Array.isArray(value.library.symbols) ? { library: value.library } : {}),
  };
};

/** Backgrounds from before they could move (2026-12-11) were always drawn covering the stage, whatever their x / y said: they start
 *  there as placed pictures (lib/scene/backgroundBox), so they look the same and from now on move, scale and tween like Animate's bitmaps. */
const placeBackgrounds = (data: EditorData): EditorData => {
  const stage = useEditorStore.getState().project;
  if (!stage?.width || !stage?.height) return data;
  for (const item of data.objects) {
    if (item.type !== "background" || item.placed) continue;
    Object.assign(item, { x: stage.width / 2, y: stage.height / 2, scale: 1, placed: true });
    for (const key of ["rotation", "stretchX", "stretchY", "skewX", "skewY", "flipX", "keyframes"] as const) delete item[key];
  }
  return data;
};

const readAudioDuration = (file: File): Promise<number> => new Promise((resolve) => {
  const objectUrl = URL.createObjectURL(file);
  const audio = document.createElement("audio");
  const finish = (seconds: number) => {
    URL.revokeObjectURL(objectUrl);
    resolve(Number.isFinite(seconds) && seconds > 0 ? seconds : 0);
  };
  audio.preload = "metadata";
  audio.onloadedmetadata = () => finish(audio.duration);
  audio.onerror = () => finish(0);
  audio.src = objectUrl;
});

const readUrlImageDimensions = (url: string): Promise<{ width: number; height: number }> => new Promise((resolve) => {
  const image = new Image();
  image.onload = () => resolve({ width: image.naturalWidth || 0, height: image.naturalHeight || 0 });
  image.onerror = () => resolve({ width: 0, height: 0 });
  image.src = url;
});

const readUrlAudioDuration = (url: string): Promise<number> => new Promise((resolve) => {
  const audio = document.createElement("audio");
  audio.preload = "metadata";
  audio.onloadedmetadata = () => resolve(Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 0);
  audio.onerror = () => resolve(0);
  audio.src = url;
});

/** Index above the background pictures at the bottom of the stack (they would hide anything below). */
const backgroundFloor = (objects: EditorObject[]) => {
  let index = 0;
  while (index < objects.length && objects[index].type === "background") index += 1;
  return index;
};
const readImageDimensions = (file: File): Promise<{ width: number; height: number }> => new Promise((resolve, reject) => {
  const objectUrl = URL.createObjectURL(file);
  const image = new Image();
  image.onload = () => {
    const width = image.naturalWidth;
    const height = image.naturalHeight;
    URL.revokeObjectURL(objectUrl);
    if (width > 0 && height > 0) resolve({ width, height });
    else reject(new Error("Could not read original image dimensions"));
  };
  image.onerror = () => {
    URL.revokeObjectURL(objectUrl);
    reject(new Error("Could not read imported image"));
  };
  image.src = objectUrl;
});

// The zoomed-in view (zoom + pan) is remembered per project in this browser, so a refresh keeps it.
const canvasViewKey = (projectId: string) => `cb-canvas-view:${projectId}`;
const readSavedCanvasView = (projectId: string): { zoom: number; panX: number; panY: number } => {
  try {
    if (typeof window === "undefined") return { zoom: 1, panX: 0, panY: 0 };
    const saved = JSON.parse(window.localStorage.getItem(canvasViewKey(projectId)) || "null");
    const zoom = Number(saved?.zoom), panX = Number(saved?.panX), panY = Number(saved?.panY);
    if (Number.isFinite(zoom) && zoom > 0 && Number.isFinite(panX) && Number.isFinite(panY)) return { zoom: Math.max(0.1, Math.min(200, zoom)), panX, panY };
  } catch { /* storage unavailable */ }
  return { zoom: 1, panX: 0, panY: 0 };
};
// Adobe Animate's default number of undo levels.
const UNDO_LEVELS = 100;
const MIN_CANVAS_ZOOM = 0.1;
const MAX_CANVAS_ZOOM = 200;
const clampCanvasZoom = (value: number) => Math.max(MIN_CANVAS_ZOOM, Math.min(MAX_CANVAS_ZOOM, value));


/** The Shapes tools (Draw › Shapes): Circle, Rectangle, Polygon, Line, Rectangle Grid and Star. */
const isShapeTool = (tool: unknown): tool is ShapeTool => tool === "circle" || tool === "rect" || tool === "polygon" || tool === "star" || tool === "grid" || tool === "line";

const EMPTY_FOLDERS: string[] = [];
/** Eyedropper Options (Picks Up / Applies / Raster Sample Size), kept between sessions. */
const DROPPER_PREFS_KEY = "cb-eyedropper-prefs";

type TransformDialogKind = "scale" | "rotate" | "reflect";
/** A dialog that takes the keyboard while it is open. */
const MODAL_DIALOG = '[role="dialog"][aria-modal="true"], .cb-cp-modal';
/** Space released within this long is a tap (plays); longer is the Hand tool. */
const SPACE_TAP_MS = 400;

const NO_RIG_NAMES: RigNames = {};

export default function EditorShell({ projectId }: { projectId: string }) {
  const router = useRouter();
  const { project, scene, selectedObjectId, selectedObjectIds, isPlaying, setProject, setScene, selectObject, setSelection, setPlaying, refreshScene } = useEditorStore();
  const { findCharacter, actions: characterLibraryActions, characters: characterLibraryCharacters, refresh: refreshCharacterLibrary } = useCharacterLibrary();
  const [draft, setDraft] = useState<EditorData | null>(null);
  const [duration, setDuration] = useState(5);
  const [busy, setBusy] = useState(true);
  // Short pop-up at the bottom of the canvas for errors and hints only (fades after 4s);
  // routine confirmations are not shown. Load errors stay on the loading screen.
  const [notice, setNotice] = useState<{ id: number; text: string; tone: "info" | "error" } | null>(null);
  const [loadError, setLoadError] = useState("");
  const [render, setRender] = useState<RenderJob | null>(null);
  const [playhead, setPlayhead] = useState(0);
  // While the scene plays and the stage engine draws all of it, the playhead runs on this clock and the editor is not rebuilt for every
  // frame (lib/playbackClock): the stage, the timeline head and the sound follow the clock; playhead takes its time when playback stops.
  const playClock = useMemo(() => createPlaybackClock(), []);
  const engineCoversRef = useRef<(() => boolean) | null>(null);
  useLayoutEffect(() => { playClock.set(playhead); }, [playClock, playhead]);
  /** Moves the playhead (and the clock with it, while playing on the clock). */
  const seekPlayhead = useCallback((seconds: number) => { playClock.set(seconds); setPlayhead(seconds); }, [playClock]);
  const [dirty, setDirty] = useState(false);
  const [saveState, setSaveState] = useState<"saved" | "saving" | "unsaved" | "error">("saved");
  const [openTabs, setOpenTabs] = useState<OpenProjectTab[]>([]);
  const [openMoreOpen, setOpenMoreOpen] = useState(false);
  const openMoreRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!openMoreOpen) return;
    const away = (event: PointerEvent) => { if (!openMoreRef.current?.contains(event.target as Node)) setOpenMoreOpen(false); };
    const esc = (event: KeyboardEvent) => { if (event.key === "Escape") setOpenMoreOpen(false); };
    window.addEventListener("pointerdown", away, true);
    window.addEventListener("keydown", esc);
    return () => { window.removeEventListener("pointerdown", away, true); window.removeEventListener("keydown", esc); };
  }, [openMoreOpen]);
  const [activeCharacterPart, setActiveCharacterPart] = useState<CharacterPartKey | null>(null);
  const [canvasZoom, setCanvasZoom] = useState(() => readSavedCanvasView(projectId).zoom);
  // View-only transparency grid (Shift+T); never saved or exported.
  const [transparencyGrid, setTransparencyGrid] = useState(false);
  // Animate's "Clip content outside the Stage" (view only, remembered per browser). Off by
  // default so characters overlap the pasteboard; exports always clip to the stage.
  const [clipToStage, setClipToStage] = useState(false);
  useEffect(() => {
    try { setClipToStage(window.localStorage.getItem("cb-clip-to-stage") === "1"); } catch { /* storage unavailable */ }
  }, []);
  const toggleClipToStage = useCallback(() => {
    const next = !clipToStage;
    setClipToStage(next);
    try { window.localStorage.setItem("cb-clip-to-stage", next ? "1" : "0"); } catch { /* not persisted */ }
  }, [clipToStage]);
  // Animate's Scale and Rotate dialog (Cmd/Ctrl+Option/Alt+S). The editor's own key handlers
  // check the ref so keys typed into the dialog never reach playback/delete shortcuts.
  const [scaleRotateOpen, setScaleRotateOpen] = useState(false);
  const scaleRotateOpenRef = useRef(false);
  // While either transform dialog is open, the editor's keyboard shortcuts stay off.
  // Scale (S, then Return), Rotate (R) and Reflect (O) dialogs: what is being changed, frozen as it was when it opened. `copyIds`: the
  // layers Reflect can leave a copy of (Option).
  const [transformDialog, setTransformDialog] = useState<{ kind: TransformDialogKind; copyIds: string[] | null; corners: boolean; strokes: boolean; native: NativeTransform | null; base: EditorData; change: (data: EditorData, spec: DialogSpec) => void } | null>(null);
  const openTransformDialogRef = useRef<(kind: TransformDialogKind, now?: DialogSpec) => void>(() => undefined);
  const nativeTransformRef = useRef<NativeTransform | null>(null);
  const transformAccessRef = useRef<NonNullable<NonNullable<React.ComponentProps<typeof StageCanvas>["transformAccessRef"]>["current"]> | null>(null);
  scaleRotateOpenRef.current = scaleRotateOpen || Boolean(transformDialog);
  const [canvasFitScale, setCanvasFitScale] = useState(1);
  /** Space inside a native pose open in place: each tap plays or pauses it. */
  const [nativePlayToggle, setNativePlayToggle] = useState(0);
  /** The canvas's zoom and pan, for a native pose open in place: it is drawn on the canvas in the character's place (Animate's Edit in
   *  Place), so ⌘+ / ⌘− / ⌘0 / ⌘1 and the zoom box zoom the canvas with it, and the wheel, the Zoom tool and Space-drag over it go here. */
  const stageViewRef = useRef<StageViewApi | null>(null);
  const setViewZoom = (next: number | ((value: number) => number)) => setCanvasZoom((value) => clampCanvasZoom(typeof next === "function" ? next(value) : next));
  const fitView = () => resetCanvasView();
  // Actual Size (100%): Cmd/Ctrl+1 or a double-click on the Zoom tool, as in Illustrator.
  const zoomToActualSize = () => setViewZoom(1 / Math.max(0.01, canvasFitScale));
  const zoomViewByRef = useRef((factor: number) => setViewZoom((value) => value * factor));
  zoomViewByRef.current = (factor: number) => setViewZoom((value) => value * factor);
  const fitViewRef = useRef(fitView);
  fitViewRef.current = fitView;
  const zoomToActualSizeRef = useRef(zoomToActualSize);
  zoomToActualSizeRef.current = zoomToActualSize;
  const [zoomMenuOpen, setZoomMenuOpen] = useState(false);
  // Open Project panel: the 5 most recently edited projects + Open from device.
  const [openPanel, setOpenPanel] = useState(false);
  const [recentProjects, setRecentProjects] = useState<Project[] | null>(null);
  const openButtonRef = useRef<HTMLButtonElement>(null);
  const [canvasViewResetRevision, setCanvasViewResetRevision] = useState(0);
  const [partReplacementBrowserOpen, setPartReplacementBrowserOpen] = useState(false);
  // Inside a character (Illustrator's isolation mode): true from the first double-click into it
  // until stepping all the way out, even with no part selected. enteredGroupId: a ⌘G group that was
  // double-clicked, so its members are picked one by one.
  const [characterIsolated, setCharacterIsolated] = useState(false);
  const [enteredGroupId, setEnteredGroupId] = useState<string | null>(null);
  const enteredGroupRef = useRef(enteredGroupId);
  enteredGroupRef.current = enteredGroupId;
  const isolatedObjectRef = useRef<EditorObject | null>(null);
  isolatedObjectRef.current = draft?.objects.find((item) => item.id === selectedObjectId) || null;
  // A ⌘G group of objects on the canvas that was double-clicked: its objects are picked one by one
  // (the rest of the scene fades) until Esc or a double-click on empty canvas.
  const [enteredObjectGroup, setEnteredObjectGroup] = useState<string | null>(null);
  const enteredObjectGroupRef = useRef(enteredObjectGroup);
  enteredObjectGroupRef.current = enteredObjectGroup;
  const [referenceCharacterId, setReferenceCharacterId] = useState("");
  const [aiAnimateOpen, setAIAnimateOpen] = useState(false);
  // "select" = Animate Selection tool (V), "transform" = Free Transform tool (Q).
  // Fill / Stroke boxes (Illustrator): click = active box, double-click = Colour Picker. For a
  // character they hold an ORIGINAL colour of its artwork (picked with the eyedropper, else its
  // most-used fill / outline colour) and show what that colour currently looks like.
  const [activeBox, setActiveBox] = useState<"fill" | "stroke">("fill");
  const [boxPicks, setBoxPicks] = useState<{ objectId: string; scope: string; fill?: string; stroke?: string } | null>(null);
  const [boxPalette, setBoxPalette] = useState<{ key: string; entries: { color: string; current: string; fills: number; strokes: number }[] } | null>(null);
  const [boxPicking, setBoxPicking] = useState(false);
  const [boxPicker, setBoxPicker] = useState<"fill" | "stroke" | null>(null);
  const frameAccessRef = useRef<((objectId: string, peek?: boolean) => HTMLIFrameElement | undefined) | null>(null);
  /** Where the scene engine places a character's pose in its box (the player's placement, also when no player is loaded). */
  const engineFitRef = useRef<((objectId: string) => import("@/lib/native/character").Fit | null) | null>(null);
  /** What the colour tools read colours from: the player's frame, or for a character drawn natively a stand-in answering the same questions. */
  const colourFrameAccessRef = useRef<((objectId: string) => HTMLIFrameElement | undefined) | null>(null);
  const partsAccessRef = useRef<((objectId: string) => CharacterPartsAccess | null) | null>(null);
  // Inside a pose open in the native editor (in place), the colour tools ask the editor's own stage.
  const nativeColourRef = useRef<{ objectId: string; frame: NativeColourFrame } | null>(null);
  const colourFrameOf = (objectId: string) => (nativeColourRef.current?.objectId === objectId ? nativeColourRef.current.frame as unknown as HTMLIFrameElement : null)
    ?? colourFrameAccessRef.current?.(objectId) ?? frameAccessRef.current?.(objectId);
  const viewCenterRef = useRef<(() => { x: number; y: number }) | null>(null);
  const layerGeometryRef = useRef<((objectId: string) => LayerGeometry | null) | null>(null);
  // Tool rail groups (Illustrator): the Edit group's current tool, the Transform and Align panels.
  const [lastEditTool, setLastEditTool] = useState<"select" | "direct" | "scale" | "rotate" | "reflect">("select");
  const [transformOpen, setTransformOpen] = useState(false);
  const [transformReference, setTransformReference] = useState({ rx: 0.5, ry: 0.5 });
  const [transformLinked, setTransformLinked] = useState(true);
  const [transformScaleStrokes, setTransformScaleStrokes] = useState(true);
  const [alignToStage, setAlignToStage] = useState(false);
  const transformToggleRef = useRef<() => void>(() => undefined);
  // The desktop app may use ⌘T; Chrome always keeps it for "new tab", so the browser uses ⌥⌘T.
  const [transformShortcut, setTransformShortcut] = useState("⌥⌘T");
  useEffect(() => { if (/Electron/i.test(navigator.userAgent)) setTransformShortcut("⌘T"); }, []);
  // Light/Dark tool (Colour palette, ⌘L): a click makes the colour under the pointer lighter or darker
  // (the Dark / Light buttons), Alt/Option reverses, Shift = fine step.
  const [toneReverse, setToneReverse] = useState(false);
  const [toneDirection, setToneDirection] = useState<"light" | "dark">("light");
  const [toneStroke, setToneStroke] = useState(true);
  const [toneShadow, setToneShadow] = useState(false);
  const [toneBarPosition] = useState({ left: 70, top: 300 });
  const toneDarkNow = (toneDirection === "dark") !== toneReverse;
  // Fill/Stroke (<) for text, and Adjust colour (⌘J): what it was opened on, kept to preview and cancel.
  const [textFillStrokeOpen, setTextFillStrokeOpen] = useState(false);
  // Fill/Stroke on a character: Include Stroke / Include Shadow, remembered while the editor is open.
  const [boxEffects, setBoxEffects] = useState({ stroke: true, shadow: false });
  const [adjust, setAdjust] = useState<{ ids: string[]; label: string; hasShadow: boolean; base: Record<string, Partial<EditorObject>>; palettes: Record<string, { scope: string; entries: { color: string; current: string; fills: number; strokes: number }[] }> } | null>(null);
  // Panel borders (Animate): drag the canvas/timeline border and the right panel's left edge.
  // null = the stylesheet's default size; a custom size is remembered per browser.
  const [timelineHeight, setTimelineHeight] = useState<number | null>(null);
  const [sidePanelWidth, setSidePanelWidth] = useState<number | null>(null);
  // Library panel shrunk to the narrow strip (» / «); remembered per browser like the panel width.
  const [libraryCompact, setLibraryCompactState] = useState(false);
  const setLibraryCompact = (compact: boolean) => {
    setLibraryCompactState(compact);
    try { window.localStorage.setItem("cb-library-compact", compact ? "1" : "0"); } catch { /* not persisted */ }
  };
  const editorGridRef = useRef<HTMLDivElement>(null);
  const workspaceRef = useRef<HTMLElement>(null);
  useEffect(() => {
    try {
      const height = Number(window.localStorage.getItem("cb-timeline-height"));
      const width = Number(window.localStorage.getItem("cb-side-panel-width"));
      if (height > 0) setTimelineHeight(height);
      if (width > 0) setSidePanelWidth(width);
      if (window.localStorage.getItem("cb-library-compact") === "1") setLibraryCompactState(true);
    } catch { /* storage unavailable */ }
  }, []);
  // "y" = canvas/timeline border, "x" = right panel border. The canvas keeps 300px height and
  // 400px width. Pointer capture keeps the drag alive over the character frames on the canvas.
  const beginBorderDrag = (event: ReactPointerEvent<HTMLDivElement>, axis: "x" | "y") => {
    const container = axis === "y" ? workspaceRef.current : editorGridRef.current;
    if (event.button !== 0 || !container) return;
    event.preventDefault();
    const handle = event.currentTarget;
    handle.setPointerCapture(event.pointerId);
    const style = getComputedStyle(container);
    const tracks = (axis === "y" ? style.gridTemplateRows : style.gridTemplateColumns).split(" ").map(parseFloat);
    const startSize = tracks[2] || 0;
    const start = axis === "y" ? event.clientY : event.clientX;
    const max = axis === "y"
      ? container.clientHeight - tracks[0] - 300
      : container.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - tracks[0] - 2 * parseFloat(style.columnGap || "0") - 400;
    const min = axis === "y" ? 120 : 280;
    let size = startSize;
    const move = (moveEvent: PointerEvent) => {
      const delta = start - (axis === "y" ? moveEvent.clientY : moveEvent.clientX);
      size = Math.round(Math.max(min, Math.min(Math.max(min, max), startSize + delta)));
      (axis === "y" ? setTimelineHeight : setSidePanelWidth)(size);
    };
    const up = () => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", up);
      handle.removeEventListener("pointercancel", up);
      if (size !== startSize) {
        try { window.localStorage.setItem(axis === "y" ? "cb-timeline-height" : "cb-side-panel-width", String(size)); } catch { /* not persisted */ }
      }
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", up);
    handle.addEventListener("pointercancel", up);
  };
  // Double-click a border: back to the default size.
  const resetBorder = (axis: "x" | "y") => {
    (axis === "y" ? setTimelineHeight : setSidePanelWidth)(null);
    try { window.localStorage.removeItem(axis === "y" ? "cb-timeline-height" : "cb-side-panel-width"); } catch { /* storage unavailable */ }
  };
  // Find and Replace dialog (Shift+Cmd/Ctrl+F or A→B in the tool palette).
  const [findReplaceOpen, setFindReplaceOpen] = useState(false);
  const [frPicking, setFrPicking] = useState<"find" | "replace" | null>(null);
  const [frPicked, setFrPicked] = useState<{ target: "find" | "replace"; color: string; nonce: number } | null>(null);
  // Picking a colour on the canvas: Esc cancels the pick before it closes the panel that asked for it.
  useEscClose(Boolean(frPicking), () => setFrPicking(null));
  useEscClose(boxPicking, () => { setBoxPicking(false); setActiveTool("select"); });
  /** A native pose is open in place (its editor takes the part shortcuts); kept for the key handlers. */
  const nativePoseOpenRef = useRef(false);
  const [activeTool, setActiveTool] = useState<"select" | "direct" | "transform" | "scale" | "rotate" | "reflect" | "zoom" | "import" | "text" | "eyedropper" | "bucket" | "cut" | "bone" | "tone" | "pen" | "pencil" | "brush" | ShapeTool | null>("select");
  const [penMode, setPenMode] = useState<PenMode>("pen");
  // Draw fill / stroke (Illustrator): white fill, black 1 pt stroke by default; null = None.
  const [drawStyle, setDrawStyle] = useState<{ fillColor: string | null; strokeColor: string | null; strokeWidth: number }>({ fillColor: "#ffffff", strokeColor: "#000000", strokeWidth: 1 });
  const [drawPicker, setDrawPicker] = useState<"fill" | "stroke" | null>(null);
  const [penPanelPosition] = useState({ left: 205, top: 150 });
  /** The Library panel (⌘L): to the right over the canvas, clear of the drawing tools' panels on the left. */
  const [libraryPosition] = useState(() => ({ left: typeof window === "undefined" ? 760 : Math.max(560, window.innerWidth - 760), top: 150 }));
  // Pencil Stroke panel: how smooth Pencil lines are (Smooth Level 0–4 = 0–100), the stroke shape, its cap
  // and corner, the arrowheads and the dashes of the next lines, and whether the options are shown.
  const [pencilSmooth, setPencilSmooth] = useState(50);
  const [drawDash, setDrawDash] = useState<DashState>({ on: false, dash: 0, gap: 0, dash2: 0, gap2: 0 });
  const [drawProfile, setDrawProfile] = useState<StrokeProfile>("uniform");
  // Illustrator starts with flat ends and sharp corners (null: the selected older drawing's ends are like no cap).
  const [drawCap, setDrawCap] = useState<StrokeCap | null>("butt");
  const [drawCorner, setDrawCorner] = useState<StrokeJoin>("miter");
  const [drawArrows, setDrawArrows] = useState<{ start: ArrowHead; end: ArrowHead }>({ start: "none", end: "none" });
  const [pencilOptions, setPencilOptions] = useState(false);
  // Draw › Stroke (alt+S): the Stroke dialog, open on its own (any tool), and where it sits (below the tool's own panel).
  const [strokeOpen, setStrokeOpen] = useState(false);
  const strokeOpenRef = useRef(false);
  strokeOpenRef.current = strokeOpen;
  const [strokeSpot, setStrokeSpot] = useState<{ left: number; top: number } | null>(null);
  // "Don't show again" (lib/dontShow). A tool picked by its key keeps its panel shut when the panel's box is ticked
  // (quietPanel names it until the tool is picked from the Draw menu). A dialog whose shortcut only opens it says so in a
  // notice instead, and the same shortcut again within 2 s opens it anyway (Scale/Rotate has no menu entry).
  const [quietPanel, setQuietPanel] = useState<DontShowId | null>(null);
  useEffect(() => {
    const key = `${activeTool}|${penMode}`;
    if (key !== toolKeyRef.current) {
      const first = !toolKeyRef.current;
      toolKeyRef.current = key;
      // Only a panel that was already open goes (one opened with the tool itself, as Eyedropper Options is, stays).
      const was = floatingWasRef.current;
      if (!first) { if (was.stroke) setStrokeOpen(false); if (was.pencil) setPencilOptionsOpen(false); if (was.dropper) setDropperOptionsOpen(false); }
    }
    floatingWasRef.current = { stroke: strokeOpen, pencil: pencilOptionsOpen, dropper: dropperOptionsOpen };
  });
  const toolByKey = (tool: "pen" | "brush" | ShapeTool, id?: DontShowId) => { setActiveTool(tool); setQuietPanel(id && isDontShow(id) ? id : null); };
  const dontShowRef = useRef<{ id: DontShowId; at: number } | null>(null);
  const blockedByDontShow = (id: DontShowId, shortcut: string) => {
    if (!isDontShow(id)) return false;
    const last = dontShowRef.current;
    if (last && last.id === id && Date.now() - last.at < 2000) { dontShowRef.current = null; return false; }
    dontShowRef.current = { id, at: Date.now() };
    showNotice(`“Don’t show again” is ticked for this dialog: press ${shortcut} again to open it`);
    return true;
  };
  // Draw › Shapes (alt+B): the shape tool used last (Circle, Rectangle, Polygon, Star, Rectangle Grid or Line).
  const lastShapeRef = useRef<ShapeTool>("circle");
  /** Draw › Shapes: the Shapes dialog ("Shapes.svg") where the six shape tools are picked. */
  const [shapesOpen, setShapesOpen] = useState(false);
  // Brush tool: my brushes, likes, the chosen brush and tip (kept in the browser, lib/brushes.ts) and the brush weight.
  const [brushPrefs, setBrushPrefs] = useState<BrushPrefs>(defaultBrushPrefs);
  const brushPrefsLoaded = useRef(false);
  useEffect(() => { setBrushPrefs(loadBrushPrefs()); brushPrefsLoaded.current = true; }, []);
  // Pencil Tool Options (remembered in the browser): Fidelity is pencilSmooth (Smooth Level × 25), the rest is here.
  const [pencilPrefs, setPencilPrefs] = useState<PencilPrefs>(PENCIL_DEFAULTS);
  const [pencilOptionsOpen, setPencilOptionsOpen] = useState(false);
  const [dropperOptionsOpen, setDropperOptionsOpen] = useState(false);
  // Paint Bucket options (double-click the tool, or K then Return): where its colour goes inside a symbol, kept for next time.
  const [bucketOptionsOpen, setBucketOptionsOpen] = useState(false);
  const [bucketWithin, setBucketWithin] = useState<BucketWithin>("symbol");
  useEffect(() => { try { if (localStorage.getItem("cb-bucket-within") === "selection") setBucketWithin("selection"); } catch { /* private window */ } }, []);
  const saveBucketWithin = (within: BucketWithin) => { setBucketWithin(within); try { localStorage.setItem("cb-bucket-within", within); } catch { /* private window */ } };
  // One panel at a time: while the Stroke panel, Pencil Options or Eyedropper Options is open the tool's own panel (Pen, Brush, the
  // shapes) gives way; opening one of the three closes the other two; choosing another tool (or Pen mode) closes the one that was open.
  const floatingOpen = strokeOpen || pencilOptionsOpen || dropperOptionsOpen;
  useEffect(() => { if (strokeOpen) { setPencilOptionsOpen(false); setDropperOptionsOpen(false); } }, [strokeOpen]);
  useEffect(() => { if (pencilOptionsOpen) { setStrokeOpen(false); setDropperOptionsOpen(false); } }, [pencilOptionsOpen]);
  useEffect(() => { if (dropperOptionsOpen) { setStrokeOpen(false); setPencilOptionsOpen(false); } }, [dropperOptionsOpen]);
  const toolKeyRef = useRef("");
  const floatingWasRef = useRef({ stroke: false, pencil: false, dropper: false });
  const pencilPrefsLoaded = useRef(false);
  useEffect(() => { const saved = loadPencilPrefs(); setPencilPrefs(saved); setPencilSmooth(saved.fidelity * 25); pencilPrefsLoaded.current = true; }, []);
  useEffect(() => { if (pencilPrefsLoaded.current) savePencilPrefs({ ...pencilPrefs, fidelity: Math.round(pencilSmooth / 25) }); }, [pencilPrefs, pencilSmooth]);
  useEffect(() => { if (brushPrefsLoaded.current) saveBrushPrefs(brushPrefs); }, [brushPrefs]);
  const [brushWeight, setBrushWeight] = useState(4);
  /** Circle panel: the next circle's options (and the selected circle's, when one is selected). */
  const [ovalOptions, setOvalOptions] = useState<OvalOptions>(OVAL_DEFAULTS);
  /** Rectangle panel: the next rectangle's corner radii (and the selected rectangle's, when one is selected). */
  const [rectOptions, setRectOptions] = useState<RectOptions>(RECT_DEFAULTS);
  /** Polygon, Star and Rectangle Grid panels: the next shape's options (and the selected one's, when one is selected). */
  const [polygonOptions, setPolygonOptions] = useState<PolygonOptions>(POLYGON_DEFAULTS);
  const [starOptions, setStarOptions] = useState<StarOptions>(STAR_DEFAULTS);
  const [gridOptions, setGridOptions] = useState<GridOptions>(GRID_DEFAULTS);
  /** A click with Polygon, Star, Rectangle Grid or Line (no drag): its numbers box, and where the shape goes. */
  const [shapeNumbers, setShapeNumbers] = useState<{ kind: "polygon" | "star" | "grid" | "line"; at: { x: number; y: number }; fromCentre: boolean } | null>(null);
  const lastShapeNumbers = useRef<Record<"polygon" | "star" | "grid" | "line", Record<string, number>>>({ polygon: { radius: 50 }, star: { r1: 50, r2: 19 }, grid: { width: 200, height: 150 }, line: { length: 100, angle: 0 } });
  /** A click with the Circle or Rectangle tool: the size box, which shape it makes, and where it goes. */
  const [circleSize, setCircleSize] = useState<{ kind: "circle" | "rect"; at: { x: number; y: number }; fromCentre: boolean } | null>(null);
  const lastCircleSize = useRef({ width: 100, height: 100 });
  const lastRectSize = useRef({ width: 100, height: 100 });
  const activeToolRef = useRef(activeTool);
  activeToolRef.current = activeTool;
  const audioPlayersRef = useRef<Map<string, HTMLAudioElement>>(new Map());
  const voiceUploadRef = useRef<HTMLInputElement>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [renderFormat, setRenderFormat] = useState<ExportFormat>("mp4");
  // Where the running export is saved (chosen in the Save window before it started).
  const exportTargetRef = useRef<ExportTarget | null>(null);
  const finishedRenderRef = useRef<string | null>(null); // a finished export is handled once
  const importInputRef = useRef<HTMLInputElement>(null);
  const playClockRef = useRef(performance.now());
  const historyPastRef = useRef<EditorData[]>([]);
  const historyFutureRef = useRef<EditorData[]>([]);
  const canvasHoverRef = useRef(false);
  const zoomToolbarRef = useRef<HTMLDivElement>(null);
  const headSlot = useHeadSlot();
  const zoomValueRef = useRef<HTMLButtonElement>(null);
  // One dark box on the rail at a time, only once a tool is used: the last tool clicked keeps it
  // until another is clicked; tool shortcuts (V / Q / S / O, Cmd+F) move it too. None when the
  // editor opens, and automatic tool changes (back to Select after a pick or Esc) don't move it.
  const [railHighlight, setRailHighlight] = useState<"edit" | "file" | "text" | "colour" | "draw" | "align" | null>(null);

  // A refresh must never lose work: every change is also kept in this browser until the
  // autosave reaches the server, and a newer local copy wins when the scene is opened.
  const openSceneDraft = useCallback((target: Scene) => {
    const backup = readSceneBackup(target.id);
    const useBackup = Boolean(backup && backup.savedAt > (Date.parse(target.updated_at) || 0));
    if (backup && !useBackup) clearSceneBackup(target.id);
    setDraft(placeBackgrounds(clone(normalizeEditorData(useBackup ? backup!.editor_data : target.editor_data))));
    setDuration(useBackup ? backup!.duration : target.duration_seconds);
    historyPastRef.current = [];
    historyFutureRef.current = [];
    setDirty(useBackup);
  }, []);

  const load = useCallback(async (preferSceneId?: string) => {
    const data = await api.getProject(projectId);
    setProject(data);
    setOpenTabs(upsertOpenProject({ id: data.id, title: data.title || "Untitled Project-01" }));
    const nextScene = data.scenes.find((item) => item.id === preferSceneId) || data.scenes[0] || null;
    if (nextScene) {
      setScene(nextScene);
      openSceneDraft(nextScene);
    } else {
      historyPastRef.current = [];
      historyFutureRef.current = [];
      setDirty(false);
    }
    setBusy(false);
  }, [openSceneDraft, projectId, setProject, setScene]);

  useEffect(() => {
    void load().catch((error) => {
      setLoadError(error instanceof Error ? error.message : "Load failed");
      setBusy(false);
    });
  }, [load]);

  useEffect(() => {
    if (characterLibraryCharacters.length === 0) {
      if (referenceCharacterId) setReferenceCharacterId("");
      return;
    }
    if (!referenceCharacterId || !characterLibraryCharacters.some((item) => item.id === referenceCharacterId)) {
      setReferenceCharacterId(characterLibraryCharacters[0].id);
    }
  }, [characterLibraryCharacters, referenceCharacterId]);

  // The timeline head's switches (loop playback, onion skin, edit multiple frames), kept in the browser.
  const [timelineHead, changeTimelineHead] = useTimelineHead();
  const loopPlayback = timelineHead.loop;
  // The scene's last frame (frames 0 … length × FPS − 1): playback stops on it, not on the blank
  // frame after it.
  const lastFrameTime = Math.max(0, Math.round(duration * TIMELINE_FPS) - 1) / TIMELINE_FPS;
  const atLastFrame = playhead >= lastFrameTime - 1e-6;
  useEffect(() => { playClock.setSpan({ last: Math.round(lastFrameTime * TIMELINE_FPS), loop: loopPlayback }); }, [lastFrameTime, loopPlayback, playClock]);
  useEffect(() => {
    if (!isPlaying) return;
    // Whole frames at the project's frame rate, kept to the clock (the time left over counts towards the next frame), as the
    // exported video shows them.
    const fps = TIMELINE_FPS;
    let pending = 0;
    playClockRef.current = performance.now();
    const last = Math.round(lastFrameTime * fps);
    const advance = (current: number, frames: number) => {
      const next = Math.floor(current * fps + 1e-6) + frames;
      return (loopPlayback && last > 0 ? next % (last + 1) : Math.min(last, next)) / fps; // Loop: on from frame 0 after the last one
    };
    // On the clock when the stage engine draws everything there is (else the playhead itself moves, as before).
    const onClock = Boolean(engineCoversRef.current?.());
    playClock.set(playheadRef.current);
    playClock.setLive(onClock);
    const timer = window.setInterval(() => {
      const now = performance.now();
      pending += Math.max(0, (now - playClockRef.current) / 1000);
      playClockRef.current = now;
      const frames = Math.floor(pending * fps + 1e-6);
      if (!frames) return;
      pending -= frames / fps;
      if (!onClock) { setPlayhead((current) => advance(current, frames)); return; }
      const next = advance(playClock.get(), frames);
      playClock.set(next);
      // Playback stops and holds on the last frame (Loop: goes on from frame 0, above).
      if ((!loopPlayback || last <= 0) && next * fps >= last - 1e-6) setPlaying(false);
    }, Math.max(4, Math.min(16, 500 / fps)));
    return () => {
      window.clearInterval(timer);
      if (onClock) { playClock.setLive(false); setPlayhead(playClock.get()); }
    };
  }, [isPlaying, lastFrameTime, loopPlayback, playClock, setPlaying]);

  // Scene length follows the content: it grows and shrinks with the clips, but waits until a
  // clip drag ends so the ruler never rescales under the mouse.
  const clipDraggingRef = useRef(false);
  // A whole clip drag is one undo step: only its first change is recorded in the history.
  const dragHistoryRef = useRef(false);
  const [clipDragEndTick, setClipDragEndTick] = useState(0);
  // A merged layer row being dragged in time: where its objects started when the drag began.
  const rowDragBaseRef = useRef<{ key: string; rowStart: number; starts: Record<string, number> } | null>(null);
  const onClipDragChange = useCallback((active: boolean) => {
    clipDraggingRef.current = active;
    dragHistoryRef.current = false;
    rowDragBaseRef.current = null;
    if (!active) setClipDragEndTick((tick) => tick + 1);
  }, []);
  useEffect(() => {
    if (!draft || clipDraggingRef.current) return;
    const end = timedContentEnd(draft.objects);
    const next = end > 0 ? Math.max(0.1, Math.round(end * 1e6) / 1e6) : DEFAULT_SCENE_SECONDS;
    if (Math.abs(duration - next) < 0.0005) return;
    setDuration(next);
    setDirty(true); // so the corrected length is saved (and used by MP4 export)
  }, [draft, clipDragEndTick, duration]);

  // Playback stops and holds on the last frame (pressing Play there starts again from frame 0); with Loop on it goes on from frame 0 (above).
  useEffect(() => {
    if (!isPlaying || !atLastFrame) return;
    if (!loopPlayback || lastFrameTime <= 0) setPlaying(false);
  }, [isPlaying, atLastFrame, setPlaying, loopPlayback, lastFrameTime]);
  useEffect(() => {
    // The former scene "Loop playback" toggle no longer exists; drop its stored setting.
    try { window.localStorage.removeItem("cb-loop-playback"); } catch { /* storage unavailable */ }
  }, []);

  /** A finished export (from the server, or made here: lib/export/exportHere.ts): saved where it was asked to go, or a failure told. */
  const settleRender = async (latest: RenderJob) => {
    if ((latest.status === "complete" || latest.status === "failed") && finishedRenderRef.current === latest.id) return;
    if (latest.status === "complete" || latest.status === "failed") finishedRenderRef.current = latest.id;
    if (latest.status === "complete") {
      const target = exportTargetRef.current;
      exportTargetRef.current = null;
      if (target && latest.output_url) {
        try {
          const result = await deliverExport(target, latest.output_url);
          showNotice(result.status === "saved" ? `Finished: saved to ${result.name}` : `Finished: ${result.name} is in your Downloads folder`);
        } catch {
          // The chosen folder could not be written (moved, no permission): the Downloads folder instead.
          const result = await deliverExport({ name: target.name }, latest.output_url);
          showNotice(`Finished: couldn't save to the chosen folder, so ${result.name} is in your Downloads folder`);
        }
      } else if (latest.output_url) {
        const result = await deliverExport({ name: `${(project?.title || "Untitled Project").trim()}.${exportExtension(renderFormat)}` }, latest.output_url);
        showNotice(`Finished: ${result.name} is in your Downloads folder`);
      }
      playChime("done");
    } else if (latest.status === "failed") {
      exportTargetRef.current = null;
      playChime("error");
      showNotice(`Export failed: ${latest.error || "Unknown export error"}`, "error");
    }
  };
  const settleRenderRef = useRef(settleRender);
  settleRenderRef.current = settleRender;
  useEffect(() => {
    // An export made here (lib/export/exportHere.ts) reports itself; the server's is asked after.
    if (!render || !["queued", "running"].includes(render.status) || render.id.startsWith("here-")) return;
    const timer = window.setInterval(async () => {
      const latest = await api.getRender(render.id);
      setRender(latest);
      if (latest.status === "complete" || latest.status === "failed") window.clearInterval(timer);
      await settleRenderRef.current(latest);
    }, 1500);
    return () => window.clearInterval(timer);
  }, [render, renderFormat]);

  const resetCanvasView = useCallback(() => {
    setCanvasZoom(1);
    setCanvasViewResetRevision((value) => value + 1);
  }, []);

  // Part editing has two levels, like an Animate symbol: a part can be selected (1st double-click)
  // and then entered (2nd double-click on the same part; partReplacementBrowserOpen = entered).
  const partLevelRef = useRef({ part: activeCharacterPart, entered: partReplacementBrowserOpen });
  partLevelRef.current = { part: activeCharacterPart, entered: partReplacementBrowserOpen };

  // Plain selection (click, drag, panel): keeps the part entered only when it is the same part.
  // Set both explicitly: canvas picks re-select the character first, which resets the part level.
  // A part in a ⌘G group selects the whole group (until the group is entered).
  const handleActiveCharacterPart = useCallback((partKey: CharacterPartKey | null) => {
    const { part, entered } = partLevelRef.current;
    const group = partKey ? groupForPart(isolatedObjectRef.current, partKey, enteredGroupRef.current) : null;
    const key = group ? group.members.join("|") : partKey || null;
    setActiveCharacterPart(key);
    setPartReplacementBrowserOpen(Boolean(key) && key === part && entered && !group);
    if (key) setCharacterIsolated(true);
  }, []);

  // Canvas double-click: selects a part, or enters it when it was already the selected part
  // before the gesture began. The canvas re-selects the character first, which clears the part,
  // so the part is always set again here.
  // A double-click on a member of the selected group goes inside the group (Illustrator); on a
  // grouped part otherwise it selects the group.
  const handleCharacterPartDoubleClick = useCallback((partKey: CharacterPartKey, alreadySelected: boolean) => {
    setCharacterIsolated(true);
    const group = groupForPart(isolatedObjectRef.current, partKey, enteredGroupRef.current);
    if (group) {
      const groupKey = group.members.join("|");
      if (partLevelRef.current.part === groupKey) { setEnteredGroupId(group.id); setActiveCharacterPart(partKey); }
      else setActiveCharacterPart(groupKey);
      setPartReplacementBrowserOpen(false);
      return;
    }
    setActiveCharacterPart(partKey);
    setPartReplacementBrowserOpen(alreadySelected);
  }, []);


  const selected = useMemo(() => draft?.objects.find((item) => item.id === selectedObjectId) || null, [draft, selectedObjectId]);
  const selectedCharacterTransform = useMemo(() => selected?.type === "character" ? resolveCharacterTransformAtTime(selected, playhead) : null, [playhead, selected]);

  useEffect(() => {
    if (selected?.type === "character" && String(selected.characterId || "").startsWith("html5:")) {
      setReferenceCharacterId(String(selected.characterId).replace(/^html5:/, ""));
    }
  }, [selected]);
  const audioLayers = useMemo(() => (draft?.objects || []).filter((item) => item.type === "audio" && item.assetUrl), [draft]);

  useEffect(() => {
    const players = new Map<string, HTMLAudioElement>();
    for (const layer of audioLayers) {
      if (!layer.assetUrl) continue;
      const audio = new Audio(layer.assetUrl);
      audio.preload = "auto";
      audio.volume = Math.max(0, Math.min(1, layer.volume ?? 1));
      players.set(layer.id, audio);
    }
    audioPlayersRef.current.forEach((audio) => audio.pause());
    audioPlayersRef.current = players;
    return () => players.forEach((audio) => audio.pause());
  }, [audioLayers]);

  // The sound follows the playhead, or the clock while playing on it.
  const syncAudioRef = useRef<(at: number) => void>(() => undefined);
  syncAudioRef.current = (at: number) => {
    for (const layer of audioLayers) {
      const audio = audioPlayersRef.current.get(layer.id);
      if (!audio) continue;
      const start = Math.max(0, layer.startTime ?? 0);
      const clipDuration = (layer.actionDurationMs || duration * 1000) / 1000;
      const shouldPlay = isPlaying && at >= start && at < Math.min(duration, start + clipDuration);
      if (shouldPlay) {
        const target = Math.max(0, at - start);
        if (audio.paused) {
          try { audio.currentTime = target; } catch { /* metadata pending */ }
          void audio.play().catch(() => undefined);
        } else if (Math.abs(audio.currentTime - target) > 0.3) {
          // The playhead jumped (loop playback restart or a seek while playing): follow it.
          try { audio.currentTime = target; } catch { /* metadata pending */ }
        }
      } else if (!audio.paused) audio.pause();
    }
  };
  useEffect(() => { syncAudioRef.current(playClock.live() ? playClock.get() : playhead); }, [audioLayers, duration, isPlaying, playhead, playClock]);
  useEffect(() => playClock.subscribe((at) => { if (playClock.live()) syncAudioRef.current(at); }), [playClock]);

  // A drag on a number box (lib/scrub) changes the draft many times; only its first change is
  // recorded, so one Cmd+Z undoes the whole drag.
  const scrubHistoryRef = useRef<"idle" | "armed" | "recorded">("idle");
  useEffect(() => {
    const start = () => { scrubHistoryRef.current = "armed"; };
    const end = () => { scrubHistoryRef.current = "idle"; };
    window.addEventListener(SCRUB_START, start);
    window.addEventListener(SCRUB_END, end);
    return () => { window.removeEventListener(SCRUB_START, start); window.removeEventListener(SCRUB_END, end); };
  }, []);
  const mutate = useCallback((fn: (data: EditorData) => void) => {
    setDirty(true);
    // React may run an updater twice (development); the history is changed on the first run only.
    let recorded = false;
    setDraft((current) => {
      if (!current) return current;
      if (!recorded) {
        recorded = true;
        if (scrubHistoryRef.current !== "recorded") {
          historyPastRef.current.push(cloneScene(current));
          if (historyPastRef.current.length > UNDO_LEVELS) historyPastRef.current.shift();
          if (scrubHistoryRef.current === "armed") scrubHistoryRef.current = "recorded";
        }
        historyFutureRef.current = [];
      }
      const next = cloneScene(current);
      fn(next);
      // Library: instances follow their symbol (lib/symbols).
      if (next.library?.symbols?.length || next.objects.some((item) => item.symbolId)) syncSymbols(next);
      return next;
    });
  }, []);

  const mutateSelected = useCallback((fn: (item: EditorObject) => void) => {
    if (!selectedObjectId) return;
    mutate((data) => {
      const item = data.objects.find((object) => object.id === selectedObjectId);
      if (item) fn(item);
    });
  }, [mutate, selectedObjectId]);
  // The colour tools' target: the selected layer; inside a pose with a part picked, the character that holds the pose.
  const [poseOwnerId, setPoseOwnerId] = useState<string | null>(null);
  const colourItem = useMemo(() => selected || (poseOwnerId ? draft?.objects.find((item) => item.id === poseOwnerId) || null : null), [draft, poseOwnerId, selected]);
  const mutateColour = useCallback((fn: (item: EditorObject) => void) => {
    const id = colourItem?.id;
    if (!id) return;
    mutate((data) => {
      const item = data.objects.find((object) => object.id === id);
      if (item) fn(item);
    });
  }, [colourItem?.id, mutate]);

  // Shift+Cmd/Ctrl+F opens Find and Replace (Cmd+F is Paste in Front); Esc cancels its canvas eyedropper.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (frPicking && event.key === "Escape") { event.preventDefault(); event.stopImmediatePropagation(); setFrPicking(null); return; }
      if ((event.metaKey || event.ctrlKey) && !event.altKey && event.shiftKey && event.key.toLowerCase() === "f") {
        const element = event.target as HTMLElement | null;
        if (element && (element.isContentEditable || /^(input|textarea|select)$/i.test(element.tagName))) return;
        event.preventDefault();
        if (blockedByDontShow("find-replace", "⇧⌘F")) return;
        setFindReplaceOpen(true);
        setRailHighlight("colour");
      }
    };
    window.addEventListener("keydown", onKey, { capture: true });
    return () => window.removeEventListener("keydown", onKey, { capture: true });
  }, [frPicking]);

  // Fill / Stroke keys, as in Illustrator: X = make the other box active, Shift+X = swap the colours;
  // Esc cancels the box eyedropper.
  const swapBoxColoursRef = useRef<() => void>(() => undefined);
  const drawModeRef = useRef(false);
  const defaultDrawColoursRef = useRef<() => void>(() => undefined);
  const noneInActiveBoxRef = useRef<() => void>(() => undefined);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (boxPicking && event.key === "Escape") { event.preventDefault(); setBoxPicking(false); setActiveTool("select"); return; }
      const drawKey = event.code === "KeyD" || event.code === "Slash";
      if ((event.code !== "KeyX" && !drawKey) || event.metaKey || event.ctrlKey || event.altKey || event.repeat) return;
      const element = event.target as HTMLElement | null;
      if (element && (element.isContentEditable || /^(input|textarea|select)$/i.test(element.tagName))) return;
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      if (drawKey) {
        // D = default colours (white fill, black stroke), / = None in the front box: any time, as in Illustrator.
        event.preventDefault();
        if (event.code === "KeyD") defaultDrawColoursRef.current(); else noneInActiveBoxRef.current();
        return;
      }
      event.preventDefault();
      if (event.shiftKey) swapBoxColoursRef.current();
      else setActiveBox((box) => (box === "fill" ? "stroke" : "fill"));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [boxPicking]);

  // Colour Dropper cursor (Illustrator): changes the moment Shift / Option go down or up, without moving the mouse; over nothing it
  // can pick up, the crossed-out dropper. What is under the tip is looked at once per frame at most.
  const [dropperCursor, setDropperCursor] = useState<"pick" | "apply" | "colour" | "add" | "empty">("pick");
  useEffect(() => {
    if (activeTool !== "eyedropper") { setDropperCursor("pick"); return; }
    let frame = 0, alt = false, shift = false;
    let last: { x: number; y: number; onStage: boolean } | null = null;
    const decide = () => {
      frame = 0;
      if (alt && shift) { setDropperCursor("add"); return; }
      if (alt) { setDropperCursor("apply"); return; }
      if (shift) { setDropperCursor("colour"); return; }
      // Off the stage there is nothing to pick up (the empty canvas gives its colour and no stroke).
      const seen = last?.onStage ? stageViewRef.current?.colourAt?.(last.x, last.y, 1) : undefined;
      setDropperCursor(seen === null && !symbolViewRef.current ? "empty" : "pick");
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Shift" && event.key !== "Alt") return;
      alt = event.altKey; shift = event.shiftKey;
      if (frame) { cancelAnimationFrame(frame); frame = 0; }
      decide();
    };
    const onMove = (event: PointerEvent) => {
      alt = event.altKey; shift = event.shiftKey;
      last = { x: event.clientX, y: event.clientY, onStage: Boolean((event.target as Element | null)?.closest?.(".studio-stage-host")) };
      if (!frame) frame = requestAnimationFrame(decide);
    };
    const onBlur = () => { alt = false; shift = false; decide(); };
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKey);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("blur", onBlur);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKey);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("blur", onBlur);
    };
  }, [activeTool]);

  // Alt/Option reverses the Light/Dark tool (cursor and magnifier show − instead of +, or back).
  useEffect(() => {
    if (activeTool !== "tone") { setToneReverse(false); return; }
    const sync = (event: KeyboardEvent | PointerEvent) => setToneReverse(event.altKey);
    window.addEventListener("keydown", sync);
    window.addEventListener("keyup", sync);
    window.addEventListener("pointermove", sync);
    return () => {
      window.removeEventListener("keydown", sync);
      window.removeEventListener("keyup", sync);
      window.removeEventListener("pointermove", sync);
    };
  }, [activeTool]);

  /** The text layer under a point on the stage (topmost), if any. */
  const textLayerAt = (clientX: number, clientY: number) => {
    for (const element of document.elementsFromPoint(clientX, clientY)) {
      const id = (element as HTMLElement).closest?.<HTMLElement>(".cb-stage-text[data-editor-object-id]")?.dataset.editorObjectId;
      const layer = id ? draftRef.current?.objects.find((item) => item.id === id) : undefined;
      if (layer?.type === "text" && !layer.locked && !layer.hidden) return layer;
    }
    return null;
  };

  // ---- Light/Dark tool. A click makes the colour clicked lighter or darker (hue and saturation stay);
  // with Include Stroke its outlines, and with Include Shadow its shadows, change with it in the same
  // ratio. On text: its colour, outline and shadow colours. On the selected character: the ORIGINAL
  // colour under the pointer (as the eyedropper finds it) gets a recolour rule; Include Stroke adds the
  // outline colours of the shapes filled with it, Include Shadow the darker colours of its shading
  // family (cbColorRelatives). Repeated clicks keep adjusting the same rules; a colour back at its
  // original loses its rule.
  // A part swapped in from another character is drawn by its own small player, over the character's.
  // swapPlayerAt: the swapped part's player under the pointer (opaque pixel) with the original colour
  // there, else null — every colour tool tries this before the character's own player.
  type SwapColourPlayer = Window & { cbColorAt?: (x: number, y: number) => { original: string; current?: string } | null; cbColorPalette?: () => { color: string; current: string; fills: number; strokes: number }[] };
  /** A screen point as 0..1 of a character player's box. Inside a pose the player's frame is bigger than the box by a margin (data-pad) on every side. */
  const playerPointOf = (frame: HTMLElement, rect: DOMRect, clientX: number, clientY: number) => {
    // The native drawing's stand-in (StageCanvas colourFrame) has no dataset and no margin.
    const pad = Number(frame.dataset?.pad || 0) || 0, factor = 1 + 2 * pad;
    return { x: ((clientX - rect.left) / rect.width) * factor - pad, y: ((clientY - rect.top) / rect.height) * factor - pad };
  };
  const swapPlayerAt = (objectId: string, clientX: number, clientY: number) => {
    for (const candidate of Array.from(document.querySelectorAll<HTMLIFrameElement>("iframe.cb-part-replacement-source-frame"))) {
      try {
        const query = new URL(candidate.src, window.location.href).searchParams;
        if (query.get("objectId") !== objectId) continue;
        const box = candidate.getBoundingClientRect();
        if (clientX < box.left || clientX > box.right || clientY < box.top || clientY > box.bottom || box.width <= 0 || box.height <= 0) continue;
        const hit = (candidate.contentWindow as SwapColourPlayer | null)?.cbColorAt?.((clientX - box.left) / box.width, (clientY - box.top) / box.height);
        const original = normalizeHex(hit?.original);
        if (original) return { frame: candidate, partKey: query.get("partKey") || "", original, current: normalizeHex(hit?.current) || original };
      } catch { /* a frame that cannot be read is skipped */ }
    }
    return null;
  };
  const adjustTone = (clientX: number, clientY: number, reverse: boolean, fine: boolean) => {
    const darker = (toneDirection === "dark") !== reverse;
    const delta = (darker ? -1 : 1) * (fine ? 0.03 : 0.08);
    const text = textLayerAt(clientX, clientY);
    if (text) {
      mutate((data) => {
        const item = data.objects.find((object) => object.id === text.id);
        if (!item) return;
        const before = normalizeHex(item.fillColor) || "#000000";
        const after = shiftLightness(before, delta);
        item.fillColor = after;
        if (toneStroke && item.textStrokeColor) item.textStrokeColor = shiftLike(normalizeHex(item.textStrokeColor) || "#000000", before, after);
        if (toneShadow && item.textShadowColor) item.textShadowColor = shiftLike(normalizeHex(item.textShadowColor) || "#000000", before, after);
      });
      return;
    }
    if (colourItem?.type !== "character") { showNotice("Select a character first, then click its colours, or click a text layer."); return; }
    const swap = swapPlayerAt(colourItem.id, clientX, clientY);
    const swapFrame = swap?.frame;
    const swapPart = swap?.partKey || "";
    const scope = swapPart || activeCharacterPart || poseColourScope || "*";
    const scopeArg = scope === "*" ? "" : scope;
    const frame = swapFrame || colourFrameOf(colourItem.id);
    const rect = frame?.getBoundingClientRect();
    if (!frame || !rect || rect.width <= 0 || rect.height <= 0) return;
    type PlayerColours = Window & {
      cbColorAt?: (x: number, y: number, scope: string) => { picked: string; original: string } | null;
      cbColorPalette?: (scope: string) => { color: string; current: string }[];
      cbColorRelatives?: (hex: string, scope: string) => { strokes: string[]; shadows: string[]; lights?: string[] };
    };
    let original = "";
    let palette: { color: string; current: string }[] = [];
    let relatives: { strokes: string[]; shadows: string[]; lights?: string[] } = { strokes: [], shadows: [], lights: [] };
    try {
      const player = frame.contentWindow as PlayerColours | null;
      const point = playerPointOf(frame, rect, clientX, clientY);
      original = normalizeHex(player?.cbColorAt?.(point.x, point.y, scopeArg)?.original) || "";
      if (original) {
        palette = player?.cbColorPalette?.(scopeArg) || [];
        if (toneStroke || toneShadow) relatives = player?.cbColorRelatives?.(original, scopeArg) || relatives;
      }
    } catch { original = ""; }
    if (!original) { showNotice("No character colour there. Click on the character's artwork."); return; }
    const rules = colourItem.colorReplacements || [];
    const isTone = (rule: ColorReplacement) => rule.id.startsWith("tone-") && rule.scope === scope;
    // What a colour shows now: its own Light/Dark rule, else what the player draws.
    const currentOf = (from: string, target?: ColorReplacement["target"]) =>
      [...rules].reverse().find((rule) => isTone(rule) && rule.from === from && (!target || rule.target === target))?.to
      || normalizeHex(palette.find((entry) => entry.color === from)?.current) || from;
    const target: ColorReplacement["target"] = toneStroke ? "both" : "fill";
    const before = currentOf(original);
    const after = shiftLightness(before, delta);
    const changes: { from: string; to: string; target: ColorReplacement["target"] }[] = [{ from: original, to: after, target }];
    // Outlines and shadows follow the clicked colour's whole change from its original, so clicking
    // back to the original puts them back exactly.
    // An outline colour changes wherever it is drawn: many outlines are brush shapes (fills), not strokes.
    if (toneStroke) for (const stroke of relatives.strokes) changes.push({ from: stroke, to: shiftLike(stroke, original, after), target: "both" });
    if (toneShadow) for (const shadow of [...relatives.shadows, ...(relatives.lights || [])]) changes.push({ from: shadow, to: shiftLike(shadow, original, after), target });
    mutateColour((item) => {
      let list = item.colorReplacements || [];
      changes.forEach((change, index) => {
        // One Light/Dark rule per colour (an older one for the same colour, whatever it covered, is replaced).
        list = list.filter((rule) => !(isTone(rule) && rule.from === change.from));
        if (change.to !== change.from) list = [...list, { id: `tone-${Date.now()}-${index}-${Math.random().toString(36).slice(2, 6)}`, from: change.from, to: change.to, target: change.target, scope, match: "exact" }];
      });
      item.colorReplacements = list;
    });
  };
  // Find and Replace eyedropper: the colour of whatever is under the pointer. A character gives the
  // original colour of the shape there; text and props their colour; empty stage the background.
  /** The original colour under a screen point (character artwork, text, prop or the background), or null. */
  const dialogColourAt = (clientX: number, clientY: number): string | null => {
    if (!draft) return null;
    const holder = (document.elementsFromPoint(clientX, clientY) as HTMLElement[])
      .map((element) => element.closest<HTMLElement>("[data-editor-object-id]"))
      .find((element): element is HTMLElement => Boolean(element));
    let object = holder ? draft.objects.find((item) => item.id === holder.getAttribute("data-editor-object-id")) : undefined;
    // Stepped into a character's pose, the pose's character is what is being picked from, whatever else lies under the pointer.
    if (symbolView) object = draft.objects.find((item) => item.id === symbolView.objectId && item.type === "character") || object;
    let colour: string | null = null;
    if (object?.type === "character") {
      const swap = swapPlayerAt(object.id, clientX, clientY);
      const frame = colourFrameOf(object.id);
      const rect = frame?.getBoundingClientRect();
      // The colour as it is drawn now (after Light/Dark and earlier replacements), not the artwork's original.
      if (swap) colour = swap.current;
      else try {
        const colorAt = (frame?.contentWindow as (Window & { cbColorAt?: (x: number, y: number, scope: string) => { picked: string; original: string; current?: string } | null }) | null | undefined)?.cbColorAt;
        if (frame && rect && typeof colorAt === "function") { const at = playerPointOf(frame, rect, clientX, clientY); const hit = colorAt(at.x, at.y, ""); colour = hit?.current || hit?.original || null; }
      } catch { colour = null; }
    } else if (object?.type === "text") colour = object.fillColor || "#ffffff";
    else if (object?.type === "prop") colour = object.fillColor || null;
    else colour = draft.background || null;
    return normalizeHex(colour);
  };
  const pickDialogColour = async (clientX: number, clientY: number) => {
    const target = frPicking;
    setFrPicking(null);
    setFrHover(null);
    if (!target || !draft) return;
    // Inside a pose the player may not answer: the colour is then read from the scene as drawn (as the Colour Dropper does).
    let hex = dialogColourAt(clientX, clientY);
    if (!hex && symbolView) hex = normalizeHex((await sampleStageColour(clientX, clientY)) || "");
    if (hex) setFrPicked((previous) => ({ target, color: hex, nonce: (previous?.nonce || 0) + 1 }));
    else showNotice("No colour there. Click on a character, text or the background.");
  };
  // While Find and Replace picks, the colour under the pointer shows beside it (swatch and code), as in Fill / Stroke.
  const [frHover, setFrHover] = useState<{ x: number; y: number; hex: string | null } | null>(null);
  const dialogColourAtRef = useRef(dialogColourAt);
  dialogColourAtRef.current = dialogColourAt;
  useEffect(() => {
    if (!frPicking) { setFrHover(null); return; }
    let frame = 0;
    const onMove = (event: PointerEvent) => {
      const { clientX, clientY } = event;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => setFrHover({ x: clientX, y: clientY, hex: dialogColourAtRef.current(clientX, clientY) }));
    };
    window.addEventListener("pointermove", onMove);
    return () => { cancelAnimationFrame(frame); window.removeEventListener("pointermove", onMove); };
  }, [frPicking]);

  // "All character library": which My characters (one per package) use the colour, so the dialog
  // can offer to duplicate them first; takenNames keeps the copies' names unique.
  const prepareLibraryReplace = async (request: FindRequest) => {
    const custom = characterLibraryCharacters.filter((character) => character.origin === "custom");
    const using = await charactersUsingColour(characterLibraryCharacters, custom.map((character) => character.id), normalizeHex(request.find) || "");
    const perPackage = new Map<string, { id: string; name: string }>();
    for (const character of custom) {
      if (using.has(character.id) && character.libraryPackageId && !perPackage.has(character.libraryPackageId)) perPackage.set(character.libraryPackageId, { id: character.id, name: character.name });
    }
    return {
      characters: Array.from(perPackage.values()),
      takenNames: custom.map((character) => character.name),
      message: perPackage.size ? undefined : "No character in My characters uses this colour.",
    };
  };

  // Find and Replace across a context. Runs on copies first to count; the current scene changes
  // through the undo history, other scenes and open projects are saved straight to the server.
  const runFindReplace = async (request: FindRequest, extra?: { duplicates?: { characterId: string; name: string }[] }): Promise<{ message: string; changed: boolean }> => {
    if (!draft || !project || !scene) return { message: "Open a project first.", changed: false };
    const contextLabel = { frame: "the current frame", scene: "this scene", document: "this document", "open-files": "the open files", library: "My characters" }[request.context];
    const findHex = normalizeHex(request.find) || "";
    const replaceHex = normalizeHex(request.replace) || "";

    // "Create a duplicate library before proceeding": each copy gets the new colour, the original
    // and every character already placed in a scene stay as they are.
    if (request.context === "library" && extra?.duplicates?.length) {
      const created: string[] = [];
      for (const item of extra.duplicates) {
        const character = characterLibraryCharacters.find((entry) => entry.id === item.characterId);
        if (!character?.libraryPackageId) continue;
        const copy = await api.duplicateCustomCharacter(character.libraryPackageId, item.name, character.id);
        const holder = { colorReplacements: [...(character.colorReplacements || [])] } as EditorObject;
        addColorRule(holder, findHex, replaceHex);
        await api.setCustomCharacterColors(copy.package.id, holder.colorReplacements || []);
        created.push(copy.package.name);
      }
      await refreshCharacterLibrary();
      if (!created.length) return { message: "No character in My characters uses this colour.", changed: false };
      const message = `Created ${created.map((name) => `“${name}”`).join(", ")} in My characters with the new colour. Original${created.length === 1 ? "" : "s"} unchanged.`;
      showNotice(message);
      return { message, changed: true };
    }
    type Target = { sceneId: string; projectId: string; data: EditorData; current: boolean };
    const newest = (item: Scene): EditorData => {
      const backup = readSceneBackup(item.id);
      return clone(normalizeEditorData(backup && backup.savedAt > (Date.parse(item.updated_at) || 0) ? backup.editor_data : item.editor_data));
    };
    const targets: Target[] = [{ sceneId: scene.id, projectId: project.id, data: clone(draft), current: true }];
    if (request.context === "document" || request.context === "open-files" || request.context === "library") {
      for (const other of project.scenes) if (other.id !== scene.id) targets.push({ sceneId: other.id, projectId: project.id, data: newest(other), current: false });
    }
    if (request.context === "open-files") {
      for (const tab of readOpenProjects()) {
        if (tab.id === project.id) continue;
        try {
          const other = await api.getProject(tab.id);
          for (const item of other.scenes) targets.push({ sceneId: item.id, projectId: other.id, data: newest(item), current: false });
        } catch { /* a closed or deleted project is skipped */ }
      }
    }

    let using = new Set<string>();
    let usingSwaps = new Set<string>();
    let libraryCharacters = 0;
    if (request.kind === "colour") {
      const ids = request.context === "library"
        ? characterLibraryCharacters.filter((character) => character.origin === "custom").map((character) => character.id)
        : targets.flatMap((target) => (target.data.objects || []).filter((object) => object.type === "character").map(libraryIdOf));
      using = await charactersUsingColour(characterLibraryCharacters, ids, findHex);
      // A body part swapped in from another character carries that character's colours.
      if (request.context !== "library") usingSwaps = await objectsUsingColourInSwaps(targets.flatMap((target) => (target.data.objects || []).filter((object) => object.type === "character")), findHex);
      if (request.context === "library") {
        if (!using.size) return { message: "No character in My characters uses this colour.", changed: false };
        const byPackage = new Map<string, (typeof characterLibraryCharacters)[number]>();
        for (const character of characterLibraryCharacters) if (using.has(character.id) && character.libraryPackageId) byPackage.set(character.libraryPackageId, character);
        for (const [packageId, character] of byPackage) {
          const holder = { colorReplacements: [...(character.colorReplacements || [])] } as EditorObject;
          if (!addColorRule(holder, findHex, replaceHex)) continue;
          await api.setCustomCharacterColors(packageId, holder.colorReplacements || []);
          libraryCharacters += 1;
        }
        await refreshCharacterLibrary();
      }
    }

    const onlyIds = request.context === "frame" ? new Set(draft.objects.filter((object) => visibleAt(object, playhead)).map((object) => object.id)) : undefined;
    const options = { onlyIds, usesColour: (object: EditorObject) => using.has(libraryIdOf(object)) || usingSwaps.has(object.id) || (request.kind === "colour" && editsUseColour(object, findHex)), charactersOnly: request.context === "library" };
    let counts = emptyCounts();
    const scenesChanged = new Set<string>();
    const projectsChanged = new Set<string>();
    for (const target of targets) {
      const found = applyToEditorData(target.data, request, target.current ? options : { ...options, onlyIds: undefined });
      if (!totalCount(found)) continue;
      counts = addCounts(counts, found);
      scenesChanged.add(target.sceneId);
      projectsChanged.add(target.projectId);
      if (target.current) mutate((data) => { applyToEditorData(data, request, options); });
      else {
        const saved = await api.updateScene(target.sceneId, { editor_data: target.data });
        clearSceneBackup(target.sceneId);
        if (target.projectId === project.id) refreshScene(saved);
      }
    }

    if (!totalCount(counts) && !libraryCharacters) {
      // Say why, so a failed search is not a mystery: an identical rule already there, or what was looked in.
      let why = "";
      if (request.kind === "colour") {
        const characters = targets.flatMap((target) => (target.data.objects || []).filter((object) => object.type === "character"));
        const already = characters.filter((object) => (object.colorReplacements || []).some((rule) => rule.scope === "*" && rule.from === findHex && rule.to === replaceHex));
        if (already.length) why = ` ${already.map((object) => object.name).join(", ")} already has the rule ${findHex} → ${replaceHex}.`;
        else if (characters.length) why = ` Looked in ${characters.map((object) => `${object.name}${swappedScriptsOf(object).length ? ` and ${swappedScriptsOf(object).length} pasted/swapped part file(s)` : ""}`).join(", ")} for ${findHex}.`;
        else why = " There is no character in it.";
      }
      return { message: `No matches found in ${contextLabel}.${why}`, changed: false };
    }
    const message = request.context === "library"
      ? `Saved on ${libraryCharacters} character${libraryCharacters === 1 ? "" : "s"} in My characters${totalCount(counts) ? `; ${describeCounts(counts, scenesChanged.size, "scenes").replace(/^Replaced in /, "also updated ")}` : "."}`
      : describeCounts(counts, projectsChanged.size > 1 ? projectsChanged.size : scenesChanged.size, projectsChanged.size > 1 ? "projects" : "scenes");
    showNotice(message);
    return { message, changed: true };
  };

  // Stage presses while picking: the dialogs' eyedroppers first, otherwise the Light/Dark tool or the
  // Colour Dropper.
  const handleStageColorPress = (clientX: number, clientY: number, modifiers: { altKey: boolean; shiftKey: boolean }) => {
    if (frPicking) { void pickDialogColour(clientX, clientY); return; }
    if (boxPicking) { pickBoxColour(clientX, clientY); return; }
    if (activeTool === "tone") adjustTone(clientX, clientY, modifiers.altKey, modifiers.shiftKey);
    else if (activeTool === "eyedropper") void dropColour(clientX, clientY, modifiers);
    else if (activeTool === "bucket") bucketAt(clientX, clientY, modifiers.shiftKey);
  };
  // Light/Dark, the Colour Dropper and the Paint Bucket work on any click on the stage.
  const stageColourTool = activeTool === "tone" || activeTool === "eyedropper" || activeTool === "bucket";

  // ---- Fill / Stroke boxes (Illustrator). What they hold depends on the selection:
  // text → its colour (no stroke); prop → its fill; nothing (or an empty layer) → the scene
  // background; character → an original colour of its artwork, in the part being edited if any.
  // Inside a pose, the colour tools work on the picked part ("@<pose class>/<object>"; set below once the pose view is known).
  const [poseColourScope, setPoseColourScope] = useState<string | null>(null);
  const boxScope = activeCharacterPart || poseColourScope || "*";
  const characterRulesKey = colourItem?.type === "character" ? JSON.stringify(colourItem.colorReplacements || []) : "";
  useEffect(() => {
    if (colourItem?.type !== "character") { setBoxPalette(null); return; }
    const objectId = colourItem.id, scope = boxScope;
    let cancelled = false;
    const read = () => {
      try {
        const frame = colourFrameOf(objectId);
        const palette = (frame?.contentWindow as (Window & { cbColorPalette?: (scope: string) => { color: string; current: string; fills: number; strokes: number }[] }) | null | undefined)?.cbColorPalette?.(scope === "*" ? "" : scope);
        if (!cancelled && Array.isArray(palette) && palette.length) setBoxPalette({ key: `${objectId}|${scope}`, entries: palette });
      } catch { /* player not reachable yet */ }
    };
    // The player shows new rules a moment after an edit, and may still be loading.
    const timers = [120, 450, 1200, 3000].map((ms) => window.setTimeout(read, ms));
    return () => { cancelled = true; timers.forEach((timer) => window.clearTimeout(timer)); };
  }, [colourItem?.id, colourItem?.type, boxScope, characterRulesKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setBoxPicking(false); }, [colourItem?.id]);

  // fillNone / strokeNone: that colour is set to None ("/"); fill / stroke then hold the original, for the picker to start from.
  type BoxState = { kind: "character" | "text" | "prop" | "background" | "none"; fill: string | null; stroke: string | null; fillOriginal?: string; strokeOriginal?: string; fillNone?: boolean; strokeNone?: boolean };
  const boxState: BoxState = (() => {
    if (!colourItem || colourItem.type === "empty") return { kind: "background", fill: normalizeHex(draft?.background) || "#ffffff", stroke: null };
    if (colourItem.type === "text") return { kind: "text", fill: normalizeHex(colourItem.fillColor) || "#ffffff", stroke: null };
    if (colourItem.type === "prop") return { kind: "prop", fill: normalizeHex(colourItem.fillColor) || "#17343a", stroke: null };
    if (colourItem.type !== "character") return { kind: "none", fill: null, stroke: null };
    const entries = boxPalette?.key === `${colourItem.id}|${boxScope}` ? boxPalette.entries : [];
    const picks = boxPicks?.objectId === colourItem.id && boxPicks.scope === boxScope ? boxPicks : null;
    // What an original colour shows now: the last exact rule for it wins, as in the player.
    const currentOf = (original: string, box: "fill" | "stroke") => {
      const rule = [...(colourItem.colorReplacements || [])].reverse().find((item) => item.match !== "shades" && item.from === original
        && (item.scope === "*" || item.scope === boxScope) && (item.target === "both" || item.target === box));
      return rule?.to || entries.find((entry) => entry.color === original)?.current || original;
    };
    const originalOf = (box: "fill" | "stroke") => picks?.[box]
      || [...entries].filter((entry) => (box === "fill" ? entry.fills : entry.strokes) > 0).sort((a, b) => (box === "fill" ? b.fills - a.fills : b.strokes - a.strokes))[0]?.color;
    const fillOriginal = originalOf("fill"), strokeOriginal = originalOf("stroke");
    const fillNow = fillOriginal ? currentOf(fillOriginal, "fill") : null, strokeNow = strokeOriginal ? currentOf(strokeOriginal, "stroke") : null;
    const fillNone = fillNow === "none", strokeNone = strokeNow === "none";
    return { kind: "character", fill: fillNone ? fillOriginal! : fillNow, stroke: strokeNone ? strokeOriginal! : strokeNow, fillOriginal, strokeOriginal, fillNone, strokeNone };
  })();

  /** Rules with "original → hex" for that box (fills or outlines) in the current scope, placed last so it wins. */
  const withBoxRule = (rules: ColorReplacement[], original: string, box: "fill" | "stroke" | "both", hex: string) => {
    const mine = rules.find((rule) => rule.from === original && rule.scope === boxScope && rule.target === box && rule.match === "exact");
    const rest = rules.filter((rule) => rule !== mine);
    const othersApply = rest.some((rule) => rule.from === original && (rule.scope === "*" || rule.scope === boxScope) && (box === "both" || rule.target === "both" || rule.target === box));
    if (hex === original && !othersApply) return rest; // back to the artwork's own colour
    return [...rest, { id: mine?.id || `box-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, from: original, to: hex, target: box, scope: boxScope, match: "exact" as const }];
  };
  /** A colour from the Fill / Stroke box. On a character, Include Stroke / Include Shadow (Fill/Stroke
   *  window) make the outlines and the darker shades that go with the colour (cbColorRelatives, as
   *  Light/Dark finds them) follow the change, each keeping its difference from the colour. */
  /** Library items renamed inside a pose: the character's colour rules aimed at them follow the new names ("#Item" every use,
   *  "@Class/names" a pose part, a part named after its symbol's class), so renaming a part keeps its colours. */
  const renameColourScopes = (objectId: string, renames: Array<{ fromItem: string; toItem: string; fromClass: string; toClass: string }>) => {
    const item = draftRef.current?.objects.find((object) => object.id === objectId);
    const rules = item?.colorReplacements || [];
    const scopeOf = (scope: string) => {
      for (const r of renames) {
        if (scope === `#${r.fromItem}`) return `#${r.toItem}`;
        if (r.fromClass !== r.toClass && scope.startsWith(`@${r.fromClass}/`)) return `@${r.toClass}${scope.slice(r.fromClass.length + 1)}`;
        const oldPart = partNameOfClass(r.fromClass), newPart = partNameOfClass(r.toClass);
        if (oldPart && newPart && oldPart !== newPart && !scope.startsWith("#") && !scope.startsWith("@")) {
          const parts = scope.split("/");
          if (parts.includes(oldPart)) return parts.map((part) => (part === oldPart ? newPart : part)).join("/");
        }
      }
      return scope;
    };
    if (!rules.some((rule) => scopeOf(rule.scope || "*") !== (rule.scope || "*"))) return;
    mutate((data) => {
      const object = data.objects.find((entry) => entry.id === objectId);
      if (object?.colorReplacements) object.colorReplacements = object.colorReplacements.map((rule) => ({ ...rule, scope: scopeOf(rule.scope || "*") }));
    });
  };
  const applyBoxColour = (box: "fill" | "stroke", hex: string, effects?: { stroke: boolean; shadow: boolean }) => {
    if (boxState.kind === "background") mutate((data) => { data.background = hex; });
    else if ((boxState.kind === "text" || boxState.kind === "prop") && box === "fill") mutateSelected((item) => { item.fillColor = hex; });
    else if (boxState.kind === "character" && colourItem?.type === "character") {
      const original = box === "fill" ? boxState.fillOriginal : boxState.strokeOriginal;
      if (!original) return;
      let relatives: { strokes: string[]; shadows: string[]; lights?: string[] } = { strokes: [], shadows: [], lights: [] };
      if (effects?.stroke || effects?.shadow) {
        try {
          const player = colourFrameOf(colourItem.id)?.contentWindow as (Window & { cbColorRelatives?: (hex: string, scope: string) => { strokes: string[]; shadows: string[]; lights?: string[] } }) | null | undefined;
          relatives = player?.cbColorRelatives?.(original, boxScope === "*" ? "" : boxScope) || relatives;
        } catch { /* player not reachable: the colour alone */ }
      }
      mutateColour((item) => {
        let rules = withBoxRule(item.colorReplacements || [], original, box, hex);
        if (effects?.stroke) for (const stroke of relatives.strokes) rules = withBoxRule(rules, stroke, "both", followColour(stroke, original, hex)); // many outlines are brush shapes (fills), not strokes
        if (effects?.shadow) for (const shadow of [...relatives.shadows, ...(relatives.lights || [])]) rules = withBoxRule(rules, shadow, box, followColour(shadow, original, hex));
        item.colorReplacements = rules;
      });
    }
  };
  // ---- Drawings: the Fill / Stroke boxes show and set the Draw style (pen paths made next) and every selected drawing.
  const drawToolActive = activeTool === "pen" || activeTool === "pencil" || activeTool === "brush" || isShapeTool(activeTool);
  const drawMode = activeTool === "pen" || activeTool === "pencil" || activeTool === "brush" || activeTool === "bucket" || isShapeTool(activeTool) || colourItem?.type === "drawing";
  // The rail's Fill / Stroke shows the current Fill / Stroke (what drawings get), unless a character, text or picture is selected.
  const fillStrokeUsesDraw = drawMode || boxState.kind === "background" || boxState.kind === "none";
  const railFill = fillStrokeUsesDraw ? drawStyle.fillColor : boxState.fillNone ? null : boxState.fill;
  const railStroke = fillStrokeUsesDraw ? drawStyle.strokeColor
    : boxState.kind === "text" ? normalizeHex(colourItem?.textStrokeColor) || null : boxState.strokeNone ? null : boxState.stroke;
  const drawingIds = () => selectedIdsRef.current.filter((id) => draftRef.current?.objects.find((item) => item.id === id)?.type === "drawing");
  const applyDrawStyle = (patch: { fillColor?: string | null; strokeColor?: string | null }) => {
    setDrawStyle((style) => ({ ...style, ...patch }));
    const ids = drawingIds();
    if (!ids.length) return;
    mutate((data) => {
      for (const item of data.objects) {
        if (!ids.includes(item.id)) continue;
        if ("fillColor" in patch) item.fillColor = patch.fillColor || undefined;
        if ("strokeColor" in patch) item.strokeColor = patch.strokeColor || "none";
      }
    });
  };
  /** Dashed Line onto a drawing: the four numbers while it is on (a gap of 0 is as long as its dash), nothing while it is off. */
  const writeDash = (item: EditorObject, dash: DashState) => {
    if (dash.on && (dash.dash > 0 || dash.gap > 0)) {
      item.strokeDash = dash.dash;
      item.strokeGap = dash.gap || undefined;
      item.strokeDash2 = dash.dash2 || undefined;
      item.strokeGap2 = dash.gap2 || undefined;
    } else { delete item.strokeDash; delete item.strokeGap; delete item.strokeDash2; delete item.strokeGap2; }
  };
  /** Stroke panel: weight, stroke shape, cap, corner, arrowheads and dashes set the next lines and every selected drawing, as one undo step. */
  const applyDrawStroke = (patch: { strokeWidth?: number; dash?: Partial<DashState>; profile?: StrokeProfile; cap?: StrokeCap; corner?: StrokeJoin; arrowStart?: ArrowHead; arrowEnd?: ArrowHead }) => {
    if (patch.strokeWidth != null) setDrawStyle((style) => ({ ...style, strokeWidth: patch.strokeWidth as number }));
    let dash: DashState | null = null;
    if (patch.dash) {
      dash = { ...drawDash, ...patch.dash };
      // Ticking Dashed Line with every box at 0 starts with a 12 pt dash (Illustrator).
      if (patch.dash.on && !drawDash.on && !dash.dash && !dash.gap && !dash.dash2 && !dash.gap2) dash.dash = 12;
      setDrawDash(dash);
    }
    if (patch.profile) setDrawProfile(patch.profile);
    if (patch.cap) setDrawCap(patch.cap);
    if (patch.corner) setDrawCorner(patch.corner);
    if (patch.arrowStart || patch.arrowEnd) setDrawArrows((arrows) => ({ start: patch.arrowStart || arrows.start, end: patch.arrowEnd || arrows.end }));
    // In a pose: everything the panel sets goes on the lines of the picked drawn shapes too (weight, cap and corner as Animate has
    // them; dashes, width shapes and arrowheads as the scene's lines, kept on the line: lib/fla/xfl Stroke.line).
    if (nativePoseOpen) {
      const line = {
        ...(dash ? (dash.on && (dash.dash > 0 || dash.gap > 0) ? { dash: dash.dash, gap: dash.gap || undefined, dash2: dash.dash2 || undefined, gap2: dash.gap2 || undefined } : { dash: null }) : {}),
        ...(patch.profile ? { profile: patch.profile } : {}), ...(patch.arrowStart ? { arrowStart: patch.arrowStart } : {}), ...(patch.arrowEnd ? { arrowEnd: patch.arrowEnd } : {}),
      };
      if (patch.strokeWidth != null || patch.cap || patch.corner || Object.keys(line).length) {
        const dashNow = dash ?? drawDash, cap = patch.cap ?? drawCap ?? "butt";
        const base = {
          w: patch.strokeWidth ?? drawStyle.strokeWidth, caps: cap === "butt" ? "none" : cap, joints: patch.corner ?? drawCorner, colour: drawStyle.strokeColor || "#000000",
          line: {
            ...(dashNow.on && (dashNow.dash > 0 || dashNow.gap > 0) ? { dash: dashNow.dash, gap: dashNow.gap || undefined, dash2: dashNow.dash2 || undefined, gap2: dashNow.gap2 || undefined } : {}),
            ...((patch.profile ?? drawProfile) !== "uniform" ? { profile: patch.profile ?? drawProfile } : {}),
            ...((patch.arrowStart ?? drawArrows.start) !== "none" ? { arrowStart: patch.arrowStart ?? drawArrows.start } : {}),
            ...((patch.arrowEnd ?? drawArrows.end) !== "none" ? { arrowEnd: patch.arrowEnd ?? drawArrows.end } : {}),
          },
        };
        const why = changePoseStroke({ ...(patch.strokeWidth != null ? { w: patch.strokeWidth } : {}), ...(patch.cap ? { caps: patch.cap === "butt" ? "none" : patch.cap } : {}), ...(patch.corner ? { joints: patch.corner } : {}),
          ...(Object.keys(line).length ? { line } : {}), base });
        if (why) showNotice(why);
      }
      return;
    }
    const ids = drawingIds();
    if (!ids.length) return;
    mutate((data) => {
      for (const item of data.objects) {
        if (!ids.includes(item.id)) continue;
        if (patch.strokeWidth != null) item.strokeWidth = patch.strokeWidth;
        if (dash) writeDash(item, dash);
        // A stroke shape turns a brushed line back into a plain one.
        if (patch.profile) { plainEnds(item); item.strokeProfile = patch.profile; delete item.brushKind; delete item.brushTip; }
        if ((patch.cap || patch.corner) && !item.brushKind) {
          plainEnds(item);
          if (patch.cap) item.strokeCap = patch.cap;
          if (patch.corner) item.strokeJoin = patch.corner;
        }
        if (patch.arrowStart) item.arrowStart = patch.arrowStart === "none" ? undefined : patch.arrowStart;
        if (patch.arrowEnd) item.arrowEnd = patch.arrowEnd === "none" ? undefined : patch.arrowEnd;
      }
    });
  };
  /** Smooth (Pencil Stroke panel and the option bar): the selected lines are smoothed once more, by the Smooth Level; one undo step. */
  /** Brush Stroke panel / option bar: choosing a brush or tip sets the next brush lines and paints every selected drawing with it (one undo step). */
  const applyBrush = (patch: { select?: string; tip?: BrushTip }, added?: import("@/lib/brushes").BrushDef) => {
    const brush = added || brushPrefs.list.find((item) => item.id === (patch.select ?? brushPrefs.selected));
    const tip = patch.tip ?? (patch.select && brush?.tip ? brush.tip : brushPrefs.tip);
    setBrushPrefs((prefs) => ({ ...prefs, selected: brush?.id || prefs.selected, tip }));
    const ids = drawingIds();
    if (!ids.length || !brush) return;
    mutate((data) => {
      for (const item of data.objects) if (ids.includes(item.id)) { item.brushKind = brush.kind; item.brushTip = tip; }
    });
  };
  const applyBrushWeight = (value: number) => {
    setBrushWeight(value);
    const ids = drawingIds();
    if (ids.length) mutate((data) => { for (const item of data.objects) if (ids.includes(item.id)) item.strokeWidth = value; });
  };
  const brushActions = {
    like: (id: string) => setBrushPrefs((prefs) => ({ ...prefs, liked: prefs.liked.includes(id) ? prefs.liked.filter((x) => x !== id) : [...prefs.liked, id] })),
    addFromLibrary: (id: string) => {
      const item = BRUSH_LIBRARY.find((entry) => entry.id === id);
      if (!item) return;
      setBrushPrefs((prefs) => ({ ...prefs, list: prefs.list.some((own) => own.id === id) ? prefs.list : [...prefs.list, item] }));
      applyBrush({ select: id }, item);
    },
    create: () => setBrushPrefs((prefs) => {
      const from = prefs.list.find((item) => item.id === prefs.selected) || prefs.list[0];
      const base = from.name.replace(/ \d+$/, "");
      let n = 2;
      while (prefs.list.some((item) => item.name === `${base} ${n}`)) n += 1;
      const made = { id: `custom-${Date.now()}`, name: `${base} ${n}`, kind: from.kind, tip: prefs.tip, custom: true };
      const at = prefs.list.findIndex((item) => item.id === from.id) + 1;
      return { ...prefs, list: [...prefs.list.slice(0, at), made, ...prefs.list.slice(at)], selected: made.id };
    }),
    remove: (id: string) => setBrushPrefs((prefs) => {
      if (prefs.list.length < 2) return prefs;
      const at = prefs.list.findIndex((item) => item.id === id);
      const list = prefs.list.filter((item) => item.id !== id);
      return { ...prefs, list, liked: prefs.liked.filter((x) => x !== id), selected: prefs.selected === id ? list[Math.min(at, list.length - 1)].id : prefs.selected };
    }),
    rename: (id: string, name: string) => setBrushPrefs((prefs) => ({ ...prefs, list: prefs.list.map((item) => (item.id === id ? { ...item, name } : item)) })),
  };
  const defaultDrawColours = () => applyDrawStyle({ fillColor: "#ffffff", strokeColor: "#000000" });
  /** "/" (Illustrator): None in the front box. A selected character or pose part: that box's colour is not drawn (one undo step). */
  const noneInActiveBox = () => {
    if (!fillStrokeUsesDraw && boxState.kind === "character") {
      if (activeBox === "fill" ? boxState.fillOriginal : boxState.strokeOriginal) applyBoxColour(activeBox, "none");
      return;
    }
    // Selected text: None in the Stroke box takes its outline away (one undo step); its letters always have a fill colour.
    const objects = draftRef.current?.objects || [];
    const texts = selectedIdsRef.current.map((id) => objects.find((item) => item.id === id)).filter((item): item is EditorObject => item?.type === "text" && !item.locked);
    if (texts.length) {
      if (activeBox === "stroke") {
        const ids = texts.filter((item) => item.textStrokeColor || item.textStrokeWidth != null).map((item) => item.id);
        if (ids.length) mutate((data) => { for (const item of data.objects) if (ids.includes(item.id)) { delete item.textStrokeColor; delete item.textStrokeWidth; } });
      } else showNotice("Text always shows its letters, so its fill can't be None: choose a colour instead.");
      if (!drawingIds().length) return;
    }
    applyDrawStyle(activeBox === "fill" ? { fillColor: null } : { strokeColor: null });
  };
  // Selecting a drawing loads its colours into the boxes, and its stroke into the Pencil Stroke panel.
  useEffect(() => {
    if (colourItem?.type !== "drawing") return;
    loadDrawingPanels(colourItem);
  }, [colourItem?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // Its stroke shape, cap and corner also after undo / redo changes them.
  const selectedStrokeKey = colourItem?.type === "drawing" && !colourItem.brushKind ? `${colourItem.strokeProfile || "uniform"}|${capOf(colourItem)}|${joinOf(colourItem)}` : "";
  useEffect(() => {
    if (!selectedStrokeKey || !colourItem) return;
    setDrawProfile(colourItem.strokeProfile || "uniform");
    setDrawCap(capOf(colourItem));
    setDrawCorner(joinOf(colourItem));
  }, [selectedStrokeKey]); // eslint-disable-line react-hooks/exhaustive-deps
  // A selected Circle-tool oval shows its options in the Circle panel (also after undo / redo changes them).
  const selectedOvalKey = colourItem?.type === "drawing" && colourItem.oval ? `${colourItem.oval.start}|${colourItem.oval.end}|${colourItem.oval.inner}|${colourItem.oval.close}` : "";
  useEffect(() => {
    if (!selectedOvalKey || !colourItem?.oval) return;
    const { start, end, inner, close } = colourItem.oval;
    setOvalOptions({ start, end, inner, close });
  }, [selectedOvalKey]); // eslint-disable-line react-hooks/exhaustive-deps
  // A selected Rectangle-tool rectangle shows its corners in the Rectangle panel (also after undo / redo).
  const selectedRectKey = colourItem?.type === "drawing" && colourItem.rect ? `${colourItem.rect.radii.join(",")}|${colourItem.rect.locked}` : "";
  useEffect(() => {
    if (!selectedRectKey || !colourItem?.rect) return;
    setRectOptions({ radii: [...colourItem.rect.radii] as RectOptions["radii"], locked: colourItem.rect.locked });
  }, [selectedRectKey]); // eslint-disable-line react-hooks/exhaustive-deps
  // A selected Polygon / Star / Rectangle Grid shows its options in its panel (also after undo / redo).
  const selectedShapeKey = colourItem?.type === "drawing" ? JSON.stringify([colourItem.polygon?.sides, colourItem.star?.points, colourItem.star?.inner, colourItem.grid?.rows, colourItem.grid?.cols]) : "";
  useEffect(() => {
    if (colourItem?.type !== "drawing") return;
    if (colourItem.polygon) setPolygonOptions({ sides: colourItem.polygon.sides });
    if (colourItem.star) setStarOptions({ points: colourItem.star.points, inner: colourItem.star.inner });
    if (colourItem.grid) setGridOptions({ rows: colourItem.grid.rows, cols: colourItem.grid.cols });
  }, [selectedShapeKey]); // eslint-disable-line react-hooks/exhaustive-deps
  // ⇄ / Shift+X: a character's fill colour and outline colour trade places.
  const swapBoxColours = () => {
    if (fillStrokeUsesDraw) { applyDrawStyle({ fillColor: drawStyle.strokeColor, strokeColor: drawStyle.fillColor }); return; }
    if (boxState.kind !== "character" || !boxState.fillOriginal || !boxState.strokeOriginal || !boxState.fill || !boxState.stroke) return;
    const { fillOriginal, strokeOriginal } = boxState;
    const fill = boxState.fillNone ? "none" : boxState.fill, stroke = boxState.strokeNone ? "none" : boxState.stroke;
    mutateSelected((item) => { item.colorReplacements = withBoxRule(withBoxRule(item.colorReplacements || [], fillOriginal, "fill", stroke), strokeOriginal, "stroke", fill); });
  };
  swapBoxColoursRef.current = swapBoxColours;
  /** A click on the rail's Fill / Stroke: the square or the ring becomes the active box (double-click: its colour picker); the arrow swaps. */
  const fillStrokeRailClick = (event?: React.MouseEvent<HTMLButtonElement>) => {
    const part = (event?.target as Element | null)?.closest?.("[data-fs]")?.getAttribute("data-fs");
    if (part === "swap") { swapBoxColours(); return; }
    if (part !== "fill" && part !== "stroke") return;
    setActiveBox(part);
    if ((event?.detail || 0) < 2) return;
    if (fillStrokeUsesDraw) setDrawPicker(part);
    else openFillStroke(part);
  };
  drawModeRef.current = drawMode;
  defaultDrawColoursRef.current = defaultDrawColours;
  noneInActiveBoxRef.current = noneInActiveBox;
  // Eyedropper on a character: the original colour under the pointer goes into the active box.
  const pickBoxColour = (clientX: number, clientY: number) => {
    setBoxPicking(false);
    setActiveTool("select");
    if (colourItem?.type !== "character") return;
    const swapped = swapPlayerAt(colourItem.id, clientX, clientY);
    if (swapped) {
      const swappedId = colourItem.id;
      setBoxPicks((previous) => ({ ...(previous?.objectId === swappedId && previous.scope === boxScope ? previous : {}), objectId: swappedId, scope: boxScope, [activeBox]: swapped.original }));
      return;
    }
    const frame = colourFrameOf(colourItem.id);
    const rect = frame?.getBoundingClientRect();
    if (!frame || !rect || rect.width <= 0 || rect.height <= 0) return;
    try {
      const colorAt = (frame.contentWindow as (Window & { cbColorAt?: (x: number, y: number, scope: string) => { picked: string; original: string } | null }) | null)?.cbColorAt;
      const point = playerPointOf(frame, rect, clientX, clientY);
      const at = (scope: string) => (typeof colorAt === "function" ? colorAt(point.x, point.y, scope) : null);
      // Inside a pose the pipette reads whatever is under the pointer (a piece picked there only says where the colour is kept).
      const result = symbolView ? at("") : at(boxScope === "*" ? "" : boxScope);
      const original = normalizeHex(result?.original);
      if (!original) { showNotice("No character colour there. Click on the character's artwork."); return; }
      const objectId = colourItem.id;
      setBoxPicks((previous) => ({ ...(previous?.objectId === objectId && previous.scope === boxScope ? previous : {}), objectId, scope: boxScope, [activeBox]: original }));
    } catch { /* player not reachable */ }
  };

  // ---- Colour Dropper (i), Illustrator's Eyedropper (lib/eyedropper). The look is read from the object clicked itself (never
  // from pixels): the top-most thing painted under the tip (locked ones too, hidden ones not); pictures and characters give the
  // colour seen there. It is put onto the selected objects (one undo step) without selecting the one clicked; the tool stays on.
  //   click            : the selection takes the look clicked; with nothing selected it becomes the Fill / Stroke of the next drawings.
  //   Shift+click      : only the colour seen at the tip, into the active Fill or Stroke box (of the selection, or of the next drawings).
  //   Option+click     : the look picked last goes onto the object clicked (not selected first); again and again.
  //   Shift+Option+click: the selection gets only what it has none of (a fill, a stroke, an outline) from the object clicked.
  // A selected character keeps its own way (the colour of its artwork goes into the Fill / Stroke box); inside a pose see dropInPose.
  const [dropperPrefs, setDropperPrefs] = useState<DropperPrefs>(DROPPER_DEFAULTS);
  useEffect(() => {
    try { setDropperPrefs(normalizeDropperPrefs(JSON.parse(window.localStorage.getItem(DROPPER_PREFS_KEY) || "null"))); } catch { /* defaults */ }
  }, []);
  const dropperPrefsRef = useRef(dropperPrefs);
  dropperPrefsRef.current = dropperPrefs;
  const saveDropperPrefs = (prefs: DropperPrefs) => {
    setDropperPrefs(prefs);
    try { window.localStorage.setItem(DROPPER_PREFS_KEY, JSON.stringify(prefs)); } catch { /* not kept */ }
  };
  /** The look picked up last (Option+click puts it on what is clicked). */
  const loadedLookRef = useRef<Appearance | null>(null);
  const nameOf = (item: EditorObject) => `“${(item.type === "text" ? item.text || item.name : item.name || "object").slice(0, 24)}”`;
  /** The object the dropper's tip is on: what the engine paints there, else (engine off) a text layer under it. */
  const dropperSourceAt = (clientX: number, clientY: number): EditorObject | null => {
    const objects = draftRef.current?.objects || [];
    const id = stageViewRef.current?.objectAt?.(clientX, clientY);
    if (id === undefined) return textLayerAt(clientX, clientY);
    return id ? objects.find((item) => item.id === id && !item.hidden) || null : null;
  };
  /** The character's own colour under the pointer: its original (what rules match) and what it shows now. */
  const characterColourAt = (objectId: string, clientX: number, clientY: number, scope = "") => {
    const swapped = swapPlayerAt(objectId, clientX, clientY);
    if (swapped) return { original: swapped.original, current: swapped.current };
    const frame = colourFrameOf(objectId);
    const rect = frame?.getBoundingClientRect();
    if (!frame || !rect || rect.width <= 0 || clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom) return null;
    try {
      const colorAt = (frame.contentWindow as (Window & { cbColorAt?: (x: number, y: number, scope: string) => { picked: string; original: string } | null }) | null)?.cbColorAt;
      const point = playerPointOf(frame, rect, clientX, clientY);
      const hit = typeof colorAt === "function" ? colorAt(point.x, point.y, scope) : null;
      const original = normalizeHex(hit?.original);
      return original ? { original, current: normalizeHex(hit?.picked) || original } : null;
    } catch { return null; }
  };
  /** What an original colour of a character shows as now, and its outline colour (Light/Dark's Include Stroke finds it). */
  const characterRelatives = (objectId: string, original: string) => {
    try {
      const player = colourFrameOf(objectId)?.contentWindow as (Window & { cbColorRelatives?: (hex: string, scope: string) => { strokes: string[] }; cbColorPalette?: (scope: string) => { color: string; current: string }[] }) | null | undefined;
      const outline = normalizeHex(player?.cbColorRelatives?.(original, "")?.strokes?.[0]);
      const palette = player?.cbColorPalette?.("") || [];
      const now = (hex: string) => normalizeHex(palette.find((entry) => entry.color === hex)?.current) || hex;
      return { outline: outline ? now(outline) : null };
    } catch { return { outline: null }; }
  };
  /** The Fill / Stroke panels and the Pencil / Brush Stroke panels show a drawing's look (selecting one, or after the dropper changed it). */
  const loadDrawingPanels = (item: EditorObject) => {
    setDrawStyle((style) => ({ ...style, fillColor: item.fillColor || null, strokeColor: !item.strokeColor || item.strokeColor === "none" ? null : item.strokeColor, strokeWidth: item.strokeWidth ?? style.strokeWidth }));
    const profile = item.strokeProfile || "uniform";
    setDrawProfile(profile);
    if (!item.brushKind) { setDrawCap(capOf(item)); setDrawCorner(joinOf(item)); }
    setDrawArrows({ start: item.arrowStart || "none", end: item.arrowEnd || "none" });
    const brushKind = item.brushKind;
    if (brushKind) {
      // A brushed line: its brush (the chosen one when it is that kind, else the first of that kind), tip and weight.
      setBrushPrefs((prefs) => {
        const own = prefs.list.find((entry) => entry.id === prefs.selected && entry.kind === brushKind) || prefs.list.find((entry) => entry.kind === brushKind);
        return { ...prefs, selected: own ? own.id : prefs.selected, tip: item.brushTip || prefs.tip };
      });
      if (item.strokeWidth) setBrushWeight(item.strokeWidth);
    }
    setDrawDash((dash) => (item.strokeDash != null
      ? { on: true, dash: item.strokeDash, gap: item.strokeGap || 0, dash2: item.strokeDash2 || 0, gap2: item.strokeGap2 || 0 }
      : { ...dash, on: false }));
  };
  /** A look becomes the Fill / Stroke and stroke settings of the next drawings (click with nothing selected). */
  const loadLookAsDrawStyle = (look: Appearance) => {
    const probe = { id: "", type: "drawing", x: 0, y: 0, strokeColor: drawStyle.strokeColor || "none", strokeWidth: drawStyle.strokeWidth,
      fillColor: drawStyle.fillColor || undefined, strokeProfile: drawProfile === "uniform" ? undefined : drawProfile, strokeCap: drawCap || "butt", strokeJoin: drawCorner,
      arrowStart: drawArrows.start === "none" ? undefined : drawArrows.start, arrowEnd: drawArrows.end === "none" ? undefined : drawArrows.end,
      ...(drawDash.on ? { strokeDash: drawDash.dash, strokeGap: drawDash.gap, strokeDash2: drawDash.dash2, strokeGap2: drawDash.gap2 } : {}) } as EditorObject;
    applyAppearance(probe, look, dropperPrefsRef.current.applies);
    loadDrawingPanels(probe);
  };
  /** Rules "original → hex" on a character for its whole artwork (Option+click onto a character that is not being edited). */
  const withWholeRule = (rules: ColorReplacement[], original: string, hex: string) => [
    ...rules.filter((rule) => !(rule.from === original && rule.scope === "*" && rule.target === "fill" && rule.match === "exact")),
    ...(hex === original ? [] : [{ id: `drop-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, from: original, to: hex, target: "fill" as const, scope: "*", match: "exact" as const }]),
  ];

  /** Puts a look onto these objects as one undo step; answers how many changed (none: no undo step). */
  const applyLookTo = (ids: string[], change: (item: EditorObject) => boolean) => {
    const objects = draftRef.current?.objects || [];
    const changed = ids.filter((id) => {
      const item = objects.find((object) => object.id === id);
      return item ? change(JSON.parse(JSON.stringify(item)) as EditorObject) : false;
    });
    if (!changed.length) return 0;
    mutate((data) => { for (const item of data.objects) if (changed.includes(item.id)) change(item); });
    // The panels show the look now on the first drawing changed.
    const first = objects.find((item) => item.id === changed[0] && item.type === "drawing");
    if (first) { const copy = JSON.parse(JSON.stringify(first)) as EditorObject; change(copy); loadDrawingPanels(copy); }
    return changed.length;
  };

  /** One colour (Shift+click, Pick from screen) into the active Fill or Stroke box: of the selection, else of the next drawings. */
  const colourIntoActiveBox = (hex: string) => {
    const objects = draftRef.current?.objects || [];
    const targets = selectedIdsRef.current.map((id) => objects.find((item) => item.id === id)).filter((item): item is EditorObject => Boolean(item) && !item!.locked);
    if ((targets.length === 1 && targets[0].type === "character") || (symbolView && !targets.length)) { if (boxState[activeBox]) applyBoxColour(activeBox, hex); return; }
    const takers = targets.filter(takesAppearance);
    if (takers.length) { applyLookTo(takers.map((item) => item.id), (item) => applyColour(item, hex, activeBox, dropperPrefsRef.current.applies)); return; }
    if (!targets.length) applyDrawStyle(activeBox === "fill" ? { fillColor: hex } : { strokeColor: hex });
  };

  const dropColour = async (clientX: number, clientY: number, keys: { altKey: boolean; shiftKey: boolean } = { altKey: false, shiftKey: false }) => {
    const prefs = dropperPrefsRef.current;
    // The colour seen at the tip, read from the scene drawn at the playhead (never the selection box, handles or guides).
    const sample = () => sampleSeen(clientX, clientY);
    const objects = draftRef.current?.objects || [];
    // Stepped into a character's pose, the character itself is what the colour is picked from and goes to (nothing is selected in the scene then).
    const poseCharacter = symbolView ? objects.find((item) => item.id === symbolView.objectId && item.type === "character" && !item.locked) : undefined;
    if (poseCharacter) { await dropInPose(poseCharacter, clientX, clientY, keys); return; }
    const source = dropperSourceAt(clientX, clientY);
    const targets = selectedIdsRef.current.map((id) => objects.find((item) => item.id === id)).filter((item): item is EditorObject => Boolean(item) && !item!.locked && item!.id !== source?.id);
    const lookOf = async (item: EditorObject | null): Promise<Appearance | null> => {
      // The empty canvas: its colour as the fill, and no stroke.
      if (!item) {
        const hex = await sample();
        return hex ? { ...colourAppearance(hex, prefs.picks), ...(prefs.picks.strokeColour ? { stroke: null } : {}) } : null;
      }
      if (readsAppearance(item)) return readAppearance(item, prefs.picks);
      if (item.type === "character") {
        const own = characterColourAt(item.id, clientX, clientY);
        if (own) {
          const look = colourAppearance(own.current, prefs.picks);
          // Its outline comes with it; a colour without one gives no stroke (as clicked).
          return prefs.picks.strokeColour ? { ...look, stroke: characterRelatives(item.id, own.original).outline } : look;
        }
      }
      const hex = await sample();
      return hex ? colourAppearance(hex, prefs.picks) : null;
    };

    // Option+click: the look picked last onto the object clicked.
    if (keys.altKey && !keys.shiftKey) {
      const look = loadedLookRef.current;
      if (!look) { showNotice("Click an object first to pick up its look, then Option+click to put it on others."); return; }
      if (!source || source.locked) { if (source?.locked) showNotice(`${nameOf(source)} is locked.`); return; }
      if (source.type === "character") {
        const own = characterColourAt(source.id, clientX, clientY);
        if (!own || !look.fill || !prefs.applies.fill) return;
        mutate((data) => { const item = data.objects.find((object) => object.id === source.id); if (item) item.colorReplacements = withWholeRule(item.colorReplacements || [], own.original, look.fill!); });
        return;
      }
      if (!takesAppearance(source)) return;
      applyLookTo([source.id], (item) => applyAppearance(item, look, prefs.applies));
      return;
    }

    // Shift+click: the colour seen at the tip only, into the active box.
    if (keys.shiftKey && !keys.altKey) {
      const hex = await sample();
      if (hex) colourIntoActiveBox(hex);
      return;
    }

    // Shift+Option+click: only what the selection has none of.
    if (keys.shiftKey && keys.altKey) {
      const look = await lookOf(source);
      const takers = targets.filter(takesAppearance);
      if (!look || !takers.length) { if (!takers.length) showNotice("Select drawings or text first: Shift+Option+click adds the fill or stroke they have none of."); return; }
      const count = applyLookTo(takers.map((item) => item.id), (item) => applyAppearance(item, look, prefs.applies, "add"));
      if (!count) showNotice("Nothing to add: the selection already has a fill and a stroke.");
      return;
    }

    // Click: a selected character takes a colour of its own artwork into the Fill / Stroke box, or the colour clicked elsewhere.
    if (targets.length === 1 && targets[0].type === "character") {
      const character = targets[0];
      const swapped = swapPlayerAt(character.id, clientX, clientY);
      if (swapped) {
        setBoxPicks((previous) => ({ ...(previous?.objectId === character.id && previous.scope === boxScope ? previous : {}), objectId: character.id, scope: boxScope, [activeBox]: swapped.original }));
        showNotice(`${activeBox === "fill" ? "Fill" : "Stroke"} box: ${swapped.original}. Fill/Stroke (<) changes it.`);
        return;
      }
      if (source?.id === character.id) {
        // The colour comes from the part being edited when the click is on it, else from anything of the character (the box keeps it for the part).
        const original = (boxScope !== "*" ? characterColourAt(character.id, clientX, clientY, boxScope)?.original : "") || characterColourAt(character.id, clientX, clientY)?.original;
        if (original) {
          setBoxPicks((previous) => ({ ...(previous?.objectId === character.id && previous.scope === boxScope ? previous : {}), objectId: character.id, scope: boxScope, [activeBox]: original }));
          showNotice(`${activeBox === "fill" ? "Fill" : "Stroke"} box: ${original}. Fill/Stroke (<) changes it.`);
          return;
        }
      }
      const look = await lookOf(source);
      if (look) loadedLookRef.current = look;
      const hex = look?.fill || (await sample());
      if (hex && boxState[activeBox]) applyBoxColour(activeBox, hex);
      else showNotice("Click one of the character's colours to choose it.");
      return;
    }
    const look = await lookOf(source);
    if (!look) return;
    loadedLookRef.current = look;
    const takers = targets.filter(takesAppearance);
    if (takers.length) {
      const count = applyLookTo(takers.map((item) => item.id), (item) => applyAppearance(item, look, prefs.applies));
      if (count) showNotice(`Copied the look of ${source ? nameOf(source) : "the canvas"} onto ${count === 1 && takers.length === 1 ? nameOf(takers[0]) : `${count} objects`}.`);
      return;
    }
    if (targets.length) { showNotice("The Colour Dropper copies onto drawings, text and pictures (a character: select it alone)."); return; }
    // Nothing selected: the look becomes the Fill / Stroke of the next drawings (Illustrator).
    loadLookAsDrawStyle(look);
    showNotice(`Picked up the look of ${source ? nameOf(source) : "the canvas"}: the next drawings use it. Option+click puts it on others.`);
  };

  /**
   * Inside a pose (the character's own artwork; colours change through its colour rules, as the Fill / Stroke box does):
   *   click on the picked part, or with nothing picked: that colour goes into the Fill / Stroke box (what Fill/Stroke then changes);
   *   click elsewhere with a part picked: the part's Fill and Stroke take the colour clicked and its outline (one undo step);
   *   Shift+click: only the colour seen, into the active box; Option+click on the picked part (or, with nothing picked, anywhere):
   *   the colour there becomes the fill picked up last.
   */
  const dropInPose = async (character: EditorObject, clientX: number, clientY: number, keys: { altKey: boolean; shiftKey: boolean }) => {
    const prefs = dropperPrefsRef.current;
    const scoped = boxScope !== "*";
    const onPart = scoped ? characterColourAt(character.id, clientX, clientY, boxScope) : null;
    const anywhere = characterColourAt(character.id, clientX, clientY);
    const choose = (original: string) => {
      setBoxPicks((previous) => ({ ...(previous?.objectId === character.id && previous.scope === boxScope ? previous : {}), objectId: character.id, scope: boxScope, [activeBox]: original }));
      showNotice(`${activeBox === "fill" ? "Fill" : "Stroke"} box: ${original}. Fill/Stroke (<) changes it.`);
    };
    // Off the character's own colours (the stage, the grey around it, a picture, another layer): the colour seen there.
    const seenHex = anywhere ? null : await sampleSeen(clientX, clientY);
    if (anywhere) {
      const look = colourAppearance(anywhere.current, prefs.picks);
      const outline = characterRelatives(character.id, anywhere.original).outline;
      if (!keys.altKey) loadedLookRef.current = outline && prefs.picks.strokeColour ? { ...look, stroke: outline } : look;
    } else if (seenHex && !keys.altKey) loadedLookRef.current = { ...colourAppearance(seenHex, prefs.picks), ...(prefs.picks.strokeColour ? { stroke: null } : {}) };
    // Drawn shapes picked in the pose (Illustrator): a click puts the colour there on them, in the Fill or the Stroke (the active box).
    const shapesPicked = nativePoseOpenRef.current ? nativeTransformRef.current?.shapes?.() || 0 : 0;
    if (!keys.altKey && !keys.shiftKey && shapesPicked) {
      const hex = anywhere?.current || seenHex;
      if (hex && nativeTransformRef.current?.paintShapes?.(hex, activeBox)) showNotice(`${activeBox === "fill" ? "Fill" : "Stroke"} of the picked drawing${shapesPicked > 1 ? "s" : ""}: ${hex}.`);
      return;
    }
    if (keys.altKey && !keys.shiftKey) {
      const look = loadedLookRef.current;
      const hit = scoped ? onPart : anywhere;
      if (!look?.fill) { showNotice("Click a colour first to pick it up, then Option+click to put it on."); return; }
      if (!hit) { if (scoped) showNotice("Option+click works on the picked part (pick nothing to work on the whole character)."); return; }
      if (prefs.applies.fill) mutateColour((item) => { item.colorReplacements = withBoxRule(item.colorReplacements || [], hit.original, "both", look.fill!); });
      return;
    }
    if (keys.shiftKey && !keys.altKey) {
      if (!scoped && anywhere) { choose(anywhere.original); return; }
      const hex = anywhere?.current || seenHex;
      if (hex && boxState[activeBox]) applyBoxColour(activeBox, hex);
      return;
    }
    if (!scoped || onPart) {
      const original = (onPart || anywhere)?.original;
      if (original) choose(original);
      else if (seenHex) {
        // Not the character: the colour goes into the Fill / Stroke box of the next drawings (Pen, Brush, shapes) made here.
        applyDrawStyle(activeBox === "fill" ? { fillColor: seenHex } : { strokeColor: seenHex });
        showNotice(`${activeBox === "fill" ? "Fill" : "Stroke"} box: ${seenHex}. The next drawings use it.`);
      }
      return;
    }
    if (!anywhere && !seenHex) return;
    // A part picked, a colour elsewhere clicked: the part's main fill and outline take it (one undo step).
    const look = loadedLookRef.current!;
    const fillOriginal = boxState.fillOriginal, strokeOriginal = boxState.strokeOriginal;
    const fillHex = prefs.applies.fill && fillOriginal ? look.fill : null;
    const strokeHex = prefs.applies.strokeColour && strokeOriginal && strokeOriginal !== fillOriginal ? look.stroke : null;
    if (!fillHex && !strokeHex) return;
    mutateColour((item) => {
      let rules = item.colorReplacements || [];
      if (fillHex) rules = withBoxRule(rules, fillOriginal!, "fill", fillHex);
      if (strokeHex) rules = withBoxRule(rules, strokeOriginal!, "stroke", strokeHex);
      item.colorReplacements = rules;
    });
    showNotice(`The part now uses ${fillHex || ""}${fillHex && strokeHex ? " with outline " : ""}${strokeHex || ""}.`);
  };
  // ---- Paint Bucket (K). The Fill colour (Shift: the Stroke colour, onto a line) goes onto what is clicked:
  //   a character: a colour rule for the colour clicked, in the symbol it is drawn in ("Fill colour within symbol": every use of that symbol,
  //   as Animate changes a symbol everywhere) or only where it was clicked ("Fill in current selection": that part, through its instance names);
  //   a drawing: its fill (Shift: its line); a closed drawing with no fill clicked inside: it gets the fill; an empty area that lines close in:
  //   a new filled drawing just under them. Inside a pose the pose editor does it (NativePoseEditor's stageTool "bucket").
  const bucketAt = (clientX: number, clientY: number, shift: boolean) => {
    const hex = shift ? drawStyle.strokeColor : drawStyle.fillColor;
    if (!hex) { showNotice(shift ? "The Stroke is None: choose a Stroke colour first." : "The Fill is None: choose a Fill colour first."); return; }
    const objects = draftRef.current?.objects || [];
    const source = dropperSourceAt(clientX, clientY);
    if (source?.locked) { showNotice(`${nameOf(source)} is locked.`); return; }
    if (source?.type === "character") {
      const frame = colourFrameOf(source.id), rect = frame?.getBoundingClientRect();
      let hit: ColourHit | null = null;
      try {
        const colourAt = (frame?.contentWindow as (Window & { cbColorAt?: (x: number, y: number, scope: string) => ColourHit | null }) | null)?.cbColorAt;
        if (frame && rect && rect.width > 0 && typeof colourAt === "function") { const point = playerPointOf(frame, rect, clientX, clientY); hit = colourAt(point.x, point.y, ""); }
      } catch { hit = null; }
      const original = normalizeHex(hit?.original);
      if (!hit || !original) { showNotice("No colour of the character there."); return; }
      if (!shift && hit.stroke) { showNotice("That is a line: Shift+click colours a line with the Stroke colour."); return; }
      if (shift && !hit.stroke) { showNotice("Shift+click colours lines: click the line itself, or click without Shift to fill."); return; }
      const scope = bucketWithin === "symbol" ? (hit.symbol ? `#${hit.symbol}` : "*") : (hit.part || hit.path || "*");
      const target = shift ? "stroke" as const : "fill" as const;
      mutate((data) => {
        const item = data.objects.find((object) => object.id === source.id);
        if (!item) return;
        const rules = (item.colorReplacements || []).filter((rule) => !(rule.from === original && rule.scope === scope && rule.target === target && rule.match === "exact"));
        item.colorReplacements = hex === original ? rules : [...rules, { id: `bucket-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, from: original, to: hex, target, scope, match: "exact" as const }];
      });
      showNotice(`${shift ? "Line" : "Fill"} ${original} → ${hex}, ${bucketWithin === "symbol" ? "everywhere that symbol is used" : "in this part only"}.`);
      return;
    }
    if (source?.type === "drawing") {
      mutate((data) => { const item = data.objects.find((object) => object.id === source.id); if (item) { if (shift) item.strokeColor = hex; else item.fillColor = hex; } });
      return;
    }
    if (shift) { showNotice("Shift+click a line to colour it with the Stroke colour."); return; }
    const world = stageViewRef.current?.toWorld?.(clientX, clientY), edge = stageViewRef.current?.toWorld?.(clientX + 1, clientY);
    if (!world || !edge) return;
    const drawings = [...objects].reverse().filter((item) => item.type === "drawing" && !item.hidden && item.paths?.length && inLayerSpan(item, playhead));
    const shown = (item: EditorObject) => ({ ...item, ...resolveObjectTransformAtTime(item, playhead) }) as EditorObject;
    // A closed drawing clicked inside: it is filled (top-most first).
    const probe = document.createElement("canvas").getContext("2d");
    for (const item of drawings) {
      const local = worldToDrawing(shown(item), world);
      if (!probe || !item.paths!.some((path) => path.closed && probe.isPointInPath(new Path2D(pathD(path)), local.x, local.y))) continue;
      if (item.locked) { showNotice(`${nameOf(item)} is locked.`); return; }
      mutate((data) => { const target = data.objects.find((object) => object.id === item.id); if (target) target.fillColor = hex; });
      return;
    }
    // An empty area the drawings' lines close in: a new filled drawing, just under the lines round it.
    let box: { x0: number; y0: number; x1: number; y1: number } | null = null;
    const corners = (item: EditorObject) => {
      const b = pathsBounds(item.paths || []), pad = Number(item.strokeWidth || 0);
      return [[b.minX - pad, b.minY - pad], [b.maxX + pad, b.minY - pad], [b.maxX + pad, b.maxY + pad], [b.minX - pad, b.maxY + pad]].map(([x, y]) => drawingToWorld(shown(item), { x, y }));
    };
    for (const item of drawings) for (const p of corners(item)) box = box ? { x0: Math.min(box.x0, p.x), y0: Math.min(box.y0, p.y), x1: Math.max(box.x1, p.x), y1: Math.max(box.y1, p.y) } : { x0: p.x, y0: p.y, x1: p.x, y1: p.y };
    const region = box && enclosedRegion((ctx) => {
      ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.strokeStyle = "#000"; ctx.fillStyle = "#000";
      for (const item of drawings) {
        const at = shown(item), o = drawingToWorld(at, { x: 0, y: 0 }), ux = drawingToWorld(at, { x: 1, y: 0 }), uy = drawingToWorld(at, { x: 0, y: 1 });
        ctx.save();
        ctx.transform(ux.x - o.x, ux.y - o.y, uy.x - o.x, uy.y - o.y, o.x, o.y);
        ctx.lineWidth = Math.max(Number(item.strokeWidth || 0), 0.5);
        for (const path of item.paths || []) {
          const shape = new Path2D(pathD(path));
          if (item.fillColor && item.fillColor !== "none" && path.closed) ctx.fill(shape);
          if (item.strokeColor && item.strokeColor !== "none") ctx.stroke(shape);
        }
        ctx.restore();
      }
    }, box, world, Math.hypot(edge.x - world.x, edge.y - world.y));
    if (!region) { showNotice("Nothing to fill there: click inside a drawing, or an area its lines close in."); return; }
    // Under the lowest drawing whose box holds the click (the lines round the area), on its layer row.
    const holders = drawings.filter((item) => { const c = corners(item); const xs = c.map((p) => p.x), ys = c.map((p) => p.y); return world.x >= Math.min(...xs) && world.x <= Math.max(...xs) && world.y >= Math.min(...ys) && world.y <= Math.max(...ys); });
    const under = holders[holders.length - 1];
    const stamp = Date.now();
    const made = makeDrawing(region.map((p) => ({ x: p.x, y: p.y, inX: p.x, inY: p.y, outX: p.x, outY: p.y })), true, `bucket-${stamp}`, "Fill", { strokeColor: "none", strokeWidth: 0, fillColor: hex });
    if (under) {
      if (under.layer) { made.layer = under.layer; made.layerName = under.layerName; }
      made.startTime = under.startTime;
      if (under.actionDurationMs) made.actionDurationMs = under.actionDurationMs;
    } else made.startTime = playhead;
    mutate((data) => {
      const index = under ? data.objects.findIndex((object) => object.id === under.id) : data.objects.length;
      data.objects.splice(Math.max(0, index), 0, made);
    });
    showNotice("Filled the area the lines close in.");
  };
  /** The colour seen at a screen point: as the scene engine paints it, else (engine off) from the scene drawn for colour pickers. */
  const sampleSeen = async (clientX: number, clientY: number) => {
    const size = dropperPrefsRef.current.sample;
    const seen = stageViewRef.current?.colourAt?.(clientX, clientY, size);
    return normalizeHex((seen === undefined ? await sampleStageColour(clientX, clientY, size) : seen) || "");
  };

  // ---- Fill/Stroke (<): text → its colour with Include Stroke / Shadow; a character → the colour in its
  // Fill / Stroke box; a picture → its fill; nothing selected → the stage background.
  const openFillStroke = (boxArg?: "fill" | "stroke") => {
    if (drawMode) { const box = boxArg || activeBox; setActiveBox(box); setDrawPicker(box); return; }
    if (editingTextRef.current || selected?.type === "text") { setTextFillStrokeOpen(true); return; }
    if (boxState.kind === "none") { showNotice("Fill/Stroke works on text, characters, pictures and the stage background."); return; }
    const box = boxArg && boxState[boxArg] ? boxArg : boxState[activeBox] ? activeBox : "fill";
    if (!boxState[box]) { showNotice("Choose one of the character's colours first: Colour Dropper (i), then click it."); return; }
    setActiveBox(box);
    setBoxPicker(box);
  };

  // ---- Adjust colour (⌘J). Opening keeps each layer's colours as they are (`base`) and, for a
  // character, its palette (every original colour and what it shows now). Preview writes the result
  // over the base without an undo step; Create writes it once (one undo step); Cancel puts it back.
  type AdjustState = NonNullable<typeof adjust>;
  const openAdjust = () => {
    const objects = draftRef.current?.objects || [];
    const ids = selectedIdsRef.current.length ? selectedIdsRef.current : poseOwnerId ? [poseOwnerId] : [];
    const items = ids.map((id) => objects.find((item) => item.id === id))
      .filter((item): item is EditorObject => Boolean(item) && !item!.locked && (item!.type === "character" || item!.type === "text"));
    if (!items.length) { showNotice("Select a character or a text layer to adjust its colours."); return; }
    const scope = items.length === 1 ? activeCharacterPart || poseColourScope || "*" : "*";
    const base: AdjustState["base"] = {};
    const palettes: AdjustState["palettes"] = {};
    for (const item of items) {
      base[item.id] = { colorReplacements: item.colorReplacements?.map((rule) => ({ ...rule })), fillColor: item.fillColor, textStrokeColor: item.textStrokeColor, textShadowColor: item.textShadowColor };
      if (item.type !== "character") continue;
      try {
        const list = (colourFrameOf(item.id)?.contentWindow as (Window & { cbColorPalette?: (scope: string) => AdjustState["palettes"][string]["entries"] }) | null | undefined)?.cbColorPalette?.(scope === "*" ? "" : scope);
        // Swapped-in parts are drawn by their own players: their colours join the palette (whole character), or are the palette (that part).
        const swapEntries: NonNullable<typeof list> = [];
        for (const frame of Array.from(document.querySelectorAll<HTMLIFrameElement>("iframe.cb-part-replacement-source-frame"))) {
          try {
            const query = new URL(frame.src, window.location.href).searchParams;
            if (query.get("objectId") !== item.id || (scope !== "*" && query.get("partKey") !== scope)) continue;
            swapEntries.push(...(((frame.contentWindow as SwapColourPlayer | null)?.cbColorPalette?.() || []) as NonNullable<typeof list>));
          } catch { /* skipped */ }
        }
        const merged = [...(Array.isArray(list) ? list : [])];
        for (const entry of swapEntries) if (!merged.some((known) => known.color === entry.color)) merged.push(entry);
        if (merged.length) palettes[item.id] = { scope, entries: merged.map((entry) => ({ ...entry })) };
      } catch { /* player not reachable */ }
    }
    if (items.every((item) => item.type === "character" && !palettes[item.id])) { showNotice("The character is still loading. Try again in a moment."); return; }
    const label = items.length > 1 ? `${items.length} layers` : scope.startsWith("@") ? `${items[0].name} · ${scope.includes("+") ? `${scope.split("+").length} parts` : symbolLevelNow?.data.layers.find((layer) => (layer.props || []).includes(scope.split("/").pop() || ""))?.name || "part"}` : scope !== "*" ? `${items[0].name} · ${partLabel(items[0], scope)}` : items[0].type === "text" ? (items[0].text || items[0].name || "Text").slice(0, 32) : items[0].name;
    setAdjust({ ids: items.map((item) => item.id), label, hasShadow: items.some((item) => item.type === "text"), base, palettes });
  };
  const adjustPatches = (state: AdjustState, settings: AdjustSettings) => {
    const patches: Record<string, Partial<EditorObject>> = {};
    if (isIdentity(settings)) return patches;
    for (const id of state.ids) {
      const base = state.base[id];
      const palette = state.palettes[id];
      if (palette) {
        const target: ColorReplacement["target"] | null = settings.fill && settings.stroke ? "both" : settings.fill ? "fill" : settings.stroke ? "stroke" : null;
        if (!target) continue;
        let rules = [...(base.colorReplacements || [])];
        palette.entries.forEach((entry, index) => {
          if (target === "fill" ? !entry.fills : target === "stroke" ? !entry.strokes : !entry.fills && !entry.strokes) return;
          const current = normalizeHex(entry.current) || entry.color;
          const to = adjustHex(current, settings);
          if (to === current) return;
          rules = rules.filter((rule) => !(rule.from === entry.color && rule.scope === palette.scope && rule.target === target && rule.match === "exact"));
          rules.push({ id: `adjust-${Date.now()}-${index}`, from: entry.color, to, target, scope: palette.scope, match: "exact" });
        });
        patches[id] = { colorReplacements: rules };
        continue;
      }
      const patch: Partial<EditorObject> = {};
      if (settings.fill) patch.fillColor = adjustHex(normalizeHex(base.fillColor) || "#ffffff", settings);
      if (settings.stroke && base.textStrokeColor) patch.textStrokeColor = adjustHex(normalizeHex(base.textStrokeColor) || "#000000", settings);
      if (settings.shadow && base.textShadowColor) patch.textShadowColor = adjustHex(normalizeHex(base.textShadowColor) || "#000000", settings);
      patches[id] = patch;
    }
    return patches;
  };
  /** The layers as they were when Adjust colour opened, with `patches` on top; no undo step. */
  const showAdjusted = (state: AdjustState, patches: Record<string, Partial<EditorObject>>) => {
    setDraft((current) => (current ? { ...current, objects: current.objects.map((item) => (state.base[item.id] ? { ...item, ...state.base[item.id], ...patches[item.id] } : item)) } : current));
  };
  const previewAdjust = (settings: AdjustSettings | null) => { if (adjust) showAdjusted(adjust, settings ? adjustPatches(adjust, settings) : {}); };
  const cancelAdjust = () => { if (adjust) showAdjusted(adjust, {}); setAdjust(null); };
  const createAdjust = (settings: AdjustSettings) => {
    if (!adjust) return;
    const patches = adjustPatches(adjust, settings);
    showAdjusted(adjust, {});
    if (Object.keys(patches).length) mutate((data) => { for (const item of data.objects) if (patches[item.id]) Object.assign(item, patches[item.id]); });
    setAdjust(null);
  };

  // Join Strokes (⌘J, Illustrator's Join; the Stroke panel's ☰ › Show options): the selected drawings' open lines become
  // one line, joined at their nearest ends (one open line is closed). The result keeps the top drawing's stroke and
  // fill; drawings left with no lines are removed. One undo step.
  const joinSelectedStrokes = () => {
    const data = draftRef.current;
    const items = drawingIds().map((id) => data?.objects.find((item) => item.id === id)).filter((item): item is EditorObject => Boolean(item));
    if (!data || !items.length) { showNotice("Select the lines to join"); return; }
    const owners = items.filter((item) => (item.paths || []).some((path) => !path.closed));
    if (!owners.length) { showNotice("Join needs open lines: the selected ones are already closed"); return; }
    const target = owners.reduce((top, item) => (data.objects.indexOf(item) > data.objects.indexOf(top) ? item : top));
    const toWorld = (item: EditorObject) => (a: DrawAnchor): DrawAnchor => {
      const p = drawingToWorld(item, a), i = drawingToWorld(item, { x: a.inX, y: a.inY }), o = drawingToWorld(item, { x: a.outX, y: a.outY });
      return { x: p.x, y: p.y, inX: i.x, inY: i.y, outX: o.x, outY: o.y };
    };
    const open = owners.flatMap((item) => (item.paths || []).filter((path) => !path.closed).map((path) => ({ ...path, anchors: path.anchors.map(toWorld(item)) })));
    // Ends closer than about one screen pixel count as touching.
    const joined = joinOpenPaths(open, 1 / Math.max(0.01, canvasFitScale * canvasZoom || 1));
    const toLocal = (a: DrawAnchor): DrawAnchor => {
      const p = worldToDrawing(target, a), i = worldToDrawing(target, { x: a.inX, y: a.inY }), o = worldToDrawing(target, { x: a.outX, y: a.outY });
      return { x: p.x, y: p.y, inX: i.x, inY: i.y, outX: o.x, outY: o.y };
    };
    const ids = new Set(owners.map((item) => item.id));
    mutate((draftData) => {
      const keep: EditorObject[] = [];
      for (const item of draftData.objects) {
        if (!ids.has(item.id)) { keep.push(item); continue; }
        const closed = (item.paths || []).filter((path) => path.closed);
        if (item.id === target.id) {
          const paths = [...closed, { ...joined, anchors: joined.anchors.map(toLocal) }];
          keep.push(recentre({ ...item, paths, ...plainShape }));
        } else if (closed.length) keep.push({ ...item, paths: closed });
      }
      draftData.objects = keep;
    });
    selectObject(target.id);
    showNotice(open.length === 1 ? "Line closed" : `${open.length} lines joined`);
  };
  const joinStrokesRef = useRef(joinSelectedStrokes);
  joinStrokesRef.current = joinSelectedStrokes;

  // Object › Expand… (Illustrator; the Stroke panel's ☰, the Text panel, and a right-click on a drawing or text): lines become
  // filled shapes that look exactly as they did, a fill a shape of its own, text the outlines of its letters (Create Outlines).
  // The new shapes stay on the same layer and keyframe, where the old ones were, and are selected. One undo step.
  const [expandOpen, setExpandOpen] = useState(false);
  const [expandPrefs, setExpandPrefs] = useState<ExpandOptions>({ object: true, fill: true, stroke: true });
  const expandTargets = () => {
    const data = draftRef.current;
    return selectedIdsRef.current.map((id) => data?.objects.find((item) => item.id === id))
      .filter((item): item is EditorObject => Boolean(item && !item.locked && (item.type === "drawing" || (item.type === "text" && String(item.text ?? "").trim()))));
  };
  const hasLine = (item: EditorObject) => item.type === "drawing" && Boolean(item.strokeColor && item.strokeColor !== "none" && Number(item.strokeWidth ?? 1) > 0) && (item.paths || []).some((path) => path.anchors.length >= 2);
  const expandHas = (items: EditorObject[]): ExpandOptions => ({
    object: items.some((item) => item.type === "text"),
    fill: items.some((item) => item.type === "drawing" && Boolean(item.fillColor) && hasLine(item)),
    stroke: items.some((item) => hasLine(item) || (item.type === "text" && Boolean(item.textStrokeColor) && textStrokeWidth(item) > 0)),
  });
  const openExpand = () => {
    const items = expandTargets();
    const has = expandHas(items);
    if (!items.length || !(has.object || has.stroke)) { showNotice(items.length ? "Nothing to expand: the selected drawings have no line" : "Select a drawing with a line, or text, to expand"); return; }
    setExpandOpen(true);
  };
  const openExpandRef = useRef(openExpand);
  openExpandRef.current = openExpand;
  /** A drawing or text turned into a plain drawing: its place, timing, layer and transform kept; its own style left behind. */
  const asShape = (from: EditorObject, id: string, name: string, paths: DrawPath[], style: Partial<EditorObject>): EditorObject => {
    const { x, y, paths: centredPaths } = centred(from, paths);
    const next: EditorObject = { ...from, id, name, type: "drawing", x, y, paths: centredPaths, layer: layerKeyOf(from) };
    for (const key of ["text", "fontFamily", "fontWeight", "fontStyle", "fontUrl", "fontSize", "lineHeight", "letterSpacing", "textAlign", "textShadow", "textShadowColor",
      "textStrokeColor", "textStrokeWidth", "fillColor", "strokeColor", "strokeWidth", "strokeJoin", "strokeCap", "strokeRound", "strokeProfile", "strokeDash", "strokeGap",
      "arrowStart", "arrowEnd", "brushKind", "brushTip", "oval", "rect", "polygon", "star", "grid"] as const) delete (next as Record<string, unknown>)[key];
    return { ...next, strokeColor: "none", strokeWidth: 1, ...style };
  };
  const runExpand = async (options: ExpandOptions) => {
    setExpandOpen(false);
    setExpandPrefs(options);
    const items = expandTargets();
    const has = expandHas(items);
    // Letters from a font on this computer: ask for the fonts while the click still counts as the person's.
    if (options.object && items.some((item) => item.type === "text" && !item.fontUrl)) { try { void prepareLocalFonts()?.catch(() => undefined); } catch { /* not supported */ } }
    const stamp = Date.now();
    let serial = 0;
    const newId = () => `drawing-${stamp}-${serial++}`;
    const replaced = new Map<string, EditorObject[]>();
    const notes: string[] = [];
    for (const item of items) {
      if (item.type === "drawing" && options.stroke && hasLine(item)) {
        const parts = strokeParts(item);
        if (!parts.length) continue;
        const out: EditorObject[] = [];
        if (item.fillColor && (item.paths || []).some((path) => path.closed || !item.oval)) {
          // the fill as a shape of its own (the open arcs of a Circle-tool drawing are not filled)
          out.push(asShape(item, item.id, item.name || "Drawing", (item.paths || []).filter((path) => path.closed || !item.oval), { fillColor: item.fillColor }));
        }
        parts.forEach((part) => {
          out.push(asShape(item, out.length ? newId() : item.id, `${item.name || "Drawing"} stroke`, part.paths,
            { fillColor: part.color, ...(part.opacity < 1 ? { opacity: Number(item.opacity ?? 1) * part.opacity } : {}) }));
        });
        replaced.set(item.id, out);
      } else if (item.type === "text" && options.object) {
        try {
          const { paths, missing } = await textOutlines(item);
          if (!paths.length) { notes.push(`“${item.text}” has no letters to outline`); continue; }
          if (missing.length) notes.push(`not in the font, left out: ${missing.join(" ")}`);
          if (item.textShadowColor || item.textShadow !== false) notes.push("the text's shadow is left out");
          const out: EditorObject[] = [];
          const strokeColour = item.textStrokeColor, width = 2 * textStrokeWidth(item);
          if (strokeColour && width > 0) {
            // The text's outline is drawn under its letters (paint order): so is the shape made of it.
            if (options.stroke && has.stroke) {
              const loops = paths.flatMap((loop) => strokeOutline(loop, { width, cap: "butt", join: "miter", miterLimit: 4 }).flatMap((piece) => orientPiece(piece)));
              out.push(asShape(item, newId(), `${item.name || "Text"} stroke`, loops, { fillColor: strokeColour }));
            } else out.push(asShape(item, newId(), `${item.name || "Text"} stroke`, paths, { strokeColor: strokeColour, strokeWidth: width, strokeJoin: "miter", strokeRound: 0 }));
          }
          out.push(asShape(item, item.id, item.name && item.name !== "Text" ? item.name : String(item.text).slice(0, 24), paths, { fillColor: item.fillColor || "#fff" }));
          replaced.set(item.id, out);
        } catch (error) {
          notes.push(error instanceof Error ? error.message : "the text could not be outlined");
        }
      }
    }
    if (!replaced.size) { showNotice(notes[0] ? notes[0].charAt(0).toUpperCase() + notes[0].slice(1) : "Nothing was expanded", notes.length ? "error" : undefined); return; }
    mutate((data) => {
      data.objects = data.objects.flatMap((object) => replaced.get(object.id) ?? [object]);
    });
    const ids = [...replaced.values()].flat().map((object) => object.id);
    changeSelection(ids);
    const count = replaced.size;
    showNotice(`Expanded ${count === 1 ? "1 object" : `${count} objects`}${notes.length ? ` — ${[...new Set(notes)].join("; ")}` : ""}`);
  };

  // The Colour palette's keys (Light/Dark ⌘L, Fill/Stroke <, Colour Dropper i); Adjust colour is in the Colour flyout (⌘J is Join Strokes).
  const colourActionsRef = useRef({ lightDark: () => undefined as void, fillStroke: () => undefined as void, adjust: () => undefined as void, dropper: () => undefined as void });
  colourActionsRef.current = {
    lightDark: () => { setActiveTool((tool) => (tool === "tone" ? "select" : "tone")); setRailHighlight("colour"); },
    fillStroke: () => openFillStroke(),
    adjust: () => openAdjust(),
    dropper: () => { setActiveTool("eyedropper"); setRailHighlight("colour"); },
  };

  const draftRef = useRef(draft);
  draftRef.current = draft;
  const sceneRef = useRef(scene);
  sceneRef.current = scene;
  const durationRef = useRef(duration);
  durationRef.current = duration;
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;

  // Autosave: ~1s after the last change the scene is saved to the server (one save at a time).
  const draftRevisionRef = useRef(0);
  const savingRef = useRef<Promise<void> | null>(null);
  const scheduleThumbnailRef = useRef<() => void>(() => undefined);
  const retryTimerRef = useRef<number | null>(null);
  const flushAutosave = useCallback(async () => {
    while (savingRef.current) await savingRef.current;
    const target = sceneRef.current;
    const data = draftRef.current;
    if (!dirtyRef.current || !target || !data) return;
    const revision = draftRevisionRef.current;
    setSaveState("saving");
    const run = (async () => {
      try {
        const saved = await api.updateScene(target.id, { editor_data: data, duration_seconds: durationRef.current });
        refreshScene(saved);
        if (draftRevisionRef.current === revision && sceneRef.current?.id === target.id) {
          dirtyRef.current = false;
          setDirty(false);
          clearSceneBackup(target.id);
          setSaveState("saved");
          scheduleThumbnailRef.current();
        }
      } catch {
        setSaveState("error");
        // The local copy is safe; try the server again shortly.
        if (retryTimerRef.current) window.clearTimeout(retryTimerRef.current);
        retryTimerRef.current = window.setTimeout(() => { void flushAutosave(); }, 5000);
      }
    })();
    savingRef.current = run;
    try { await run; } finally { savingRef.current = null; }
  }, [refreshScene]);

  useEffect(() => {
    if (!dirty || !scene || !draft) return;
    draftRevisionRef.current += 1;
    writeSceneBackup(scene.id, { savedAt: Date.now(), duration, editor_data: draft });
    setSaveState("unsaved");
    const timer = window.setTimeout(() => { void flushAutosave(); }, 1000);
    return () => window.clearTimeout(timer);
  }, [dirty, draft, duration, flushAutosave, scene]);
  const selectedIdsRef = useRef(selectedObjectIds);
  selectedIdsRef.current = selectedObjectIds;
  const noticeTimerRef = useRef<number | null>(null);
  const showNotice = useCallback((text: string, tone: "info" | "error" = "info") => {
    setNotice({ id: Date.now(), text, tone });
    if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = window.setTimeout(() => setNotice(null), 4000);
  }, []);
  // ---- Picture files from the computer (lib/pictureFiles): dropped, imported, a background, or inside a pose.
  const [largeAsk, setLargeAsk] = useState<{ files: File[]; answer: (add: boolean) => void } | null>(null);
  /** The files that may come in, in their order: says which can't (wrong kind, over 200 MB) and asks first about those over 50 MB. */
  const acceptPictures = useCallback(async (files: Iterable<File>): Promise<File[]> => {
    const sorted = sortPictures(files);
    const refused = refusedMessage(sorted);
    if (refused) showNotice(refused, "error");
    if (!sorted.large.length) return sorted.pictures;
    const add = await new Promise<boolean>((resolve) => setLargeAsk({ files: sorted.large, answer: resolve }));
    setLargeAsk(null);
    return add ? sorted.pictures : sorted.pictures.filter((file) => !sorted.large.includes(file));
  }, [showNotice]);
  /** Stores a picture with the project. A large one says so for as long as it takes. */
  const storePicture = useCallback(async (file: File) => {
    if (!project) throw new Error("No project is open");
    const tell = () => showNotice(`Adding “${file.name}”…`);
    const telling = file.size > LARGE_PICTURE_BYTES ? window.setInterval(tell, 3500) : 0;
    if (telling) tell();
    try { return await api.uploadAsset(project.id, "background", file); }
    finally { if (telling) { window.clearInterval(telling); setNotice(null); } }
  }, [project, showNotice]);
  useEffect(() => watchFileDrags(), []);
  const selectEditorObject = useCallback((id: string | null) => {
    // Another object (or none) leaves the character it was inside.
    if (id !== useEditorStore.getState().selectedObjectId) { setCharacterIsolated(false); setEnteredGroupId(null); }
    selectObject(id);
    setActiveCharacterPart(null);
      setPartReplacementBrowserOpen(false);
    // Selecting never creates keyframes; only the user does (F6 / Insert Keyframe).
  }, [selectObject]);

  /** Multi-selection (Shift+click, marquee, Select All). One id behaves exactly like a click. */
  const changeSelection = useCallback((ids: string[]) => {
    if (ids.length === 1) { selectEditorObject(ids[0]); return; }
    setSelection(ids);
    setActiveCharacterPart(null);
    setPartReplacementBrowserOpen(false);
    setCharacterIsolated(false);
    setEnteredGroupId(null);
  }, [selectEditorObject, setSelection]);

  // ---- Inside a character, Illustrator style. The level you are in (the container): the character
  // itself (""), an entered part ("head"), or the part a selected piece sits in. A click on empty
  // canvas deselects but stays in that level; a double-click there, Esc or ⇦ go out one level.
  const containerOfPart = (part: string | null, entered: boolean) => {
    if (!part) return "";
    if (entered) return part;
    const parents = Array.from(new Set(partMembers(part).map(parentPartKey)));
    return parents.length === 1 ? parents[0] : "";
  };
  const isolationEmptyClick = useCallback(() => {
    const { part, entered } = partLevelRef.current;
    if (!part || entered) return;
    if (enteredGroupRef.current) { setActiveCharacterPart(null); setPartReplacementBrowserOpen(false); return; }
    const container = containerOfPart(part, false);
    setActiveCharacterPart(container || null);
    setPartReplacementBrowserOpen(Boolean(container));
  }, []);
  const stepOutPartIsolation = useCallback(() => {
    const { part, entered } = partLevelRef.current;
    if (enteredGroupRef.current) {
      const group = (isolatedObjectRef.current?.partGroups || []).find((item) => item.id === enteredGroupRef.current);
      setEnteredGroupId(null);
      setActiveCharacterPart(group ? group.members.join("|") : null);
      setPartReplacementBrowserOpen(false);
      return;
    }
    if (part && entered) { setPartReplacementBrowserOpen(false); return; }
    if (part) {
      const container = containerOfPart(part, false);
      if (container) { setActiveCharacterPart(container); setPartReplacementBrowserOpen(false); return; }
      setActiveCharacterPart(null);
    }
    setPartReplacementBrowserOpen(false);
    setCharacterIsolated(false);
  }, []);
  /** The isolation bar: back to the character (""), or into a part on the path. */
  const goToPartLevel = useCallback((level: string) => {
    setEnteredGroupId(null);
    setActiveCharacterPart(level || null);
    setPartReplacementBrowserOpen(Boolean(level));
    setCharacterIsolated(true);
  }, []);
  /** Shift+click: adds the part (or its whole group) to the selection, or takes it out. */
  const togglePartSelection = useCallback((partKey: CharacterPartKey) => {
    const group = groupForPart(isolatedObjectRef.current, partKey, enteredGroupRef.current);
    const { part, entered } = partLevelRef.current;
    setActiveCharacterPart(togglePartKey(entered ? null : part, group ? group.members.join("|") : partKey));
    setPartReplacementBrowserOpen(false);
    setCharacterIsolated(true);
  }, []);
  /** Drag-select inside a character: every part the box touched (Shift adds to the selection). */
  const selectPartsInBox = useCallback((keys: CharacterPartKey[], additive: boolean) => {
    const object = isolatedObjectRef.current;
    const picked = keys.flatMap((key) => groupForPart(object, key, enteredGroupRef.current)?.members || [key]);
    const { part, entered } = partLevelRef.current;
    const next = joinPartKeys([...(additive && !entered ? partMembers(part) : []), ...picked]);
    if (!next && !additive) { isolationEmptyClick(); return; }
    if (next) { setActiveCharacterPart(next); setPartReplacementBrowserOpen(false); }
  }, [isolationEmptyClick]);

  // ---- Animate frame timeline: frame selection, keyframe/frame commands, empty layers.
  const [frameSelection, setFrameSelection] = useState<FrameSelection>(null);
  const frameSelectionRef = useRef<FrameSelection>(null);
  frameSelectionRef.current = frameSelection;
  // Frames selected because something was picked on the canvas (not on the timeline): Delete then
  // removes the object, and F5 / F6 / F7 work at the playhead, as in Animate.
  const frameSelectionFromCanvasRef = useRef(false);
  // Onion skin (item 27b): the keyframes around the playhead on every unlocked layer ("All Frames") or on the selected layers
  // ("Selected frames"), as the Keyframe skin settings set them. Edit multiple frames (item 27c, Animate) instead shows every keyframe
  // of the timeline ("All Frames") or of the frames selected on it ("Selected frames") at full strength, and a move of the selection
  // goes to all of them (multiEditRef, moveInto). Neither while playing (the stage draws only the frame then).
  const draftObjects = draft?.objects;
  // "Selected frames": the frames selected on the timeline itself (a pick on the canvas selects its layer's frames too, which is not a range).
  const multiFrames = frameSelection && !frameSelectionFromCanvasRef.current ? frameSelection : null;
  const multiRange = timelineHead.multi && !isPlaying
    ? (timelineHead.multiFrames === "selected"
      ? (multiFrames ? { from: Math.min(multiFrames.from, multiFrames.to), to: Math.max(multiFrames.from, multiFrames.to) } : null)
      // The markers on the ruler, once dragged (components/Timeline); else every frame.
      : timelineHead.multiMarks ? { from: timelineHead.multiMarks.from, to: timelineHead.multiMarks.to } : { from: -Infinity, to: Infinity })
    : null;
  const multiEditRef = useRef(multiRange);
  multiEditRef.current = multiRange;
  const multiFrom = multiRange?.from, multiTo = multiRange?.to;
  const onionSkin = useMemo(() => {
    if (isPlaying) return null;
    if (multiFrom != null && multiTo != null) return multiFrameSkinAt(draftObjects || [], { playhead, from: multiFrom, to: multiTo, enteredGroup: enteredObjectGroup });
    if (!timelineHead.onion) return null;
    return onionSkinAt(draftObjects || [], {
      playhead, range: timelineHead.onionRange, colors: timelineHead.onionColors, opacity: timelineHead.onionOpacity, outline: timelineHead.onionOutline,
      enteredGroup: enteredObjectGroup, selectedIds: timelineHead.onionFrames === "selected" ? selectedObjectIds : null,
    });
  }, [timelineHead, isPlaying, draftObjects, playhead, enteredObjectGroup, selectedObjectIds, multiFrom, multiTo]);
  const playheadRef = useRef(playhead);
  playheadRef.current = playhead;

  const selectFrames = useCallback((selection: FrameSelection) => {
    frameSelectionFromCanvasRef.current = false;
    setFrameSelection(selection);
    if (!selection) return;
    setPlaying(false);
    // The selected layers are selected on the canvas too (every object of a layer that holds several).
    const ids = Array.from(new Set(selectionLayerIds(selection).flatMap((key) => {
      const members = rowMembersOf(draft?.objects || [], key).map((item) => item.id);
      return members.length ? members : [key];
    })));
    if (ids.length > 1) {
      const current = selectedIdsRef.current;
      if (current.length !== ids.length || ids.some((id) => !current.includes(id))) changeSelection(ids);
    } else if (selectedObjectId !== ids[0]) selectEditorObject(ids[0]);
    // The playhead follows the selection, also onto the empty frames past the end (Animate; the stage shows nothing there).
    setPlayhead(selection.from / TIMELINE_FPS);
  }, [changeSelection, draft, selectEditorObject, selectedObjectId, setPlaying]);
  // Picking something on the canvas ends the frame selection (Delete then removes objects again).
  // Animate: whatever is picked on the canvas (an object, a character, a part in it) selects all
  // frames of its layer on the timeline; the playhead stays where it is.
  const layerFramesSelection = useCallback((ids: string[]): FrameSelection => {
    const fps = TIMELINE_FPS;
    const lastSceneFrame = Math.max(0, Math.ceil(duration * fps - 1e-6) - 1);
    const picked = new Set(ids);
    const objects = draft?.objects || [];
    const rows = [...objects].reverse().filter((item) => picked.has(item.id));
    if (!rows.length) return null;
    // Rows: a layer, or a whole ⌘G group (its one row) unless the group is entered.
    const keyOf = (item: EditorObject) => rowKeyOf(item, enteredObjectGroupRef.current);
    const keys = Array.from(new Set(rows.map(keyOf)));
    const members = objects.filter((item) => keys.includes(keyOf(item)) && item.type !== "empty");
    if (!members.length) return { layerId: keys[0], ...(keys.length > 1 ? { layerIds: keys } : {}), from: 0, to: lastSceneFrame };
    const spans = members.map((item) => {
      const start = Math.max(0, Number(item.startTime || 0));
      const startFrame = Math.round(start * fps);
      return { from: startFrame, to: item.actionDurationMs ? Math.max(startFrame, Math.round((start + item.actionDurationMs / 1000) * fps) - 1) : Math.max(startFrame, lastSceneFrame) };
    });
    return { layerId: keys[0], ...(keys.length > 1 ? { layerIds: keys } : {}), from: Math.min(...spans.map((span) => span.from)), to: Math.max(...spans.map((span) => span.to)) };
  }, [draft, duration]);
  /** A pick on the canvas takes whole ⌘G groups (not the group that was entered); picking
   *  something outside the entered group leaves it. */
  const withObjectGroups = useCallback((ids: string[]) => {
    const objects = draftRef.current?.objects || [];
    const groupOf = (id: string) => objects.find((item) => item.id === id)?.group;
    let entered = enteredObjectGroupRef.current;
    if (entered && ids.some((id) => groupOf(id) !== entered)) { entered = null; enteredObjectGroupRef.current = null; setEnteredObjectGroup(null); }
    const groups = new Set(ids.map(groupOf).filter((group): group is string => Boolean(group) && group !== entered));
    const members = objects.filter((item) => item.group && groups.has(item.group) && !item.locked).map((item) => item.id);
    // An Illustrator group inside a layer: a click on one shape picks the whole group.
    const shapeGroups = new Set(ids.map((id) => objects.find((item) => item.id === id)?.shapeGroup).filter((group): group is string => Boolean(group)));
    const shapeMembers = objects.filter((item) => item.shapeGroup && shapeGroups.has(item.shapeGroup) && !item.locked).map((item) => item.id);
    return Array.from(new Set([...ids, ...members, ...shapeMembers]));
  }, []);
  const selectFromCanvas = useCallback((id: string | null) => {
    const ids = id ? withObjectGroups([id]) : [];
    if (ids.length > 1) changeSelection(ids);
    else selectEditorObject(id);
    const selection = ids.length ? layerFramesSelection(ids) : null;
    frameSelectionFromCanvasRef.current = Boolean(selection);
    setFrameSelection(selection);
  }, [changeSelection, layerFramesSelection, selectEditorObject, withObjectGroups]);
  const changeSelectionFromCanvas = useCallback((picked: string[]) => {
    const ids = withObjectGroups(picked);
    changeSelection(ids);
    const selection = ids.length ? layerFramesSelection(ids) : null;
    frameSelectionFromCanvasRef.current = Boolean(selection);
    setFrameSelection(selection);
  }, [changeSelection, layerFramesSelection, withObjectGroups]);
  /** Double-click on a group: go inside it, with the clicked object picked. */
  const enterObjectGroup = useCallback((group: string, id: string) => {
    // An instance of a locked symbol stays closed (its drawing can't change).
    const symbolId = draftRef.current?.objects.find((item) => item.group === group && item.symbolId)?.symbolId;
    const def = symbolId ? draftRef.current?.library?.symbols.find((item) => item.id === symbolId) : undefined;
    if (def?.locked) { showNotice(`“${def.name}” is locked — Unlock it in the Library menu (⌘⌥2) to edit it.`); return; }
    enteredObjectGroupRef.current = group;
    setEnteredObjectGroup(group);
    selectFromCanvas(id);
  }, [selectFromCanvas, showNotice]);
  /** Esc / double-click on empty canvas inside a group: out of it, with the whole group picked. */
  const stepOutObjectGroup = useCallback(() => {
    const group = enteredObjectGroupRef.current;
    enteredObjectGroupRef.current = null;
    setEnteredObjectGroup(null);
    const members = (draftRef.current?.objects || []).filter((item) => group && item.group === group && !item.locked).map((item) => item.id);
    if (members.length) changeSelectionFromCanvas(members);
  }, [changeSelectionFromCanvas]);
  /** A group's registration point dragged on the canvas (where it is drawn now). With motion, the
   *  keyframes are adjusted so the group stays where it is (lib/groupMotion.ts movePivot). */
  const setGroupPivot = useCallback((group: string, x: number, y: number) => {
    mutate((data) => {
      const motion = groupMotionIn(data.objects, group) || {};
      if (motion.pivotX == null || motion.pivotY == null || !(motion.keyframes || []).length) { writeGroupMotion(data.objects, group, { ...motion, pivotX: x, pivotY: y }); return; }
      const own = removeGroupPose({ x, y, rotation: 0, scale: 1 }, motion, resolveGroupPose(motion, playhead));
      writeGroupMotion(data.objects, group, movePivot(motion, own.x, own.y));
    });
  }, [mutate, playhead]);
  /** The group row on the timeline (its ⤵ button, or a double-click on its frames): go inside it. */
  const enterGroupRow = useCallback((key: string) => {
    if (!isGroupRow(key)) return;
    enteredObjectGroupRef.current = groupOfRow(key);
    setEnteredObjectGroup(groupOfRow(key));
    selectEditorObject(null);
    frameSelectionFromCanvasRef.current = false;
    setFrameSelection(null);
  }, [selectEditorObject]);
  // The entered group ends when its objects are gone or something outside it gets selected.
  useEffect(() => {
    if (!enteredObjectGroup) return;
    const objects = draft?.objects || [];
    if (!objects.some((item) => item.group === enteredObjectGroup)
      || selectedObjectIds.some((id) => objects.find((item) => item.id === id)?.group !== enteredObjectGroup)) setEnteredObjectGroup(null);
  }, [draft, enteredObjectGroup, selectedObjectIds]);

  // Frame commands act on every selected layer. Each layer is checked on its own: layers the
  // command doesn't fit are skipped, and the reason is shown only when it fits none of them.
  const frameAction = useCallback((action: FrameAction, layerIds: string | string[], from: number, to: number) => {
    const ids = Array.isArray(layerIds) ? layerIds : [layerIds];
    const fps = TIMELINE_FPS;
    const lastSceneFrame = Math.max(0, Math.ceil(duration * fps - 1e-6) - 1);
    const spanOf = (item: EditorObject) => {
      const start = Math.max(0, Number(item.startTime || 0));
      const startFrame = Math.round(start * fps);
      const endFrame = item.actionDurationMs ? Math.max(startFrame, Math.round((start + item.actionDurationMs / 1000) * fps) - 1) : Math.max(startFrame, lastSceneFrame);
      return { startFrame, endFrame };
    };
    const frameOf = (time: number) => Math.round(time * fps);
    // Tweens run from the keyframe at/before the frame to the next keyframe.
    const segmentAt = (item: EditorObject, frame: number) => {
      const keys = sortKeyframes(item.keyframes || []);
      const left = [...keys].reverse().find((key) => frameOf(key.time) <= frame);
      const right = keys.find((key) => frameOf(key.time) > frame);
      return { left, right };
    };
    // Create Classic Tween on a picture, background, drawing or text (Animate): the keyframe at the frame and the next one, holding the
    // same thing, become one object with two keyframes (its place, size and turn at each) and a tween between them.
    if (action === "tween" && draft) {
      const objects = draft.objects;
      const sameThing = (a: EditorObject, b: EditorObject) => a.type === b.type && (a.assetUrl || "") === (b.assetUrl || "") && (a.text || "") === (b.text || "")
        && JSON.stringify(a.paths || null) === JSON.stringify(b.paths || null) && (a.symbolId || "") === (b.symbolId || "");
      const joins: Array<{ a: string; b: string }> = [];
      let why: string | null = null;
      for (const item of ids.map((id) => objects.find((object) => object.id === id))) {
        if (!item || item.type === "character" || item.type === "audio" || item.type === "empty" || (item.keyframes || []).length) continue;
        const span = spanOf(item);
        if (from < span.startFrame || from > span.endFrame) continue;
        const next = objects.find((other) => other.id !== item.id && rowKeyOf(other) === rowKeyOf(item) && spanOf(other).startFrame === span.endFrame + 1);
        if (!next) { why = why || "A tween needs a keyframe after this one on the layer: press F6 further on, move or size it there, then tween."; continue; }
        if (!sameThing(item, next)) { why = why || "A classic tween needs the same picture or drawing on both keyframes (Animate): only its place, size and turn change."; continue; }
        joins.push({ a: item.id, b: next.id });
      }
      if (joins.length) {
        mutate((data) => {
          for (const { a, b } of joins) {
            const first = data.objects.find((object) => object.id === a), second = data.objects.find((object) => object.id === b);
            if (!first || !second) continue;
            const keyOf = (object: EditorObject, frame: number, tween?: CharacterKeyframe["tween"]): CharacterKeyframe => ({
              id: `kf-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, time: frame / fps, x: Number(object.x || 0), y: Number(object.y || 0),
              scale: Number(object.scale || 1), rotation: Number(object.rotation || 0), stretchX: Number(object.stretchX ?? 1), stretchY: Number(object.stretchY ?? 1),
              look: true, generatedBy: "manual", ...(tween !== undefined ? { tween } : {}) });
            const secondSpan = spanOf(second);
            first.keyframes = [keyOf(first, spanOf(first).startFrame, { easeIn: 0, easeOut: 0 }), keyOf(second, secondSpan.startFrame, false)];
            // One object over both keyframes' frames (to the scene's end when the second one ran on).
            if (second.actionDurationMs) first.actionDurationMs = ((secondSpan.endFrame - spanOf(first).startFrame + 1) / fps) * 1000;
            else delete first.actionDurationMs;
            data.objects = data.objects.filter((object) => object.id !== b);
          }
        });
        if (selectedIdsRef.current.some((id) => joins.some((join) => join.b === id))) window.setTimeout(() => changeSelection(selectedIdsRef.current.map((id) => joins.find((join) => join.b === id)?.a || id)), 0);
        return;
      }
      if (why && !ids.some((id) => { const item = objects.find((object) => object.id === id); return item && (item.type === "character" || (item.keyframes || []).length); })) { showNotice(why); return; }
    }
    const problemWith = (layer: EditorObject): string | null => {
      const span = spanOf(layer);
      if (layer.type === "empty") return "This layer is empty — add a character or object from the library to fill it.";
      if (action === "keyframe" && layer.type !== "character" && from >= span.startFrame && from <= span.endFrame) {
        return "Keyframes move characters. On this layer a keyframe can only add frames after its end.";
      }
      if (action === "blank" && (from <= span.startFrame || from > span.endFrame)) {
        return from <= span.startFrame ? "A blank keyframe here would empty the whole layer — remove the layer instead." : "These frames are already empty.";
      }
      if (action === "clear-keyframe" && (!(layer.keyframes || []).length || !(layer.keyframes || []).some((frame) => frameOf(frame.time) >= from && frameOf(frame.time) <= to))) {
        return "There is no keyframe on the selected frame.";
      }
      if (action === "tween" || action === "remove-tween") {
        if (layer.type !== "character" && !(layer.keyframes || []).length) return "Tweens move characters between two keyframes.";
        const { left, right } = segmentAt(layer, from);
        if (!left || !right) return "Select a frame between two keyframes to tween them (add keyframes with F6).";
        if (action === "remove-tween" && left.tween === false) return "There is no tween here.";
      }
      if (action === "remove-frames") {
        const first = Math.max(from, span.startFrame);
        const last = Math.min(to, span.endFrame);
        if (first > last) return "Those frames are already empty.";
        if (last - first + 1 >= span.endFrame - span.startFrame + 1) return "A layer needs at least one frame — remove the layer instead.";
      }
      return null;
    };
    const targets: string[] = [];
    let firstProblem: string | null = null;
    for (const id of ids) {
      const layer = draft?.objects.find((item) => item.id === id);
      if (!layer) continue;
      const problem = problemWith(layer);
      if (problem) firstProblem = firstProblem || problem;
      else targets.push(id);
    }
    if (targets.length === 0) { if (firstProblem) showNotice(firstProblem); return; }
    mutate((data) => {
      for (const layerId of targets) {
        const item = data.objects.find((object) => object.id === layerId);
        if (!item) continue;
        const current = spanOf(item);
        const setSpan = (startFrame: number, endFrame: number) => {
          item.startTime = startFrame / fps;
          item.actionDurationMs = ((endFrame - startFrame + 1) / fps) * 1000;
        };
        const shiftKeyframesAfter = (frame: number, deltaFrames: number) => {
          if (item.type !== "character") return;
          item.keyframes = (item.keyframes || []).map((key) => (frameOf(key.time) > frame ? { ...key, time: Math.max(0, key.time + deltaFrames / fps) } : key));
        };
        if (action === "keyframe") {
          if (from < current.startFrame) setSpan(from, current.endFrame);
          else if (from > current.endFrame) setSpan(current.startFrame, from);
          if (item.type === "character") insertManualKeyframe(item, from / fps);
        } else if (action === "blank") {
          // Content ends here: the frames from the blank keyframe on are empty.
          setSpan(current.startFrame, from - 1);
          if (item.type === "character") item.keyframes = (item.keyframes || []).filter((key) => frameOf(key.time) < from);
        } else if (action === "insert-frame") {
          const count = to - from + 1;
          if (from > current.endFrame) setSpan(current.startFrame, to);
          else if (from < current.startFrame) { setSpan(current.startFrame + count, current.endFrame + count); shiftKeyframesAfter(-1, count); }
          else { setSpan(current.startFrame, current.endFrame + count); shiftKeyframesAfter(from, count); }
        } else if (action === "remove-frames") {
          const first = Math.max(from, current.startFrame);
          const last = Math.min(to, current.endFrame);
          const count = last - first + 1;
          if (item.type === "character") item.keyframes = (item.keyframes || []).filter((key) => frameOf(key.time) < first || frameOf(key.time) > last);
          shiftKeyframesAfter(last, -count);
          setSpan(current.startFrame, current.endFrame - count);
        } else if (action === "clear-keyframe") {
          item.keyframes = (item.keyframes || []).filter((key) => frameOf(key.time) < from || frameOf(key.time) > to);
        } else if (action === "tween" || action === "remove-tween") {
          const { left } = segmentAt(item, from);
          if (left) item.keyframes = (item.keyframes || []).map((key) => (key.id === left.id
            ? { ...key, tween: action === "tween" ? (key.tween ? key.tween : { easeIn: 0, easeOut: 0 }) : false as const }
            : key));
        }
        if (item.type === "character" && (item.keyframes || []).length < 2) item.manualMotionRange = null;
      }
    });
    if (action === "keyframe" || action === "insert-frame") {
      setPlaying(false);
      setPlayhead(from / fps);
    }
  }, [draft, duration, mutate, setPlaying, showNotice]);
  const frameActionRef = useRef(frameAction);
  // Keys for the part picked inside a pose (set where the pose's editing code lives, further down).
  const symbolNudgeRef = useRef<((dx: number, dy: number) => boolean) | null>(null);
  const symbolDeleteRef = useRef<(() => boolean) | null>(null);
  const symbolDuplicateRef = useRef<(() => boolean) | null>(null);
  const symbolPoseKeyRef = useRef<((event: KeyboardEvent) => boolean) | null>(null);
  const symbolContextClipRef = useRef<((action: string) => void) | null>(null);
  const symbolFlipRef = useRef<((axis: "h" | "v") => boolean) | null>(null);
  const symbolGroupRef = useRef<((ungroup: boolean) => boolean) | null>(null);
  const symbolPivotResetRef = useRef<(() => boolean) | null>(null);
  frameActionRef.current = frameAction;

  // Drag a keyframe to another frame (Animate). Frames extend to follow it past either end;
  // dropping onto another keyframe is refused so nothing is overwritten.
  const moveKeyframe = useCallback((layerId: string, fromFrame: number, toFrame: number) => {
    const fps = TIMELINE_FPS;
    const layer = draft?.objects.find((item) => item.id === layerId);
    const keys = sortKeyframes(layer?.keyframes || []);
    const moving = keys.find((key) => Math.round(key.time * fps) === fromFrame);
    if (!layer || !moving || fromFrame === toFrame) return;
    if (keys.some((key) => key.id !== moving.id && Math.round(key.time * fps) === toFrame)) {
      showNotice("There is already a keyframe on that frame."); return;
    }
    // The first keyframe sits where the layer's content starts: the content start moves with it
    // (Animate), so frame 1 doesn't keep a second keyframe. It can't pass the next keyframe.
    const layerStartFrame = Math.round(Math.max(0, Number(layer.startTime || 0)) * fps);
    const movesContentStart = keys[0]?.id === moving.id && fromFrame === layerStartFrame;
    const nextKey = keys[1];
    if (movesContentStart && nextKey && toFrame > Math.round(nextKey.time * fps)) {
      showNotice("The first keyframe can't move past the next keyframe."); return;
    }
    mutate((data) => {
      const item = data.objects.find((object) => object.id === layerId);
      if (!item) return;
      const start = Math.max(0, Number(item.startTime || 0));
      const startFrame = Math.round(start * fps);
      const endFrame = item.actionDurationMs ? Math.max(startFrame, Math.round((start + item.actionDurationMs / 1000) * fps) - 1) : null;
      const target = Math.max(0, toFrame);
      if (movesContentStart) {
        // The end stays put; frames before the new start become empty.
        const end = endFrame == null ? null : Math.max(endFrame, target);
        item.startTime = target / fps;
        if (end != null) item.actionDurationMs = ((end - target + 1) / fps) * 1000;
      } else if (target < startFrame) {
        item.startTime = target / fps;
        if (endFrame != null) item.actionDurationMs = ((endFrame - target + 1) / fps) * 1000;
      } else if (endFrame != null && target > endFrame) {
        item.actionDurationMs = ((target - startFrame + 1) / fps) * 1000;
      }
      item.keyframes = sortKeyframes((item.keyframes || []).map((key) => (key.id === moving.id ? { ...key, time: target / fps } : key)));
      if ((item.keyframes || []).length < 2) item.manualMotionRange = null;
    });
  }, [draft, mutate, showNotice]);

  const setTweenEase = useCallback((layerId: string, keyframeId: string, easeIn: number, easeOut: number) => {
    mutate((data) => {
      const item = data.objects.find((object) => object.id === layerId);
      if (!item) return;
      item.keyframes = (item.keyframes || []).map((key) => (key.id === keyframeId
        ? { ...key, tween: { easeIn: Math.max(0, Math.min(100, Math.round(easeIn))), easeOut: Math.max(0, Math.min(100, Math.round(easeOut))) } }
        : key));
    });
  }, [mutate]);

  const addLayer = useCallback(() => {
    const layer: EditorObject = {
      id: `layer-${Date.now()}`, type: "empty", name: "Empty layer",
      x: (project?.width || 1280) / 2, y: (project?.height || 720) / 2, startTime: 0,
    };
    mutate((data) => { data.objects.push(layer); });
    selectObject(layer.id);
    setFrameSelection({ layerId: layer.id, from: 0, to: 0 });
  }, [mutate, project, selectObject]);

  const toggleLayerFlag = useCallback((id: string, flag: "hidden" | "locked") => {
    mutate((data) => {
      const item = data.objects.find((object) => object.id === id);
      if (item) item[flag] = !item[flag];
    });
  }, [mutate]);

  const patchSelected = useCallback((patch: Partial<EditorObject>, recordHistory = true) => {
    if (!selectedObjectId) return;
    if (recordHistory) {
      mutate((data) => {
        const item = data.objects.find((object) => object.id === selectedObjectId);
        if (item) Object.assign(item, patch);
      });
      return;
    }
    setDirty(true);
    setDraft((current) => {
      if (!current) return current;
      return {
        ...current,
        objects: current.objects.map((item) => item.id === selectedObjectId ? { ...item, ...patch } : item),
      };
    });
  }, [mutate, selectedObjectId]);

  // Undo and redo take their step on the first run of the updater and give the same result if React runs it again (development).
  /** Bumped by every Undo / Redo: a pose open in the native editor (in place) then takes its edits again from the scene. */
  const [historyTurn, setHistoryTurn] = useState(0);
  const undo = useCallback(() => {
    setHistoryTurn((n) => n + 1);
    let step: EditorData | null | undefined;
    setDraft((current) => {
      if (!current) return current;
      if (step === undefined) {
        if (historyPastRef.current.length === 0) step = null;
        else {
          step = historyPastRef.current.pop()!;
          historyFutureRef.current.push(cloneScene(current));
          setDirty(true);
        }
      }
      return step ?? current;
    });
  }, []);

  const redo = useCallback(() => {
    setHistoryTurn((n) => n + 1);
    let step: EditorData | null | undefined;
    setDraft((current) => {
      if (!current) return current;
      if (step === undefined) {
        if (historyFutureRef.current.length === 0) step = null;
        else {
          step = historyFutureRef.current.pop()!;
          historyPastRef.current.push(cloneScene(current));
          setDirty(true);
        }
      }
      return step ?? current;
    });
  }, []);

  useEffect(() => {
    const isEditableTarget = isTypingTarget;

    const onEditorShortcut = (event: KeyboardEvent) => {
      if (scaleRotateOpenRef.current) return;
      if ((event.metaKey || event.ctrlKey) && event.altKey && event.code === "KeyS" && !isEditableTarget(event.target)) {
        // Matched by physical key: Option+S types "ß" on macOS.
        event.preventDefault();
        event.stopImmediatePropagation();
        if (selectedIdsRef.current.length) { if (!blockedByDontShow("scale-rotate", "⌥⌘S")) setScaleRotateOpen(true); }
        else showNotice("Select a character or object first");
        return;
      }
      // Option/Alt+S: the Stroke dialog; Option/Alt+B: the shape tool used last (Draw › Shapes). Matched by key position (Option changes the letter on macOS).
      if (!event.metaKey && !event.ctrlKey && event.altKey && !event.shiftKey && (event.code === "KeyS" || event.code === "KeyB") && !isEditableTarget(event.target)) {
        event.preventDefault();
        if (event.code === "KeyS") { if (strokeOpenRef.current) setStrokeOpen(false); else if (!blockedByDontShow("stroke", "⌥S")) setStrokeOpen(true); }
        else { const tool = lastShapeRef.current; toolByKey(tool, tool === "line" ? undefined : tool); setRailHighlight("draw"); }
        return;
      }
      const plainKey = !event.metaKey && !event.ctrlKey && !event.altKey && !isEditableTarget(event.target);
      if (plainKey && event.shiftKey && event.key.toLowerCase() === "t") {
        event.preventDefault();
        setTransparencyGrid((value) => !value);
        return;
      }
      // Animate timeline keys: K/F6 keyframe, F7 blank keyframe, F5 insert frame,
      // Shift+F5 remove frames, Shift+F6 clear keyframe, "," / "." previous / next frame.
      const timelineCommand = (action: FrameAction) => {
        const selection = frameSelectionFromCanvasRef.current ? null : frameSelectionRef.current;
        // Nothing picked on the timeline: every selected object (all of a group) at the playhead.
        const objects = draftRef.current?.objects || [];
        const layerIds = selection ? selectionLayerIds(selection) : Array.from(new Set(selectedIdsRef.current.map((id) => {
          const item = objects.find((object) => object.id === id);
          return item ? rowKeyOf(item, enteredObjectGroupRef.current) : id;
        })));
        if (!layerIds.length) { showNotice("Select a layer or a frame on the timeline first"); return; }
        const frame = selection ? selection.from : Math.floor(playheadRef.current * TIMELINE_FPS + 1e-6);
        frameActionRef.current(action, layerIds, frame, selection ? selection.to : frame);
      };
      const functionKey = !event.metaKey && !event.ctrlKey && !event.altKey && !isEditableTarget(event.target);
      // Inside a pose its own timeline takes F5 / F6 / F7 (components/PoseTimeline: the selected frames, else the picked parts' layers).
      if (functionKey && symbolViewRef.current && (event.key === "F5" || event.key === "F6" || event.key === "F7")) return;
      if (functionKey && (event.key === "F5" || event.key === "F6" || event.key === "F7")) {
        event.preventDefault();
        if (event.key === "F5") timelineCommand(event.shiftKey ? "remove-frames" : "insert-frame");
        else if (event.key === "F6") timelineCommand(event.shiftKey ? "clear-keyframe" : "keyframe");
        else timelineCommand("blank");
        return;
      }
      // Option/Alt+Shift+M removes the tween (matched by key position: Option changes the letter on macOS).
      if (!event.metaKey && !event.ctrlKey && event.altKey && event.shiftKey && event.code === "KeyM" && !isEditableTarget(event.target)) {
        event.preventDefault();
        timelineCommand("remove-tween");
        return;
      }
      if (plainKey && event.shiftKey && event.key.toLowerCase() === "m") {
        event.preventDefault();
        timelineCommand("tween");
        return;
      }
      if (plainKey && !event.shiftKey && event.key.toLowerCase() === "k") {
        // Paint Bucket (K, Animate / Illustrator's Live Paint key); Insert Keyframe is F6.
        event.preventDefault();
        setActiveTool("bucket");
        setRailHighlight("colour");
        return;
      }
      if (plainKey && !event.shiftKey && event.key.toLowerCase() === "c") {
        // Scissors (C, Illustrator): click a line to cut it there. Shift+C stays Convert Anchor.
        event.preventDefault();
        setActiveTool("cut");
        setRailHighlight("draw");
        return;
      }
      if (plainKey && (event.key === "," || event.key === ".")) {
        event.preventDefault();
        setPlaying(false);
        const frame = Math.max(0, Math.floor(playheadRef.current * TIMELINE_FPS + 1e-6) + (event.key === "," ? -1 : 1));
        const lastFrame = Math.max(0, Math.ceil(durationRef.current * TIMELINE_FPS - 1e-6) - 1);
        const target = Math.min(lastFrame, frame);
        setPlayhead(target / TIMELINE_FPS);
        setFrameSelection(null); // the playhead moved: the frame selection ends
        return;
      }
      if (plainKey && event.key.toLowerCase() === "v") {
        event.preventDefault();
        setActiveTool("select");
        setRailHighlight("edit");
        return;
      }
      const anchorKey = event.shiftKey && event.key.toLowerCase() === "c" ? "convert" as const
        : event.key === "+" || event.key === "=" || event.code === "NumpadAdd" ? "add" as const
        : event.key === "-" || event.key === "_" || event.code === "NumpadSubtract" ? "delete" as const : null;
      if (plainKey && anchorKey) {
        // Add (+), Delete (−) and Convert Anchor (Shift+C), Illustrator's keys, from any tool; the selected line stays selected.
        event.preventDefault();
        toolByKey("pen", "pen");
        setPenMode(anchorKey);
        setRailHighlight("draw");
        return;
      }
      if (plainKey && !event.shiftKey && event.key.toLowerCase() === "p") {
        // Pen tool (Illustrator P).
        event.preventDefault();
        toolByKey("pen", "pen");
        setPenMode("pen");
        setRailHighlight("draw");
        return;
      }
      if (plainKey && !event.shiftKey && event.key.toLowerCase() === "b") {
        // Brush tool (Illustrator B).
        event.preventDefault();
        toolByKey("brush", "brush");
        setRailHighlight("draw");
        return;
      }
      if (plainKey && !event.shiftKey && event.key.toLowerCase() === "l") {
        // Circle tool (Animate's Oval, Illustrator's Ellipse L).
        event.preventDefault();
        toolByKey("circle", "circle");
        setRailHighlight("draw");
        return;
      }
      if (plainKey && !event.shiftKey && event.key.toLowerCase() === "m") {
        // Rectangle tool (Illustrator M; Shift+M stays Create Tween).
        event.preventDefault();
        toolByKey("rect", "rect");
        setRailHighlight("draw");
        return;
      }
      if (plainKey && !event.shiftKey && event.key === "\\") {
        // Line tool (Illustrator's Line Segment, \\). / stays None in the front colour box.
        event.preventDefault();
        toolByKey("line");
        setRailHighlight("draw");
        return;
      }
      if (plainKey && !event.shiftKey && event.key.toLowerCase() === "n") {
        // Pencil tool (Illustrator N).
        event.preventDefault();
        setActiveTool("pencil");
        setRailHighlight("draw");
        return;
      }
      if (plainKey && event.key.toLowerCase() === "q") {
        // Free Transform is part of the Selection tool now; Q keeps working as a shortcut to it.
        event.preventDefault();
        setActiveTool("select");
        setRailHighlight("edit");
        return;
      }
      if (plainKey && !event.shiftKey && event.key.toLowerCase() === "t") {
        // Text tool (Illustrator T); then Return opens the Text panel.
        event.preventDefault();
        setActiveTool("text");
        setRailHighlight("text");
        return;
      }
      if (plainKey && !event.shiftKey && event.key.toLowerCase() === "z") {
        // Illustrator's Zoom tool (Cmd/Ctrl+Z stays Undo).
        event.preventDefault();
        setActiveTool("zoom");
        return;
      }
      if (plainKey && !event.shiftKey && event.key.toLowerCase() === "o") {
        // Illustrator's Reflect tool; Return then opens the Reflect dialog (Cmd+O stays Open).
        event.preventDefault();
        setActiveTool("reflect");
        setRailHighlight("edit");
        return;
      }
      if (plainKey && !event.shiftKey && event.key.toLowerCase() === "a") {
        // Direct Selection (Illustrator's A), also from the Pen / Pencil (a path being drawn is kept).
        event.preventDefault();
        setActiveTool("direct");
        setRailHighlight("edit");
        return;
      }
      if (plainKey && !event.shiftKey && event.key.toLowerCase() === "s") {
        // Illustrator's Scale tool (Cmd+S stays Save: plainKey excludes modifiers).
        event.preventDefault();
        setActiveTool("scale");
        setRailHighlight("edit");
        return;
      }
      if (plainKey && !event.shiftKey && event.code === "KeyR") {
        // Illustrator's Rotate tool (Cmd+R stays Import).
        event.preventDefault();
        setActiveTool("rotate");
        setRailHighlight("edit");
        return;
      }
      // Colour palette: Colour Dropper (i) and Fill/Stroke (<).
      if (plainKey && !event.shiftKey && event.key.toLowerCase() === "i") {
        event.preventDefault();
        colourActionsRef.current.dropper();
        return;
      }
      if (plainKey && event.key === "<") {
        event.preventDefault();
        colourActionsRef.current.fillStroke();
        return;
      }
      if (event.key === "Escape" && !activeCharacterPart) setActiveTool((tool) => (tool === "scale" || tool === "rotate" || tool === "tone" || tool === "eyedropper" || tool === "bucket" || tool === "cut" || tool === "reflect" || tool === "zoom" || tool === "text" ? "select" : tool));

      const commandOrControl = event.metaKey || event.ctrlKey;
      // Cmd/Ctrl+S save (.cb), Shift = Save As; Cmd/Ctrl+O open a .cb — also while typing.
      if (commandOrControl && !event.altKey && event.code === "KeyS") {
        event.preventDefault();
        void fileActionsRef.current.save(event.shiftKey);
        return;
      }
      if (commandOrControl && !event.altKey && !event.shiftKey && event.code === "KeyO") {
        event.preventDefault();
        void fileActionsRef.current.open();
        return;
      }
      // File menu: ⌘R / ⌘I import to stage, ⇧⌘O external library, ⇧⌘E export, ⌘N new file (⌥⌘N in the
      // browser: Chrome keeps ⌘N for a new window). ⌘R is taken from the browser's reload here.
      if (commandOrControl && !event.altKey && !event.shiftKey && event.code === "KeyR") {
        event.preventDefault();
        fileActionsRef.current.importFile();
        return;
      }
      if (commandOrControl && !event.altKey && event.shiftKey && event.code === "KeyO") {
        event.preventDefault();
        fileActionsRef.current.externalLibrary();
        return;
      }
      if (commandOrControl && !event.altKey && !event.shiftKey && event.code === "KeyI") {
        event.preventDefault();
        fileActionsRef.current.importFile();
        return;
      }
      if (commandOrControl && !event.altKey && event.shiftKey && event.code === "KeyE") {
        event.preventDefault();
        fileActionsRef.current.exportVideo();
        return;
      }
      // Expand… (⌘E): the selected drawings' lines and text, as Object › Expand (Export is ⇧⌘E). Not while typing.
      if (commandOrControl && !event.shiftKey && !event.altKey && event.code === "KeyE" && !isEditableTarget(event.target)
        && !document.querySelector('[role="dialog"][aria-modal="true"]')) {
        event.preventDefault();
        event.stopImmediatePropagation();
        openExpandRef.current();
        return;
      }
      if (commandOrControl && !event.shiftKey && event.code === "KeyN" && (event.altKey || /Electron/i.test(navigator.userAgent))) {
        event.preventDefault();
        fileActionsRef.current.newFile();
        return;
      }
      // Transform panel: ⌥⌘T (Chrome keeps ⌘T for a new tab); the desktop app also takes ⌘T.
      if (commandOrControl && event.code === "KeyT" && !event.shiftKey && (event.altKey || /Electron/i.test(navigator.userAgent))) {
        event.preventDefault();
        transformToggleRef.current();
        return;
      }
      if (commandOrControl && event.shiftKey && !event.altKey && (event.code === "KeyL" || event.code === "KeyC" || event.code === "KeyR")
        && (!isEditableTarget(event.target) || (event.target as HTMLElement).closest?.(".cb-stage-text-editing"))) {
        if (textAlignRef.current(event.code === "KeyL" ? "left" : event.code === "KeyC" ? "center" : "right")) { event.preventDefault(); event.stopImmediatePropagation(); return; }
      }
      // Library (⌘L, Animate), Light/Dark (⇧⌘L) and Join Strokes (⌘J, Illustrator); Convert to Symbol (F8).
      if (commandOrControl && !event.altKey && (event.code === "KeyL" || (event.code === "KeyJ" && !event.shiftKey)) && !isEditableTarget(event.target)
        && !document.querySelector('[role="dialog"][aria-modal="true"]')) {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (event.code === "KeyL") { if (event.shiftKey) colourActionsRef.current.lightDark(); else libraryActionsRef.current.toggle(); }
        else joinStrokesRef.current();
        return;
      }
      if (event.key === "F8" && !commandOrControl && !event.altKey && !isEditableTarget(event.target) && !nativePoseOpenRef.current) {
        event.preventDefault();
        event.stopImmediatePropagation();
        libraryActionsRef.current.convert();
        return;
      }
      if (!commandOrControl || isEditableTarget(event.target)) return;

      // Frames are selected in the pose timeline: ⌘C / ⌘V / ⌘⇧V are theirs (keyframes), not the parts' or the scene's.
      if (!event.altKey && (event.code === "KeyC" || event.code === "KeyV") && document.querySelector(".cb-symbol-sel")) return;
      // A native pose open in place: the part shortcuts are its editor's (⌘C / ⌘X / ⌘V, ⌘F / ⌘B paste in front / back, ⌘↑ / ⌘↓ arrange,
      // ⌘D duplicate, ⌘G group), as they were the older pose view's: the scene's own (its layers, the character) never run then.
      if (nativePoseOpenRef.current && !event.altKey && ["KeyC", "KeyX", "KeyV", "KeyF", "KeyB", "KeyD", "KeyG", "ArrowUp", "ArrowDown", "BracketRight", "BracketLeft"].includes(event.code)) return;
      if (symbolPoseKeyRef.current?.(event)) { event.preventDefault(); event.stopImmediatePropagation(); return; }
      const key = event.key.toLowerCase();
      // Copy / Cut / Paste layers (in text boxes these stay normal text copy and paste, above).
      if (!event.altKey && (event.code === "KeyC" || event.code === "KeyX" || event.code === "KeyV") && !document.querySelector('[role="dialog"][aria-modal="true"]')) {
        if (event.code === "KeyC" && event.shiftKey) return;
        // Nothing selected: Copy / Cut stay the browser's own (e.g. text highlighted on the page).
        if (event.code !== "KeyV" && selectedIdsRef.current.length === 0) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        if (event.code === "KeyC") clipboardActionsRef.current.copy();
        else if (event.code === "KeyX") { if (!event.shiftKey) clipboardActionsRef.current.cut(); }
        else clipboardActionsRef.current.paste(event.shiftKey);
        return;
      }
      // Arrange: Cmd+Shift+Up / Down = front / back, Cmd+Up / Down = one step (Animate); Cmd+] / [ with or without Shift too (Illustrator).
      if (!event.altKey && (event.key === "ArrowUp" || event.key === "ArrowDown" || event.code === "BracketRight" || event.code === "BracketLeft") && selectedIdsRef.current.length > 0) {
        event.preventDefault();
        event.stopImmediatePropagation();
        const up = event.key === "ArrowUp" || event.code === "BracketRight";
        clipboardActionsRef.current.arrange(event.shiftKey ? (up ? "front" : "back") : (up ? "forward" : "backward"));
        return;
      }
      // Paste in Front (Cmd+F) / in Back (Cmd+B), in place.
      if (!event.altKey && !event.shiftKey && (event.code === "KeyF" || event.code === "KeyB") && !document.querySelector('[role="dialog"][aria-modal="true"]')) {
        event.preventDefault();
        event.stopImmediatePropagation();
        clipboardActionsRef.current.paste(true, event.code === "KeyF" ? "front" : "back");
        return;
      }
      if (key === "a" && !event.shiftKey && !event.altKey) {
        // Select All (Animate: Cmd/Ctrl+A) — every visual layer in the scene.
        event.preventDefault();
        changeSelection((draftRef.current?.objects || []).filter((item) => (item.type !== "background" || (item.placed && !item.locked)) && item.type !== "audio").map((item) => item.id));
        return;
      }
      // A Pen path being drawn: ⌘Z / ⇧⌘Z take back / put back its points (components/PenOverlay), not the last change.
      if (key === "z" && document.body.dataset.cbPenDraft) return;
      if (key === "z") {
        event.preventDefault();
        if (event.shiftKey) redo();
        else undo();
        return;
      }

      // Cmd/Ctrl +/- is reserved for CANVAS zoom only. This intentionally
      // overrides the browser zoom shortcut and never scales the selected part.
      if (event.key === "+" || event.key === "=" || event.code === "NumpadAdd") {
        event.preventDefault();
        event.stopImmediatePropagation();
        zoomViewByRef.current(1.25);
        return;
      }
      if (event.key === "-" || event.code === "NumpadSubtract") {
        event.preventDefault();
        event.stopImmediatePropagation();
        zoomViewByRef.current(1 / 1.25);
        return;
      }
      if (event.key === "0") {
        event.preventDefault();
        event.stopImmediatePropagation();
        fitViewRef.current();
        return;
      }
      if (event.key === "1" && !event.shiftKey && !event.altKey) {
        // Illustrator: Cmd/Ctrl+1 = Actual Size (100%).
        event.preventDefault();
        event.stopImmediatePropagation();
        zoomToActualSizeRef.current();
        return;
      }

      if (!canvasHoverRef.current) return;
    };

    window.addEventListener("keydown", onEditorShortcut, { capture: true });
    return () => window.removeEventListener("keydown", onEditorShortcut, { capture: true });
  }, [activeCharacterPart, changeSelection, redo, resetCanvasView, showNotice, undo]);

  // ---- Text tool (Illustrator point type, horizontal) and the Text panel. Click the stage with the
  // Text tool (T) to type new text there, or click / double-click text to type into it; Esc ends.
  // While typing, the first change is the undo step and a colour palette sits beside the text.
  const [editingText, setEditingText] = useState<{ id: string; clientX?: number; clientY?: number; nonce: number } | null>(null);
  const editingTextRef = useRef(editingText);
  editingTextRef.current = editingText;
  const [textPanelOpen, setTextPanelOpen] = useState(false);
  const [textOutlineOpen, setTextOutlineOpen] = useState(false);
  const textPanelOpenRef = useRef(false);
  textPanelOpenRef.current = textPanelOpen;
  const textRailRef = useRef<HTMLButtonElement>(null);
  const textSizeRef = useRef<((id: string) => { width: number; height: number } | null) | null>(null);
  // The Text panel's settings for the next text typed (Illustrator keeps the last ones used).
  const [textDefaults, setTextDefaults] = useState<TextValues & { fillColor?: string }>({
    fontFamily: "Arial", fontWeight: 400, fontStyle: "normal", fontSize: 52, textAlign: "left", letterSpacing: 0, fillColor: "#000000",
  });
  const [teamFonts, setTeamFonts] = useState<TeamFont[]>([]);
  useEffect(() => { void api.listFonts().then(setTeamFonts).catch(() => setTeamFonts([])); }, []);
  const installedFamilies = useMemo(() => [
    ...BUILTIN_FAMILIES,
    ...teamFamilies(teamFonts).filter((family) => !BUILTIN_FAMILIES.some((builtin) => builtin.name === family.name)),
  ], [teamFonts]);
  // Uploaded fonts (from someone's computer) used by this scene's text.
  useEffect(() => {
    for (const object of draft?.objects || []) {
      if (object.type === "text" && object.fontUrl && object.fontFamily) ensureFontFace(object.fontFamily, object.fontWeight ?? 400, object.fontStyle === "italic", object.fontUrl);
    }
  }, [draft]);
  const selectedText = selected?.type === "text" && selectedObjectIds.length <= 1 ? selected : null;
  const editingLayer = editingText ? draft?.objects.find((item) => item.id === editingText.id) || null : null;
  const textTarget = editingLayer || selectedText;

  // Point text keeps its anchor (left / middle / right of the first line) still while it is typed
  // into or restyled, including when a font arrives later (lib/textStyle keepTextAnchor).
  const anchorTrackRef = useRef<{ id: string; width: number; height: number; align: "left" | "center" | "right" } | null>(null);
  const anchorTurnRef = useRef(0);
  const [fontsLoadedTick, setFontsLoadedTick] = useState(0);
  useEffect(() => {
    const loaded = () => setFontsLoadedTick((tick) => tick + 1);
    document.fonts?.addEventListener?.("loadingdone", loaded);
    return () => document.fonts?.removeEventListener?.("loadingdone", loaded);
  }, []);
  useLayoutEffect(() => {
    const object = textTarget?.type === "text" ? draft?.objects.find((item) => item.id === textTarget.id) : null;
    if (!object) { anchorTrackRef.current = null; return; }
    const size = textSizeRef.current?.(object.id);
    if (!size) return;
    const align = object.textAlign || "center";
    // Undo and redo bring the text's place back with its size: there is nothing to keep still then.
    const track = anchorTurnRef.current === historyTurn ? anchorTrackRef.current : null;
    anchorTurnRef.current = historyTurn;
    anchorTrackRef.current = { id: object.id, ...size, align };
    if (!track || track.id !== object.id || (track.width === size.width && track.height === size.height && track.align === align)) return;
    const next = keepTextAnchor(object, track, size, track.align, align);
    if (Math.abs(next.x - object.x) < 0.01 && Math.abs(next.y - object.y) < 0.01) return;
    setDirty(true);
    setDraft((current) => (current ? { ...current, objects: current.objects.map((item) => (item.id === object.id ? { ...item, x: next.x, y: next.y } : item)) } : current));
  }, [draft, textTarget?.id, fontsLoadedTick]);

  // The canvas eyedropper (every colour picker) draws the scene at the playhead through this.
  const playheadNowRef = useRef(playhead);
  playheadNowRef.current = playhead;
  useEffect(() => {
    setStageRenderer(async (scale) => {
      // What the scene engine paints (native characters, drawings' real lines); the older snapshot only when the engine is off.
      const painted = stageViewRef.current?.renderScene?.(scale);
      if (painted) return painted;
      const data = draftRef.current;
      const current = useEditorStore.getState().project;
      if (!data || !current) return null;
      return renderStage(data, current.width, current.height, {
        width: current.width * scale, seconds: playheadNowRef.current, characterCap: 4096,
        elementFor: (id) => document.querySelector<HTMLElement>(`.cb-stage-world [data-editor-object-id="${CSS.escape(id)}"]`),
      });
    });
    return () => setStageRenderer(null);
  }, []);

  /** Ends typing; empty text is removed. Esc also goes back to the Selection tool (Illustrator). */
  /** New texts that filled a layer's blank keyframe: that keyframe, to put back if the text is left empty. */
  const textBlankRef = useRef(new Map<string, EditorObject>());
  const endTextEdit = (toSelection: boolean) => {
    const current = editingTextRef.current;
    if (!current) return;
    editingTextRef.current = null;
    setEditingText(null);
    scrubHistoryRef.current = "idle";
    const object = draftRef.current?.objects.find((item) => item.id === current.id);
    // A text left empty goes away; one that filled a blank keyframe gives the keyframe back (the layer stays).
    const blank = textBlankRef.current.get(current.id);
    textBlankRef.current.delete(current.id);
    if (object && !(object.text || "").trim()) {
      setDraft((data) => (data ? { ...data, objects: blank ? data.objects.map((item) => (item.id === current.id ? blank : item)) : data.objects.filter((item) => item.id !== current.id) } : data));
      selectObject(null);
    }
    if (toSelection) { setActiveTool("select"); setRailHighlight("edit"); }
  };
  const startTextEdit = (id: string, clientX?: number, clientY?: number) => {
    if (editingTextRef.current && editingTextRef.current.id !== id) endTextEdit(false);
    selectObject(id);
    setActiveCharacterPart(null);
    scrubHistoryRef.current = "armed"; // the first change while typing is one undo step
    setEditingText({ id, clientX, clientY, nonce: Date.now() });
  };
  const createTextAt = (x: number, y: number) => {
    if (!project) return;
    endTextEdit(false);
    const defaults = textDefaults;
    const object: EditorObject = {
      id: `text-${Date.now()}`, type: "text", name: "Text", text: "", x, y, scale: 1, rotation: 0, opacity: 1, startTime: 0,
      fillColor: defaults.fillColor || "#000000", fontFamily: defaults.fontFamily, fontWeight: defaults.fontWeight, fontStyle: defaults.fontStyle,
      fontUrl: defaults.fontUrl, fontSize: defaults.fontSize, lineHeight: defaults.lineHeight, letterSpacing: defaults.letterSpacing,
      textAlign: defaults.textAlign || "left", textShadow: false,
    };
    // Animate: new text goes on the current layer's keyframe at the playhead (many texts share one keyframe), as drawings do;
    // a new layer only when there is no current layer that can take it.
    mutate((data) => {
      placeDrawing(data, object, (blank) => { textBlankRef.current.set(object.id, JSON.parse(JSON.stringify(blank))); });
      // Adding the text was the undo step: typing into it adds none. Set here, after mutate has recorded the step
      // (React may run the change later than this call; set before it, the step was skipped and ⌘Z could not take the text away).
      scrubHistoryRef.current = "recorded";
    });
    selectObject(object.id);
    setEditingText({ id: object.id, nonce: Date.now() });
  };
  /** Pen tool: the finished path becomes one drawing layer (one undo step) and is selected, ready for Add / Delete / Convert anchor. */
  /** A finished Pen / Pencil / Brush path as a styled drawing (the panels' stroke, brush and colours), centred on its x, y. */
  const buildPenDrawing = (anchors: import("@/types").DrawAnchor[], closed: boolean): EditorObject => {
    if (activeToolRef.current === "brush") {
      // Brush: a painted line in the stroke colour (black when the stroke is None), no fill, with the panel's brush and tip.
      const brush = brushPrefs.list.find((item) => item.id === brushPrefs.selected) || brushPrefs.list[0];
      const painted = makeDrawing(anchors, closed, `drawing-${Date.now()}`, brush ? brush.name : "Brush", { strokeColor: drawStyle.strokeColor || "#000000", strokeWidth: brushWeight });
      painted.brushKind = brush?.kind || "scribble";
      painted.brushTip = brushPrefs.tip;
      return painted;
    }
    // Pencil Tool Options › Fill new pencil strokes (Illustrator: off); the Pen always takes the fill colour.
    const fills = activeToolRef.current !== "pencil" || pencilPrefs.fill;
    const object = makeDrawing(anchors, closed, `drawing-${Date.now()}`, "Drawing", { strokeColor: drawStyle.strokeColor || "none", strokeWidth: drawStyle.strokeWidth, fillColor: fills ? drawStyle.fillColor || undefined : undefined });
    applyPencilStroke(object);
    return object;
  };
  const createDrawing = (anchors: import("@/types").DrawAnchor[], closed: boolean) => {
    if (!project) return;
    const object = buildPenDrawing(anchors, closed);
    mutate((data) => placeDrawing(data, object));
    // Pencil Tool Options › Keep selected off: the new line is not selected (the next one still goes on its layer).
    selectObject(activeToolRef.current === "pencil" && !pencilPrefs.keepSelected ? null : object.id);
  };
  /**
   * The layer new drawings go on (Animate / Illustrator: the current layer): the selected shape's layer, else the layer picked on
   * the timeline, else the layer the last drawing went on. A character's, a hidden or a locked layer can't take them.
   */
  const drawLayerRef = useRef<string | null>(null);
  const currentDrawLayer = (data: EditorData): string | null => {
    const picked = selectedIdsRef.current.map((id) => data.objects.find((item) => item.id === id)).filter((item): item is EditorObject => Boolean(item));
    const keys = [...picked.map(layerKeyOf), ...selectionLayerIds(frameSelectionRef.current), ...(drawLayerRef.current ? [drawLayerRef.current] : [])];
    for (const key of keys) {
      if (isGroupRow(key)) continue;
      const members = layerMembers(data.objects, key);
      if (!members.length || members.some((item) => item.locked || item.hidden)) continue;
      if (members.every((item) => item.type === "empty" || sharesLayers(item))) return key;
    }
    return null;
  };
  /** A new drawing on the current layer's keyframe at the playhead (several drawings share it); with none, on a new layer that becomes current. */
  const placeDrawing = (data: EditorData, object: EditorObject, onBlank?: (blank: EditorObject) => void) => {
    const key = currentDrawLayer(data);
    if (key) {
      const members = layerMembers(data.objects, key);
      const empty = members.find((item) => item.type === "empty" && inLayerSpan(item, playhead)) || (members.length === 1 && members[0].type === "empty" ? members[0] : undefined);
      if (empty) {
        // The layer's blank keyframe takes the drawing (its frames, its layer).
        object.startTime = empty.startTime;
        if (empty.actionDurationMs) object.actionDurationMs = empty.actionDurationMs; else delete object.actionDurationMs;
        if (empty.layer) object.layer = empty.layer;
        if (empty.layerName) object.layerName = empty.layerName;
        // The blank keyframe of an empty symbol being drawn (New Symbol…): the drawing is that symbol's now.
        if (empty.group) { object.group = empty.group; if (empty.groupName) object.groupName = empty.groupName; }
        if (empty.symbolId) { object.symbolId = empty.symbolId; if (empty.symbolTf) object.symbolTf = { ...empty.symbolTf }; }
        onBlank?.(empty);
        data.objects.splice(data.objects.indexOf(empty), 1, object);
        drawLayerRef.current = layerKeyOf(object);
        return;
      }
      if (joinLayer(data, [object], key, playhead)) { drawLayerRef.current = key; return; }
    }
    // A new layer, named as Animate names them, made current for the drawings that follow.
    const names = new Set(data.objects.map((item) => item.layerName).filter(Boolean));
    let number = new Set(data.objects.map(layerKeyOf)).size + 1;
    while (names.has(`Layer ${number}`)) number += 1;
    object.layerName = `Layer ${number}`;
    object.layer = object.id;
    data.objects.push(object);
    drawLayerRef.current = object.id;
  };
  /** The Stroke panel's stroke on a new drawing: shape, cap, corner, arrowheads and dashes. */
  const applyPencilStroke = (object: EditorObject) => {
    object.strokeProfile = drawProfile;
    object.strokeCap = drawCap || "butt";
    object.strokeJoin = drawCorner;
    if (drawArrows.start !== "none") object.arrowStart = drawArrows.start;
    if (drawArrows.end !== "none") object.arrowEnd = drawArrows.end;
    writeDash(object, drawDash);
  };
  /** Circle tool: an oval in this stage box with the Circle panel's options, in the Fill and Stroke colours; one new layer, one undo step. */
  const buildOval = (box: ShapeBox): EditorObject | null => {
    const paths = ovalPaths(box, ovalOptions);
    if (!paths.length) return null;
    const object = recentre({ id: `drawing-${Date.now()}`, type: "drawing", name: "Circle", x: 0, y: 0, scale: 1, rotation: 0, opacity: 1, startTime: 0, paths,
      strokeColor: drawStyle.strokeColor || "none", strokeWidth: drawStyle.strokeWidth, fillColor: drawStyle.fillColor || undefined, oval: { ...ovalOptions, box } });
    applyPencilStroke(object);
    return object;
  };
  const createOval = (box: ShapeBox) => {
    if (!project) return;
    const object = buildOval(box);
    if (!object) return;
    mutate((data) => placeDrawing(data, object));
    selectObject(object.id);
  };
  /** Circle panel: the options set the next circle and reshape every selected Circle-tool oval (one undo step). */
  const applyOval = (patch: Partial<OvalOptions>) => {
    const next = { ...ovalOptions, ...patch };
    setOvalOptions(next);
    const ids = drawingIds().filter((id) => draftRef.current?.objects.find((item) => item.id === id)?.oval);
    if (!ids.length) return;
    mutate((data) => {
      data.objects.forEach((item, index) => {
        if (!ids.includes(item.id) || !item.oval) return;
        const oval = { ...item.oval, ...patch };
        const paths = ovalPaths(oval.box, oval);
        if (paths.length) data.objects[index] = recentre({ ...item, oval, paths });
      });
    });
  };
  /** Rectangle tool: a rectangle in this stage box with the Rectangle panel's corners, in the Fill and Stroke colours; one new layer, one undo step. */
  const buildRect = (box: ShapeBox): EditorObject | null => {
    const paths = rectPaths(box, rectOptions);
    if (!paths.length) return null;
    const object = recentre({ id: `drawing-${Date.now()}`, type: "drawing", name: "Rectangle", x: 0, y: 0, scale: 1, rotation: 0, opacity: 1, startTime: 0, paths,
      strokeColor: drawStyle.strokeColor || "none", strokeWidth: drawStyle.strokeWidth, fillColor: drawStyle.fillColor || undefined,
      rect: { radii: [...rectOptions.radii] as RectOptions["radii"], locked: rectOptions.locked, box } });
    applyPencilStroke(object);
    return object;
  };
  const createRect = (box: ShapeBox) => {
    if (!project) return;
    const object = buildRect(box);
    if (!object) return;
    mutate((data) => placeDrawing(data, object));
    selectObject(object.id);
  };
  // ---- Polygon, Star, Rectangle Grid and Line tools (Draw › Shapes; Illustrator's tools of those names)
  type ExtraShape = "polygon" | "star" | "grid" | "line";
  const SHAPE_NAMES: Record<ExtraShape, string> = { polygon: "Polygon", star: "Star", grid: "Rectangle Grid", line: "Line" };
  /** The paths of one of these shapes in a box, with these options (default: the panel's). */
  const extraShapePaths = (kind: ExtraShape, box: ShapeBox, options?: PolygonOptions | StarOptions | GridOptions): import("@/types").DrawPath[] =>
    kind === "polygon" ? polygonPaths(box, (options as PolygonOptions) || polygonOptions)
      : kind === "star" ? starPaths(box, (options as StarOptions) || starOptions)
        : kind === "grid" ? gridPaths(box, (options as GridOptions) || gridOptions) : linePaths(box);
  /** One of these shapes in this stage box, in the Fill and Stroke colours (a line: in the Stroke colour, else the Fill colour, else black). */
  const buildExtraShape = (kind: ExtraShape, box: ShapeBox, options?: PolygonOptions | StarOptions | GridOptions): EditorObject | null => {
    const paths = extraShapePaths(kind, box, options);
    if (!paths.length) return null;
    const record = kind === "polygon" ? { polygon: { ...((options as PolygonOptions) || polygonOptions), box } }
      : kind === "star" ? { star: { ...((options as StarOptions) || starOptions), box } }
        : kind === "grid" ? { grid: { ...((options as GridOptions) || gridOptions), box } } : {};
    const line = kind === "line";
    const object = recentre({ id: `drawing-${Date.now()}`, type: "drawing", name: SHAPE_NAMES[kind], x: 0, y: 0, scale: 1, rotation: 0, opacity: 1, startTime: 0, paths,
      strokeColor: line ? (drawStyle.strokeColor || drawStyle.fillColor || "#000000") : drawStyle.strokeColor || "none", strokeWidth: drawStyle.strokeWidth,
      fillColor: line ? undefined : drawStyle.fillColor || undefined, ...record });
    applyPencilStroke(object);
    return object;
  };
  const createExtraShape = (kind: ExtraShape, box: ShapeBox, options?: PolygonOptions | StarOptions | GridOptions) => {
    if (!project) return;
    const object = buildExtraShape(kind, box, options);
    if (!object) return;
    mutate((data) => placeDrawing(data, object));
    selectObject(object.id);
  };
  /** Polygon / Star / Rectangle Grid panel: the options set the next shape and reshape every selected shape of that tool (one undo step). */
  const applyShapeOptions = <K extends "polygon" | "star" | "grid">(kind: K, patch: Partial<K extends "polygon" ? PolygonOptions : K extends "star" ? StarOptions : GridOptions>) => {
    if (kind === "polygon") setPolygonOptions((current) => ({ ...current, ...(patch as Partial<PolygonOptions>) }));
    else if (kind === "star") setStarOptions((current) => ({ ...current, ...(patch as Partial<StarOptions>) }));
    else setGridOptions((current) => ({ ...current, ...(patch as Partial<GridOptions>) }));
    const ids = drawingIds().filter((id) => draftRef.current?.objects.find((item) => item.id === id)?.[kind]);
    if (!ids.length) return;
    mutate((data) => {
      data.objects.forEach((item, index) => {
        const current = item[kind];
        if (!ids.includes(item.id) || !current) return;
        const shape = { ...current, ...patch };
        const paths = extraShapePaths(kind, shape.box, shape as PolygonOptions | StarOptions | GridOptions);
        if (paths.length) data.objects[index] = recentre({ ...item, [kind]: shape, paths });
      });
    });
  };
  /** Any Shapes tool: the drawing it makes from a dragged box. */
  const buildShapeOf = (tool: ShapeTool, box: ShapeBox) => (tool === "circle" ? buildOval(box) : tool === "rect" ? buildRect(box) : buildExtraShape(tool, box));
  /** Any Shapes tool: the paths it shows while dragging. */
  const shapePathsOf = (tool: ShapeTool) => (box: ShapeBox) => (tool === "circle" ? ovalPaths(box, ovalOptions) : tool === "rect" ? rectPaths(box, rectOptions) : extraShapePaths(tool, box));
  /** Any Shapes tool: how a drag makes its box (Line: Shift snaps to 45°; Polygon / Star: Shift keeps them regular; others: Shift squares). */
  const shapeDragOf = (tool: ShapeTool): ShapeDrag => (tool === "line" ? lineBox
    : tool === "polygon" ? (a, b, shift, alt) => aspectBox(a, b, shift ? polygonAspect(polygonOptions) : null, alt)
      : tool === "star" ? (a, b, shift, alt) => aspectBox(a, b, shift ? starAspect(starOptions) : null, alt) : dragBox);
  /** Any Shapes tool on the stage: what it draws, shows, and does on a click (the size / numbers box). */
  const stageShapeOf = (tool: ShapeTool) => ({
    paths: shapePathsOf(tool),
    drag: shapeDragOf(tool),
    onShape: (box: ShapeBox) => (tool === "circle" ? createOval(box) : tool === "rect" ? createRect(box) : createExtraShape(tool, box)),
    onClick: (at: { x: number; y: number }, fromCentre: boolean) => (tool === "circle" || tool === "rect" ? setCircleSize({ kind: tool, at, fromCentre }) : setShapeNumbers({ kind: tool, at, fromCentre })),
  });
  /** The numbers box of a click with Polygon, Star, Rectangle Grid or Line: its fields and the values it opens with. */
  const shapeNumberSpecs: Record<ExtraShape, NumberSpec[]> = {
    polygon: [{ key: "radius", label: "Radius", title: "Radius (px, centre to corner)", suffix: "px", min: 1, max: 5000 }, { key: "sides", label: "Sides", title: "Sides (3–100)", min: 3, max: 100 }],
    star: [{ key: "r1", label: "Radius 1", title: "Radius 1 (px, centre to the outer points)", suffix: "px", min: 1, max: 5000 }, { key: "r2", label: "Radius 2", title: "Radius 2 (px, centre to the inner points)", suffix: "px", min: 1, max: 5000 }, { key: "points", label: "Points", title: "Points (3–100)", min: 3, max: 100 }],
    grid: [{ key: "width", label: "Width", title: "Width (px)", suffix: "px", min: 1, max: 10000 }, { key: "height", label: "Height", title: "Height (px)", suffix: "px", min: 1, max: 10000 }, { key: "rows", label: "Rows", title: "Horizontal dividers (0–100)", min: 0, max: 100 }, { key: "cols", label: "Columns", title: "Vertical dividers (0–100)", min: 0, max: 100 }],
    line: [{ key: "length", label: "Length", title: "Length (px)", suffix: "px", min: 1, max: 10000 }, { key: "angle", label: "Angle", title: "Angle (degrees, anticlockwise from 3 o'clock)", suffix: "°", min: -360, max: 360 }],
  };
  const shapeNumbersInitial = (kind: ExtraShape): Record<string, number> => ({
    ...lastShapeNumbers.current[kind],
    ...(kind === "polygon" ? { sides: polygonOptions.sides } : kind === "star" ? { points: starOptions.points } : kind === "grid" ? { rows: gridOptions.rows, cols: gridOptions.cols } : {}),
  });
  /** The numbers box's OK: the shape goes there (Polygon / Star centred on the click, as Illustrator; Grid and Line start at it). */
  const finishShapeNumbers = (values: Record<string, number>) => {
    if (!shapeNumbers) return;
    const { kind, at, fromCentre } = shapeNumbers;
    setShapeNumbers(null);
    lastShapeNumbers.current[kind] = { ...values };
    if (kind === "polygon") {
      const options = { sides: values.sides };
      setPolygonOptions(options);
      createExtraShape("polygon", regularBox("polygon", options, at, values.radius), options);
    } else if (kind === "star") {
      // Illustrator: the bigger radius is the outer one.
      const outer = Math.max(values.r1, values.r2), inner = Math.min(values.r1, values.r2);
      const options = { points: values.points, inner: Math.max(1, Math.min(99, Math.round((inner / outer) * 100))) };
      setStarOptions(options);
      createExtraShape("star", regularBox("star", options, at, outer), options);
    } else if (kind === "grid") {
      const options = { rows: values.rows, cols: values.cols };
      setGridOptions(options);
      const x0 = fromCentre ? at.x - values.width / 2 : at.x, y0 = fromCentre ? at.y - values.height / 2 : at.y;
      createExtraShape("grid", { x0, y0, x1: x0 + values.width, y1: y0 + values.height }, options);
    } else {
      const angle = (values.angle * Math.PI) / 180, dx = values.length * Math.cos(angle), dy = -values.length * Math.sin(angle);
      createExtraShape("line", fromCentre ? { x0: at.x - dx / 2, y0: at.y - dy / 2, x1: at.x + dx / 2, y1: at.y + dy / 2 } : { x0: at.x, y0: at.y, x1: at.x + dx, y1: at.y + dy });
    }
  };
  // ---- Library (⌘L) and Convert to Symbol (F8), as in Animate (lib/symbols)
  const [libraryOpen, setLibraryOpen] = useState(false);
  // Draw › Shapes remembers the shape tool used last, however it was picked (the Shapes dialog, L, M, \ or alt+B).
  useEffect(() => { if (isShapeTool(activeTool)) lastShapeRef.current = activeTool; }, [activeTool]);
  // A tool picked another way (a key, the rail) closes the Shapes dialog so the tool's own panel shows in its place.
  useEffect(() => { setShapesOpen(false); }, [activeTool]);
  // The Stroke dialog sits where the tool panels open; when a tool's own panel (Pen, Brush, Circle, Rectangle) is
  // there too, it goes just below it, or beside it when there is no room below. It follows the panels' size.
  useLayoutEffect(() => {
    if (!strokeOpen) return;
    const place = () => {
      const stroke = document.querySelector<HTMLElement>(".cb-stroke-panel");
      const tool = document.querySelector<HTMLElement>(".cb-pen-panel, .cb-brush-stroke, .cb-circle-panel");
      if (!stroke || !tool) { setStrokeSpot(null); return; }
      const room = (stroke.offsetParent as HTMLElement | null)?.clientHeight || window.innerHeight;
      const below = tool.offsetTop + tool.offsetHeight + 12;
      const next = below + stroke.offsetHeight <= room - 8 ? { left: tool.offsetLeft, top: below } : { left: tool.offsetLeft + tool.offsetWidth + 12, top: tool.offsetTop };
      setStrokeSpot((spot) => (spot && spot.left === next.left && spot.top === next.top ? spot : next));
    };
    place();
    const watcher = new ResizeObserver(place);
    document.querySelectorAll<HTMLElement>(".cb-stroke-panel, .cb-pen-panel, .cb-brush-stroke, .cb-circle-panel").forEach((element) => watcher.observe(element));
    window.addEventListener("resize", place);
    return () => { watcher.disconnect(); window.removeEventListener("resize", place); };
  }, [strokeOpen, activeTool, pencilOptions]);
  /** The name dialog of Convert to Symbol (F8) or New Symbol… (an empty symbol). */
  const [convertNaming, setConvertNaming] = useState<{ name: string; empty: boolean } | null>(null);
  /** Inside a character: its own library (the open pose editor tells it). */
  const [nativeLibrary, setNativeLibrary] = useState<NativeLibrary | null>(null);
  const symbolDrawingIds = () => selectedIdsRef.current.filter((id) => draftRef.current?.objects.find((item) => item.id === id)?.type === "drawing");
  const nextSymbolName = () => {
    const names = new Set((draftRef.current?.library?.symbols || []).map((item) => item.name));
    let number = (draftRef.current?.library?.symbols || []).length + 1;
    while (names.has(`Symbol ${number}`)) number += 1;
    return `Symbol ${number}`;
  };
  const startConvert = () => {
    if (!symbolDrawingIds().length) { showNotice("Select drawings to convert them to a symbol (F8)."); return; }
    setConvertNaming({ name: nextSymbolName(), empty: false });
  };
  /** New Symbol… (⌥N, + in the Library): the selected drawings become a symbol, or with none an empty symbol to draw into. */
  const startNewSymbol = () => {
    if (nativePoseOpenRef.current) return;
    setConvertNaming({ name: nextSymbolName(), empty: !symbolDrawingIds().length });
  };
  /** An empty symbol opened for drawing: a blank keyframe on a new layer is its instance until something is drawn there. */
  const openEmptySymbol = (def: LibrarySymbol) => {
    const point = viewCenterRef.current?.() || { x: (project?.width || 1280) / 2, y: (project?.height || 720) / 2 };
    const id = newLayerId();
    const group = `group-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    mutate((data) => {
      const names = new Set(data.objects.map((item) => item.layerName).filter(Boolean));
      let number = new Set(data.objects.map(layerKeyOf)).size + 1;
      while (names.has(`Layer ${number}`)) number += 1;
      data.objects.push({ id, type: "empty", name: "Empty layer", x: point.x, y: point.y, startTime: 0, layer: id, layerName: `Layer ${number}`,
        group, groupName: def.name, symbolId: def.id, symbolTf: { x: point.x, y: point.y, scale: 1, rotation: 0, flipX: false } });
    });
    drawLayerRef.current = id;
    window.setTimeout(() => { emptySymbolGroupRef.current = group; enteredObjectGroupRef.current = group; setEnteredObjectGroup(group); selectEditorObject(null); drawLayerRef.current = id; }, 0);
    showNotice(`Drawing inside “${def.name}”: what you draw now is the symbol. Esc or double-click the empty canvas to leave it.`);
  };
  const emptySymbolGroupRef = useRef<string | null>(null);
  // Leaving an empty symbol with nothing drawn in it: its blank keyframe goes (the symbol stays in the Library).
  useEffect(() => {
    const group = emptySymbolGroupRef.current;
    if (!group || enteredObjectGroup === group) return;
    emptySymbolGroupRef.current = null;
    const members = (draftRef.current?.objects || []).filter((item) => item.group === group);
    if (members.length && members.every((item) => item.type === "empty")) mutate((data) => { data.objects = data.objects.filter((item) => item.group !== group); });
  }, [enteredObjectGroup]); // eslint-disable-line react-hooks/exhaustive-deps
  const convertToSymbol = (name: string) => {
    const empty = convertNaming?.empty;
    setConvertNaming(null);
    if (empty) {
      const def: LibrarySymbol = { id: `sym-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, name, children: [] };
      mutate((data) => { data.library = { ...(data.library || { symbols: [] }), symbols: [...(data.library?.symbols || []), def] }; });
      openEmptySymbol(def);
      return;
    }
    const ids = symbolDrawingIds();
    if (!ids.length) return;
    mutate((data) => { makeSymbol(data, ids, name); });
    setEnteredObjectGroup(null);
    showNotice(`“${name}” is in the Library (⌘L) — drag it onto the canvas for more instances; double-click one to edit them all.`);
  };
  /** A new instance of a symbol at a stage point (the middle of the view by default), on the current layer. */
  const placeSymbol = (id: string, at?: { x: number; y: number }) => {
    const def = draftRef.current?.library?.symbols.find((item) => item.id === id);
    if (!def) return;
    if (!def.children.length) { showNotice(`“${def.name}” is empty — Edit it (⌥D) to draw into it.`); return; }
    const point = at || viewCenterRef.current?.() || { x: (project?.width || 1280) / 2, y: (project?.height || 720) / 2 };
    const members = newInstance(def, point);
    const group = members[0].group;
    mutate((data) => {
      const [first, ...rest] = members;
      placeDrawing(data, first);
      first.group = group; first.groupName = def.name; delete first.shapeGroup;
      for (const item of rest) {
        if (first.layer) item.layer = first.layer; else delete item.layer;
        if (first.layerName) item.layerName = first.layerName; else delete item.layerName;
        item.startTime = first.startTime;
        if (first.actionDurationMs) item.actionDurationMs = first.actionDurationMs; else delete item.actionDurationMs;
      }
      data.objects.splice(data.objects.indexOf(first) + 1, 0, ...rest);
    });
    changeSelection(members.map((item) => item.id));
  };
  /** Edit a symbol (double-click in the Library): inside its first instance (one is placed if there is none). */
  const editSymbol = (id: string) => {
    const def = draftRef.current?.library?.symbols.find((item) => item.id === id);
    if (!def) return;
    if (def.locked) { showNotice(`“${def.name}” is locked — Unlock it in the Library menu (⌘⌥2) to edit it.`); return; }
    const member = draftRef.current?.objects.find((item) => item.symbolId === id && item.group);
    if (member?.group) { enterObjectGroup(member.group, member.id); return; }
    if (!def.children.length) { openEmptySymbol(def); return; }
    placeSymbol(id);
    window.setTimeout(() => { const placed = draftRef.current?.objects.find((item) => item.symbolId === id && item.group); if (placed?.group) enterObjectGroup(placed.group, placed.id); }, 0);
  };
  const renameSymbol = (id: string, name: string) => mutate((data) => {
    const def = data.library?.symbols.find((item) => item.id === id);
    if (!def || def.locked || def.name === name) return;
    def.name = name;
    for (const item of data.objects) if (item.symbolId === id) item.groupName = name;
  });
  const duplicateSymbols = (ids: string[]) => mutate((data) => {
    if (!data.library) return;
    const names = new Set(data.library.symbols.map((item) => item.name));
    for (const id of ids) {
      const def = data.library.symbols.find((item) => item.id === id);
      if (!def) continue;
      let name = `${def.name} copy`;
      for (let n = 2; names.has(name); n += 1) name = `${def.name} copy ${n}`;
      names.add(name);
      const copy: LibrarySymbol = { ...clone(def), id: `sym-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, name };
      delete copy.locked;
      data.library.symbols.push(copy);
    }
  });
  const deleteSymbols = (ids: string[]) => {
    const all = usesOf(draftRef.current || { background: "", objects: [] });
    const defs = (draftRef.current?.library?.symbols || []).filter((item) => ids.includes(item.id) && !item.locked);
    if (!defs.length) return;
    const uses = defs.reduce((sum, def) => sum + (all.get(def.id) || 0), 0);
    const label = defs.length === 1 ? `“${defs[0].name}”` : `${defs.length} symbols`;
    if (uses && !window.confirm(`Delete ${label} and ${uses === 1 ? "its instance" : `their ${uses} instances`} on the scene?`)) return;
    const gone = new Set(defs.map((def) => def.id));
    mutate((data) => {
      if (data.library) data.library.symbols = data.library.symbols.filter((item) => !gone.has(item.id));
      data.objects = data.objects.filter((item) => !item.symbolId || !gone.has(item.symbolId));
    });
  };
  const lockSymbols = (ids: string[], locked: boolean) => mutate((data) => {
    for (const def of data.library?.symbols || []) if (ids.includes(def.id)) { if (locked) def.locked = true; else delete def.locked; }
  });
  /** A new folder (inside `parent`, as a path "A/B"); the ticked symbols move into it. */
  const newLibraryFolder = (parent?: string, moveIds?: string[]) => mutate((data) => {
    const library = data.library || (data.library = { symbols: [] });
    const used = new Set([...(library.folders || []), ...library.symbols.map((item) => item.folder).filter(Boolean) as string[]]);
    let number = 1;
    const pathOf = (n: number) => (parent ? `${parent}/Folder ${n}` : `Folder ${n}`);
    while (used.has(pathOf(number))) number += 1;
    const name = pathOf(number);
    library.folders = [...(library.folders || []), name];
    for (const def of library.symbols) if (moveIds?.includes(def.id)) def.folder = name;
  });
  const moveSymbolsToFolder = (ids: string[], folder: string | undefined) => mutate((data) => {
    for (const def of data.library?.symbols || []) if (ids.includes(def.id) && !def.locked) { if (folder) def.folder = folder; else delete def.folder; }
  });
  /** A folder's own name changed: it, the folders in it and their symbols follow. */
  const renameLibraryFolder = (path: string, name: string) => mutate((data) => {
    const library = data.library;
    if (!library || name.includes("/")) return;
    const parent = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
    const to = parent ? `${parent}/${name}` : name;
    const moved = (f: string) => (f === path ? to : f.startsWith(`${path}/`) ? to + f.slice(path.length) : f);
    if (to === path || (library.folders || []).includes(to) || library.symbols.some((item) => item.folder === to)) return;
    library.folders = (library.folders || []).map(moved);
    for (const def of library.symbols) if (def.folder) def.folder = moved(def.folder);
  });
  /** A folder goes; its symbols and folders move up to the folder that held it. */
  const deleteLibraryFolder = (path: string) => mutate((data) => {
    const library = data.library;
    if (!library) return;
    const parent = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : undefined;
    const up = (f: string) => (f.startsWith(`${path}/`) ? (parent ? `${parent}/` : "") + f.slice(path.length + 1) : f);
    library.folders = (library.folders || []).filter((f) => f !== path).map(up);
    for (const def of library.symbols) if (def.folder) { if (def.folder === path) { if (parent) def.folder = parent; else delete def.folder; } else def.folder = up(def.folder); }
  });
  /** The scene's Library as the panel shows it (components/LibraryPanel LibraryModel): its own symbols, and (Stage C4c) a folder per
   *  character on the scene with the poses it uses, as Animate lists symbols placed from another document's library. Those are read-only
   *  here: they are edited inside the pose (double-click the character). */
  const sceneLibraryModel = (data: EditorData): LibraryModel => {
    const poses = projectCharacterPoses;
    const poseOf = (id: string) => poses.poses.find((pose) => pose.id === id);
    const own = (ids: string[]) => ids.filter((id) => !isProjectPose(id));
    const readOnly = () => showNotice("A character's poses are read-only in the Library: double-click the character to open its pose and edit it there.");
    /** Runs `run` with the project's own items; a character's pose among them only gets the notice. */
    const ownOnly = (ids: string[], run: (ids: string[]) => void) => { if (ids.some(isProjectPose)) readOnly(); const rest = own(ids); if (rest.length) run(rest); };
    return {
      kind: "scene",
      entries: [
        ...(data.library?.symbols || []).map((def) => ({ id: def.id, name: def.name, folder: def.folder, locked: def.locked })),
        ...poses.poses.map((pose) => ({ id: pose.id, name: pose.name, folder: pose.folder, readOnly: true })),
      ],
      folders: [...(data.library?.folders || []), ...poses.folders],
      isReadOnlyFolder: poses.isFolder,
      usesOf: () => {
        const uses = usesOf(draftRef.current || data);
        for (const pose of poses.poses) uses.set(pose.id, pose.objectIds.length);
        return uses;
      },
      player: poses.player,
      preview: (id, size = 33) => {
        if (isProjectPose(id)) return poses.preview(id, size);
        const def = data.library?.symbols.find((item) => item.id === id);
        return def?.children.length ? <SymbolPreview children={def.children} size={size} /> : null;
      },
      dragType: "application/x-cb-symbol",
      dragTypeOf: (id) => (isProjectPose(id) ? REFERENCE_CHARACTER_TYPE : "application/x-cb-symbol"),
      dragData: (id) => { const pose = poseOf(id); return pose ? JSON.stringify({ characterId: pose.characterId, actionId: pose.actionId }) : id; },
      rowTitle: (id) => { const pose = poseOf(id); return pose ? `${pose.name} · ${pose.objectIds.length} on the scene — drag onto the canvas to place this pose; double-click to open it` : null; },
      onNewSymbol: () => startNewSymbol(),
      onEdit: (id) => {
        const pose = poseOf(id);
        if (!pose) { editSymbol(id); return; }
        const objectId = pose.objectIds[0];
        selectObject(objectId);
        void enterSymbol(objectId);
      },
      onRename: (id, name) => (isProjectPose(id) ? readOnly() : renameSymbol(id, name)),
      onDuplicate: (ids) => ownOnly(ids, duplicateSymbols),
      onDelete: (ids) => ownOnly(ids, deleteSymbols),
      onLock: (ids, locked) => ownOnly(ids, (rest) => lockSymbols(rest, locked)),
      onNewFolder: (parent, moveIds) => {
        if (parent && poses.isFolder(parent)) { readOnly(); return; }
        if (moveIds?.some(isProjectPose)) readOnly();
        newLibraryFolder(parent, moveIds ? own(moveIds) : undefined);
      },
      onMoveToFolder: (ids, folder) => { if (folder && poses.isFolder(folder)) { readOnly(); return; } ownOnly(ids, (rest) => moveSymbolsToFolder(rest, folder)); },
      onRenameFolder: (path, name) => (poses.isFolder(path) ? readOnly() : renameLibraryFolder(path, name)),
      onDeleteFolder: (path) => (poses.isFolder(path) ? readOnly() : deleteLibraryFolder(path)),
    };
  };
  const libraryActionsRef = useRef({ toggle: () => setLibraryOpen((open) => !open), convert: startConvert });
  libraryActionsRef.current = { toggle: () => { if (libraryOpen) setLibraryOpen(false); else if (!blockedByDontShow("library", "⌘L")) setLibraryOpen(true); }, convert: startConvert };
  /** Rectangle panel: the corners set the next rectangle and reshape every selected Rectangle-tool rectangle (one undo step). */
  const applyRect = (patch: Partial<RectOptions>) => {
    const next = { ...rectOptions, ...patch };
    setRectOptions(next);
    const ids = drawingIds().filter((id) => draftRef.current?.objects.find((item) => item.id === id)?.rect);
    if (!ids.length) return;
    mutate((data) => {
      data.objects.forEach((item, index) => {
        if (!ids.includes(item.id) || !item.rect) return;
        const rect = { ...item.rect, ...patch };
        const paths = rectPaths(rect.box, rect);
        if (paths.length) data.objects[index] = recentre({ ...item, rect, paths });
      });
    });
  };
  /** An edit of a drawing's points (null: the layer had its last point deleted and goes away). */
  const editDrawing = (id: string, paths: import("@/types").DrawPath[] | null) => {
    mutate((data) => {
      const index = data.objects.findIndex((item) => item.id === id);
      if (index < 0) return;
      if (!paths) { data.objects.splice(index, 1); return; }
      data.objects[index] = recentre({ ...data.objects[index], paths, ...plainShape }); // its points were edited: no longer a Shapes-tool shape
    });
  };
  const addText = () => { if (project) createTextAt(project.width / 2, project.height / 2); };
  const typeText = (id: string, text: string) => {
    mutate((data) => { const item = data.objects.find((object) => object.id === id); if (item) item.text = text; });
  };
  /** Text panel / palette change: the text being typed or the selected text layer, and the defaults. */
  const applyTextPatch = (patch: Partial<EditorObject>) => {
    setTextDefaults((current) => ({ ...current, ...patch }));
    const id = editingTextRef.current?.id || (selected?.type === "text" ? selected.id : null);
    if (!id) return;
    mutate((data) => { const item = data.objects.find((object) => object.id === id); if (item) Object.assign(item, patch); });
  };
  const pickFontFace = async (family: FontFamilyInfo, face: FontFaceInfo) => {
    let fontUrl = face.url;
    if (family.source === "system" && face.postscriptName && project) {
      try {
        showNotice(`Adding ${family.name} to the project…`);
        fontUrl = await uploadSystemFont(project.id, face.postscriptName, teamFonts);
        void api.listFonts().then(setTeamFonts).catch(() => undefined);
      } catch (error) { showNotice(error instanceof Error ? error.message : "The font could not be added", "error"); return; }
    }
    if (fontUrl) ensureFontFace(family.name, face.weight, face.italic, fontUrl);
    applyTextPatch({ fontFamily: family.name, fontWeight: face.weight, fontStyle: face.italic ? "italic" : "normal", fontUrl });
  };
  const textAlignRef = useRef<(align: "left" | "center" | "right") => boolean>(() => false);
  textAlignRef.current = (align) => {
    if (!editingTextRef.current && selected?.type !== "text" && !textPanelOpen) return false;
    applyTextPatch({ textAlign: align });
    return true;
  };
  useEscClose(Boolean(editingText), () => endTextEdit(true));
  // A press outside the text (and outside the Text panel, palette and colour picker) ends typing.
  useEffect(() => {
    if (!editingText) return;
    const press = (event: PointerEvent) => {
      if ((event.target as HTMLElement | null)?.closest?.(".cb-stage-text-editing, [data-text-ui], .cb-cp-backdrop")) return;
      endTextEdit(false);
    };
    document.addEventListener("pointerdown", press, true);
    return () => document.removeEventListener("pointerdown", press, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editingText]);

  const addProp = (name = "Static Prop") => {
    if (!project) return;
    const object: EditorObject = {
      id: `prop-${Date.now()}`, type: "prop", name,
      x: project.width / 2, y: project.height / 2, scale: 0.75, rotation: 0, opacity: 1, startTime: 0,
    };
    mutate((data) => placeInLayer(data, object, selectedIdsRef.current[0]));
    selectObject(object.id);
  };

  /**
   * A character just added stands with its artwork in the middle of the canvas, not its box: where the artwork lies is known once it
   * has loaded. Part of adding it (no undo step of its own); left alone when it was moved, or is gone, by then.
   */
  const centreArtwork = useCallback((id: string, centre: { x: number; y: number }, scale: number) => {
    const until = Date.now() + 30000;
    const look = () => {
      const object = draftRef.current?.objects.find((item) => item.id === id);
      if (Date.now() > until || (object && (object.x !== centre.x || object.y !== centre.y || object.scale !== scale || object.rotation || object.keyframes?.length))) return;
      const off = object && stageViewRef.current?.artworkOffset?.(id);
      if (!off) { window.setTimeout(look, 60); return; }
      setDraft((current) => (current ? { ...current, objects: current.objects.map((item) => (item.id === id ? { ...item, x: centre.x - off.x * scale, y: centre.y - off.y * scale } : item)) } : current));
      setDirty(true);
    };
    window.setTimeout(look, 60);
  }, []);
  /** A character from the library, clicked or dragged onto the canvas: in the middle of the canvas either way. */
  const addReferenceBrowserCharacter = useCallback((referenceCharacterIdValue: string, actionId?: string) => {
    if (!project) return;
    const libraryCharacter = findCharacter(referenceCharacterIdValue);
    if (!libraryCharacter) return;
    const action = libraryCharacter.actions.find((item) => item.id === actionId) || libraryCharacter.actions[0];
    if (!action) return;
    const x = project.width / 2;
    const y = project.height / 2;
    const scale = 0.34;
    setReferenceCharacterId(libraryCharacter.id);
    const object: EditorObject = {
      id: `html5-${libraryCharacter.id}-${action.id}-${Date.now()}`,
      type: "character",
      name: libraryCharacter.name,
      characterId: `html5:${libraryCharacter.id}`,
      x,
      y,
      scale,
      rotation: 0,
      opacity: 1,
      assetKind: "animate-createjs",
      assetUrl: action.assetUrl,
      previewUrl: action.thumbUrl,
      actionName: action.actionName,
      sourceFormat: "vector-createjs",
      sourceWidth: action.sourceWidth,
      sourceHeight: action.sourceHeight,
      actionDurationMs: action.durationMs,
      startTime: 0,
      // No keyframe until the user adds one; the layer's first frame is its implicit start keyframe.
      keyframes: [],
      partOverrides: {},
      partKeyframes: {},
      animationClips: [],
      sourceAnimationClips: [],
      manualMotionRange: null,
      colorOverrides: {},
      // My characters recoloured in the library start with those colours.
      ...(libraryCharacter.colorReplacements?.length ? { colorReplacements: libraryCharacter.colorReplacements.map((rule) => ({ ...rule })) } : {}),
      sourceParts: [],
      autoDetectedParts: false,
    };
    mutate((data) => placeInLayer(data, object, selectedIdsRef.current[0]));
    setDuration((current) => Math.max(current, action.durationMs / 1000));
    selectObject(object.id);
    setActiveCharacterPart(null);
    setPartReplacementBrowserOpen(false);
    centreArtwork(object.id, { x, y }, scale);
  }, [centreArtwork, findCharacter, mutate, project, selectObject]);

  const setReferenceActionOnSelected = useCallback((actionId: string) => {
    const action = characterLibraryActions.find((item) => item.id === actionId);
    if (!action || !selectedObjectId) return;
    setReferenceCharacterId(action.characterId);
    mutate((data) => {
      const item = data.objects.find((object) => object.id === selectedObjectId);
      if (!item || item.type !== "character") return;
      item.name = action.characterName;
      item.characterId = `html5:${action.characterId}`;
      item.actionName = action.actionName;
      item.assetKind = "animate-createjs";
      item.assetUrl = action.assetUrl;
      item.previewUrl = action.thumbUrl;
      item.sourceWidth = action.sourceWidth;
      item.sourceHeight = action.sourceHeight;
      item.actionDurationMs = action.durationMs;
      item.sourceParts = [];
      item.autoDetectedParts = false;
      item.partReplacements = {};
      item.partOverrides = {};
    });
    setActiveCharacterPart(null);
    setPartReplacementBrowserOpen(false);
  }, [characterLibraryActions, mutate, selectedObjectId]);


  const setCharacterPartsReady = useCallback((id: string, parts: CharacterPartDescriptor[], autoDetected: boolean, contentBounds?: { width: number; height: number }) => {
    setDraft((current) => {
      if (!current || parts.length === 0) return current;
      let changed = false;
      const objects = current.objects.map((item) => {
        if (item.id !== id) return item;
        const before = JSON.stringify(item.sourceParts || []);
        const after = JSON.stringify(parts);
        if (before === after && Boolean(item.autoDetectedParts) === autoDetected) return item;
        changed = true;
        return { ...item, sourceParts: parts, autoDetectedParts: autoDetected, partOverrides: item.partOverrides || {}, colorOverrides: item.colorOverrides || {} };
      });
      if (!changed) return current;
      setDirty(true);
      return { ...current, objects };
    });
  }, []);

  /** Moves given where the objects are drawn: a whole ⌘G group's move goes into its motion; any
   *  other object is moved itself (a keyframed character at its keyframe). */
  const moveInto = (data: EditorData, moves: Array<{ id: string; x: number; y: number }>) => {
    const multi = multiEditRef.current;
    const motionsBefore = multi ? snapshotGroupMotions(data.objects) : null;
    const handled = applyWholeGroupEdits(data, moves.map(({ id, x, y }) => ({ id, patch: { x, y } })), playhead, enteredObjectGroupRef.current);
    const byId = new Map(moves.map((entry) => [entry.id, entry]));
    for (const item of data.objects) {
      const target = byId.get(item.id);
      if (!target || handled.has(item.id)) continue;
      const own = toOwnPatch(item, { x: target.x, y: target.y }, playhead);
      if (multi) { moveAcrossFrames(data, item, own.x!, own.y!, playhead, multi, byId); continue; }
      if (item.type === "character" && (item.keyframes || []).length > 0) moveKeyframedPosition(item, playhead, own.x!, own.y!);
      else { item.x = own.x!; item.y = own.y!; }
    }
    if (multi && motionsBefore) spreadGroupMoves(data.objects, motionsBefore, multi);
  };
  const moveObject = useCallback((id: string, x: number, y: number) => {
    mutate((data) => moveInto(data, [{ id, x, y }]));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mutate, playhead]);

  /** A copy of each of these layers, right below it. The copies get groups of their own, so what a group does next is not theirs. */
  const leaveCopies = (data: EditorData, ids: string[], stamp: number) => {
    const wanted = new Set(ids), copies: EditorObject[] = [];
    data.objects = data.objects.flatMap((item, index) => {
      if (!wanted.has(item.id)) return [item];
      const copy = clone(item);
      copy.id = `${String(item.id).split("-copy-")[0]}-copy-${stamp}${index}`;
      copies.push(copy);
      return [copy, item];
    });
    retagCopies(copies, stamp);
  };
  /** Option/Alt + drag (Illustrator): a copy stays where the layers were, directly below them; the
   *  dragged layers move and stay selected on top. One edit, so one undo step. */
  const duplicateMovedObjects = useCallback((moves: Array<{ id: string; x: number; y: number }>) => {
    const stamp = Date.now();
    mutate((data) => {
      leaveCopies(data, moves.map((entry) => entry.id), stamp);
      moveInto(data, moves);
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mutate, playhead]);

  /** Scissors (C): drawing `id`'s path cut on `segment` at `t`. A closed path opens there; an open one becomes two drawings that meet
   *  there, the second just above the first on the same layer (Illustrator), each then moved on its own. One undo step. */
  const cutDrawingAt = useCallback((id: string, pathIndex: number, segment: number, t: number) => {
    const item = draftRef.current?.objects.find((object) => object.id === id);
    const path = item?.paths?.[pathIndex];
    if (!item || !path) return;
    const pieces = cutPath(path, segment, t);
    if (pieces.length === 1 && pieces[0] === path) { showNotice("That is the end of the line: click somewhere along it to cut it."); return; }
    const stamp = Date.now();
    mutate((data) => {
      const index = data.objects.findIndex((object) => object.id === id);
      const target = data.objects[index];
      if (!target?.paths) return;
      // Its points were edited: no longer a Shapes-tool shape.
      const shared: EditorObject = { ...target, ...plainShape };
      // The two pieces share the layer row (a fresh one when the drawing had a row of its own).
      if (pieces.length > 1 && !shared.layer) { shared.layer = `layer-${stamp.toString(36)}`; shared.layerName = target.name || "Drawing"; }
      data.objects[index] = recentre({ ...shared, paths: target.paths.map((p, i) => (i === pathIndex ? pieces[0] : p)) });
      if (pieces.length < 2) return;
      const piece = recentre({ ...clone(shared), id: `${String(id).split("-cut-")[0]}-cut-${stamp}`, name: `${target.name || "Drawing"} (cut)`, paths: [pieces[1]] });
      data.objects.splice(index + 1, 0, piece);
    });
    showNotice(pieces.length > 1 ? "Cut in two: move either piece with V or A." : "Cut open: the shape is now an open path.");
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mutate]);

  /** Option+drag with Direct Selection (A): copies stay where the drawings are, just below them (the drag then changes the drawings). */
  const copyDrawingsInPlace = useCallback((ids: string[]) => {
    const stamp = Date.now();
    mutate((data) => leaveCopies(data, ids, stamp));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mutate]);

  /** Multi-selection drag: every moved layer is committed in one edit (one undo step). */
  const moveObjects = useCallback((moves: Array<{ id: string; x: number; y: number }>) => {
    mutate((data) => moveInto(data, moves));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mutate, playhead]);

  const applyScaleRotate = useCallback((scalePercent: number, rotateDegrees: number) => {
    const ids = new Set(selectedObjectIds);
    if (!ids.size) return;
    const factor = scalePercent / 100;
    // A selected character part (double-click mode): only that part scales and turns, around its
    // registration point, exactly like the part box's corner handles.
    const partOwner = selectedObjectIds.length === 1 && activeCharacterPart ? draft?.objects.find((item) => item.id === selectedObjectIds[0] && item.type === "character") : undefined;
    if (partOwner && activeCharacterPart) {
      const current = resolvePartTransformAtTime(partOwner, activeCharacterPart, playhead);
      const rotation = Number(current.rotation || 0) + rotateDegrees;
      transformCharacterPart(partOwner.id, activeCharacterPart, {
        scale: Math.min(20, Math.max(0.02, Number(current.scale ?? 1) * factor)),
        rotation: ((rotation % 360) + 540) % 360 - 180,
      });
      return;
    }
    const radians = (rotateDegrees * Math.PI) / 180;
    const cos = Math.cos(radians);
    const sin = Math.sin(radians);
    const wrapDegrees = (value: number) => {
      let next = value % 360;
      if (next > 180) next -= 360;
      if (next <= -180) next += 360;
      return next;
    };
    // Where the objects are drawn now; several turn and scale about one point: a whole ⌘G group's
    // registration point, else the selection's centre. The commit sorts out group motion.
    const states = (draft?.objects || [])
      .filter((item) => ids.has(item.id) && (item.type !== "background" || item.placed) && item.type !== "audio")
      .map((item) => ({ item, current: resolveObjectTransformAtTime(item, playhead) }));
    if (!states.length) return;
    const xs = states.map((state) => state.current.x);
    const ys = states.map((state) => state.current.y);
    const group = states[0].item.group;
    const wholeGroup = group && group !== enteredObjectGroup && (draft?.objects || []).filter((item) => item.group === group && !item.locked).every((item) => ids.has(item.id));
    const pivot = (wholeGroup && groupPivotAtTime(states[0].item.groupMotion, playhead))
      || { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
    transformObjectsRef.current(states.map(({ item, current }) => {
      let x = current.x;
      let y = current.y;
      if (states.length > 1) {
        // Positions scale and turn (clockwise, like Animate) around that point.
        const dx = (current.x - pivot.x) * factor;
        const dy = (current.y - pivot.y) * factor;
        x = pivot.x + dx * cos - dy * sin;
        y = pivot.y + dx * sin + dy * cos;
      }
      return { id: item.id, patch: { x, y, scale: Math.min(20, Math.max(0.02, Number(current.scale || 1) * factor)), rotation: wrapDegrees(Number(current.rotation || 0) + rotateDegrees) } };
    }));
    // transformCharacterPart is declared below; it only depends on mutate and playhead (listed here).
  }, [activeCharacterPart, draft, enteredObjectGroup, mutate, playhead, selectedObjectIds]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- Copy / Cut / Paste layers (Cmd/Ctrl+C, X, V; Cmd/Ctrl+Shift+V = Paste in Place), as in
  // Animate. Whole layers with everything on them (pose, part edits, colours, keyframes, timing).
  // The clipboard lives in this browser / app while it is open, so it works across scenes and projects.
  // Body parts selected inside a character: they are copied as a part layer (a copy of the
  // character that draws only those parts, with their animation and edits).
  const selectedPartsForClipboard = () => {
    const object = draft?.objects.find((item) => item.id === selectedObjectId);
    if (!object || object.type !== "character" || !activeCharacterPart || partReplacementBrowserOpen) return null;
    return { object, keys: partMembers(activeCharacterPart) };
  };
  const copyParts = (): boolean => {
    const picked = selectedPartsForClipboard();
    if (!picked) return false;
    const { object, keys } = picked;
    const layer: EditorObject = { ...clone(object), name: `${object.name} · ${keys.length === 1 ? partTitle(keys[0]) : `${keys.length} parts`}`, onlyParts: keys };
    const point = resolveCharacterTransformAtTime(object, playhead);
    // One part: remember its library symbol, so it can replace a part of another character.
    let symbol = "";
    if (keys.length === 1) {
      try { symbol = partsAccessRef.current?.(object.id)?.cbPartSymbolName?.(keys[0]) || ""; } catch { symbol = ""; }
    }
    writeLayerClipboard({ objects: [layer], centre: { x: point.x, y: point.y }, parts: { keys, assetUrl: object.assetUrl, characterName: object.name, symbol } });
    showNotice(`Copied ${keys.length === 1 ? partTitle(keys[0]) : `${keys.length} parts`} — ⌘V pastes them as a layer, or onto a selected part of a character to replace it.`);
    return true;
  };
  const copyLayers = (): boolean => {
    if (!draft) return false;
    // Direct Selection (A) with points or segments picked: only those are copied (Illustrator), each drawing's picked paths whole
    // and runs of picked segments as open paths (lib/drawing copiedPieces); ⌘V / ⌘F / ⌘B paste them as new drawings.
    const pieces = activeTool === "direct" && !nativePoseOpen ? directCopyNow() : null;
    if (pieces) {
      const copied = pieces.flatMap(({ drawing, paths }) => {
        const real = draft.objects.find((item) => item.id === drawing.id);
        if (!real || real.type !== "drawing") return [];
        const whole = JSON.stringify(paths) === JSON.stringify(real.paths || []);
        const next: EditorObject = { ...clone(real), paths: clone(paths) };
        // A piece is no longer the Circle / Rectangle it came from: plain points.
        if (!whole) for (const key of SHAPE_KEYS) delete (next as Record<string, unknown>)[key];
        return [whole ? next : recentre(next)];
      });
      if (copied.length) {
        const xs = copied.map((item) => Number(item.x || 0)), ys = copied.map((item) => Number(item.y || 0));
        writeLayerClipboard({ objects: copied, centre: { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 } });
        const open = pieces.reduce((sum, piece) => sum + piece.paths.filter((path) => !path.closed).length, 0);
        showNotice(`Copied ${open ? `${open} open path${open === 1 ? "" : "s"}` : "the picked paths"}: ⌘V pastes, ⌘F in front, ⌘B behind.`);
        return true;
      }
    }
    if (activeCharacterPart && !partReplacementBrowserOpen) return copyParts();
    if (activeCharacterPart || characterIsolated) { showNotice("Select the parts to copy (click, Shift+click or drag a box), or press Esc to copy the whole character."); return false; }
    const ids = new Set(selectedObjectIds);
    const objects = draft.objects.filter((item) => ids.has(item.id) && item.type !== "empty");
    if (!objects.length) return false;
    const points = objects.map((item) => (item.type === "character" ? resolveCharacterTransformAtTime(item, playhead) : { x: Number(item.x || 0), y: Number(item.y || 0) }));
    const centre = {
      x: (Math.min(...points.map((point) => point.x)) + Math.max(...points.map((point) => point.x))) / 2,
      y: (Math.min(...points.map((point) => point.y)) + Math.max(...points.map((point) => point.y))) / 2,
    };
    writeLayerClipboard({ objects: clone(objects), centre });
    return true;
  };
  const cutLayers = () => {
    const picked = activeCharacterPart && !partReplacementBrowserOpen ? selectedPartsForClipboard() : null;
    if (picked) {
      // Cut parts: copied, then hidden in the character (like Delete).
      if (!copyParts()) return;
      mutate((data) => {
        const item = data.objects.find((entry) => entry.id === picked.object.id);
        if (!item) return;
        item.partOverrides = { ...(item.partOverrides || {}) };
        for (const key of picked.keys) item.partOverrides[key] = { ...(item.partOverrides[key] || {}), visible: false };
      });
      setActiveCharacterPart(null);
      setPartReplacementBrowserOpen(false);
      return;
    }
    if (!copyLayers()) return;
    const ids = new Set(selectedObjectIds);
    mutate((data) => { data.objects = data.objects.filter((item) => !ids.has(item.id)); });
    selectObject(null);
  };
  /** Paste: in the middle of the view, or in place. Front / back (Illustrator): in place, directly
   *  above / below the selected layers (nothing selected: on top / just above the background). */
  const pasteLayers = (inPlace: boolean, where: "top" | "front" | "back" = "top") => {
    const clip = readLayerClipboard();
    if (!clip || !draft) { showNotice("Nothing to paste. Select layers and press Cmd/Ctrl+C first."); return; }
    // A copied body part pasted onto one selected part of a character replaces that part with it
    // (it keeps playing its own animation); anywhere else it is pasted as a part layer.
    const targetCharacter = draft.objects.find((item) => item.id === selectedObjectId);
    if (clip.parts && targetCharacter?.type === "character" && activeCharacterPart && !partReplacementBrowserOpen && !isMultiPartKey(activeCharacterPart)) {
      const parts = clip.parts;
      if (!parts.symbol || !parts.assetUrl) { showNotice("Copy a single part to replace a part with it (several parts paste as a layer — press Esc first)."); return; }
      const targetPart = activeCharacterPart;
      void exportSourceOfPlayer(parts.assetUrl).then((source) => {
        if (!source) { showNotice("Couldn't find the copied part's character file.", "error"); return; }
        applyLibraryPartReplacement(targetPart, symbolPlayerUrl(source, parts.symbol!), `${parts.characterName} · ${partTitle(parts.keys[0])}`, "source-symbol");
        showNotice(`Replaced ${partTitle(targetPart)} with ${parts.characterName}'s ${partTitle(parts.keys[0])}.`);
      });
      return;
    }
    const target = inPlace || where !== "top" ? clip.centre : (viewCenterRef.current?.() || clip.centre);
    const dx = target.x - clip.centre.x, dy = target.y - clip.centre.y;
    const stamp = Date.now();
    const pasted = retagCopies(clip.objects.map((item, index) => {
      const copy = clone(item);
      copy.id = `${String(item.id).split("-copy-")[0]}-copy-${stamp}${index}`;
      if (dx || dy) {
        // Paste in Center moves the copy and its whole motion path with it.
        copy.x = Number(copy.x || 0) + dx;
        copy.y = Number(copy.y || 0) + dy;
        copy.keyframes = (copy.keyframes || []).map((frame) => ({ ...frame, x: Number(frame.x || 0) + dx, y: Number(frame.y || 0) + dy }));
      }
      return copy;
    }), stamp);
    const selectedIds = new Set(selectedIdsRef.current);
    mutate((data) => {
      const sharing = pasted.filter(sharesLayers);
      // Paste in front / in back (Illustrator) of shapes on one layer: on that layer, right above / below them.
      const pickedHere = data.objects.filter((item) => selectedIds.has(item.id));
      const pickedKeys = new Set(pickedHere.map(layerKeyOf));
      if (where !== "top" && pickedHere.length && pickedKeys.size === 1 && sharing.length === pasted.length && pickedHere.every(sharesLayers)) {
        const key = [...pickedKeys][0], ref = pickedHere[where === "front" ? pickedHere.length - 1 : 0];
        for (const item of pasted) {
          item.layer = key;
          if (ref.layerName) item.layerName = ref.layerName; else delete item.layerName;
          item.startTime = ref.startTime;
          if (ref.actionDurationMs) item.actionDurationMs = ref.actionDurationMs; else delete item.actionDurationMs;
          delete item.group; delete item.groupName;
          if (ref.group) { item.group = ref.group; if (ref.groupName) item.groupName = ref.groupName; }
        }
        const at = data.objects.indexOf(ref) + (where === "front" ? 1 : 0);
        data.objects.splice(at, 0, ...pasted);
        return;
      }
      // Plain paste (Animate / Illustrator): text, images and shapes go onto the selected layer, else the current drawing layer.
      const target = where === "top" && selectedIds.size === 1 ? data.objects.find((item) => selectedIds.has(item.id)) : undefined;
      const key = target && target.type !== "empty" ? layerKeyOf(target) : where === "top" && !selectedIds.size ? currentDrawLayer(data) : null;
      if (key && sharing.length && joinLayer(data, sharing, key, playhead)) {
        data.objects.push(...pasted.filter((item) => !sharing.includes(item)));
        return;
      }
      const indexes = data.objects.map((item, index) => (selectedIds.has(item.id) ? index : -1)).filter((index) => index >= 0);
      const at = where === "front" ? (indexes.length ? Math.max(...indexes) + 1 : data.objects.length)
        : where === "back" ? (indexes.length ? Math.min(...indexes) : backgroundFloor(data.objects))
          : data.objects.length; // new layers on top, in the copied order
      data.objects.splice(at, 0, ...pasted);
    });
    setActiveCharacterPart(null);
    setPartReplacementBrowserOpen(false);
    // With Direct Selection (A) the pasted drawings come in with all their points picked (Illustrator).
    if (activeTool === "direct") pickAllPointsOf(pasted.filter((item) => item.type === "drawing").map((item) => item.id));
    changeSelection(pasted.map((item) => item.id));
    // The timeline highlights the pasted objects' layers (not the frames picked before).
    frameSelectionFromCanvasRef.current = false;
    setFrameSelection(null);
  };
  // ---- Distribute to Layers (Animate ⇧⌘D): each body part of the character (or each selected part)
  // on its own layer, stacked back to front as drawn, so the character looks the same. "animated":
  // part layers (a copy of the character drawing only that part); "still": a vector picture of the
  // part as it is now (SVG). Distributing every part replaces the character's layer.
  const distributeParts = async (mode: "animated" | "still") => {
    const object = draft?.objects.find((item) => item.id === selectedObjectId);
    if (!object || object.type !== "character") { showNotice("Select a character, or some of its parts, to distribute them to layers."); return; }
    const selection = activeCharacterPart && !partReplacementBrowserOpen ? partMembers(activeCharacterPart) : [];
    const all = selection.length === 0;
    type StackPart = { key: string; label: string };
    const player = partsAccessRef.current?.(object.id);
    let parts: StackPart[] = [];
    try { parts = player?.cbPartsByStack?.(all ? undefined : selection) || []; } catch { parts = []; }
    if (!parts.length) { showNotice("No body parts were found in this character to distribute."); return; }
    if (mode === "animated" && parts.length > 8
      && !window.confirm(`Distribute ${parts.length} parts to layers?\n\nEach part layer plays its own copy of ${object.name}'s animation, so this many layers can make the editor slower. (Distribute as Still makes light vector pictures instead.)`)) return;
    const stamp = Date.now();
    const layers: EditorObject[] = mode === "still"
      ? await stillPartLayers(object, parts, stamp)
      : parts.map((part, index) => ({ ...clone(object), id: `${object.id}-part-${stamp}${index}`, name: `${object.name} · ${partTitle(part.key, part.label)}`, onlyParts: [part.key], partGroups: undefined, layer: undefined, layerName: undefined }));
    if (!layers.length) return;
    mutate((data) => {
      const at = data.objects.findIndex((item) => item.id === object.id);
      if (at < 0) return;
      if (all) { data.objects.splice(at, 1, ...layers); return; }
      const item = data.objects[at];
      item.partOverrides = { ...(item.partOverrides || {}) };
      for (const part of parts) item.partOverrides[part.key] = { ...(item.partOverrides[part.key] || {}), visible: false };
      data.objects.splice(at + 1, 0, ...layers);
    });
    setActiveCharacterPart(null);
    setPartReplacementBrowserOpen(false);
    setCharacterIsolated(false);
    setEnteredGroupId(null);
    changeSelection(layers.map((layer) => layer.id));
    showNotice(`Distributed ${layers.length} part${layers.length === 1 ? "" : "s"} to ${mode === "still" ? "vector picture " : ""}layers.`);
  };
  /** Distribute as Still: each part as a vector picture layer (SVG from the native drawing or the player, cbPartsToSvg),
   *  placed exactly where the part is drawn now — same size, turn, stretch and flip as the character. */
  async function stillPartLayers(object: EditorObject, parts: Array<{ key: string; label: string }>, stamp: number): Promise<EditorObject[]> {
    if (!project) return [];
    const player = partsAccessRef.current?.(object.id);
    if (!player?.cbPartsToSvg) { showNotice("This character's player isn't ready — try again in a moment.", "error"); return []; }
    const t = resolveCharacterTransformAtTime(object, playhead);
    const stretchX = Number(object.stretchX ?? 1);
    const stretchY = Number(object.stretchY ?? 1);
    const flip = object.flipX ? -1 : 1;
    const angle = (Number(t.rotation || 0) * Math.PI) / 180;
    const layers: EditorObject[] = [];
    const skipped: Record<string, number> = {};
    for (const [index, part] of parts.entries()) {
      showNotice(`Making vector pictures… ${index + 1} / ${parts.length}`);
      const result = player.cbPartsToSvg([part.key]);
      if (!result || "error" in result) continue;
      for (const [what, count] of Object.entries(result.skipped || {})) skipped[what] = (skipped[what] || 0) + count;
      const name = `${object.name} · ${partTitle(part.key, part.label)}`;
      let url = "";
      try {
        const file = new File([result.svg], `${name.replace(/[^\w.-]+/g, "-")}.svg`, { type: "image/svg+xml" });
        url = (await api.uploadAsset(project.id, "background", file)).url;
      } catch { continue; }
      // Player px → stage px, as the character is drawn (its box is the player, centred on x, y).
      const kx = ((object.sourceWidth || result.playerWidth) * t.scale * stretchX) / result.playerWidth;
      const ky = ((object.sourceHeight || result.playerHeight) * t.scale * stretchY) / result.playerHeight;
      const lx = (result.x + result.width / 2 - result.playerWidth / 2) * kx * flip;
      const ly = (result.y + result.height / 2 - result.playerHeight / 2) * ky;
      layers.push({
        id: `${object.id}-still-${stamp}${index}`, type: "prop", name, assetKind: "image", assetUrl: url, mimeType: "image/svg+xml",
        sourceWidth: result.width, sourceHeight: result.height,
        x: t.x + lx * Math.cos(angle) - ly * Math.sin(angle), y: t.y + lx * Math.sin(angle) + ly * Math.cos(angle),
        scale: t.scale * ((object.sourceWidth || result.playerWidth) / result.playerWidth), stretchX, stretchY,
        rotation: t.rotation || 0, flipX: Boolean(object.flipX), skewX: object.skewX, skewY: object.skewY, opacity: object.opacity ?? 1,
        startTime: object.startTime, actionDurationMs: object.actionDurationMs,
      });
    }
    const notes = Object.entries(skipped).map(([what, count]) => `${count} ${what}${count > 1 ? "s" : ""}`);
    if (notes.length) window.setTimeout(() => showNotice(`Vector pictures made; not converted: ${notes.join(", ")}.`), 4200);
    if (!layers.length) showNotice("Couldn't make vector pictures of these parts.", "error");
    return layers;
  }
  // ---- Merge Layers (⇧⌘M): the selected layers become one layer holding all their objects, kept
  // together in the stacking order at the top layer's place. Distribute to Layers splits it again.
  const mergeLayers = (keysIn?: string[]) => {
    if (!draft) return;
    const keys = Array.from(new Set(keysIn?.length ? keysIn : [
      ...selectedObjectIds.map((id) => draft.objects.find((item) => item.id === id)).filter((item): item is EditorObject => Boolean(item)).map((item) => rowKeyOf(item, enteredObjectGroup)),
      ...(frameSelection ? selectionLayerIds(frameSelection) : []),
    ]));
    if (keys.some(isGroupRow)) { showNotice("A group can't be merged — double-click it to go inside and merge its layers there."); return; }
    if (keys.length < 2) { showNotice("Select two or more layers to merge (Shift+click them on the canvas, or drag across their frames)."); return; }
    if (mixesSound(draft.objects.filter((item) => keys.includes(layerKeyOf(item))))) { showNotice(AUDIO_LAYER_NOTICE); return; }
    if (!canShareLayer(draft.objects.filter((item) => keys.includes(layerKeyOf(item))))) {
      showNotice("A character's layer holds just its character — merge layers of text, images and shapes, or body-part layers of one character.");
      return;
    }
    const tops = keys.map((key) => ({ key, at: draft.objects.reduce((top, item, index) => (layerKeyOf(item) === key ? index : top), -1) })).filter((entry) => entry.at >= 0).sort((a, b) => b.at - a.at);
    const topKey = tops[0]?.key;
    if (!topKey) return;
    const topMembers = draft.objects.filter((item) => layerKeyOf(item) === topKey);
    // The merged layer keeps the top layer's own name (an unnamed one shows its objects' names).
    const name = topMembers[topMembers.length - 1]?.layerName;
    const memberIds: string[] = [];
    mutate((data) => {
      const inMerge = (item: EditorObject) => keys.includes(layerKeyOf(item)) && item.type !== "empty";
      const merged = data.objects.filter(inMerge);
      const topIndex = data.objects.reduce((top, item, index) => (inMerge(item) ? index : top), -1);
      const below = data.objects.slice(0, topIndex + 1).filter((item) => !inMerge(item) && !(keys.includes(layerKeyOf(item)) && item.type === "empty"));
      const above = data.objects.slice(topIndex + 1);
      merged.forEach((item) => { item.layer = topKey; if (name) item.layerName = name; else delete item.layerName; memberIds.push(item.id); });
      data.objects = [...below, ...merged, ...above];
    });
    window.setTimeout(() => changeSelection(memberIds), 0);
    showNotice(name ? `Merged ${keys.length} layers into “${name}”.` : `Merged ${keys.length} layers into one — double-click its name to rename it.`);
  };
  const splitLayers = (keys: string[]) => {
    const split = new Set(keys);
    // Each object's layer is named after the object again.
    mutate((data) => data.objects.forEach((item) => { if (split.has(layerKeyOf(item))) { delete item.layer; delete item.layerName; } }));
    showNotice("Each object is on a layer of its own again.");
  };
  const layerCommandsRef = useRef({ mergeLayers, splitLayers });
  layerCommandsRef.current = { mergeLayers, splitLayers };
  const distributeRef = useRef(distributeParts);
  distributeRef.current = distributeParts;
  useEffect(() => {
    const onDistributeKey = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || !event.shiftKey || event.altKey || (event.code !== "KeyD" && event.code !== "KeyM")) return;
      const target = event.target as HTMLElement | null;
      if (target && (["input", "textarea", "select"].includes((target.tagName || "").toLowerCase()) || target.isContentEditable)) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.code === "KeyM") { layerCommandsRef.current.mergeLayers(); return; }
      // Several objects selected: each to a layer of its own; one character: its body parts.
      const ids = useEditorStore.getState().selectedObjectIds;
      if (ids.length > 1) {
        const objects = draftRef.current?.objects || [];
        layerCommandsRef.current.splitLayers(Array.from(new Set(ids.map((id) => objects.find((item) => item.id === id)).filter((item): item is EditorObject => Boolean(item)).map(layerKeyOf))));
        return;
      }
      void distributeRef.current("animated");
    };
    window.addEventListener("keydown", onDistributeKey, { capture: true });
    return () => window.removeEventListener("keydown", onDistributeKey, { capture: true });
  }, []);

  // Arrange (Illustrator): front / back of everything, or one step past the next layer. "Back" stays
  // above the background pictures at the bottom, which would otherwise hide the layers.
  const arrangeLayers = (mode: "front" | "back" | "forward" | "backward") => {
    const ids = new Set(selectedIdsRef.current);
    if (ids.size === 0) return;
    mutate((data) => {
      const objects = data.objects;
      // Shapes on one shared layer (Illustrator): they move in the layer's own stacking, and the layer keeps its place.
      const picked = objects.filter((item) => ids.has(item.id));
      const keys = new Set(picked.map(layerKeyOf));
      if (keys.size === 1) {
        const key = [...keys][0];
        const slots = objects.map((item, index) => (layerKeyOf(item) === key ? index : -1)).filter((index) => index >= 0);
        if (slots.length > picked.length) {
          let members = slots.map((index) => objects[index]);
          if (mode === "front" || mode === "back") {
            const moving = members.filter((item) => ids.has(item.id)), rest = members.filter((item) => !ids.has(item.id));
            members = mode === "front" ? [...rest, ...moving] : [...moving, ...rest];
          } else if (mode === "forward") {
            for (let index = members.length - 2; index >= 0; index -= 1) if (ids.has(members[index].id) && !ids.has(members[index + 1].id)) [members[index], members[index + 1]] = [members[index + 1], members[index]];
          } else {
            for (let index = 1; index < members.length; index += 1) if (ids.has(members[index].id) && !ids.has(members[index - 1].id)) [members[index], members[index - 1]] = [members[index - 1], members[index]];
          }
          slots.forEach((slot, index) => { objects[slot] = members[index]; });
          return;
        }
      }
      if (mode === "front" || mode === "back") {
        const moving = objects.filter((item) => ids.has(item.id));
        const rest = objects.filter((item) => !ids.has(item.id));
        const at = mode === "front" ? rest.length : backgroundFloor(rest);
        data.objects = [...rest.slice(0, at), ...moving, ...rest.slice(at)];
        return;
      }
      if (mode === "forward") {
        for (let index = objects.length - 2; index >= 0; index -= 1) {
          if (ids.has(objects[index].id) && !ids.has(objects[index + 1].id)) [objects[index], objects[index + 1]] = [objects[index + 1], objects[index]];
        }
        return;
      }
      const floor = backgroundFloor(objects.filter((item) => !ids.has(item.id)));
      for (let index = 1; index < objects.length; index += 1) {
        if (ids.has(objects[index].id) && !ids.has(objects[index - 1].id) && index - 1 >= floor) [objects[index], objects[index - 1]] = [objects[index - 1], objects[index]];
      }
    });
  };
  const clipboardActionsRef = useRef({ copy: copyLayers, cut: cutLayers, paste: pasteLayers, arrange: arrangeLayers });
  clipboardActionsRef.current = { copy: copyLayers, cut: cutLayers, paste: pasteLayers, arrange: arrangeLayers };

  /** Several objects transformed together (the group box of a multi-selection): one undo step. */
  /** Values come from the canvas (where objects are drawn): a whole ⌘G group's move, turn or size
   *  goes into its motion; other objects get them as their own (their group's motion taken off). */
  const transformInto = (data: EditorData, entries: Array<{ id: string; patch: TransformPatch }>) => {
      // A group's motion has no mirror of its own: a reflection goes to the objects themselves.
      const mirrored = entries.some(({ patch }) => patch.flipX != null);
      const handled = mirrored ? new Set<string>() : applyWholeGroupEdits(data, entries, playhead, enteredObjectGroupRef.current);
      entries.forEach(({ id, patch: drawnPatch }) => {
      const item = data.objects.find((object) => object.id === id);
      if (!item || handled.has(id)) return;
      const patch = toOwnPatch(item, drawnPatch, playhead);
      // Character keyframes hold the position (and size, turn and stretch: below); see resolveCharacterTransformAtTime.
      const hasPositionPatch = patch.x != null || patch.y != null;
      if ((item.keyframes || []).length > 0 && hasPositionPatch) {
        const current = resolveCharacterTransformAtTime(item, playhead);
        moveKeyframedPosition(item, playhead, patch.x ?? current.x, patch.y ?? current.y);
      } else {
        if (patch.x != null) item.x = patch.x;
        if (patch.y != null) item.y = patch.y;
      }
      const stretchX = patch.stretchX != null ? Math.max(0.02, Math.min(50, patch.stretchX)) : undefined;
      const stretchY = patch.stretchY != null ? Math.max(0.02, Math.min(50, patch.stretchY)) : undefined;
      // A keyframed character's size, turn and stretch belong to its keyframes, so a classic tween zooms and turns it (Animate).
      if ((item.keyframes || []).length > 0 && (patch.scale != null || patch.rotation != null || stretchX != null || stretchY != null)) {
        setKeyframedLook(item, playhead, { ...(patch.scale != null ? { scale: patch.scale } : {}), ...(patch.rotation != null ? { rotation: patch.rotation } : {}), ...(stretchX != null ? { stretchX } : {}), ...(stretchY != null ? { stretchY } : {}) });
      } else {
        if (patch.scale != null) item.scale = patch.scale;
        if (patch.rotation != null) item.rotation = patch.rotation;
        if (stretchX != null) item.stretchX = stretchX;
        if (stretchY != null) item.stretchY = stretchY;
      }
      if (patch.skewX != null) item.skewX = Math.max(-80, Math.min(80, patch.skewX));
      if (patch.skewY != null) item.skewY = Math.max(-80, Math.min(80, patch.skewY));
      if (patch.flipX != null) item.flipX = patch.flipX;
      // The registration point may sit outside the object (Animate), within reason.
      if (patch.pivotX != null) item.pivotX = Math.max(-2, Math.min(3, patch.pivotX));
      if (patch.pivotY != null) item.pivotY = Math.max(-2, Math.min(3, patch.pivotY));
      });
  };
  const transformObjects = useCallback((entries: Array<{ id: string; patch: TransformPatch }>) => {
    mutate((data) => transformInto(data, entries));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mutate, playhead]);
  const transformObjectsRef = useRef(transformObjects);
  transformObjectsRef.current = transformObjects;
  const transformObject = useCallback((id: string, patch: TransformPatch) => transformObjects([{ id, patch }]), [transformObjects]);

  // ---- Transform panel and Align (Illustrator). A layer's numbers describe its artwork box (what
  // the selection hugs): X / Y are its registration point on the stage, W / H its size; size,
  // rotation and skew keep that point in place. A selected part shows its own move, size (% of the
  // part), rotation and skew, and turns around its own registration point.
  useEffect(() => { if (activeTool === "select" || activeTool === "direct" || activeTool === "scale" || activeTool === "rotate" || activeTool === "reflect") setLastEditTool(activeTool); }, [activeTool]);
  const layerState = (item: EditorObject) => {
    const position = item.type === "character" || (item.keyframes || []).length ? resolveCharacterTransformAtTime(item, playhead) : { x: Number(item.x || 0), y: Number(item.y || 0), rotation: Number(item.rotation || 0) };
    const orientation: Orientation = { rotation: Number(position.rotation || 0), skewX: Number(item.skewX || 0), skewY: Number(item.skewY || 0), flipX: Boolean(item.flipX) };
    return { position: { x: position.x, y: position.y }, orientation, box: layerGeometryRef.current?.(item.id) || null };
  };
  const transformTarget = () => {
    if (!draft || selectedObjectIds.length !== 1) return null;
    const item = draft.objects.find((object) => object.id === selectedObjectIds[0]);
    if (!item || (item.type === "background" && !item.placed) || item.type === "audio" || item.type === "empty") return null;
    if (item.type === "character" && activeCharacterPart) {
      const part = resolvePartTransformAtTime(item, activeCharacterPart, playhead);
      return { kind: "part" as const, item, part, partKey: activeCharacterPart };
    }
    const state = layerState(item);
    return state.box ? { kind: "layer" as const, item, ...state, box: state.box } : null;
  };
  const transformReadRef = useRef<() => TransformReading | null>(() => null);
  transformReadRef.current = () => {
    if (symbolView && multiProps.length > 1) {
      // Several parts: the box that holds them (its reference point, its size); Rotate turns them all by the number typed.
      const infos = groupInfosRef.current;
      if (!infos.length) return null;
      const rect = stageRectOf(infos), at = { x: rect.left + transformReference.rx * (rect.right - rect.left), y: rect.top + transformReference.ry * (rect.bottom - rect.top) };
      return { mode: "layer", targetLabel: `${symbolObjectNow?.name || "Character"} › ${multiProps.length} parts`, scaleStrokesAvailable: false,
        values: { x: at.x, y: at.y, w: rect.right - rect.left, h: rect.bottom - rect.top, rotation: 0, skew: 0 } };
    }
    if (symbolView && pickedProp) {
      // Inside a pose: the picked part's own numbers (position in the pose, size in %, turn and skew in degrees).
      const info = partInfoRef.current, level = symbolLevelNow;
      if (!info || !canTransform(info) || info.prop !== pickedProp) return null;
      const layer = level?.data.layers.find((item) => (item.props || []).includes(pickedProp));
      return {
        mode: "part", targetLabel: `${symbolObjectNow?.name || "Character"} › ${layer?.name || pickedProp}`, scaleStrokesAvailable: false,
        values: { x: info.x, y: info.y, w: info.sx * 100, h: info.sy * 100, rotation: info.sky, skew: info.skx - info.sky },
      };
    }
    const target = transformTarget();
    if (!target) return null;
    if (target.kind === "part") {
      const { part } = target;
      const scale = Math.max(0.02, Number(part.scale ?? 1));
      return {
        mode: "part", targetLabel: partLabel(target.item, target.partKey), scaleStrokesAvailable: false,
        values: { x: part.offsetX, y: part.offsetY, w: scale * Number(part.stretchX ?? 1) * 100, h: scale * Number(part.stretchY ?? 1) * 100, rotation: part.rotation, skew: Number(part.skewX || 0) },
      };
    }
    const reference = toStage(target.position, target.orientation, localReference(target.box, transformReference.rx, transformReference.ry));
    return {
      mode: "layer", targetLabel: target.item.name || "Layer", scaleStrokesAvailable: target.item.type === "character",
      values: { x: reference.x, y: reference.y, w: target.box.width, h: target.box.height, rotation: target.orientation.rotation, skew: target.orientation.skewX },
    };
  };
  const readTransform = useCallback(() => transformReadRef.current(), []);
  const transformChangeRef = useRef<(field: TransformField, value: number) => void>(() => undefined);
  transformChangeRef.current = (field, value) => {
    if (symbolView && multiProps.length > 1) {
      const infos = groupInfosRef.current, plans = groupPlans(infos.map((info) => info.prop));
      if (!infos.length || !plans || !Number.isFinite(value)) return;
      const rect = stageRectOf(infos), width = rect.right - rect.left, height = rect.bottom - rect.top;
      const anchor: Pt = [rect.left + transformReference.rx * width, rect.top + transformReference.ry * height];
      let L: [number, number, number, number] = [1, 0, 0, 1], shift: Pt = [0, 0];
      if (field === "x") shift = [value - anchor[0], 0];
      else if (field === "y") shift = [0, value - anchor[1]];
      else if (field === "w" || field === "h") {
        const now = field === "w" ? width : height;
        if (!(value > 0) || !(now > 0)) return;
        const f = value / now;
        L = transformLinked ? [f, 0, 0, f] : field === "w" ? [f, 0, 0, 1] : [1, 0, 0, f];
      } else if (field === "rotation") { const turn = (value * Math.PI) / 180; L = [Math.cos(turn), Math.sin(turn), -Math.sin(turn), Math.cos(turn)]; }
      else return;
      const change = groupChange(infos, L, anchor, shift), editor = groupEditor(plans);
      editor.apply(change.patches);
      editor.end();
      setGroupInfos(change.shown);
      return;
    }
    if (symbolView && pickedProp) {
      const info = partInfoRef.current;
      if (!info || !canTransform(info) || !Number.isFinite(value)) return;
      const plan = planPartEdit(pickedProp);
      if (!plan) return;
      const r = (v: number, digits = 2) => Math.round(v * 10 ** digits) / 10 ** digits;
      let patch: Partial<Record<SymbolValueKey, number>>, next: Partial<PartInfo>;
      if (field === "x") { patch = { x: r(value) }; next = { x: value }; }
      else if (field === "y") { patch = { y: r(value) }; next = { y: value }; }
      else if (field === "w" || field === "h") {
        const now = field === "w" ? info.sx : info.sy;
        if (!value || !now) return;
        const factor = value / 100 / now;
        const sx = transformLinked || field === "w" ? info.sx * factor : info.sx, sy = transformLinked || field === "h" ? info.sy * factor : info.sy;
        patch = { scaleX: r(sx, 4), scaleY: r(sy, 4) }; next = { sx, sy };
      } else if (field === "rotation") {
        const turn = value - info.sky;
        patch = { skewX: r(info.skx + turn), skewY: r(value) }; next = { skx: info.skx + turn, sky: value };
      } else { patch = { skewX: r(info.sky + value) }; next = { skx: info.sky + value }; }
      const edit = partEditor(plan);
      edit.apply(patch);
      edit.end();
      partInfoRef.current = { ...info, ...next };
      setPartInfo(partInfoRef.current);
      return;
    }
    const target = transformTarget();
    if (!target || !Number.isFinite(value)) return;
    const limit = (v: number, low: number, high: number) => Math.min(high, Math.max(low, v));
    if (target.kind === "part") {
      const { part } = target;
      const scale = Math.max(0.02, Number(part.scale ?? 1)), stretchX = Number(part.stretchX ?? 1), stretchY = Number(part.stretchY ?? 1);
      let patch: PartPatch;
      if (field === "x") patch = { offsetX: value };
      else if (field === "y") patch = { offsetY: value };
      else if (field === "w" || field === "h") {
        const current = (field === "w" ? scale * stretchX : scale * stretchY) * 100;
        if (!(value > 0) || !(current > 0)) return;
        const factor = value / current;
        patch = transformLinked ? { scale: limit(scale * factor, 0.02, 20) }
          : field === "w" ? { stretchX: limit(stretchX * factor, 0.02, 50) } : { stretchY: limit(stretchY * factor, 0.02, 50) };
      } else if (field === "rotation") patch = { rotation: wrapDegrees(value) };
      else patch = { skewX: limit(value, -80, 80) };
      transformCharacterPart(target.item.id, target.partKey, patch);
      return;
    }
    const { item, position, orientation, box } = target;
    const local = localReference(box, transformReference.rx, transformReference.ry);
    const anchor = toStage(position, orientation, local);
    const patch: { x?: number; y?: number; scale?: number; stretchX?: number; stretchY?: number; rotation?: number; skewX?: number; strokeScale?: number } = {};
    if (field === "x") { patch.x = position.x + value - anchor.x; patch.y = position.y; }
    else if (field === "y") { patch.x = position.x; patch.y = position.y + value - anchor.y; }
    else if (field === "w" || field === "h") {
      const current = field === "w" ? box.width : box.height;
      if (!(value > 0) || !(current > 0)) return;
      const factor = value / current;
      let fx = 1, fy = 1;
      // A keyframed character: the size shown at the playhead (its keyframes have their own).
      const shownLook = (item.keyframes || []).length ? resolveCharacterTransformAtTime(item, playhead) : null;
      if (transformLinked) {
        const scale = Math.max(0.02, Number(shownLook?.scale ?? item.scale ?? 1)), next = limit(scale * factor, 0.02, 20);
        fx = fy = next / scale; patch.scale = next;
      } else if (field === "w") {
        const stretch = Number(shownLook?.stretchX ?? item.stretchX ?? 1), next = limit(stretch * factor, 0.02, 50);
        fx = next / stretch; patch.stretchX = next;
      } else {
        const stretch = Number(shownLook?.stretchY ?? item.stretchY ?? 1), next = limit(stretch * factor, 0.02, 50);
        fy = next / stretch; patch.stretchY = next;
      }
      Object.assign(patch, positionFor(anchor, orientation, { x: local.x * fx, y: local.y * fy }));
      // Scale Strokes & Effects off: the outlines keep the thickness they had.
      if (item.type === "character" && !transformScaleStrokes) patch.strokeScale = limit(Number(item.strokeScale ?? 1) / Math.sqrt(fx * fy), 0.02, 50);
    } else {
      const next = field === "rotation" ? { ...orientation, rotation: wrapDegrees(value) } : { ...orientation, skewX: limit(value, -80, 80) };
      Object.assign(patch, positionFor(anchor, next, local));
      if (field === "rotation") patch.rotation = next.rotation; else patch.skewX = next.skewX;
    }
    mutate((data) => {
      const layer = data.objects.find((object) => object.id === item.id);
      if (!layer) return;
      if (patch.x != null && patch.y != null) {
        if ((layer.keyframes || []).length > 0) moveKeyframedPosition(layer, playhead, patch.x, patch.y);
        else { layer.x = patch.x; layer.y = patch.y; }
      }
      if ((layer.keyframes || []).length > 0 && (patch.scale != null || patch.stretchX != null || patch.stretchY != null || patch.rotation != null)) {
        setKeyframedLook(layer, playhead, { ...(patch.scale != null ? { scale: patch.scale } : {}), ...(patch.stretchX != null ? { stretchX: patch.stretchX } : {}), ...(patch.stretchY != null ? { stretchY: patch.stretchY } : {}), ...(patch.rotation != null ? { rotation: patch.rotation } : {}) });
      } else {
        if (patch.scale != null) layer.scale = patch.scale;
        if (patch.stretchX != null) layer.stretchX = patch.stretchX;
        if (patch.stretchY != null) layer.stretchY = patch.stretchY;
        if (patch.rotation != null) layer.rotation = patch.rotation;
      }
      if (patch.skewX != null) layer.skewX = patch.skewX;
      if (patch.strokeScale != null) layer.strokeScale = patch.strokeScale;
    });
  };
  const changeTransform = useCallback((field: TransformField, value: number) => transformChangeRef.current(field, value), []);
  transformToggleRef.current = () => { if (transformOpen) setTransformOpen(false); else if (!blockedByDontShow("transform", spacedShortcut(transformShortcut))) setTransformOpen(true); };

  const runAlign = (action: AlignAction) => {
    if (!draft) return;
    if (symbolView && multiProps.length > 1) {
      // Several parts: each lines up with the pose's stage (or, with Align to Stage off, with the box that holds them), Distribute spaces them.
      const infos = groupInfosRef.current, plans = groupPlans(infos.map((info) => info.prop));
      if (!infos.length || !plans) { showNotice("These parts can't be moved here."); return; }
      const W = infos[0].W, H = infos[0].H;
      const entries = infos.map((info, index) => { const box = stageRectOf([info]); return { id: String(index), bounds: box }; });
      if ((action === "hdistribute" || action === "vdistribute") && entries.length < 3) { showNotice("Distribute needs three or more parts."); return; }
      const reference = alignToStage ? { left: 0, top: 0, right: W, bottom: H } : stageRectOf(infos);
      const moves = alignMoves(entries, action, reference);
      const shifts = infos.map((_, index) => moves.find((move) => move.id === String(index)) || { dx: 0, dy: 0 });
      if (shifts.every((move) => Math.abs(move.dx) < 1e-6 && Math.abs(move.dy) < 1e-6)) return;
      const round = (value: number, digits = 2) => Math.round(value * 10 ** digits) / 10 ** digits;
      const results = infos.map((info, index) => affinePart(info, [1, 0, 0, 1], [0, 0], [shifts[index].dx, shifts[index].dy]));
      const editor = groupEditor(plans);
      editor.apply(results.map((r) => ({ scaleX: round(r.scaleX, 4), scaleY: round(r.scaleY, 4), skewX: round(r.skewX), skewY: round(r.skewY), x: round(r.x), y: round(r.y) })));
      editor.end();
      return;
    }
    if (symbolView && pickedProp) {
      // Inside a pose: the picked part lines up with the pose's own stage (Animate's "Align to Stage").
      const info = partInfoRef.current;
      if (!info || !canTransform(info)) { showNotice("Pick a part first to align it."); return; }
      if (action === "hdistribute" || action === "vdistribute") { showNotice("Distribute needs three or more parts."); return; }
      const xs = partBox(info).corners.map((corner) => corner[0] * info.W), ys = partBox(info).corners.map((corner) => corner[1] * info.H);
      const left = Math.min(...xs), right = Math.max(...xs), top = Math.min(...ys), bottom = Math.max(...ys);
      const dx = action === "left" ? -left : action === "right" ? info.W - right : action === "hcenter" ? info.W / 2 - (left + right) / 2 : 0;
      const dy = action === "top" ? -top : action === "bottom" ? info.H - bottom : action === "vcenter" ? info.H / 2 - (top + bottom) / 2 : 0;
      if (Math.abs(dx) > 1e-6 || Math.abs(dy) > 1e-6) symbolNudgeRef.current?.(dx, dy);
      return;
    }
    if (activeCharacterPart) { showNotice("Align works on whole layers. Press Esc to leave the part first."); return; }
    const ids = new Set(selectedObjectIds);
    const entries = draft.objects
      .filter((item) => ids.has(item.id) && (item.type !== "background" || item.placed) && item.type !== "audio" && item.type !== "empty" && !item.locked)
      .map((item) => { const state = layerState(item); return state.box ? { id: item.id, position: state.position, bounds: stageBounds(state.position, state.orientation, state.box) } : null; })
      .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry));
    if (!entries.length) { showNotice("Select the layers to align first."); return; }
    if ((action === "hdistribute" || action === "vdistribute") && entries.length < 3) { showNotice("Distribute needs three or more layers."); return; }
    // One layer, or "Align to stage": the stage; otherwise the selection's own bounds.
    const reference = alignToStage || entries.length === 1
      ? { left: 0, top: 0, right: project?.width || 1920, bottom: project?.height || 1080 }
      : { left: Math.min(...entries.map((e) => e.bounds.left)), top: Math.min(...entries.map((e) => e.bounds.top)), right: Math.max(...entries.map((e) => e.bounds.right)), bottom: Math.max(...entries.map((e) => e.bounds.bottom)) };
    const byId = new Map(entries.map((entry) => [entry.id, entry]));
    const moves = alignMoves(entries, action, reference)
      .filter((move) => Math.abs(move.dx) > 1e-6 || Math.abs(move.dy) > 1e-6)
      .map((move) => { const entry = byId.get(move.id)!; return { id: move.id, x: entry.position.x + move.dx, y: entry.position.y + move.dy }; });
    if (moves.length) moveObjects(moves);
  };

  const createMotion = useCallback((id?: string | null) => {
    const targetId = id || selectedObjectId;
    if (!targetId) {
      showNotice("Select a character first, then choose Create Motion.");
      return;
    }
    const item = draft?.objects.find((object) => object.id === targetId);
    if (!item || item.type !== "character") {
      showNotice("Create Motion works on a selected character layer.");
      return;
    }

    setPlaying(false);
    setActiveCharacterPart(null);
      setPartReplacementBrowserOpen(false);
    selectObject(targetId);

    const frame = 1 / TIMELINE_FPS;
    const currentTime = Math.max(0, Math.min(duration, playhead));
    const existingFrames = [...(item.keyframes || [])].sort((a, b) => a.time - b.time);
    const leftFrame = [...existingFrames].reverse().find((keyframe) => keyframe.time < currentTime - frame / 2);
    const rightFrame = existingFrames.find((keyframe) => keyframe.time > currentTime + frame / 2);
    const useSurroundingTween = Boolean(leftFrame && rightFrame);

    let startTime = leftFrame?.time ?? currentTime;
    let endTime = rightFrame?.time ?? Math.min(duration, currentTime + 1);
    if (!useSurroundingTween && endTime - startTime < frame) {
      endTime = currentTime;
      startTime = Math.max(0, currentTime - 1);
    }
    if (endTime - startTime < frame) {
      showNotice("Increase the scene duration or place two position keyframes before creating motion.");
      return;
    }

    mutate((data) => {
      const character = data.objects.find((object) => object.id === targetId);
      if (!character || character.type !== "character") return;

      // When the playhead is between two existing position keyframes, Create Motion
      // uses those exact points as the tween boundaries. It does not insert an
      // unwanted one-second range or create motion from a normal timeline click.
      if (!useSurroundingTween) {
        const startTransform = resolveCharacterTransformAtTime(character, startTime);
        character.keyframes = upsertCharacterKeyframe(character, startTime, startTransform);
        const endTransform = resolveCharacterTransformAtTime(character, endTime);
        character.keyframes = upsertCharacterKeyframe(character, endTime, endTransform);
      }
      // The motion range is a tween from its first keyframe to the next.
      character.keyframes = (character.keyframes || []).map((key) => (Math.abs(key.time - startTime) <= 1 / 120 && key.tween === false ? { ...key, tween: { easeIn: 0, easeOut: 0 } } : key));
      character.manualMotionRange = {
        id: `manual-motion-${Date.now()}`,
        start: startTime,
        end: endTime,
      };
    });

    if (useSurroundingTween) {
      setPlayhead(currentTime);
    } else {
      setPlayhead(endTime);
      showNotice(`Motion range created from frame ${Math.round(startTime * TIMELINE_FPS)} to ${Math.round(endTime * TIMELINE_FPS)}. Drag the character now to set the end position.`);
    }
  }, [draft, duration, mutate, playhead, selectObject, selectedObjectId, setPlaying]);

  const addOrUpdateCharacterKeyframe = useCallback((id: string, time = playhead) => {
    mutate((data) => {
      const item = data.objects.find((object) => object.id === id);
      if (!item || item.type !== "character") return;
      insertManualKeyframe(item, time);
    });
  }, [mutate, playhead]);

  const deleteCharacterKeyframe = useCallback((id: string, keyframeId: string) => {
    mutate((data) => {
      const item = data.objects.find((object) => object.id === id);
      if (!item || item.type !== "character") return;
      item.keyframes = (item.keyframes || []).filter((frame) => frame.id !== keyframeId);
      if ((item.keyframes || []).length < 2) item.manualMotionRange = null;
    });
  }, [mutate]);

  const clearCharacterKeyframes = useCallback((id: string) => {
    mutate((data) => {
      const item = data.objects.find((object) => object.id === id);
      if (!item || item.type !== "character") return;
      // Keep the current visible position when returning to normal whole-character mode.
      const current = resolveCharacterTransformAtTime(item, playhead);
      item.x = current.x; item.y = current.y; item.scale = current.scale; item.rotation = current.rotation;
      if (current.stretchX != null) item.stretchX = current.stretchX;
      if (current.stretchY != null) item.stretchY = current.stretchY;
      item.keyframes = [];
      item.manualMotionRange = null;
    });
  }, [mutate, playhead]);

  // Layers dragged by their name: the timeline lists them top to bottom, the scene stores them bottom up.
  const reorderLayers = useCallback((keysTopToBottom: string[]) => {
    mutate((data) => { data.objects = orderByLayers(data.objects, [...keysTopToBottom].reverse()); });
  }, [mutate]);

  // Frames dragged up or down onto another layer (Animate). The frames replace an empty layer,
  // join a layer that holds something (Merge Layers; never a character's layer, and a character's
  // frames join nothing), or become a new layer between two layers.
  // Part of a layer splits it: the dragged frames become their own piece, and what stays behind
  // keeps its place as up to two pieces (before and after the gap). A whole layer leaves an
  // empty layer behind, as in Animate. Sound always moves whole.
  const moveFramesToLayer = useCallback((sourceId: string, from: number, to: number, shift: number, target: LayerDropTarget) => {
    const fps = TIMELINE_FPS;
    if (!draft) return;
    // A layer with several objects moves as a whole: all of them, onto (into) the other layer.
    if (target.kind === "layer" && isGroupRow(target.id)) { showNotice(GROUP_DROP_NOTICE); return; }
    const sourceMembers = rowMembersOf(draft.objects, sourceId);
    if (sourceMembers.length > 1 || (sourceMembers[0] && sourceMembers[0].id !== sourceId)) { moveWholeLayer(sourceId, shift, target); return; }
    const source = draft.objects.find((item) => item.id === sourceId);
    if (!source || source.type === "empty") return;
    // Dropped onto a layer that holds something: the frames join that layer (several objects per layer).
    let joinKey: string | null = null;
    if (target.kind === "layer") {
      const destination = layerMembers(draft.objects, target.id);
      if (!destination.length || target.id === sourceId) return;
      if (destination.some((item) => item.locked)) { showNotice("That layer is locked."); return; }
      if (!(destination.length === 1 && destination[0].type === "empty")) {
        if (!canShareLayer([source, ...destination])) { showNotice(mixesSound([source, ...destination]) ? AUDIO_LAYER_NOTICE : CHARACTER_LAYER_NOTICE); return; }
        joinKey = target.id;
      }
    }
    const lastSceneFrame = Math.max(0, Math.ceil(duration * fps - 1e-6) - 1);
    const start = Math.max(0, Number(source.startTime || 0));
    const startFrame = Math.round(start * fps);
    const endFrame = source.actionDurationMs ? Math.max(startFrame, Math.round((start + source.actionDurationMs / 1000) * fps) - 1) : Math.max(startFrame, lastSceneFrame);
    const a = Math.max(from, startFrame);
    const b = Math.min(to, endFrame);
    if (a > b) { showNotice("Those frames are empty."); return; }
    const whole = source.type === "audio" || (a === startFrame && b === endFrame);
    const first = whole ? startFrame : a;
    const moveBy = Math.max(-first, shift);
    const movedId = whole ? sourceId : newLayerId();
    mutate((data) => {
      const index = data.objects.findIndex((item) => item.id === sourceId);
      if (index < 0) return;
      const item = data.objects[index];
      let moved: EditorObject;
      // A merged layer's name stays with the layer: frames that leave it go without it (joining a merged layer, they take its name).
      if (whole) {
        moved = item;
        shiftObjectTimes(moved, moveBy / fps);
        data.objects.splice(index, 1, { id: newLayerId(), type: "empty", name: "Empty layer", x: item.x, y: item.y, startTime: 0, ...(item.layerName ? { layerName: item.layerName } : {}) });
        delete moved.layerName;
      } else {
        moved = extractFrames(item, a, b, moveBy, fps, movedId);
        delete moved.layerName;
        const before = a > startFrame ? extractFrames(item, startFrame, a - 1, 0, fps, item.id) : null;
        const after = b < endFrame ? extractFrames(item, b + 1, endFrame, 0, fps, before ? newLayerId() : item.id) : null;
        if (after && before) delete after.layerName;
        // What stays keeps the layer's place: the earlier piece on top, the later one just below.
        data.objects.splice(index, 1, ...[after, before].filter((piece): piece is EditorObject => Boolean(piece)));
      }
      if (joinKey) {
        // Join the layer: tagged with it, just above its top object.
        const members = data.objects.filter((object) => layerKeyOf(object) === joinKey);
        const name = members[members.length - 1]?.layerName;
        [...members, moved].forEach((object) => { object.layer = joinKey!; if (name) object.layerName = name; else delete object.layerName; });
        const top = data.objects.lastIndexOf(members[members.length - 1]);
        data.objects.splice(top + 1, 0, moved);
      } else if (target.kind === "layer") {
        const destination = data.objects.findIndex((object) => object.id === target.id);
        if (destination >= 0) data.objects.splice(destination, 1, moved);
        else data.objects.splice(index, 0, moved);
      } else if (target.belowId == null) data.objects.unshift(moved);
      else {
        // Just above the row below the gap (its top object: a merged layer or a group has several).
        const below = rowMembersOf(data.objects, target.belowId).pop();
        data.objects.splice(below ? data.objects.indexOf(below) + 1 : index, 0, moved);
      }
    });
    const movedFrom = first + moveBy;
    const movedTo = (whole ? endFrame : b) + moveBy;
    setDuration((current) => Math.max(current, (movedTo + 1) / fps));
    selectFrames({ layerId: joinKey || movedId, from: movedFrom, to: movedTo });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft, duration, mutate, selectFrames, showNotice]);
  /** A layer of several objects (or a group) dragged up / down: every object moves (in time too);
   *  onto another layer they join it, between layers they stay a layer of their own. An empty layer
   *  stays behind (not for a group). */
  const moveWholeLayer = (key: string, shift: number, target: LayerDropTarget) => {
    const fps = TIMELINE_FPS;
    const members = rowMembersOf(draft?.objects || [], key);
    if (!members.length) return;
    if (target.kind === "layer" && target.id === key) return;
    if (target.kind === "layer") {
      const destination = layerMembers(draft?.objects || [], target.id);
      const intoEmpty = destination.length === 1 && destination[0].type === "empty";
      // A group moves only as a whole, between layers (its objects keep their own layers).
      if (isGroupRow(key) && !intoEmpty) { showNotice(GROUP_DROP_NOTICE); return; }
      if (!intoEmpty && !canShareLayer([...destination, ...members])) { showNotice(mixesSound([...destination, ...members]) ? AUDIO_LAYER_NOTICE : CHARACTER_LAYER_NOTICE); return; }
    }
    const firstFrame = Math.min(...members.map((item) => Math.round(Math.max(0, Number(item.startTime || 0)) * fps)));
    const moveBy = Math.max(-firstFrame, shift) / fps;
    const ids = new Set(members.map((item) => item.id));
    mutate((data) => {
      const index = data.objects.findIndex((item) => ids.has(item.id));
      const moving = data.objects.filter((item) => ids.has(item.id));
      data.objects = data.objects.filter((item) => !ids.has(item.id));
      // The layer's name stays with the empty layer left behind; joining a merged layer, the objects take its name.
      // A group just moves: no layer is left behind and its own layers keep their names.
      const group = isGroupRow(key);
      const leftName = moving[moving.length - 1].layerName;
      if (!group) data.objects.splice(Math.max(0, index), 0, { id: newLayerId(), type: "empty", name: "Empty layer", x: moving[0].x, y: moving[0].y, startTime: 0, ...(leftName ? { layerName: leftName } : {}) });
      moving.forEach((item) => { shiftObjectTimes(item, moveBy); if (!group) delete item.layerName; });
      if (target.kind === "layer") {
        const destination = data.objects.filter((item) => layerKeyOf(item) === target.id);
        const name = destination[destination.length - 1]?.layerName;
        if (destination.length === 1 && destination[0].type === "empty") {
          data.objects.splice(data.objects.indexOf(destination[0]), 1, ...moving);
          return;
        }
        [...destination, ...moving].forEach((item) => { item.layer = target.id; if (name) item.layerName = name; else delete item.layerName; });
        data.objects.splice(data.objects.indexOf(destination[destination.length - 1]) + 1, 0, ...moving);
      } else if (target.belowId == null) data.objects.unshift(...moving);
      else {
        const below = rowMembersOf(data.objects, target.belowId).pop();
        data.objects.splice(below ? data.objects.indexOf(below) + 1 : Math.max(0, index), 0, ...moving);
      }
    });
    changeSelection(members.map((item) => item.id));
  };

  // ---- Step inside a character (Animate's edit in place; view only). A character uploaded with
  // its .fla has its symbols' own timelines (cb-fla-timeline, lib/server/flaTimeline.ts): ⌥ Option
  // + double-click, or right-click › Edit Symbol, shows the pose's layers and keyframes in place of
  // the scene's timeline, with the rest of the scene dimmed. Double-clicking a keyframe's symbol (or
  // a part on the stage) steps further in; Esc, the breadcrumb or a double-click elsewhere step out.
  // Every level but the last stays on the frame it was entered at (cb-animate-bridge SYMBOL_VIEW).
  type SymbolLevel = { js: string; data: FlaSymbol; frame: number; props?: string[]; fileData?: FlaSymbol; clonesKey?: string };
  const [symbolView, setSymbolView] = useState<{ objectId: string; base: string; levels: SymbolLevel[]; hidden: Set<number>; playing: boolean } | null>(null);
  const symbolCacheRef = useRef(new Map<string, Promise<FlaSymbol>>());
  const loadSymbol = useCallback((base: string, js: string) => {
    const key = `${base}${js}`;
    let pending = symbolCacheRef.current.get(key);
    if (!pending) {
      pending = fetch(`${base}${encodeURIComponent(js)}.json`).then((response) => (response.ok ? response.json() as Promise<FlaSymbol> : Promise.reject(new Error(`HTTP ${response.status}`))));
      pending.catch(() => symbolCacheRef.current.delete(key));
      symbolCacheRef.current.set(key, pending);
    }
    return pending;
  }, []);
  const enterSymbol = useCallback(async (objectId: string) => {
    const object = draft?.objects.find((item) => item.id === objectId);
    if (!object || object.type !== "character") return;
    const action = characterLibraryActions.find((item) => item.assetUrl === object.assetUrl);
    if (!action?.flaTimeline || !action.flaSymbol) {
      showNotice("Stepping inside needs the character's Animate file — upload the character with its .fla next to the .html and .js.");
      return;
    }
    const base = action.flaTimeline.replace(/index\.json$/, "");
    try {
      const data = await loadSymbol(base, action.flaSymbol);
      // It opens on the frame the character shows now.
      const shown = Math.round((resolveSourceSeekMs(object, playhead) / 1000) * data.fps);
      const frame = object.loopMode === "loop" ? shown % Math.max(1, data.frames) : Math.min(data.frames - 1, shown);
      setPlaying(false);
      setFrameSelection(null);
      setActiveCharacterPart(null);
      selectObject(null);
      setSymbolView({ objectId, base, levels: [{ js: action.flaSymbol, data, frame: Math.max(0, frame) }], hidden: new Set(), playing: false });
    } catch {
      showNotice("Couldn't load this character's Animate timeline.", "error");
    }
  }, [characterLibraryActions, draft, loadSymbol, playhead, selectObject, setPlaying, showNotice]);
  const stepIntoSymbol = useCallback(async (layerIndex: number, frame: number, js: string) => {
    const view = symbolView;
    const current = view?.levels[view.levels.length - 1];
    const layer = current?.data.layers[layerIndex];
    if (!view || !current || !layer) return;
    const props = Object.entries(layer.classes || {}).filter(([, name]) => name === js).map(([prop]) => prop);
    if (!props.length) { showNotice("This symbol can't be opened from here."); return; }
    try {
      // A part that came from another character is opened from that character's own files ("tag~Class", see lib/symbolLayers.ts).
      const [tag, plain] = splitClass(js);
      let base = view.base;
      if (tag) {
        const action = characterLibraryActions.find((item) => item.flaTimeline?.includes(`/character_libraries/${tag}`));
        if (!action?.flaTimeline) { showNotice("The character this part came from is no longer in your library, so it can't be opened.", "error"); return; }
        base = action.flaTimeline.replace(/index\.json$/, "");
      }
      const loaded = await loadSymbol(base, plain);
      const data = tag ? qualifySymbol(loaded, tag) : loaded;
      setSymbolView((state) => state && state.objectId === view.objectId ? {
        ...state, playing: false, hidden: new Set(),
        levels: [...state.levels.slice(0, -1), { ...current, frame }, { js, data, frame: 0, props }],
      } : state);
    } catch {
      showNotice("Couldn't load that symbol's timeline.", "error");
    }
  }, [characterLibraryActions, loadSymbol, showNotice, symbolView]);
  // Native pose editor in place (Phase 6, single timeline): the pose of a character whose Animate file (.fla) is available opens in the native
  // editor, its drawing over the canvas area and its timeline in the timeline row; a character without one keeps the older pose timeline.
  type NativeInPlace = { objectId: string; flaUrl: string; item: string; js: string; poseName: string };
  const [nativeInPlace, setNativeInPlace] = useState<NativeInPlace | "checking" | null>(null);
  /** The open pose (object|js) once the pose editor has drawn it: until then the scene keeps showing the character (lib: no flash of the file's own parts). */
  const [nativeDrawnKey, setNativeDrawnKey] = useState<string | null>(null);
  /** The pose view whose check has finished (native or not): until then a just-entered pose counts as "checking". */
  const [nativeDecidedKey, setNativeDecidedKey] = useState<string | null>(null);
  const [nativeStageHost, setNativeStageHost] = useState<HTMLDivElement | null>(null);
  const [nativeTimelineHost, setNativeTimelineHost] = useState<HTMLDivElement | null>(null);
  // Stage C4d-3: the open pose is painted by the scene engine, in the character's place in the scene's stack (one canvas), through the
  // painter its editor registers; the editor asks the engine to draw again when the pose changes.
  const [posePainter, setPosePainter] = useState<PosePainter | null>(null);
  const engineRedrawRef = useRef<(() => void) | null>(null);
  type PoseEnginePaint = { register: (paint: PosePainter["paint"] | null) => void; redraw: () => void };
  const poseEnginePaints = useRef(new Map<string, PoseEnginePaint>());
  const enginePaintFor = (objectId: string): PoseEnginePaint => {
    let found = poseEnginePaints.current.get(objectId);
    if (!found) {
      found = {
        register: (paint) => setPosePainter((now) => (paint ? { objectId, paint } : now?.objectId === objectId ? null : now)),
        redraw: () => engineRedrawRef.current?.(),
      };
      poseEnginePaints.current.set(objectId, found);
    }
    return found;
  };
  const nativeKey = symbolView ? `${symbolView.objectId}|${symbolView.base}|${symbolView.levels[0]?.js}` : "";
  useEffect(() => {
    const view = symbolView;
    const first = view?.levels[0];
    const object = view ? draft?.objects.find((item) => item.id === view.objectId) : null;
    const action = object?.type === "character" ? characterLibraryActions.find((item) => item.assetUrl === object.assetUrl) : null;
    // For side-by-side checks (tools/native-test): the older pose timeline on every character.
    const oldTimeline = typeof window !== "undefined" && (window as unknown as { __CBS_OLD_POSE_TIMELINE__?: boolean }).__CBS_OLD_POSE_TIMELINE__;
    if (!view || !first || !action || oldTimeline) { setNativeInPlace(null); setNativeDecidedKey(nativeKey); return; }
    let alive = true;
    setNativeInPlace("checking");
    (async () => {
      try {
        const index = await (await fetch(`${view.base}index.json`)).json() as { document?: string; symbols?: Record<string, { name: string }> };
        const item = index.symbols?.[first.js]?.name;
        const flaUrl = item && index.document ? await findFlaUrl(view.base, index.document, action.sourceFolder) : null;
        if (alive) { setNativeInPlace(item && flaUrl ? { objectId: view.objectId, flaUrl, item, js: first.js, poseName: object?.actionName || first.data.name.split("/").pop() || item } : null); setNativeDecidedKey(nativeKey); }
      } catch {
        if (alive) { setNativeInPlace(null); setNativeDecidedKey(nativeKey); }
      }
    })();
    return () => { alive = false; };
  }, [nativeKey]); // eslint-disable-line react-hooks/exhaustive-deps
  /** Every change made in the native editor is kept on the placed character at once (one scene undo step each). */
  const saveNativePose = useCallback((target: NativeInPlace, edits: import("@/lib/native/store").NativeEdits | null) => {
    // A player already loaded answers; else the engine's placement (the same box, lib/native/exportFit). Asking never loads one (C4d-1).
    const fit = playerFitOf(frameAccessRef.current?.(target.objectId, true)) ?? engineFitRef.current?.(target.objectId) ?? null;
    mutate((data) => {
      const placed = data.objects.find((item) => item.id === target.objectId);
      if (!placed) return;
      const all = { ...(placed.nativePose || {}) };
      if (edits) all[target.js] = edits; else delete all[target.js];
      if (Object.keys(all).length) placed.nativePose = all; else delete placed.nativePose;
      if (!placed.nativePose) delete placed.nativePoseFit; else if (fit) placed.nativePoseFit = fit;
    });
  }, [mutate]);
  const stepOutOfSymbol = useCallback(() => {
    setSymbolView((state) => (!state || state.levels.length <= 1 ? null : { ...state, playing: false, hidden: new Set(), levels: state.levels.slice(0, -1) }));
  }, []);
  useEscClose(Boolean(symbolView), stepOutOfSymbol);
  // ---- Auto rig (right-click on a pose): its character's name code (RigCodeDialog), then rigging mode over the open pose (RigOverlay).
  /** The character whose name code is asked for, and the one in rigging mode (object ids). */
  const [rigCodeFor, setRigCodeFor] = useState<string | null>(null);
  const [rigOn, setRigOn] = useState<string | null>(null);
  /** Names given here (and symbols taken out of the Library) not yet back from the library, by pose (action id). */
  const [rigTyped, setRigTyped] = useState<Record<string, { rigNames?: RigNames; rigRemoved?: string[] }>>({});
  const rigActionOf = (objectId: string) => {
    const object = draft?.objects.find((item) => item.id === objectId);
    return object?.type === "character" ? characterLibraryActions.find((item) => item.assetUrl === object.assetUrl) || null : null;
  };
  const rigCharacterOf = (objectId: string) => { const action = rigActionOf(objectId); return action ? characterLibraryCharacters.find((item) => item.actions.includes(action)) || null : null; };
  const openRig = (objectId: string) => {
    setRigOn(objectId);
    if (symbolView?.objectId !== objectId) void enterSymbol(objectId);
  };
  const startRig = (objectId: string) => {
    const character = rigCharacterOf(objectId), action = rigActionOf(objectId);
    if (!character || !action?.flaTimeline) { showNotice("Auto rig needs the character's Animate file (.fla) in the library."); return; }
    if (character.origin !== "custom" || !character.libraryPackageId) { showNotice("Auto rig works on My characters: this one belongs to the shared library."); return; }
    setPlaying(false);
    if (character.rig?.code) openRig(objectId); else setRigCodeFor(objectId);
  };
  // Opened after the name code was set: once the scene has the pose's new address.
  const [rigWaiting, setRigWaiting] = useState<string | null>(null);
  useEffect(() => {
    if (!rigWaiting || !rigCharacterOf(rigWaiting)?.rig?.code) return;
    const id = rigWaiting;
    setRigWaiting(null);
    openRig(id);
  }); // eslint-disable-line react-hooks/exhaustive-deps
  const saveRigCode = async (objectId: string, change: CodeChange): Promise<string | null> => {
    const character = rigCharacterOf(objectId);
    if (!character?.libraryPackageId) return "This character is no longer in the library.";
    try {
      // The scene as it is now goes to the server first: its links are renamed there.
      await flushAutosave();
      if (dirtyRef.current) return "The scene could not be saved first. Please try again.";
      await api.setCharacterCode(character.libraryPackageId, change);
    } catch (cause) { return cause instanceof Error ? cause.message : "The character could not be renamed."; }
    await refreshCharacterLibrary();
    setRigCodeFor(null);
    setRigWaiting(objectId);
    return null;
  };
  // Characters whose folders were renamed (here, in another window, or since this scene was saved): the scene takes their new addresses.
  // No undo step of its own; the steps before it are brought along by the same rule when they come back.
  useEffect(() => {
    if (!draft) return;
    const next = withMovedPoses(draft, characterLibraryCharacters);
    if (next === draft) return;
    setDraft(next);
    setDirty(true);
  }, [draft, characterLibraryCharacters]);
  useEffect(() => { if (rigOn && !symbolView && !rigWaiting) { const timer = window.setTimeout(() => setRigOn(null), 1500); return () => window.clearTimeout(timer); } }, [rigOn, symbolView, rigWaiting]);
  const rigSaves = useRef<Promise<void>>(Promise.resolve());
  const rigSaveCount = useRef(0);
  const saveRigNames = (packageId: string, characterId: string, actionId: string, change: { rigNames?: RigNames; rigRemoved?: string[] }) => {
    setRigTyped((all) => ({ ...all, [actionId]: { ...all[actionId], ...change } }));
    const mine = (rigSaveCount.current += 1);
    rigSaves.current = rigSaves.current.then(async () => {
      try { await api.setPartNames(packageId, characterId, actionId, change); }
      catch (cause) { showNotice(`${change.rigNames ? "The names" : "The Library"} could not be saved: ${cause instanceof Error ? cause.message : "no connection"}`, "error"); return; }
      if (mine !== rigSaveCount.current) return;
      await refreshCharacterLibrary();
      if (mine === rigSaveCount.current) setRigTyped({});
    });
  };
  // ---- Auto rig for a character drawn in CB Studio (DrawnRig): its drawings, each part on a layer of its own, named.
  const [drawnRig, setDrawnRig] = useState<string[] | null>(null);
  const startDrawnRig = () => {
    const objects = draftRef.current?.objects || [];
    const picked = objects.filter((item) => selectedIdsRef.current.includes(item.id) && item.type === "drawing");
    // With the rest of their groups and merged layers.
    const groups = new Set(picked.map((item) => item.group).filter(Boolean)), layers = new Set(picked.map((item) => item.layer).filter(Boolean));
    const ids = objects.filter((item) => item.type === "drawing" && (picked.includes(item) || (item.group && groups.has(item.group)) || (item.layer && layers.has(item.layer)))).map((item) => item.id);
    if (drawnUnits(objects, ids).length < 2) { showNotice("Select all the drawings of the character first (drag a box round it), then right-click › Auto rig."); return; }
    // Distribute to layers: drawings merged in one layer get a layer each (a ⌘G group stays one part); the stacking does not change.
    const merged = objects.filter((item) => ids.includes(item.id) && item.layer);
    if (merged.length) {
      mutate((data) => { for (const item of data.objects) if (ids.includes(item.id) && item.layer) { delete item.layer; delete item.layerName; } });
      showNotice(`Each part is on its own layer now (${merged.length} ${merged.length === 1 ? "drawing" : "drawings"} taken out of merged layers).`);
    }
    setDrawnRig(ids);
  };
  const startDrawnRigRef = useRef(startDrawnRig);
  startDrawnRigRef.current = startDrawnRig;
  const renameDrawn = (list: Array<{ unit: DrawnUnit; name: string }>) => {
    mutate((data) => {
      for (const { unit, name } of list) for (const item of data.objects) {
        if (unit.group ? item.group === unit.group : item.id === unit.ids[0]) { if (unit.group) item.groupName = name; else item.name = name; }
      }
    });
  };
  const nativeRigOf = (objectId: string) => {
    const character = rigCharacterOf(objectId), action = rigActionOf(objectId);
    if (!character || !action || character.origin !== "custom" || !character.libraryPackageId) return null;
    const packageId = character.libraryPackageId;
    return {
      on: rigOn === objectId, ending: endingOf(character.rig, action.id), title: character.name,
      names: rigTyped[action.id]?.rigNames || character.rig?.poses?.[action.id]?.names || NO_RIG_NAMES,
      removed: rigTyped[action.id]?.rigRemoved || character.rig?.poses?.[action.id]?.removed,
      learned: Object.entries(character.rig?.poses || {}).filter(([id]) => id !== action.id).map(([id, pose]) => rigTyped[id]?.rigNames || pose.names || NO_RIG_NAMES),
      onNames: (names: RigNames) => saveRigNames(packageId, character.id, action.id, { rigNames: names }),
      onRemoved: (removed: string[]) => saveRigNames(packageId, character.id, action.id, { rigRemoved: removed }),
      onFixes: async (flaUrl: string, fixes: PartFix[]) => {
        try { await api.setCharacterFixes(packageId, flaUrl, fixes); return null; }
        catch (cause) { return cause instanceof Error ? cause.message : "no connection"; }
      },
      onStart: () => startRig(objectId), onTitle: () => setRigCodeFor(objectId), onExit: () => setRigOn(null),
    };
  };
  // Inside a pose, Esc first puts a tool with its own panel (Light/Dark, the dropper, Scale, …) back to Select; the next Esc steps
  // out. Registered after the pose, so it closes first.
  const panelTool = activeTool === "scale" || activeTool === "rotate" || activeTool === "tone" || activeTool === "eyedropper" || activeTool === "reflect" || activeTool === "zoom" || activeTool === "text";
  useEscClose(Boolean(symbolView) && panelTool, () => setActiveTool("select"));
  // A part double-clicked on the stage: step into its symbol; a drawn shape has none.
  const symbolDoubleClick = useCallback((prop: string | null) => {
    const current = symbolView?.levels[symbolView.levels.length - 1];
    if (!current) return;
    if (!prop) { stepOutOfSymbol(); return; }
    const layerIndex = current.data.layers.findIndex((layer) => layer.props?.includes(prop));
    const js = layerIndex >= 0 ? current.data.layers[layerIndex].classes?.[prop] : undefined;
    if (js) void stepIntoSymbol(layerIndex, current.frame, js);
    else showNotice("That's drawn artwork, not a symbol — there is nothing inside it to open.");
  }, [showNotice, stepIntoSymbol, stepOutOfSymbol, symbolView]);
  // Leaving the scene, or removing the character, ends it.
  useEffect(() => {
    if (symbolView && !draft?.objects.some((item) => item.id === symbolView.objectId)) setSymbolView(null);
  }, [draft?.objects, symbolView]);
  useEffect(() => { setSymbolView(null); }, [scene?.id]);
  // A refresh keeps the screen: the stepped-into pose (the character, the symbols stepped through and the frame at each level) is saved
  // per project and scene, and opened again once the scene and the character library are loaded.
  const symbolViewKey = scene?.id ? `cb-symbol-view:${projectId}:${scene.id}` : "";
  const symbolRestoredRef = useRef("");
  useEffect(() => {
    if (!symbolViewKey || symbolRestoredRef.current !== symbolViewKey) return; // not before the saved one has had its turn
    try {
      if (!symbolView) { window.localStorage.removeItem(symbolViewKey); return; }
      window.localStorage.setItem(symbolViewKey, JSON.stringify({ objectId: symbolView.objectId, levels: symbolView.levels.map((level) => ({ js: level.js, frame: level.frame, props: level.props })) }));
    } catch { /* storage blocked: the view just is not kept */ }
  }, [symbolView, symbolViewKey]);
  useEffect(() => {
    if (!symbolViewKey || !draft || symbolRestoredRef.current === symbolViewKey) return;
    let saved: { objectId?: string; levels?: Array<{ js: string; frame: number; props?: string[] }> } | null = null;
    try { saved = JSON.parse(window.localStorage.getItem(symbolViewKey) || "null"); } catch { saved = null; }
    const object = saved?.objectId ? draft.objects.find((item) => item.id === saved!.objectId) : undefined;
    if (!saved?.levels?.length || !object || object.type !== "character") { symbolRestoredRef.current = symbolViewKey; return; }
    const action = characterLibraryActions.find((item) => item.assetUrl === object.assetUrl);
    if (!action) { if (!characterLibraryActions.length) return; symbolRestoredRef.current = symbolViewKey; return; } // the library is still loading
    symbolRestoredRef.current = symbolViewKey;
    if (!action.flaTimeline || !action.flaSymbol) return;
    const base = action.flaTimeline.replace(/index\.json$/, "");
    const wanted = saved.levels;
    void (async () => {
      try {
        const levels: SymbolLevel[] = [];
        for (let at = 0; at < wanted.length; at += 1) {
          const step = wanted[at];
          const [tag, plain] = splitClass(step.js);
          let from = base;
          if (tag) {
            const owner = characterLibraryActions.find((item) => item.flaTimeline?.includes(`/character_libraries/${tag}`));
            if (!owner?.flaTimeline) break;
            from = owner.flaTimeline.replace(/index\.json$/, "");
          }
          const loaded = await loadSymbol(from, plain);
          levels.push({ js: step.js, data: tag ? qualifySymbol(loaded, tag) : loaded, frame: Math.max(0, Math.min(step.frame, loaded.frames - 1)), ...(step.props ? { props: step.props } : {}) });
        }
        if (levels.length) setSymbolView({ objectId: object.id, base, levels, hidden: new Set(), playing: false });
      } catch { /* the character's files are not there any more: the scene opens as it is */ }
    })();
  }, [characterLibraryActions, draft, loadSymbol, symbolViewKey]);
  // Play runs just the open symbol at its own frame rate: with the head's Loop on it goes on from frame 1 after the last frame,
  // otherwise it stops and holds on the last frame (Play there starts again from frame 1), as on the scene.
  const symbolViewRef = useRef(symbolView);
  symbolViewRef.current = symbolView;
  const symbolPlaying = Boolean(symbolView?.playing);
  const symbolLoopRef = useRef(loopPlayback);
  symbolLoopRef.current = loopPlayback;
  useEffect(() => {
    if (!symbolPlaying) return;
    const start = performance.now();
    const level = symbolView!.levels[symbolView!.levels.length - 1];
    const frames = Math.max(1, level.data.frames);
    const from = !symbolLoopRef.current && level.frame >= frames - 1 ? 0 : level.frame;
    let raf = 0;
    const tick = (now: number) => {
      const ahead = from + Math.floor(((now - start) / 1000) * level.data.fps);
      const end = !symbolLoopRef.current && ahead >= frames - 1;
      const frame = end ? frames - 1 : ahead % frames;
      setSymbolView((state) => {
        if (!state?.playing) return state;
        const last = state.levels[state.levels.length - 1];
        if (end) return { ...state, playing: false, levels: [...state.levels.slice(0, -1), { ...last, frame }] };
        return last.frame === frame ? state : { ...state, levels: [...state.levels.slice(0, -1), { ...last, frame }] };
      });
      if (!end) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [symbolPlaying, symbolView?.levels.length]);
  const seekSymbol = useCallback((frame: number) => {
    setSymbolView((state) => {
      if (!state) return state;
      const last = state.levels[state.levels.length - 1];
      const next = Math.max(0, Math.min(last.data.frames - 1, frame));
      return { ...state, playing: false, levels: [...state.levels.slice(0, -1), { ...last, frame: next }] };
    });
  }, []);
  // A tween ease edited inside the character: saved on this placed character, for every copy of the symbol in it.
  const setSymbolEase = useCallback((layerIndex: number, keyframe: { i: number; d: number }, value: number | null) => {
    if (!symbolView) return;
    const level = symbolView.levels[symbolView.levels.length - 1];
    const props = level.data.layers[layerIndex]?.props || [];
    mutate((data) => {
      const item = data.objects.find((object) => object.id === symbolView.objectId);
      if (!item) return;
      const symbols = { ...(item.symbolEases || {}) }, entries = { ...(symbols[level.js] || {}) }, key = `${layerIndex}:${keyframe.i}`;
      if (value == null) delete entries[key];
      else entries[key] = { props, frame: keyframe.i, frames: keyframe.d, value };
      if (Object.keys(entries).length) symbols[level.js] = entries; else delete symbols[level.js];
      item.symbolEases = symbols;
    });
  }, [mutate, symbolView]);
  // Keyframes moved or added inside the character: the layer's keyframes as [file frame, frame now], saved on this placed character.
  // While a batch runs, the writers below add their change to it, and the batch makes them as one change (one undo step).
  const symbolBatch = useRef<Array<(data: EditorData) => void> | null>(null);
  const setSymbolKeys = useCallback((layerIndex: number, anchors: Array<[number, number]> | null) => {
    if (!symbolView) return;
    const level = symbolView.levels[symbolView.levels.length - 1];
    const props = level.data.layers[layerIndex]?.props || [];
    const write = (data: EditorData) => {
      const item = data.objects.find((object) => object.id === symbolView.objectId);
      if (!item) return;
      const symbols = { ...(item.symbolKeys || {}) }, layers = { ...(symbols[level.js] || {}) };
      // Tweens and blank keyframes made here belong to the layer's keyframes: a keyframe added inside one splits it, and going back to the file's keyframes keeps the ones that still start at a keyframe.
      const old = layers[String(layerIndex)], file = level.data.layers[layerIndex], starts = file ? fileAnchors(file) : [];
      const before = old?.anchors || starts;
      const tweens = anchors ? grownTweens(before, anchors, old?.tweens) : old?.tweens?.filter((tween) => starts.some((anchor) => anchor[0] === tween[0]));
      const blanks = anchors ? grownBlanks(before, anchors, old?.blanks) : old?.blanks?.filter((frame) => starts.some((anchor) => anchor[0] === frame));
      const entry = keyEntry(props, file, anchors, tweens, blanks, old?.cut);
      if (entry) layers[String(layerIndex)] = entry; else delete layers[String(layerIndex)];
      if (Object.keys(layers).length) symbols[level.js] = layers; else delete symbols[level.js];
      item.symbolKeys = symbols;
    };
    if (symbolBatch.current) symbolBatch.current.push(write); else mutate(write);
  }, [mutate, symbolView]);
  // Classic tweens made here (Create Classic Tween, on a span that holds still in the file): stored with the layer's keyframes.
  const setSymbolTweens = useCallback((layerIndex: number, change: (now: Tween[]) => Tween[]) => {
    if (!symbolView) return;
    const level = symbolView.levels[symbolView.levels.length - 1];
    const props = level.data.layers[layerIndex]?.props || [], file = level.data.layers[layerIndex];
    if (!file) return;
    const write = (data: EditorData) => {
      const item = data.objects.find((object) => object.id === symbolView.objectId);
      if (!item) return;
      const symbols = { ...(item.symbolKeys || {}) }, layers = { ...(symbols[level.js] || {}) };
      const old = layers[String(layerIndex)], tweens = change(old?.tweens || []);
      const entry = keyEntry(props, file, old?.anchors || fileAnchors(file), tweens, old?.blanks, old?.cut);
      if (entry) layers[String(layerIndex)] = entry; else delete layers[String(layerIndex)];
      if (Object.keys(layers).length) symbols[level.js] = layers; else delete symbols[level.js];
      item.symbolKeys = symbols;
    };
    if (symbolBatch.current) symbolBatch.current.push(write); else mutate(write);
  }, [mutate, symbolView]);
  // Blank keyframes (F7): the file frames of the keyframes that show nothing until the next one. A blank keyframe starts no tween.
  const setSymbolBlanks = useCallback((layerIndex: number, change: (now: number[]) => number[]) => {
    if (!symbolView) return;
    const level = symbolView.levels[symbolView.levels.length - 1];
    const props = level.data.layers[layerIndex]?.props || [], file = level.data.layers[layerIndex];
    if (!file) return;
    const write = (data: EditorData) => {
      const item = data.objects.find((object) => object.id === symbolView.objectId);
      if (!item) return;
      const symbols = { ...(item.symbolKeys || {}) }, layers = { ...(symbols[level.js] || {}) };
      const old = layers[String(layerIndex)], blanks = change(old?.blanks || []);
      const entry = keyEntry(props, file, old?.anchors || fileAnchors(file), old?.tweens?.filter((tween) => !blanks.includes(tween[0])), blanks, old?.cut);
      if (entry) layers[String(layerIndex)] = entry; else delete layers[String(layerIndex)];
      if (Object.keys(layers).length) symbols[level.js] = layers; else delete symbols[level.js];
      item.symbolKeys = symbols;
    };
    if (symbolBatch.current) symbolBatch.current.push(write); else mutate(write);
  }, [mutate, symbolView]);
  // Where a layer ends (frames removed from its end): null puts the end back at the pose's last frame.
  const setSymbolCut = useCallback((layerIndex: number, cut: number | null) => {
    if (!symbolView) return;
    const level = symbolView.levels[symbolView.levels.length - 1];
    const props = level.data.layers[layerIndex]?.props || [], file = level.data.layers[layerIndex];
    if (!file) return;
    const write = (data: EditorData) => {
      const item = data.objects.find((object) => object.id === symbolView.objectId);
      if (!item) return;
      const symbols = { ...(item.symbolKeys || {}) }, layers = { ...(symbols[level.js] || {}) };
      const old = layers[String(layerIndex)];
      const entry = keyEntry(props, file, old?.anchors || fileAnchors(file), old?.tweens, old?.blanks, cut ?? undefined);
      if (entry) layers[String(layerIndex)] = entry; else delete layers[String(layerIndex)];
      if (Object.keys(layers).length) symbols[level.js] = layers; else delete symbols[level.js];
      item.symbolKeys = symbols;
    };
    if (symbolBatch.current) symbolBatch.current.push(write); else mutate(write);
  }, [mutate, symbolView]);
  const setMadeTweenEase = useCallback((layerIndex: number, fileFrame: number, value: number) => {
    setSymbolTweens(layerIndex, (now) => now.map((tween) => (tween[0] === fileFrame ? ([fileFrame, value] as Tween) : tween)));
  }, [setSymbolTweens]);
  // A drag on the Ease box of a made tween shows on the stage as it moves and is one undo step.
  const previewTweenEase = useCallback((layerIndex: number, fileFrame: number, value: number | null) => {
    if (value == null) { window.setTimeout(() => { scrubHistoryRef.current = "idle"; }, 0); return; }
    if (scrubHistoryRef.current === "idle") scrubHistoryRef.current = "armed";
    setMadeTweenEase(layerIndex, fileFrame, value);
  }, [setMadeTweenEase]);
  const previewSymbolKeys = useCallback((layerIndex: number, anchors: Array<[number, number]> | null) => {
    if (!anchors) { window.setTimeout(() => { scrubHistoryRef.current = "idle"; }, 0); return; }
    if (scrubHistoryRef.current === "idle") scrubHistoryRef.current = "armed";
    setSymbolKeys(layerIndex, anchors);
  }, [setSymbolKeys]);
  // Which layers of the open symbol the player can move keyframes on (it knows how the pose was built).
  const [keysEditable, setKeysEditable] = useState<{ js: string; editable: Record<number, boolean>; moves: Record<number, boolean>; drawn: Record<number, boolean> } | null>(null);
  const keysLevelJs = symbolView ? symbolView.levels[symbolView.levels.length - 1].js : null;
  const keysLayers = symbolView ? symbolView.levels[symbolView.levels.length - 1].data.layers : null;
  const keysObjectId = symbolView?.objectId;
  useEffect(() => {
    // Asked of the player, for the older pose view only: once the check has found no native pose. A native pose (or one not yet checked)
    // answers its keys itself and loads no player (C4d-1).
    if (!keysObjectId || !keysLevelJs || !keysLayers || nativeInPlace || nativeDecidedKey !== nativeKey) { setKeysEditable(null); return; }
    const frame = frameAccessRef.current?.(keysObjectId);
    const post = () => frame?.contentWindow?.postMessage({
      source: "characterbazaarstudio-editor", type: "SYMBOL_KEYS_QUERY", js: keysLevelJs, token: keysLevelJs,
      layers: keysLayers.map((layer, index) => ({ index, props: layer.props || [], frames: layer.frames.map((item) => item.i) })).filter((layer) => layer.props.length),
    }, "*");
    const onMessage = (event: MessageEvent) => {
      const d = event.data;
      if (d?.source === "characterbazaarstudio-animate" && d.type === "SYMBOL_CLONES_CHANGED") { window.setTimeout(post, 0); return; }
      if (d?.source !== "characterbazaarstudio-animate" || d.type !== "SYMBOL_KEYS_EDITABLE" || d.js !== keysLevelJs) return;
      setKeysEditable({ js: keysLevelJs, editable: Object.fromEntries(Object.entries(d.editable || {}).map(([key, value]) => [Number(key), Boolean(value)])), moves: Object.fromEntries(Object.entries(d.moves || {}).map(([key, value]) => [Number(key), Boolean(value)])), drawn: Object.fromEntries(Object.entries(d.drawn || {}).map(([key, value]) => [Number(key), Boolean(value)])) });
    };
    window.addEventListener("message", onMessage);
    post();
    const retry = window.setTimeout(post, 600);
    return () => { window.removeEventListener("message", onMessage); window.clearTimeout(retry); };
  }, [keysObjectId, keysLevelJs, keysLayers, nativeInPlace, nativeDecidedKey, nativeKey]);
  // Values edited on one keyframe inside the character (X, Y, scale, rotation, opacity): saved on this placed character.
  const setSymbolValue = useCallback((layerIndex: number, frame: number, patch: Partial<Record<SymbolValueKey, number>> | null, part?: string) => {
    if (!symbolView) return;
    const level = symbolView.levels[symbolView.levels.length - 1];
    const layerProps = level.data.layers[layerIndex]?.props || [];
    // A layer that shows several drawn parts is edited one part at a time.
    const single = part && layerProps.length > 1 ? part : null;
    const props = single ? [single] : layerProps;
    const write = (data: EditorData) => {
      const item = data.objects.find((object) => object.id === symbolView.objectId);
      if (!item) return;
      const symbols = { ...(item.symbolValues || {}) }, entries = { ...(symbols[level.js] || {}) }, key = single ? `${layerIndex}:${frame}:${single}` : `${layerIndex}:${frame}`;
      if (patch) entries[key] = { props, frame, v: { ...(entries[key]?.v || {}), ...patch } }; else delete entries[key];
      if (Object.keys(entries).length) symbols[level.js] = entries; else delete symbols[level.js];
      item.symbolValues = symbols;
    };
    if (symbolBatch.current) symbolBatch.current.push(write); else mutate(write);
  }, [mutate, symbolView]);
  // Layers arranged inside the character (order, hide, lock, rename, delete, folders): one change, one undo step.
  const setLayerEdit = useCallback((change: (edit: SymbolLayerEdit) => SymbolLayerEdit | null, also?: (item: EditorObject) => void) => {
    if (!symbolView) return;
    const level = symbolView.levels[symbolView.levels.length - 1];
    mutate((data) => {
      const item = data.objects.find((object) => object.id === symbolView.objectId);
      if (!item) return;
      const symbols = { ...(item.symbolLayers || {}) }, next = change({ ...(symbols[level.js] || {}) });
      if (!next || isLayerEditEmpty(next)) delete symbols[level.js]; else symbols[level.js] = { ...next, spec: playerSpec(withClones(level.fileData || level.data, next.clones).layers, next) };
      item.symbolLayers = symbols;
      also?.(item);
    });
  }, [mutate, symbolView]);
  // Parts on the stage inside the character: press and drag to move, click to pick (then rotate / scale with handles). All of it edits
  // the keyframe at the playhead: on a keyframe that keyframe, between keyframes of a tween one is added there first (holding the
  // motion), as in Animate. One drag is one undo step.
  type PartHandle = { move: (dx: number, dy: number, shift: boolean) => void; end: () => void; click?: () => void };
  const [pickedPart, setPickedPartRaw] = useState<{ objectId: string; prop: string } | null>(null);
  // Several parts picked (Shift+click, a box dragged on the stage, Shift / ⌘ on layer rows): kept apart from the single pick, which every
  // single-part tool (handles, Transform panel, colours) still works on.
  const [multiParts, setMultiParts] = useState<{ objectId: string; props: string[] } | null>(null);
  const setPickedPart = useCallback((value: { objectId: string; prop: string } | null) => { setMultiParts(null); setPickedPartRaw(value); }, []);
  const [partInfo, setPartInfo] = useState<PartInfo | null>(null);
  const symbolLevelNow = symbolView ? symbolView.levels[symbolView.levels.length - 1] : null;
  const symbolObjectNow = symbolView ? draft?.objects.find((item) => item.id === symbolView.objectId) : undefined;
  /** Asks the player about a part (its transform and box); null when it has none to give. */
  const askPart = useCallback((prop: string) => new Promise<PartInfo | null>((resolve) => {
    const frame = symbolView && frameAccessRef.current?.(symbolView.objectId);
    if (!frame?.contentWindow) { resolve(null); return; }
    const token = `part${Date.now()}${Math.random()}`;
    const done = (value: PartInfo | null) => { window.removeEventListener("message", onMessage); window.clearTimeout(timer); resolve(value); };
    const onMessage = (event: MessageEvent) => {
      const d = event.data;
      if (d?.source === "characterbazaarstudio-animate" && d.type === "SYMBOL_PART_INFO" && d.token === token) done(d.info || null);
    };
    const timer = window.setTimeout(() => done(null), 1500);
    window.addEventListener("message", onMessage);
    frame.contentWindow.postMessage({ source: "characterbazaarstudio-editor", type: "SYMBOL_PART_QUERY", prop, token }, "*");
  }), [symbolView]);
  /** Where an edit of this part at the playhead lands: its layer, the keyframe (a new one when between a tween's keyframes). */
  const planPartEdit = useCallback((prop: string, quiet = false) => {
    const level = symbolLevelNow, object = symbolObjectNow;
    if (!level) return null;
    const layers = level.data.layers, at = level.frame;
    const anchorsOf = (index: number): Array<[number, number]> => object?.symbolKeys?.[level.js]?.[String(index)]?.anchors || fileAnchors(layers[index]);
    let layer = -1, item: ReturnType<typeof shownFrames>[number] | undefined;
    for (let index = 0; index < layers.length && layer < 0; index += 1) {
      if (layers[index].type === "folder" || !(layers[index].props || []).includes(prop)) continue;
      const found = shownFrames(layers[index], anchorsOf(index), object?.symbolKeys?.[level.js]?.[String(index)]).find((entry) => at >= entry.i && at < entry.i + entry.d && !entry.blank);
      if (found) { layer = index; item = found; }
    }
    if (layer < 0 || !item) return null;
    if (symbolObjectNow?.symbolLayers?.[level.js]?.locked?.includes(layer)) {
      if (!quiet) showNotice("This layer is locked.");
      return null;
    }
    if (item.tween === "shape") {
      if (!quiet) showNotice("This part is in a shape tween: it can be looked at here, not moved yet.");
      return null;
    }
    if (!(keysEditable?.js === level.js && keysEditable.editable[layer] && keysEditable.moves[layer])) {
      if (!quiet) showNotice("This part has no position keyframes to edit here.");
      return null;
    }
    const anchors = anchorsOf(layer);
    const inTween = item.i !== at && (item.tween === "classic" || item.tween === "motion");
    const grown = inTween ? addAnchor(anchors, at) : null;
    return { layer, prop, grown, target: inTween && grown ? fileOf(anchors, at) : anchors[item.anchor][0] };
  }, [keysEditable, showNotice, symbolLevelNow, symbolObjectNow]);
  /** The edit the pointer makes: the first change adds the keyframe, every change sets values (one undo step). */
  const partDragging = useRef(false), partAskSeq = useRef(0), partAnswered = useRef(0);
  const [partRefresh, setPartRefresh] = useState(0);
  const shownProp = useRef<string | null>(null);
  const partEditor = useCallback((plan: { layer: number; prop: string; grown: Array<[number, number]> | null; target: number }) => {
    let started = false;
    return {
      apply: (patch: Partial<Record<SymbolValueKey, number>>) => {
        partDragging.current = true;
        if (!started) {
          started = true;
          scrubHistoryRef.current = "armed";
          if (plan.grown) setSymbolKeys(plan.layer, plan.grown);
        }
        setSymbolValue(plan.layer, plan.target, patch, plan.prop);
      },
      end: () => { window.setTimeout(() => { scrubHistoryRef.current = "idle"; partDragging.current = false; setPartRefresh((n) => n + 1); }, 0); },
    };
  }, [setSymbolKeys, setSymbolValue]);
  // The picked part's box, read again after every change the stage makes.
  const pickedProp = pickedPart && symbolView?.objectId === pickedPart.objectId ? pickedPart.prop : null;
  const multiProps = useMemo(() => (multiParts && symbolView?.objectId === multiParts.objectId ? multiParts.props : []), [multiParts, symbolView?.objectId]);
  const selectedProps = useMemo(() => (multiProps.length ? multiProps : pickedProp ? [pickedProp] : []), [multiProps, pickedProp]);
  const selectedPropsRef = useRef(selectedProps);
  selectedPropsRef.current = selectedProps;
  const setPartSelection = useCallback((props: string[]) => {
    const objectId = symbolView?.objectId;
    const list = [...new Set(props)];
    if (!objectId || !list.length) { setMultiParts(null); setPickedPartRaw(null); }
    else if (list.length === 1) { setMultiParts(null); setPickedPartRaw({ objectId, prop: list[0] }); }
    else { setPickedPartRaw(null); setMultiParts({ objectId, props: list }); }
  }, [symbolView?.objectId]);
  const toggleOnePart = useCallback((prop: string) => {
    const now = selectedPropsRef.current;
    setPartSelection(now.includes(prop) ? now.filter((item) => item !== prop) : [...now, prop]);
  }, [setPartSelection]);
  // In place, the native editor tells the scope of its picked parts.
  const [nativeScope, setNativeScope] = useState<string | null>(null);
  const poseScopeNow = selectedProps.length && symbolLevelNow ? `@${symbolLevelNow.js}/${selectedProps.join("+")}` : nativeInPlace && nativeInPlace !== "checking" ? nativeScope : null;
  // Inside a pose the colour tools work on its character: on the picked parts in the older pose timeline, on the whole character in the native editor.
  const poseOwnerNow = symbolView && (selectedProps.length || (nativeInPlace && nativeInPlace !== "checking")) ? symbolView.objectId : null;
  useEffect(() => { setPoseColourScope(poseScopeNow); setPoseOwnerId(poseOwnerNow); }, [poseScopeNow, poseOwnerNow]);
  const partVersion = JSON.stringify([symbolLevelNow?.frame, symbolLevelNow?.js, symbolObjectNow?.symbolValues, symbolObjectNow?.symbolKeys, symbolObjectNow?.symbolEases]);
  useEffect(() => {
    if (!pickedProp) { setPartInfo(null); shownProp.current = null; return; }
    // While a handle or the part is being dragged the box follows at once; replies are applied in the order asked
    // (an older reply never lands over a newer one), and a late reply for a part that is no longer picked is dropped.
    let live = true;
    const timer = window.setTimeout(() => {
      const ask = ++partAskSeq.current;
      const read = (tries: number) => void askPart(pickedProp).then((info) => {
        if (partDragging.current || !live) return;
        if (ask < partAnswered.current) return;
        // A reading made while the player redraws (after an undo) can be broken: ask again a moment later.
        if (info && !isSound(info) && tries < 4) { window.setTimeout(() => { if (live) read(tries + 1); }, 80); return; }
        partAnswered.current = ask;
        shownProp.current = info && canTransform(info) ? pickedProp : null;
        setPartInfo(info && canTransform(info) ? info : null);
      });
      read(0);
    // A part just picked is read at once; only the re-reads after a change to a box already on screen wait a moment.
    }, shownProp.current === pickedProp ? 160 : 0);
    return () => { live = false; window.clearTimeout(timer); };
  }, [askPart, partVersion, partRefresh, pickedProp]);
  useEffect(() => { if (!symbolView) setPickedPart(null); }, [symbolView, setPickedPart]);
  useEffect(() => { setPickedPart(null); }, [symbolLevelNow?.js, setPickedPart]);
  // Several parts picked: each one's reading, kept like the single part's, and the box that holds them all.
  const [groupInfos, setGroupInfos] = useState<PartInfo[]>([]);
  const groupInfosRef = useRef<PartInfo[]>([]);
  groupInfosRef.current = groupInfos;
  const multiKey = multiProps.join("|");
  useEffect(() => {
    if (!multiProps.length) { setGroupInfos([]); return; }
    let live = true;
    const timer = window.setTimeout(() => {
      const read = (tries: number) => void Promise.all(multiProps.map((prop) => askPart(prop))).then((all) => {
        if (partDragging.current || !live) return;
        const good = all.filter((info): info is PartInfo => Boolean(info) && isSound(info as PartInfo) && canTransform(info as PartInfo));
        if (!good.length && tries < 4) { window.setTimeout(() => { if (live) read(tries + 1); }, 80); return; }
        setGroupInfos(good);
      });
      read(0);
    }, 0);
    return () => { live = false; window.clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [askPart, partVersion, partRefresh, multiKey]);
  /** One change for several parts: every part's values are written in one go, and a drag is one undo step. */
  const groupEditor = useCallback((plans: Array<{ layer: number; prop: string; grown: Array<[number, number]> | null; target: number }>) => {
    let started = false;
    return {
      apply: (patches: Array<Partial<Record<SymbolValueKey, number>>>) => {
        partDragging.current = true;
        const writes: Array<(data: EditorData) => void> = [];
        if (!started) scrubHistoryRef.current = "armed";
        symbolBatch.current = writes;
        try {
          plans.forEach((plan, index) => {
            if (!started && plan.grown) setSymbolKeys(plan.layer, plan.grown);
            setSymbolValue(plan.layer, plan.target, patches[index], plan.prop);
          });
        } finally { symbolBatch.current = null; }
        started = true;
        if (writes.length) mutate((data) => { writes.forEach((write) => write(data)); });
      },
      end: () => { window.setTimeout(() => { scrubHistoryRef.current = "idle"; partDragging.current = false; setPartRefresh((n) => n + 1); }, 0); },
    };
  }, [mutate, setSymbolKeys, setSymbolValue]);
  /** What the group's parts take for a stage change (a matrix about a point, then a move), as values to write and as readings to show. */
  const groupChange = (infos: PartInfo[], L: [number, number, number, number], origin: Pt, shift: Pt = [0, 0]) => {
    const round = (value: number, digits = 2) => Math.round(value * 10 ** digits) / 10 ** digits;
    const results = infos.map((info) => affinePart(info, L, origin, shift));
    return {
      patches: results.map((r) => ({ scaleX: round(r.scaleX, 4), scaleY: round(r.scaleY, 4), skewX: round(r.skewX), skewY: round(r.skewY), x: round(r.x), y: round(r.y) })),
      shown: infos.map((info, index) => ({ ...info, sx: results[index].scaleX, sy: results[index].scaleY, skx: results[index].skewX, sky: results[index].skewY, x: results[index].x, y: results[index].y })),
    };
  };
  const groupPlans = (props: string[]) => {
    const plans = props.map((prop) => planPartEdit(prop, true));
    return plans.every(Boolean) ? (plans as NonNullable<(typeof plans)[number]>[]) : null;
  };
  const partEditable = Boolean(pickedProp && partInfo && planPartEdit(pickedProp, true));
  const groupBox = useMemo(() => {
    if (multiProps.length < 2 || !groupInfos.length) return null;
    const rect = stageRectOf(groupInfos), W = groupInfos[0].W, H = groupInfos[0].H;
    return { corners: [[rect.left / W, rect.top / H], [rect.right / W, rect.top / H], [rect.right / W, rect.bottom / H], [rect.left / W, rect.bottom / H]] as Array<[number, number]>, pivot: null, editable: Boolean(groupPlans(groupInfos.map((info) => info.prop))), multi: true };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groupInfos, multiProps]);
  // A part under a blank keyframe (Delete on its keyframe) shows nothing on the stage, so it has no box either: no handles, no "View only" label.
  const pickedHidden = useMemo(() => {
    if (!pickedProp || !symbolLevelNow) return false;
    const index = symbolLevelNow.data.layers.findIndex((layer) => (layer.props || []).includes(pickedProp));
    const layer = symbolLevelNow.data.layers[index];
    if (!layer) return false;
    const marks = symbolObjectNow?.symbolKeys?.[symbolLevelNow.js]?.[String(index)];
    const shown = shownFrames(layer, marks?.anchors || fileAnchors(layer), marks).find((item) => symbolLevelNow.frame >= item.i && symbolLevelNow.frame < item.i + item.d);
    return Boolean(shown?.blank);
  }, [pickedProp, symbolLevelNow, symbolObjectNow]);
  const symbolBox = useMemo(() => (pickedHidden ? null : partInfo ? { ...partBox(partInfo), editable: partEditable } : groupBox), [partInfo, partEditable, groupBox, pickedHidden]);
  const beginSymbolDrag = useCallback((normalizedX: number, normalizedY: number, shift = false, context = false) => new Promise<PartHandle | null>((resolve) => {
    const view = symbolView, frame = view && frameAccessRef.current?.(view.objectId);
    if (!view || !frame?.contentWindow) { resolve(null); return; }
    const token = `drag${Date.now()}${Math.random()}`;
    let finished = false;
    const finish = (value: PartHandle | null) => {
      if (finished) return;
      finished = true;
      window.removeEventListener("message", onMessage);
      window.clearTimeout(timer);
      resolve(value);
    };
    // Several parts picked and one of them pressed: they all move together.
    const groupMove = async (hit: string): Promise<PartHandle | null> => {
      const read = await Promise.all(multiProps.map((prop) => askPart(prop)));
      const infos = read.filter((info): info is PartInfo => Boolean(info) && canTransform(info as PartInfo));
      const plans = groupPlans(infos.map((info) => info.prop));
      const click = () => setPickedPart({ objectId: view.objectId, prop: hit });
      if (!infos.length || !plans) return { move: () => undefined, end: () => undefined, click };
      const editor = groupEditor(plans), W = infos[0].W, H = infos[0].H;
      return {
        move: (dx, dy, constrain) => {
          let sx = dx * W, sy = dy * H;
          if (constrain) { if (Math.abs(sx) >= Math.abs(sy)) sy = 0; else sx = 0; }
          const change = groupChange(infos, [1, 0, 0, 1], [0, 0], [sx, sy]);
          editor.apply(change.patches);
          setGroupInfos(change.shown);
        },
        end: editor.end,
        click,
      };
    };
    const prepare = (info: { prop: string; ax: number; ay: number; bx: number; by: number; x: number; y: number; W: number; H: number } | null, part: PartInfo | null = null) => {
      if (!info) return null;
      // Shift adds the part to the picked ones or takes it out; a drag with Shift does nothing.
      if (shift && !context) return { move: () => undefined, end: () => undefined, click: () => toggleOnePart(info.prop) };
      if (multiProps.length > 1 && multiProps.includes(info.prop)) return context ? { move: () => undefined, end: () => undefined } : groupMove(info.prop);
      const quietPlan = planPartEdit(info.prop, true);
      let noticed = false;
      const edit = partEditor(quietPlan || { layer: -1, prop: info.prop, grown: null, target: 0 });
      return {
        move: (dx: number, dy: number, constrain: boolean) => {
          if (!quietPlan) { if (!noticed) { noticed = true; planPartEdit(info.prop); } return; }
          let stageX = dx * info.W, stageY = dy * info.H;
          if (constrain) { if (Math.abs(stageX) >= Math.abs(stageY)) stageY = 0; else stageX = 0; }
          const det = info.ax * info.by - info.bx * info.ay;
          if (!det) return;
          const round = (value: number) => Math.round(value * 100) / 100;
          edit.apply({ x: round(info.x + (stageX * info.by - info.bx * stageY) / det), y: round(info.y + (info.ax * stageY - stageX * info.ay) / det) });
        },
        end: edit.end,
        click: () => {
          // The box that came with the press is shown with the pick, in the same render; the re-read follows a moment later.
          if (part && canTransform(part) && isSound(part)) { shownProp.current = info.prop; setPartInfo(part); }
          setPickedPart({ objectId: view.objectId, prop: info.prop });
        },
      };
    };
    const onMessage = (event: MessageEvent) => {
      const d = event.data;
      if (d?.source !== "characterbazaarstudio-animate" || d.type !== "SYMBOL_DRAG_INFO" || d.token !== token) return;
      void Promise.resolve(prepare(d.info || null, d.part || null)).then(finish);
    };
    const timer = window.setTimeout(() => finish(null), 1500);
    window.addEventListener("message", onMessage);
    frame.contentWindow.postMessage({ source: "characterbazaarstudio-editor", type: "SYMBOL_DRAG_BEGIN", normalizedX, normalizedY, token }, "*");
  }), [askPart, groupEditor, multiProps, partEditor, planPartEdit, setPickedPart, symbolView, toggleOnePart]);
  // A box dragged on empty stage: the parts it touches become the picked ones (Shift adds to what is picked).
  const selectPoseParts = useCallback((rect: { x0: number; y0: number; x1: number; y1: number }, additive: boolean) => {
    const view = symbolView, frame = view && frameAccessRef.current?.(view.objectId);
    if (!view || !frame?.contentWindow) return;
    const token = `rect${Date.now()}${Math.random()}`;
    const level = symbolLevelNow;
    const done = (props: string[]) => {
      window.removeEventListener("message", onMessage);
      window.clearTimeout(timer);
      const known = new Set((level?.data.layers || []).flatMap((layer) => layer.props || []));
      const hit = props.filter((prop) => known.has(prop));
      setPartSelection(additive ? [...selectedPropsRef.current, ...hit] : hit);
    };
    const onMessage = (event: MessageEvent) => {
      const d = event.data;
      if (d?.source === "characterbazaarstudio-animate" && d.type === "SYMBOL_PARTS_RECT" && d.token === token) done(Array.isArray(d.props) ? d.props : []);
    };
    const timer = window.setTimeout(() => { window.removeEventListener("message", onMessage); }, 1500);
    window.addEventListener("message", onMessage);
    frame.contentWindow.postMessage({ source: "characterbazaarstudio-editor", type: "SYMBOL_PARTS_IN_RECT", token, ...rect }, "*");
  }, [setPartSelection, symbolLevelNow, symbolView]);
  // A handle of the picked part: turn it around its pivot or scale it from the opposite side.
  const beginSymbolHandle = useCallback(async (handle: string, nx: number, ny: number): Promise<PartHandle | null> => {
    if (multiProps.length > 1) {
      // Several parts: turn or scale them all about the box that holds them, as one.
      const read = await Promise.all(multiProps.map((prop) => askPart(prop)));
      const infos = read.filter((info): info is PartInfo => Boolean(info) && canTransform(info as PartInfo));
      const plans = groupPlans(infos.map((info) => info.prop));
      if (!infos.length || !plans || handle === "pivot" || handle.startsWith("skew-")) return null;
      const editor = groupEditor(plans), W = infos[0].W, H = infos[0].H, rect = stageRectOf(infos), start: Pt = [nx * W, ny * H];
      const centre: Pt = [(rect.left + rect.right) / 2, (rect.top + rect.bottom) / 2];
      return {
        move: (dx, dy, shift) => {
          const now: Pt = [(nx + dx) * W, (ny + dy) * H];
          let L: [number, number, number, number], origin: Pt;
          if (handle === "rotate") {
            let turn = Math.atan2(now[1] - centre[1], now[0] - centre[0]) - Math.atan2(start[1] - centre[1], start[0] - centre[0]);
            if (shift) turn = Math.round(turn / (Math.PI / 12)) * (Math.PI / 12);
            L = [Math.cos(turn), Math.sin(turn), -Math.sin(turn), Math.cos(turn)]; origin = centre;
          } else {
            const moveX = handle.includes("e") || handle.includes("w"), moveY = handle.includes("n") || handle.includes("s");
            const anchor: Pt = [handle.includes("e") ? rect.left : handle.includes("w") ? rect.right : centre[0], handle.includes("s") ? rect.top : handle.includes("n") ? rect.bottom : centre[1]];
            const ratio = (from: number, to: number, at: number) => (Math.abs(from - at) < 1e-6 ? 1 : (to - at) / (from - at));
            const clamp = (f: number) => (Math.abs(f) < 0.01 ? (f < 0 ? -0.01 : 0.01) : f);
            let fx = moveX ? clamp(ratio(start[0], now[0], anchor[0])) : 1, fy = moveY ? clamp(ratio(start[1], now[1], anchor[1])) : 1;
            if (shift && moveX && moveY) { const f = Math.abs(fx) >= Math.abs(fy) ? fx : fy; fx = f; fy = f; }
            L = [fx, 0, 0, fy]; origin = anchor;
          }
          const change = groupChange(infos, L, origin);
          editor.apply(change.patches);
          setGroupInfos(change.shown);
        },
        end: editor.end,
      };
    }
    if (!pickedProp) return null;
    const info = await askPart(pickedProp);
    if (!info || !canTransform(info)) return null;
    const plan = planPartEdit(pickedProp);
    if (!plan) return null;
    const edit = partEditor(plan), start: Pt = [nx * info.W, ny * info.H];
    // The box moves with the pointer at once; the player's own reading confirms it a moment later.
    const follow = (patch: Partial<PartInfo>) => setPartInfo({ ...info, ...patch });
    const round = (value: number, digits = 2) => Math.round(value * 10 ** digits) / 10 ** digits;
    return {
      move: (dx: number, dy: number, shift: boolean) => {
        const now: Pt = [(nx + dx) * info.W, (ny + dy) * info.H];
        if (handle === "pivot") {
          // The registration point moves, the artwork stays: the pivot's new place is a point of the part (local), and the part's position
          // is where that point is now.
          const at = stageToLocal(info, now), place = localToParent(info, at);
          edit.apply({ regX: round(at[0]), regY: round(at[1]), x: round(place[0]), y: round(place[1]) });
          follow({ regX: at[0], regY: at[1], x: place[0], y: place[1] });
        } else if (handle === "rotate") {
          const turned = rotatePart(info, start, now, shift);
          edit.apply({ scaleX: round(turned.scaleX, 4), scaleY: round(turned.scaleY, 4), skewX: round(turned.skewX), skewY: round(turned.skewY) });
          follow({ sx: turned.scaleX, sy: turned.scaleY, skx: turned.skewX, sky: turned.skewY });
        } else if (handle.startsWith("skew-")) {
          const skewed = skewPart(info, handle as SkewEdge, start, now);
          edit.apply({ scaleX: round(skewed.scaleX, 4), scaleY: round(skewed.scaleY, 4), skewX: round(skewed.skewX), skewY: round(skewed.skewY), x: round(skewed.x), y: round(skewed.y) });
          follow({ sx: skewed.scaleX, sy: skewed.scaleY, skx: skewed.skewX, sky: skewed.skewY, x: skewed.x, y: skewed.y });
        } else {
          const scaled = scalePart(info, handle as ScaleHandle, start, now, shift);
          edit.apply({ scaleX: round(scaled.scaleX, 4), scaleY: round(scaled.scaleY, 4), x: round(scaled.x), y: round(scaled.y) });
          follow({ sx: scaled.scaleX, sy: scaled.scaleY, x: scaled.x, y: scaled.y });
        }
      },
      end: edit.end,
    };
  }, [askPart, groupEditor, multiProps, partEditor, pickedProp, planPartEdit]);
  // Layers made by Duplicate Layer join the level's layer list (after the file's), so the timeline and every edit see them like any other.
  const clonesKey = symbolView ? JSON.stringify(symbolView.levels.map((level) => symbolObjectNow?.symbolLayers?.[level.js]?.clones || [])) : "";
  useEffect(() => {
    setSymbolView((state) => {
      if (!state) return state;
      const object = draft?.objects.find((item) => item.id === state.objectId);
      let changed = false;
      const levels = state.levels.map((level) => {
        const clones = object?.symbolLayers?.[level.js]?.clones, key = JSON.stringify(clones || []);
        if ((level.clonesKey ?? "[]") === key) return level;
        changed = true;
        const file = level.fileData || level.data;
        return { ...level, fileData: file, data: withClones(file, clones), clonesKey: key };
      });
      return changed ? { ...state, levels } : state;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clonesKey]);
  /** Duplicate Layer: a copy of each of these layers just above it, with its own keyframes (layers drawn frame by frame can't be copied yet). */
  const duplicateSymbolLayers = useCallback((ids: number[]) => {
    const level = symbolLevelNow;
    if (!level) return;
    const layers = level.data.layers, ready = keysEditable?.js === level.js ? keysEditable : null;
    const copyable = ids.filter((id) => layers[id]?.type === "normal" && layers[id]?.props?.length);
    if (!copyable.length) { showNotice("Pick a layer that holds an object to duplicate it."); return; }
    const usable = copyable.filter((id) => !ready?.drawn[id]);
    if (!usable.length) { showNotice("This layer is drawn frame by frame: it can't be duplicated yet."); return; }
    if (usable.length < copyable.length) showNotice("Layers drawn frame by frame were left out: they can't be duplicated yet.");
    let pairs: Array<{ from: number; to: number; prop: string }> = [];
    setLayerEdit((current) => { const made = duplicateLayers(layers, current, usable, 0); pairs = made.pairs; return made.edit; },
      (item) => pairs.forEach((pair) => writeSnapshot(item, level.js, snapshotLayer(item, level.js, pair.from, layers[pair.from].props![0]), pair.to, pair.prop)));
  }, [keysEditable, setLayerEdit, showNotice, symbolLevelNow]);
  /** The pose's library symbols (asked of the player). */
  const listPoseLibrary = useCallback(() => new Promise<string[]>((resolve) => {
    const frame = symbolView && frameAccessRef.current?.(symbolView.objectId);
    if (!frame?.contentWindow) { resolve([]); return; }
    const token = `lib${Date.now()}${Math.random()}`;
    const done = (names: string[]) => { window.removeEventListener("message", onMessage); window.clearTimeout(timer); resolve(names); };
    const onMessage = (event: MessageEvent) => {
      const d = event.data;
      if (d?.source === "characterbazaarstudio-animate" && d.type === "SYMBOL_LIBRARY" && d.token === token) done(Array.isArray(d.names) ? d.names : []);
    };
    const timer = window.setTimeout(() => done([]), 1500);
    window.addEventListener("message", onMessage);
    frame.contentWindow.postMessage({ source: "characterbazaarstudio-editor", type: "SYMBOL_LIBRARY_QUERY", token }, "*");
  }), [symbolView]);
  /** New layer from the library: one instance of the symbol in the middle of the pose, above the layer picked. */
  const addLibrarySymbol = useCallback((name: string, above: number | null) => {
    const level = symbolLevelNow;
    if (!level) return;
    setLayerEdit((current) => addSymbolLayer(level.data.layers, current, name, above));
  }, [setLayerEdit, symbolLevelNow]);
  /** New layer from a library picture (Backgrounds / FX): the picture's URL and size are saved, the player loads it. */
  const addLibraryPicture = useCallback(async (item: MediaLibraryItem, above: number | null) => {
    const level = symbolLevelNow;
    if (!level) return;
    const size = await readUrlImageDimensions(item.url);
    const image = { url: item.url, w: size.width || 300, h: size.height || 300, name: item.name };
    setLayerEdit((current) => addSymbolLayer(level.data.layers, current, image, above));
  }, [setLayerEdit, symbolLevelNow]);
  /** New layer from a picture file from the computer: it is stored with the project, like Import to Stage. */
  const uploadPosePicture = useCallback(async (file: File, above: number | null) => {
    const level = symbolLevelNow;
    if (!level || !project) return;
    const [picture] = await acceptPictures([file]);
    if (!picture) return;
    try {
      const size = await readImageDimensions(picture);
      const asset = await storePicture(picture);
      const image = { url: asset.url, w: size.width || 300, h: size.height || 300, name: file.name };
      setLayerEdit((current) => addSymbolLayer(level.data.layers, current, image, above));
    } catch (error) { showNotice(error instanceof Error ? error.message : "Upload failed", "error"); }
  }, [acceptPictures, project, setLayerEdit, showNotice, storePicture, symbolLevelNow]);
  /** The layers of the picked part(s), as indexes. */
  const pickedLayerIds = () => {
    const level = symbolLevelNow;
    if (!level) return [] as number[];
    const ids = selectedPropsRef.current.map((prop) => level.data.layers.findIndex((layer) => (layer.props || []).includes(prop))).filter((index) => index >= 0);
    return [...new Set(ids)];
  };
  // The older pose view's part shortcuts (copy / paste parts, flip, nudge, group, delete…) leave a native pose to its own editor.
  const nativePoseOpen = Boolean(nativeInPlace && nativeInPlace !== "checking");
  // Left (or not open yet): the next opening waits for the editor to draw again.
  useEffect(() => { if (!nativePoseOpen) setNativeDrawnKey(null); }, [nativePoseOpen]);
  nativePoseOpenRef.current = nativePoseOpen;
  // Inside a pose the Paint Bucket is the pose editor's own (it fills the region clicked, stageTool "bucket"); the scene's colour press stays out.
  const sceneColourTool = stageColourTool && !(activeTool === "bucket" && nativePoseOpen);
  // ---- Library (⌘L) documents, Animate's document menu: this project's symbols, or the own library of a character on the scene.
  // It follows the selection (a character picked on the canvas shows its library); a choice in the menu holds until the selection changes.
  const libraryCharacterId = (object: EditorObject | null | undefined) => (object?.type === "character" && object.characterId?.startsWith("html5:") ? object.characterId.slice(6) : null);
  const libraryDocuments = useMemo(() => {
    const seen = new Map<string, { id: string; label: string; objectId: string }>();
    for (const object of draft?.objects || []) {
      const id = libraryCharacterId(object);
      if (!id || seen.has(id)) continue;
      seen.set(id, { id: `character:${id}`, label: findCharacter(id)?.name || object.name || "Character", objectId: object.id });
    }
    return [{ id: "project", label: "This project", objectId: "" }, ...seen.values()];
  }, [draft?.objects, findCharacter]); // eslint-disable-line react-hooks/exhaustive-deps
  const autoLibraryDoc = libraryCharacterId(selected) ? `character:${libraryCharacterId(selected)}` : "project";
  const [libraryDocChoice, setLibraryDocChoice] = useState<{ doc: string; selection: string | null } | null>(null);
  const libraryDocId = (() => {
    const chosen = libraryDocChoice && libraryDocChoice.selection === (selectedObjectId ?? null) ? libraryDocChoice.doc : autoLibraryDoc;
    return libraryDocuments.some((doc) => doc.id === chosen) ? chosen : "project";
  })();
  const libraryCharacterObject = (() => {
    if (!libraryDocId.startsWith("character:")) return null;
    const id = libraryDocId.slice("character:".length);
    if (libraryCharacterId(selected) === id) return selected;
    const first = libraryDocuments.find((doc) => doc.id === libraryDocId)?.objectId;
    return draft?.objects.find((object) => object.id === first) || null;
  })();
  // Stage C4c: "This project" lists each character on the scene as a folder of the poses the scene uses.
  const projectCharacterPoses = useProjectCharacterPoses(libraryOpen && !nativePoseOpen && libraryDocId === "project" ? draft?.objects || null : null,
    findCharacter, draft?.library?.folders || EMPTY_FOLDERS);
  const sceneCharacterLibrary = useSceneCharacterLibrary(libraryOpen && !nativePoseOpen ? libraryCharacterObject : null,
    libraryCharacterObject ? findCharacter(libraryDocId.slice("character:".length)) || null : null,
    { onOpen: (objectId) => { selectObject(objectId); void enterSymbol(objectId); }, onNotice: (text) => showNotice(text) });
  // ---- The Scale, Rotate and Reflect dialogs. What is selected (a pose's parts, a character's part, layers) is taken as it is when the dialog
  // opens; every preview and the OK are worked out from that. lib/scaleRotate has the layers' sums.
  /** `now`: done at once, without the dialog (the Control bar's flips). */
  const openTransformDialog = (kind: TransformDialogKind, now?: DialogSpec) => {
    if (!draft) return;
    setPlaying(false);
    const open = (change: (data: EditorData, spec: DialogSpec) => void, more: { corners?: boolean; strokes?: boolean; native?: NativeTransform; copyIds?: string[] } = {}) => {
      if (now) { if (more.native) more.native.apply(now); else mutate((data) => change(data, now)); return; }
      setTransformDialog({ kind, base: draft, change, copyIds: more.copyIds || null, corners: Boolean(more.corners), strokes: Boolean(more.strokes), native: more.native || null });
    };
    if (nativePoseOpen) {
      const native = nativeTransformRef.current;
      if (!native) showNotice("Select a part of the pose first"); else open(() => undefined, { native });
      return;
    }
    if (symbolView) {
      // The older pose view: the picked part about its registration point, several about the middle of their box.
      const infos = multiProps.length > 1 ? groupInfosRef.current : partInfoRef.current && partInfoRef.current.prop === pickedProp && canTransform(partInfoRef.current) ? [partInfoRef.current] : [];
      const plans = infos.length ? groupPlans(infos.map((info) => info.prop)) : null;
      if (!infos.length || !plans) { showNotice(selectedProps.length ? "These parts can't be changed here." : "Select a part of the pose first"); return; }
      const mirrored = Boolean(symbolObjectNow?.flipX), one = infos.length === 1 ? infos[0] : null, rect = stageRectOf(infos);
      const own = one ? partBox(one).pivot : null;
      const origin: Pt = one && own ? [own[0] * one.W, own[1] * one.H] : [(rect.left + rect.right) / 2, (rect.top + rect.bottom) / 2];
      const r4 = (value: number) => Math.round(value * 10000) / 10000;
      open((data, spec) => {
        const turn = spec.kind === "rotate" ? ((mirrored ? -spec.angle : spec.angle) * Math.PI) / 180 : 0;
        const patches = spec.kind === "reflect" ? groupChange(infos, reflectMatrix(axisInsideCharacter(spec.angle, Number(symbolObjectNow?.rotation || 0), mirrored)), origin).patches
          : spec.kind === "rotate" ? groupChange(infos, [Math.cos(turn), Math.sin(turn), -Math.sin(turn), Math.cos(turn)], origin).patches
          : one ? [{ scaleX: r4(one.sx * spec.fx), scaleY: r4(one.sy * spec.fy) }] : groupChange(infos, [spec.fx, 0, 0, spec.fy], origin).patches;
        const writes: Array<(data: EditorData) => void> = [];
        symbolBatch.current = writes;
        try {
          plans.forEach((plan, index) => {
            if (plan.grown) setSymbolKeys(plan.layer, plan.grown);
            setSymbolValue(plan.layer, plan.target, patches[index], plan.prop);
          });
        } finally { symbolBatch.current = null; }
        writes.forEach((write) => write(data));
      });
      return;
    }
    const owner = selectedObjectIds.length === 1 ? draft.objects.find((item) => item.id === selectedObjectIds[0] && item.type === "character") : undefined;
    if (owner && activeCharacterPart) {
      const key = activeCharacterPart, members = partMembers(key), access = transformAccessRef.current;
      const several = (change: { rotation?: number; scale?: number }) => (isMultiPartKey(key) && access ? access.partPatches(owner, key, change) : {});
      const limit = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
      // Several parts: where each one goes is worked out now, for each change (about the middle of the selection).
      open((data, spec) => {
        const item = data.objects.find((object) => object.id === owner.id);
        if (!item) return;
        if (spec.kind === "reflect") {
          const axis = axisInsideCharacter(spec.angle, Number(owner.rotation || 0), Boolean(owner.flipX)), [a, b, c, d] = reflectMatrix(axis);
          // Half a turn moves each part to the other side of the middle: half of that move is where the part is from the middle.
          const opposite = several({ rotation: 180 });
          for (const member of members) {
            const now = resolvePartTransformAtTime(owner, member, playhead), over = opposite[member];
            const vx = over ? (now.offsetX - (over.offsetX ?? now.offsetX)) / 2 : 0, vy = over ? (now.offsetY - (over.offsetY ?? now.offsetY)) / 2 : 0;
            const next = reflectOrientation({ rotation: Number(now.rotation || 0), flipX: Boolean(now.flipX), skewX: Number(now.skewX || 0), skewY: Number(now.skewY || 0) }, axis);
            writePartTransform(item, member, { ...next, ...(over ? { offsetX: now.offsetX + a * vx + c * vy - vx, offsetY: now.offsetY + b * vx + d * vy - vy } : {}) }, playhead);
          }
          return;
        }
        const angle = spec.kind === "rotate" ? (owner.flipX ? -spec.angle : spec.angle) : 0;
        const moved = spec.kind === "rotate" ? several({ rotation: angle }) : several({ scale: spec.fx });
        const movedY = spec.kind === "scale" && spec.fx !== spec.fy ? several({ scale: spec.fy }) : moved;
        for (const member of members) {
          const now = resolvePartTransformAtTime(owner, member, playhead);
          const place = moved[member] ? { offsetX: moved[member].offsetX ?? now.offsetX, offsetY: movedY[member]?.offsetY ?? now.offsetY } : {};
          if (spec.kind === "rotate") writePartTransform(item, member, { ...place, rotation: wrapAngle(Number(now.rotation || 0) + angle) }, playhead);
          else if (spec.fx === spec.fy) writePartTransform(item, member, { ...place, scale: limit(Number(now.scale ?? 1) * spec.fx, 0.02, 20) }, playhead);
          else writePartTransform(item, member, { ...place, stretchX: limit(Number(now.stretchX ?? 1) * spec.fx, 0.02, 50), stretchY: limit(Number(now.stretchY ?? 1) * spec.fy, 0.02, 50) }, playhead);
        }
      });
      return;
    }
    const layers: LayerNow[] = draft.objects
      .filter((item) => selectedObjectIds.includes(item.id) && !item.locked && (item.type !== "background" || item.placed) && item.type !== "audio" && item.type !== "empty")
      .map((item) => {
        const now = resolveObjectTransformAtTime(item, playhead);
        return { item, x: now.x, y: now.y, scale: Math.max(0.02, Number(now.scale || 1)), rotation: Number(now.rotation || 0) };
      });
    if (!layers.length) { showNotice("Select a character or object first"); return; }
    const xs = layers.map((layer) => layer.x), ys = layers.map((layer) => layer.y);
    // One layer turned about its own middle: exactly there (not read off the screen).
    const alone = layers.length === 1 && selectedObjectIds.length === 1 ? layers[0] : null;
    const middle = alone && alone.item.type !== "character" && (alone.item.pivotX ?? 0.5) === 0.5 && (alone.item.pivotY ?? 0.5) === 0.5 ? { x: alone.x, y: alone.y } : null;
    const pivot = transformAccessRef.current?.pivot();
    // Mirrored about a point that is on the layer's own middle line: exactly there (the point is read off the screen).
    if (kind === "reflect" && alone && pivot) {
      if (Math.abs(pivot.x - alone.x) < 1) pivot.x = alone.x;
      if (Math.abs(pivot.y - alone.y) < 1) pivot.y = alone.y;
    }
    const anchor = middle || pivot || { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
    open((data, spec) => {
      transformInto(data, layerPatches(layers, spec, anchor));
      if (spec.kind !== "scale") return;
      for (const { item: before } of layers) {
        const item = data.objects.find((object) => object.id === before.id);
        if (item) keepLook(item, before, spec);
      }
    }, { corners: layers.some((layer) => cornersApply(layer.item)), strokes: layers.some((layer) => strokesApply(layer.item)), copyIds: layers.map((layer) => layer.item.id) });
  };
  openTransformDialogRef.current = openTransformDialog;
  // ---- The Control bar (Illustrator's): the selection's options in the top bar; the document's when nothing is selected.
  const controlBar = ((): ControlBarProps | null => {
    if (!draft || !project) return null;
    const transform = { read: readTransform, change: changeTransform, linked: transformLinked, onLinked: setTransformLinked, onPanel: () => setTransformOpen(true) };
    const target = selectedObjectIds.join(",");
    if (nativePoseOpen) return { label: "", target, pose: { linked: transformLinked, onLinked: setTransformLinked, onStrokePanel: () => setStrokeOpen((open) => !open), onNote: (text: string) => showNotice(text) } };
    const align = { run: runAlign, toStage: alignToStage, onToStage: setAlignToStage };
    if (symbolView) return { label: symbolObjectNow?.name || "Character", target: selectedProps.join(","), ...(selectedProps.length ? { align, transform: { ...transform, rotation: true } } : {}) };
    const colourOf = (colour?: string | null) => (colour && colour !== "none" ? normalizeHex(colour) || colour : null);
    const items = draft.objects.filter((item) => selectedObjectIds.includes(item.id));
    const visible = items.filter((item) => item.type !== "audio" && item.type !== "empty");
    const one = visible.length === 1 ? visible[0] : null;
    const textBits = (values: Partial<EditorObject>): ControlBarProps["text"] => ({
      family: values.fontFamily || DEFAULT_FONT, css: fontCss(values.fontFamily), size: Number(values.fontSize || 52), align: values.textAlign || (one ? "center" : "left"),
      onSize: (fontSize) => applyTextPatch({ fontSize }), onAlign: (textAlign) => applyTextPatch({ textAlign }), onPanel: () => setTextPanelOpen((open) => !open),
    });
    if (!visible.length) {
      if (items.length) return { label: items[0].type === "audio" ? "Sound" : "Empty layer", target };
      if (activeTool === "text") return { label: "Text", target: "next", text: textBits(textDefaults) };
      // Stroke: the next drawing's (Illustrator).
      return { label: "Document", target: "document", size: `${project.width} × ${project.height} px · ${project.fps || 30} fps`,
        stroke: { colour: colourOf(drawStyle.strokeColor), title: "Stroke colour of the next drawing", onClick: () => { setActiveBox("stroke"); setDrawPicker("stroke"); } },
        weight: { value: drawStyle.strokeWidth, title: "Stroke weight of the next drawing", onChange: (strokeWidth) => applyDrawStroke({ strokeWidth }), onPanel: () => setStrokeOpen((open) => !open) } };
    }
    if (one?.type === "character" && activeCharacterPart) return { label: partLabel(one, activeCharacterPart), target: `${target}/${activeCharacterPart}`, transform: { ...transform, rotation: true } };
    const free = visible.filter((item) => !item.locked), ids = free.map((item) => item.id);
    const levels = [...new Set(visible.map((item) => Math.round(Number(item.opacity ?? 1) * 100)))];
    const locked = !free.length;
    const shared: Partial<ControlBarProps> = {
      opacity: { value: levels.length === 1 ? levels[0] : null, disabled: locked, onChange: (value) => mutate((data) => { for (const item of data.objects) if (ids.includes(item.id)) item.opacity = Math.max(0, Math.min(1, value / 100)); }) },
    };
    if (free.some((item) => item.type !== "background" || item.placed)) shared.align = align;
    if (one && (one.type !== "background" || one.placed) && !locked) shared.transform = transform;
    const drawings = visible.every((item) => item.type === "drawing");
    if (drawings && !locked) {
      const first = visible[0];
      const pick = (box: "fill" | "stroke") => () => { setActiveBox(box); setDrawPicker(box); };
      return { label: one ? (one.symbolId ? "Symbol" : "Drawing") : `${visible.length} drawings`, target, ...shared,
        fill: { colour: colourOf(first.fillColor), title: "Fill colour", onClick: pick("fill") }, stroke: { colour: colourOf(first.strokeColor), title: "Stroke colour", onClick: pick("stroke") },
        weight: { value: Number(first.strokeWidth ?? drawStyle.strokeWidth), title: "Stroke weight", onChange: (strokeWidth) => applyDrawStroke({ strokeWidth }), onPanel: () => setStrokeOpen((open) => !open) } };
    }
    if (one?.type === "text" && !locked) {
      const outline = colourOf(one.textStrokeColor);
      return { label: "Text", target, ...shared, text: textBits(one),
        fill: { colour: colourOf(one.fillColor) || "#ffffff", title: "Text colour", onClick: () => setTextFillStrokeOpen(true) },
        stroke: { colour: outline, title: "Outline colour", onClick: () => setTextOutlineOpen(true) },
        weight: { value: textStrokeWidth(one), title: outline ? "Outline weight" : "Outline weight (choose an outline colour first)", disabled: !outline, onChange: (width) => applyTextPatch({ textStrokeWidth: width }) } };
    }
    const NAMES: Partial<Record<EditorObject["type"], string>> = { character: "Character", background: "Background", prop: "Picture", drawing: "Drawing", text: "Text" };
    return { label: one ? (one.type === "character" ? one.name : NAMES[one.type]) || one.name || "Layer" : `${visible.length} objects`, target, ...shared,
      ...(one && !locked && (one.type === "character" || one.type === "prop") ? { onFlip: (angle: 0 | 90) => openTransformDialog("reflect", { kind: "reflect", angle }) } : {}) };
  })();
  // Preview: drawn from the original each time (not in the undo history). A change of nothing (100 %, 0°) leaves everything as it was.
  const previewTransformDialog = (spec: DialogSpec | null) => {
    if (!transformDialog) return;
    const shown = spec && !isNothing(spec) ? spec : null;
    if (transformDialog.native) { transformDialog.native.preview(shown); return; }
    if (!shown) { setDraft(transformDialog.base); return; }
    const next = clone(transformDialog.base);
    transformDialog.change(next, shown);
    setDraft(next);
  };
  const cancelTransformDialog = () => {
    if (!transformDialog) return;
    if (transformDialog.native) transformDialog.native.preview(null);
    else { setDraft(transformDialog.base); setDirty(true); } // an autosave during the preview is undone by saving again
    setTransformDialog(null);
  };
  const applyTransformDialog = (spec: DialogSpec, copy = false) => {
    if (!transformDialog) return;
    if (isNothing(spec)) { cancelTransformDialog(); return; }
    if (transformDialog.native) transformDialog.native.apply(spec);
    else {
      const { base, change, copyIds } = transformDialog, stamp = Date.now();
      setDraft(base);
      mutate((data) => {
        if (copy && copyIds) leaveCopies(data, copyIds, stamp);
        change(data, spec);
      });
    }
    setTransformDialog(null);
  };
  /** A drawing tool (or Open Select) with a character open in place: it works inside the character (NativePoseEditor). */
  const nativeDrawTool: NativeDrawTool | null = nativePoseOpen && (activeTool === "pen" || activeTool === "pencil" || activeTool === "brush" || isShapeTool(activeTool) || activeTool === "direct") ? {
    mode: activeTool === "pen" ? penMode : activeTool === "pencil" || activeTool === "brush" ? "pencil" : isShapeTool(activeTool) ? activeTool : "direct",
    penStyle: { strokeColor: drawStyle.strokeColor || "none", strokeWidth: activeTool === "brush" ? brushWeight : drawStyle.strokeWidth, smooth: pencilSmooth, fillColor: drawStyle.fillColor || undefined, brush: activeTool === "brush", pencil: activeTool === "pencil" ? pencilPrefs : undefined },
    shapePaths: isShapeTool(activeTool) ? shapePathsOf(activeTool) : undefined,
    shapeDrag: isShapeTool(activeTool) ? shapeDragOf(activeTool) : undefined,
    build: (input) => ("box" in input ? (isShapeTool(activeTool) ? buildShapeOf(activeTool, input.box) : null) : buildPenDrawing(input.anchors, input.closed)),
    onMode: (mode) => { setPenMode(mode); setActiveTool("pen"); },
  } : null;
  // Rotate / Scale / Reflect inside an open pose: a click sets the transformation point, Option+click also opens the tool's dialog.
  const nativeStageTool: NativeStageTool | null = !nativePoseOpen ? null
    : activeTool === "rotate" || activeTool === "scale" || activeTool === "reflect" ? { kind: activeTool, onDialog: () => openTransformDialogRef.current(activeTool) }
    : activeTool === "bucket" ? { kind: "bucket", fill: drawStyle.fillColor || "", stroke: drawStyle.strokeColor || "", within: bucketWithin,
        onRule: (rule) => {
          const ownerId = symbolView?.objectId;
          if (!ownerId) return;
          mutate((data) => {
            const item = data.objects.find((object) => object.id === ownerId);
            if (!item) return;
            const rules = (item.colorReplacements || []).filter((r) => !(r.from === rule.from && r.scope === rule.scope && r.target === rule.target && r.match === "exact"));
            item.colorReplacements = [...rules, { id: `bucket-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, ...rule, match: "exact" as const }];
          });
          showNotice(`${rule.target === "fill" ? "Fill" : "Line"} ${rule.from} → ${rule.to} in this part only.`);
        } }
    : activeTool === "cut" ? { kind: "cut" }
    : null;
  symbolDuplicateRef.current = () => {
    if (nativePoseOpen) return false; // a native pose open in place: its editor takes these keys
    if (!symbolView || !symbolLevelNow) return false;
    const ids = pickedLayerIds();
    if (!ids.length) return false;
    duplicateSymbolLayers(ids);
    return true;
  };
  // Arrow keys nudge the picked part (as a drag would) and Delete removes its layer from the pose.
  const partInfoRef = useRef(partInfo);
  partInfoRef.current = partInfo;
  symbolNudgeRef.current = (dx, dy) => {
    if (nativePoseOpen) return false; // a native pose open in place: its editor takes these keys
    if (multiProps.length > 1) {
      const infos = groupInfosRef.current, plans = groupPlans(infos.map((info) => info.prop));
      if (!infos.length) return true;
      if (!plans) { showNotice("Some of these parts can't be moved here."); return true; }
      const change = groupChange(infos, [1, 0, 0, 1], [0, 0], [dx, dy]), editor = groupEditor(plans);
      editor.apply(change.patches);
      editor.end();
      setGroupInfos(change.shown);
      return true;
    }
    const info = partInfoRef.current;
    if (!pickedProp || !info || !canTransform(info)) return false;
    const plan = planPartEdit(pickedProp);
    if (!plan) return true;
    const det = info.ax * info.by - info.bx * info.ay;
    if (!det) return true;
    const round = (value: number) => Math.round(value * 100) / 100;
    const x = round(info.x + (dx * info.by - info.bx * dy) / det), y = round(info.y + (info.ax * dy - dx * info.ay) / det);
    const edit = partEditor(plan);
    edit.apply({ x, y });
    edit.end();
    partInfoRef.current = { ...info, x, y };
    setPartInfo(partInfoRef.current);
    return true;
  };
  // Flip (H left–right, Shift+H top–bottom) turns the picked part over about the middle of its box, as it looks on the stage.
  symbolFlipRef.current = (axis) => {
    if (nativePoseOpen) return false; // a native pose open in place: its editor takes these keys
    if (multiProps.length > 1) {
      const infos = groupInfosRef.current, plans = groupPlans(infos.map((info) => info.prop));
      if (!infos.length || !plans) return true;
      const rect = stageRectOf(infos), change = groupChange(infos, axis === "h" ? [-1, 0, 0, 1] : [1, 0, 0, -1], [(rect.left + rect.right) / 2, (rect.top + rect.bottom) / 2]);
      const editor = groupEditor(plans);
      editor.apply(change.patches);
      editor.end();
      setGroupInfos(change.shown);
      return true;
    }
    const info = partInfoRef.current;
    if (!pickedProp || !info || !canTransform(info)) return false;
    const plan = planPartEdit(pickedProp);
    if (!plan) return true;
    const flipped = flipPart(info, axis), round = (value: number, digits = 2) => Math.round(value * 10 ** digits) / 10 ** digits;
    const edit = partEditor(plan);
    edit.apply({ scaleX: round(flipped.scaleX, 4), scaleY: round(flipped.scaleY, 4), skewX: round(flipped.skewX), skewY: round(flipped.skewY), x: round(flipped.x), y: round(flipped.y) });
    edit.end();
    partInfoRef.current = { ...info, sx: flipped.scaleX, sy: flipped.scaleY, skx: flipped.skewX, sky: flipped.skewY, x: flipped.x, y: flipped.y };
    setPartInfo(partInfoRef.current);
    return true;
  };
  // The registration point goes back to the middle of the part's box (the artwork stays).
  symbolPivotResetRef.current = () => {
    if (nativePoseOpen) return false; // a native pose open in place: its editor takes these keys
    const info = partInfoRef.current;
    if (!pickedProp || !info || !canTransform(info)) return false;
    const plan = planPartEdit(pickedProp);
    if (!plan) return true;
    const at: Pt = [info.bounds.x + info.bounds.width / 2, info.bounds.y + info.bounds.height / 2], place = localToParent(info, at);
    const round = (value: number) => Math.round(value * 100) / 100;
    const edit = partEditor(plan);
    edit.apply({ regX: round(at[0]), regY: round(at[1]), x: round(place[0]), y: round(place[1]) });
    edit.end();
    partInfoRef.current = { ...info, regX: at[0], regY: at[1], x: place[0], y: place[1] };
    setPartInfo(partInfoRef.current);
    return true;
  };
  // Cmd+G puts the picked part's layer in a new folder; Cmd+Shift+G takes it out of its folder (the folder goes).
  symbolGroupRef.current = (ungroup) => {
    if (nativePoseOpen) return false; // a native pose open in place: its editor takes these keys
    const level = symbolLevelNow;
    if (!symbolView || !level) return false;
    const layers = level.data.layers, ids = pickedLayerIds();
    if (!ids.length) return false;
    const current = symbolObjectNow?.symbolLayers?.[level.js];
    if (ungroup) {
      const folders = [...new Set(ids.map((id) => parentOf(layers, current, id)).filter((folder): folder is number => folder != null))];
      if (!folders.length) { showNotice("This layer is not in a folder."); return true; }
      setLayerEdit((edit) => folders.reduce((next, folder) => ungroupLayer(layers, next, folder), edit));
      return true;
    }
    if (ids.some((id) => current?.locked?.includes(id))) { showNotice("A locked layer can't be put in a folder."); return true; }
    let done = false;
    setLayerEdit((edit) => { const next = groupLayers(layers, edit, ids); done = Boolean(next); return next || edit; });
    if (!done) showNotice("This layer can't be put in a folder.");
    return true;
  };
  symbolDeleteRef.current = () => {
    if (nativePoseOpen) return false; // a native pose open in place: its editor takes these keys
    const level = symbolLevelNow;
    if (!symbolView || !level || frameSelectionRef.current) return false;
    const ids = pickedLayerIds();
    if (!ids.length) return false;
    const locked = symbolObjectNow?.symbolLayers?.[level.js]?.locked || [];
    if (ids.every((id) => locked.includes(id))) { showNotice(ids.length > 1 ? "These layers are locked." : "This layer is locked."); return true; }
    // What was picked inside a layer that holds more (one drawn shape of a nose, say) goes alone; a layer goes whole only when all of it is picked.
    const picked = selectedPropsRef.current, already = new Set(symbolObjectNow?.symbolLayers?.[level.js]?.deletedProps || []);
    const wholeLayers: number[] = [], singles: string[] = [];
    for (const id of ids.filter((layerId) => !locked.includes(layerId))) {
      const own = level.data.layers[id]?.props || [], mine = own.filter((prop) => picked.includes(prop)), rest = own.filter((prop) => !picked.includes(prop) && !already.has(prop));
      if (mine.length && rest.length) singles.push(...mine); else wholeLayers.push(id);
    }
    setLayerEdit((current) => ({
      ...current,
      ...(wholeLayers.length ? { deleted: [...new Set([...(current.deleted || []), ...wholeLayers])] } : {}),
      ...(singles.length ? { deletedProps: [...new Set([...(current.deletedProps || []), ...singles])] } : {}),
    }));
    setPickedPart(null);
    return true;
  };
  // ---- Copy / Cut / Paste (and in Front / in Back), Arrange: a part's layer is copied with the edits made on it (keyframes moved,
  // values typed or dragged, eases), so a paste looks like the part does now. Paste works inside the same pose.
  type LayerSnap = { values: Array<[number, SymbolValueEdit]>; keys: SymbolKeyEdit | null; eases: Array<[number, SymbolEaseEdit]> };
  type PartPicture = { url: string; w: number; h: number } | null;
  type PartSource = { symbol: string; foreign: PoseForeign } | null;
  const poseClipboard = useRef<{ js: string; items: Array<{ from: number; name: string; snap: LayerSnap; picture: Promise<PartPicture>; source: Promise<PartSource> }> } | null>(null);
  /** The part's own symbol and the export file it comes from: pasted into another character it stays vector. */
  const capturePartSource = (prop: string) => new Promise<PartSource>((resolve) => {
    const view = symbolView, frame = view && frameAccessRef.current?.(view.objectId);
    if (!view || !frame?.contentWindow) { resolve(null); return; }
    const token = `src${Date.now()}${Math.random()}`;
    const done = (value: PartSource) => { window.removeEventListener("message", onMessage); window.clearTimeout(timer); resolve(value); };
    const onMessage = (event: MessageEvent) => {
      const d = event.data;
      if (d?.source === "characterbazaarstudio-animate" && d.type === "SYMBOL_PART_SOURCE" && d.token === token) done(d.symbol && d.lib ? { symbol: d.symbol, foreign: { lib: d.lib, scale: d.scale || 1, frame: d.frame || 0, mode: d.mode, loop: d.loop } } : null);
    };
    const timer = window.setTimeout(() => done(null), 3000);
    window.addEventListener("message", onMessage);
    frame.contentWindow.postMessage({ source: "characterbazaarstudio-editor", type: "SYMBOL_PART_SOURCE_QUERY", prop, token }, "*");
  });
  /** A picture of a part as it looks now, taken from the open pose; it lets the part be pasted into a different character. */
  const capturePartPicture = (prop: string) => new Promise<PartPicture>((resolve) => {
    const view = symbolView, frame = view && frameAccessRef.current?.(view.objectId);
    if (!view || !frame?.contentWindow) { resolve(null); return; }
    const token = `pic${Date.now()}${Math.random()}`;
    const done = (value: PartPicture) => { window.removeEventListener("message", onMessage); window.clearTimeout(timer); resolve(value); };
    const onMessage = (event: MessageEvent) => {
      const d = event.data;
      if (d?.source === "characterbazaarstudio-animate" && d.type === "SYMBOL_PART_PICTURE" && d.token === token) done(d.url ? { url: d.url, w: d.w, h: d.h } : null);
    };
    const timer = window.setTimeout(() => done(null), 4000);
    window.addEventListener("message", onMessage);
    frame.contentWindow.postMessage({ source: "characterbazaarstudio-editor", type: "SYMBOL_PART_PICTURE_QUERY", prop, token }, "*");
  });
  const snapshotLayer = (item: EditorObject, js: string, index: number, prop: string): LayerSnap => {
    const pick = <T extends { props: string[]; frame: number }>(map: Record<string, T> | undefined) => Object.entries(map || {}).filter(([key]) => {
      const [layer, , part] = key.split(":");
      return Number(layer) === index && (!part || part === prop);
    }).map(([, value]): [number, T] => [value.frame, JSON.parse(JSON.stringify(value)) as T]);
    const keys = item.symbolKeys?.[js]?.[String(index)];
    return { values: pick(item.symbolValues?.[js]), keys: keys ? JSON.parse(JSON.stringify(keys)) : null, eases: pick(item.symbolEases?.[js]) };
  };
  const writeSnapshot = (item: EditorObject, js: string, snap: LayerSnap, index: number, prop: string) => {
    if (snap.values.length) {
      const all = { ...(item.symbolValues || {}) }, entries = { ...(all[js] || {}) };
      snap.values.forEach(([frame, value]) => { entries[`${index}:${frame}`] = { ...value, props: [prop] }; });
      all[js] = entries; item.symbolValues = all;
    }
    if (snap.eases.length) {
      const all = { ...(item.symbolEases || {}) }, entries = { ...(all[js] || {}) };
      snap.eases.forEach(([frame, value]) => { entries[`${index}:${frame}`] = { ...value, props: [prop] }; });
      all[js] = entries; item.symbolEases = all;
    }
    if (snap.keys) {
      const all = { ...(item.symbolKeys || {}) }, entries = { ...(all[js] || {}) };
      entries[String(index)] = { ...snap.keys, props: [prop] };
      all[js] = entries; item.symbolKeys = all;
    }
  };
  /** True when only some of the objects of a layer are picked (one shape of a nose): Delete takes just those, but a copy holds whole layers. */
  const pickIsPartial = () => {
    const level = symbolLevelNow;
    if (!level) return false;
    const picked = selectedPropsRef.current, already = new Set(symbolObjectNow?.symbolLayers?.[level.js]?.deletedProps || []);
    return pickedLayerIds().some((id) => {
      const own = level.data.layers[id]?.props || [];
      return own.some((prop) => picked.includes(prop)) && own.some((prop) => !picked.includes(prop) && !already.has(prop));
    });
  };
  const copyPoseLayers = (quiet = false) => {
    const level = symbolLevelNow, object = symbolObjectNow;
    if (!level || !object) return false;
    const ids = pickedLayerIds().filter((id) => level.data.layers[id]?.type === "normal" && level.data.layers[id]?.props?.length);
    if (!ids.length) { if (!quiet) showNotice("Pick a part first to copy it."); return false; }
    poseClipboard.current = { js: level.js, items: ids.map((from) => ({ from, name: level.data.layers[from].name, snap: snapshotLayer(object, level.js, from, level.data.layers[from].props![0]), picture: capturePartPicture(level.data.layers[from].props![0]), source: capturePartSource(level.data.layers[from].props![0]) })) };
    if (!quiet) showNotice(pickIsPartial() ? `Copied the whole layer ${level.data.layers[ids[0]].name}: a copy holds whole layers, not single shapes.` : ids.length > 1 ? `Copied ${ids.length} parts` : `Copied ${level.data.layers[ids[0]].name}`);
    return true;
  };
  /** Pasting into a different character: the part arrives as its own vector symbol (loaded from the file it came from), or as a
   *  picture of it when it has no symbol of its own. It keeps the size it had on the stage. */
  const pastePoseAsPictures = async (clip: NonNullable<typeof poseClipboard.current>) => {
    const level = symbolLevelNow;
    if (!level || !project) return;
    showNotice("Pasting…");
    try {
      const made: Array<{ symbol: string; name: string; foreign: PoseForeign } | { url: string; w: number; h: number; name: string; keep: boolean }> = [];
      let pictures = 0;
      for (const item of clip.items) {
        const source = await item.source;
        if (source) { made.push({ symbol: source.symbol, name: item.name || source.symbol, foreign: source.foreign }); continue; }
        const shot = await item.picture;
        if (!shot) continue;
        const blob = await (await fetch(shot.url)).blob();
        const asset = await api.uploadAsset(project.id, "background", new File([blob], `${item.name || "part"}.png`, { type: "image/png" }));
        made.push({ url: asset.url, w: shot.w, h: shot.h, name: item.name || "Part", keep: true });
        pictures += 1;
      }
      if (!made.length) { showNotice("This part could not be copied."); return; }
      setLayerEdit((current) => made.reduce((edit, layer) => addSymbolLayer(level.data.layers, edit, layer, null), current));
      showNotice(pictures ? `Pasted (${pictures} as a picture: it has no symbol of its own)` : made.length > 1 ? `Pasted ${made.length} parts` : "Pasted as a vector part");
    } catch (error) { showNotice(error instanceof Error ? error.message : "Paste failed", "error"); }
  };
  const pastePoseLayers = (place: "above" | "front" | "back") => {
    const level = symbolLevelNow, clip = poseClipboard.current;
    if (!level || !symbolView) return false;
    if (!clip) { showNotice("Nothing copied yet. Pick a part and press ⌘C."); return true; }
    if (clip.js !== level.js) { void pastePoseAsPictures(clip); return true; }
    const layers = level.data.layers;
    let pairs: Array<{ from: number; to: number; prop: string }> = [];
    const sources = clip.items.map((item) => item.from).filter((from) => layers[from]);
    if (!sources.length) return true;
    setLayerEdit((current) => { const made = duplicateLayers(layers, current, sources, 0, place); pairs = made.pairs; return made.edit; },
      (item) => { pairs.forEach((pair) => { const snap = clip.items.find((entry) => entry.from === pair.from)?.snap; if (snap) writeSnapshot(item, level.js, snap, pair.to, pair.prop); }); });
    window.setTimeout(() => { if (pairs.length) setPartSelection(pairs.map((pair) => pair.prop)); }, 0);
    return true;
  };
  const cutPoseLayers = () => {
    // Cut = copy + delete, and a copy holds whole layers: with only some of a layer picked it would paste more than was removed.
    if (pickIsPartial()) { showNotice("Cut takes whole layers. Only some shapes of this layer are picked: use Delete for them, or pick the whole layer."); return true; }
    if (copyPoseLayers(true)) symbolDeleteRef.current?.(); else showNotice("Pick a part first to cut it.");
    return true;
  };
  const arrangePoseLayers = (how: "forward" | "backward" | "front" | "back") => {
    const level = symbolLevelNow;
    if (!level) return false;
    const ids = pickedLayerIds();
    if (!ids.length) return false;
    if (ids.some((id) => symbolObjectNow?.symbolLayers?.[level.js]?.locked?.includes(id))) { showNotice("This layer is locked."); return true; }
    setLayerEdit((current) => arrangeSymbolLayers(level.data.layers, current, ids, how) || current);
    return true;
  };
  // Duplicate Layer keeps what was edited on the layer too.
  symbolPoseKeyRef.current = (event) => {
    if (nativePoseOpen) return false; // a native pose open in place: its editor takes these keys
    if (!symbolView || (event.metaKey === false && event.ctrlKey === false) || event.altKey) return false;
    if (event.code === "KeyC" && !event.shiftKey) return pickedLayerIds().length ? copyPoseLayers() : false;
    if (event.code === "KeyX" && !event.shiftKey) return pickedLayerIds().length ? cutPoseLayers() : false;
    if (event.code === "KeyV") return pastePoseLayers("above");
    if ((event.code === "KeyF" || event.code === "KeyB") && !event.shiftKey) return pastePoseLayers(event.code === "KeyF" ? "front" : "back");
    if (event.key === "ArrowUp" || event.key === "ArrowDown") return arrangePoseLayers(event.shiftKey ? (event.key === "ArrowUp" ? "front" : "back") : (event.key === "ArrowUp" ? "forward" : "backward"));
    return false;
  };
  symbolContextClipRef.current = (action) => {
    if (action === "copy") copyPoseLayers();
    else if (action === "cut") cutPoseLayers();
    else if (action === "paste") pastePoseLayers("above");
    else if (action === "pasteFront") pastePoseLayers("front");
    else if (action === "pasteBack") pastePoseLayers("back");
    else arrangePoseLayers(action === "toFront" ? "front" : action === "toBack" ? "back" : action === "forward" ? "forward" : "backward");
  };
  // ---- Frame operations, as in Animate: insert / remove frames, insert / clear keyframes, copy / cut / paste frames.
  // The pose's timeline keeps its length, so frames slide inside it. One operation is one undo step.
  type FrameOp = "insert-frame" | "remove-frames" | "insert-keyframe" | "clear-keyframe" | "blank-keyframe" | "delete-drawing" | "paste-place" | "create-tween" | "create-shape-tween" | "remove-tween" | "copy" | "cut" | "paste" | "move" | "reverse";
  type FrameSel = { layers: number[]; from: number; to: number };
  const frameClipboard = useRef<{ layerBase: number; from?: number; items: Array<{ layer: number; offset: number; values: Record<string, number>; tween?: boolean; blank?: boolean }> } | null>(null);
  const [clipboardFilled, setClipboardFilled] = useState(false);
  /** A keyframe's values as the file has them (the player reads them off its tween). */
  const readKeyValues = useCallback((layerIndex: number, fileFrame: number) => new Promise<Record<string, number> | null>((resolve) => {
    const view = symbolView, frame = view && frameAccessRef.current?.(view.objectId);
    if (!view || !frame?.contentWindow) { resolve(null); return; }
    const level = view.levels[view.levels.length - 1], token = `read${Date.now()}${Math.random()}`;
    const done = (value: Record<string, number> | null) => { window.removeEventListener("message", onMessage); window.clearTimeout(timer); resolve(value); };
    const onMessage = (event: MessageEvent) => {
      const d = event.data;
      if (d?.source === "characterbazaarstudio-animate" && d.type === "SYMBOL_KEY_VALUES" && d.token === token) done(d.values || null);
    };
    const timer = window.setTimeout(() => done(null), 1500);
    window.addEventListener("message", onMessage);
    frame.contentWindow.postMessage({ source: "characterbazaarstudio-editor", type: "SYMBOL_VALUES_QUERY", js: level.js, layer: layerIndex, frame: fileFrame, props: level.data.layers[layerIndex]?.props || [], token }, "*");
  }), [symbolView]);
  const runFrameOp = useCallback(async (op: FrameOp, sel: FrameSel, by = 0) => {
    const level = symbolLevelNow, object = symbolObjectNow;
    if (!level || !object) return;
    // ⌘⇧V: the copied keyframes go back where they were copied from (same layers, same frames), as a paste there.
    if (op === "paste-place") {
      const clip = frameClipboard.current;
      if (!clip || clip.from == null) { showNotice("Nothing to paste in place: copy keyframes first (⌘C)."); return; }
      sel = { layers: [clip.layerBase], from: clip.from, to: clip.from + Math.max(0, ...clip.items.map((item) => item.offset)) };
      op = "paste";
    }
    // A new empty layer (an extra of the pose): its blank keyframes are kept with the layer. F7 / F6 put one on the selected frame, ⇧F6 clears
    // the ones in the selected frames (the first stays); the other layers in the selection go on below.
    const extraIds = sel.layers.filter((index) => index >= EXTRA_BASE);
    if (extraIds.length && (op === "blank-keyframe" || op === "insert-keyframe" || op === "clear-keyframe" || op === "delete-drawing")) {
      const total = Math.max(1, level.data.frames);
      setLayerEdit((current) => ({ ...current, extras: (current.extras || []).map((extra) => {
        if (!extraIds.includes(extra.id) || extra.type === "folder") return extra;
        const keys = extra.keys || [];
        if (op === "blank-keyframe" || op === "insert-keyframe") return sel.from > 0 && sel.from < total && !keys.includes(sel.from) ? { ...extra, keys: [...keys, sel.from].sort((a, b) => a - b) } : extra;
        return op === "clear-keyframe" ? { ...extra, keys: keys.filter((key) => key < sel.from || key > sel.to) } : extra;
      }) }));
      const rest = sel.layers.filter((index) => index < EXTRA_BASE);
      if (!rest.length) return;
      sel = { ...sel, layers: rest };
    }
    const layers = level.data.layers, ready = keysEditable?.js === level.js ? keysEditable : null;
    const anchorsOf = (index: number): Anchor[] => object.symbolKeys?.[level.js]?.[String(index)]?.anchors || fileAnchors(layers[index]);
    const lockedIds = object.symbolLayers?.[level.js]?.locked || [];
    const rows = sel.layers.filter((index) => layers[index] && layers[index].type !== "folder" && !lockedIds.includes(index));
    const doable = rows.filter((index) => ready?.editable[index]);
    const count = sel.to - sel.from + 1;
    const commit = (index: number, next: Anchor[]) => setSymbolKeys(index, isUnchanged(layers[index], next) ? null : next);
    const batch = (work: () => void) => {
      const writes: Array<(data: EditorData) => void> = [];
      symbolBatch.current = writes;
      try { work(); } finally { symbolBatch.current = null; }
      if (writes.length) mutate((data) => { writes.forEach((write) => write(data)); });
    };
    const edited = (index: number, fileFrame: number, base: Record<string, number> | null) => (base ? { ...base, ...(object.symbolValues?.[level.js]?.[`${index}:${fileFrame}`]?.v || {}) } as Record<string, number> : null);
    const movers = doable.filter((index) => ready?.moves[index] && !ready.drawn[index]);
    // A layer made from the library or a pasted part is one object held for the whole pose: Remove Frames shortens how long it shows
    // (the frames after it are blank), Insert Frame lengthens it again, as the span of a single keyframe does in Animate.
    const cloneList = object.symbolLayers?.[level.js]?.clones || [], fileCount = layers.length - cloneList.length, totalFrames = Math.max(1, level.data.frames);
    const heldAt = (index: number) => (index >= fileCount ? cloneList[index - fileCount] : undefined);
    // Once keyframes have been added to such a layer, it is moved like any keyframed layer (its keyframes slide) instead.
    const held = (op === "insert-frame" || op === "remove-frames") ? rows.filter((index) => { const c = heldAt(index); return Boolean(c && (c.symbol || c.image) && !object.symbolKeys?.[level.js]?.[String(index)]); }) : [];
    if (held.length) {
      setLayerEdit((current) => ({ ...current, clones: (current.clones || []).map((clone, at) => {
        const index = fileCount + at;
        if (!held.includes(index)) return clone;
        const now = clone.end ?? totalFrames;
        const next = op === "remove-frames" ? now - Math.max(0, Math.min(sel.to, now - 1) - Math.max(sel.from, 1) + 1) : Math.min(totalFrames, now + count);
        const { end: _end, ...rest } = clone;
        return next >= totalFrames ? rest : { ...rest, end: Math.max(1, next) };
      }) }));
    }
    // A keyframed layer like that, with frames removed from its end on: it shows for fewer frames (its blank keyframe moves up to where the
    // removal starts, and the keyframes after that go), as an unkeyframed one does.
    const tail = op === "remove-frames" && sel.from >= 1 ? rows.filter((index) => {
      const c = heldAt(index);
      return Boolean(c && (c.symbol || c.image) && object.symbolKeys?.[level.js]?.[String(index)] && (c.end ?? totalFrames) >= totalFrames && sel.to >= totalFrames - 1);
    }) : [];
    if (tail.length) {
      const cut = sel.from;
      setLayerEdit((current) => ({ ...current, clones: (current.clones || []).map((clone, at) => (tail.includes(fileCount + at) ? { ...clone, end: cut } : clone)) }), (item) => {
        const all = { ...(item.symbolKeys || {}) }, entries = { ...(all[level.js] || {}) };
        tail.forEach((index) => {
          const kept = anchorsOf(index).filter((anchor) => anchor[0] < cut && anchor[1] < cut);
          entries[String(index)] = { props: layers[index].props || [], anchors: [...kept, [cut, cut], [totalFrames, totalFrames]], ...(entries[String(index)]?.tweens ? { tweens: entries[String(index)].tweens } : {}) };
        });
        all[level.js] = entries; item.symbolKeys = all;
      });
    }
    // Any other layer that moves a part, with frames removed from its end on: it ends there (as in Animate the layer simply has fewer
    // frames): nothing shows from the first removed frame, and no frames are drawn after it. Insert Frame after that end brings it back.
    const keyOf = (index: number) => object.symbolKeys?.[level.js]?.[String(index)];
    const cutRows = op === "remove-frames" && sel.from >= 1 ? doable.filter((index) => !held.includes(index) && !tail.includes(index) && movers.includes(index) && sel.to >= totalFrames - 1 && sel.from < (keyOf(index)?.cut ?? totalFrames)) : [];
    const lengthenRows = op === "insert-frame" ? doable.filter((index) => !held.includes(index) && keyOf(index)?.cut != null && sel.from >= (keyOf(index)?.cut as number)) : [];
    if (cutRows.length || lengthenRows.length) {
      batch(() => {
        cutRows.forEach((index) => {
          let anchors = anchorsOf(index), k = keyframeAt(anchors, sel.from);
          if (k < 0) { const grown = addAnchor(anchors, sel.from); if (!grown) return; anchors = grown; k = keyframeAt(grown, sel.from); commit(index, grown); }
          if (k < 0) return;
          const fileFrame = anchors[k][0];
          setSymbolBlanks(index, (now) => (now.includes(fileFrame) ? now : [...now, fileFrame]));
          setSymbolCut(index, sel.from);
        });
        lengthenRows.forEach((index) => {
          const anchors = anchorsOf(index), cut = keyOf(index)?.cut as number, k = anchors.findIndex((anchor) => anchor[1] === cut && keyOf(index)?.blanks?.includes(anchor[0]));
          const to = sel.to + 1;
          if (k < 0) { setSymbolCut(index, to >= totalFrames ? null : to); return; }
          if (to >= totalFrames) {
            // The layer runs to the pose's end again: the keyframe that marked its end goes.
            const file = anchors[k][0];
            commit(index, removeAnchor(anchors, k));
            setSymbolBlanks(index, (now) => now.filter((frame) => frame !== file));
            setSymbolCut(index, null);
          } else {
            commit(index, anchors.map((anchor, at) => (at === k ? ([anchor[0], to] as Anchor) : anchor)));
            setSymbolCut(index, to);
          }
        });
      });
    }
    const doableRest = doable.filter((index) => !held.includes(index) && !tail.includes(index) && !cutRows.includes(index) && !lengthenRows.includes(index));
    if ((held.length || tail.length || cutRows.length || lengthenRows.length) && !doableRest.length) return;
    // A blank layer (new empty layer, sound layer) has no keyframes to move: inserting or removing frames there changes nothing, as in
    // Animate, so it is not an error; frames of the other layers in the selection still move.
    const blankOnly = sel.layers.length > 0 && sel.layers.every((index) => !layers[index] || (layers[index].type !== "folder" && !layers[index].props?.length));
    if (!doable.length && blankOnly && (op === "insert-frame" || op === "remove-frames" || op === "insert-keyframe" || op === "clear-keyframe")) return;
    if (op !== "paste" && !doable.length) { showNotice("The keyframes of these layers can't be edited here."); return; }
    const noRoom = () => showNotice("There is no room: a pose's timeline can't be made longer, so frames can only slide into free frames after them.");

    if (op === "delete-drawing") {
      // Animate's Delete on selected keyframes: the drawing in each keyframe goes and it stays a keyframe, a blank one. Frames that are no
      // keyframe are left alone, and the layer itself is never removed.
      const blankable = doable.filter((index) => ready?.moves[index] && !ready.drawn[index]);
      if (!blankable.length) { showNotice("Nothing to delete here: layers drawn frame by frame have no drawing to clear in this timeline."); return; }
      let cleared = 0;
      batch(() => blankable.forEach((index) => {
        const anchors = anchorsOf(index);
        const marks = object.symbolKeys?.[level.js]?.[String(index)]?.blanks || [];
        const targets: number[] = [];
        for (let frame = sel.from; frame <= sel.to; frame += 1) {
          const k = keyframeAt(anchors, frame);
          if (k >= 0 && !marks.includes(anchors[k][0]) && !targets.includes(anchors[k][0])) targets.push(anchors[k][0]);
        }
        if (!targets.length) return;
        cleared += targets.length;
        setSymbolBlanks(index, (now) => [...now, ...targets.filter((file) => !now.includes(file))]);
      }));
      if (!cleared) showNotice("Select a keyframe to delete its drawing (it becomes a blank keyframe).");
      return;
    }
    if (op === "blank-keyframe") {
      // As Animate's F7: a blank keyframe at the first frame of the selection (a keyframe made there if none is): the layer shows nothing
      // from it until its next keyframe, or to the end of the layer. Only layers that move a part can be blanked here.
      const blankable = doable.filter((index) => ready?.moves[index] && !ready.drawn[index]);
      if (!blankable.length) { showNotice("A blank keyframe can go on layers with a moving part: layers drawn frame by frame can't take one here."); return; }
      let made = 0;
      batch(() => blankable.forEach((index) => {
        let anchors = anchorsOf(index);
        if (sel.from >= anchors[anchors.length - 1][1]) return;
        let k = keyframeAt(anchors, sel.from);
        if (k < 0) {
          const grown = addAnchor(anchors, sel.from);
          if (!grown) return;
          anchors = grown; k = keyframeAt(grown, sel.from);
          commit(index, grown);
        }
        if (k < 0) return;
        const fileFrame = anchors[k][0];
        made += 1;
        setSymbolBlanks(index, (now) => (now.includes(fileFrame) ? now : [...now, fileFrame]));
      }));
      if (!made) showNotice("There is no frame to put a blank keyframe on there.");
      return;
    }
    if (op === "create-tween" || op === "remove-tween") {
      // As Animate's Create Classic Tween: each span the selection touches (a keyframe and the frames after it, up to the next keyframe)
      // moves from its keyframe's values to the next keyframe's. Only moving parts tween; the next keyframe holds where it ends.
      const tweenable = doable.filter((index) => ready?.moves[index] && !ready.drawn[index]);
      if (!tweenable.length) { showNotice(op === "create-tween" ? "These layers have no moving part to tween." : "Nothing to remove: these layers have no tween made here."); return; }
      let changed = 0, noEnd = 0;
      batch(() => tweenable.forEach((index) => {
        const anchors = anchorsOf(index), made = object.symbolKeys?.[level.js]?.[String(index)];
        const starts = new Set<number>();
        for (let frame = sel.from; frame <= sel.to; frame += 1) { const k = spanAt(anchors, frame); if (k >= 0) starts.add(k); }
        const shown = shownFrames(layers[index], anchors, made);
        const picked = [...starts].map((k) => shown.find((item) => item.anchor === k)).filter((item): item is NonNullable<typeof item> => Boolean(item && !item.blank));
        if (op === "create-tween") {
          const fresh: Tween[] = [];
          picked.forEach((item) => {
            if (item.tween) return; // already a tween (the file's own, or one made here)
            let next = item.anchor + 1;
            while (next < anchors.length - 1 && anchors[next][1] <= anchors[item.anchor][1]) next += 1;
            if (next >= anchors.length - 1) { noEnd += 1; return; }
            fresh.push([anchors[item.anchor][0], 0]);
          });
          if (fresh.length) { changed += fresh.length; setSymbolTweens(index, (now) => [...now, ...fresh]); }
        } else {
          const gone = new Set(picked.filter((item) => item.made).map((item) => anchors[item.anchor][0]));
          if (gone.size) { changed += gone.size; setSymbolTweens(index, (now) => now.filter((tween) => !gone.has(tween[0]))); }
        }
      }));
      if (!changed) showNotice(op === "create-tween" ? (noEnd ? "Add a keyframe where the tween should end first (F6), then create the tween." : "Pick frames on a keyframe's span that holds still.") : "No tween made here in these frames: a tween that came with the file can be re-eased, not removed.");
      return;
    }
    if (op === "insert-frame" || op === "remove-frames") {
      let skipped = 0;
      batch(() => doableRest.forEach((index) => {
        const next = op === "insert-frame" ? insertFrames(anchorsOf(index), sel.from, count) : removeFrames(anchorsOf(index), sel.from, sel.to);
        if (next) {
          commit(index, next);
          // A layer that ends early keeps its end with the keyframe that marks it, when frames before it come or go.
          const cutNow = keyOf(index)?.cut, mark = cutNow != null ? anchorsOf(index).find((anchor) => anchor[1] === cutNow && keyOf(index)?.blanks?.includes(anchor[0])) : undefined;
          const moved = mark ? next.find((anchor) => anchor[0] === mark[0]) : undefined;
          if (moved && moved[1] !== cutNow) setSymbolCut(index, moved[1]);
        } else skipped += 1;
      }));
      if (skipped) { if (op === "insert-frame") noRoom(); else showNotice("The first frame of a layer can't be removed."); }
      return;
    }
    if (op === "insert-keyframe") {
      // As in Animate, the new keyframe holds what is on stage at that frame. Inside a tween the player cuts the step there; in a hold
      // (a pasted part, a picture, a still stretch of a layer) the new keyframe takes the values of the keyframe before it, edits included.
      const plans: Array<{ layer: number; anchors: Anchor[]; fills: Array<{ fileFrame: number; values: Record<string, number> }> }> = [];
      for (const index of doable) {
        let next = anchorsOf(index);
        const fills: Array<{ fileFrame: number; values: Record<string, number> }> = [];
        for (let frame = sel.from; frame <= sel.to; frame += 1) {
          if (keyframeAt(next, frame) >= 0) continue;
          const k = spanAt(next, frame);
          const span = k >= 0 ? shownFrames(layers[index], next, object.symbolKeys?.[level.js]?.[String(index)]).find((item) => item.anchor === k) : undefined;
          const grown = addAnchor(next, frame);
          if (grown && movers.includes(index) && span && span.tween !== "classic" && span.tween !== "motion") {
            const values = edited(index, next[k][0], await readKeyValues(index, next[k][0]));
            const at = keyframeAt(grown, frame);
            if (values && at >= 0) fills.push({ fileFrame: grown[at][0], values });
          }
          next = grown || next;
        }
        plans.push({ layer: index, anchors: next, fills });
      }
      batch(() => plans.forEach((plan) => { commit(plan.layer, plan.anchors); plan.fills.forEach((fill) => setSymbolValue(plan.layer, fill.fileFrame, fill.values as Partial<Record<SymbolValueKey, number>>)); }));
      return;
    }
    if (op === "reverse") {
      // Animate's Reverse Frames: the keyframes in the selection play in the opposite order. Each keyframe's values go to its mirror frame
      // (about the middle of the first and last keyframe in the selection) and a tween made here runs the other way.
      const reversible = doable.filter((index) => movers.includes(index));
      if (!reversible.length) { showNotice("Reverse Frames works on layers with a moving part (drawn artwork has no keyframes to reverse)."); return; }
      let reversed = 0;
      for (const index of reversible) {
        const anchors0 = anchorsOf(index), made = object.symbolKeys?.[level.js]?.[String(index)];
        const ks: number[] = [];
        for (let k = 0; k < anchors0.length - 1; k += 1) if (anchors0[k + 1][1] > anchors0[k][1] && anchors0[k][1] >= sel.from && anchors0[k][1] <= sel.to) ks.push(k);
        if (ks.length < 2) continue;
        const shown = shownFrames(layers[index], anchors0, made);
        const first = anchors0[ks[0]][1], lastAt = anchors0[ks[ks.length - 1]][1];
        const grabbed: Array<{ at: number; values: Record<string, number>; tween: boolean }> = [];
        for (const k of ks) {
          const values = edited(index, anchors0[k][0], await readKeyValues(index, anchors0[k][0]));
          if (!values) { grabbed.length = 0; break; }
          const item = shown.find((entry) => entry.anchor === k);
          grabbed.push({ at: anchors0[k][1], values, tween: Boolean(item && (item.tween === "classic" || item.tween === "motion")) });
        }
        if (grabbed.length < 2) continue;
        // The new keyframes: mirror frame, the values it had, and a tween where the span before it (in the old order) tweened.
        const mirrored = grabbed.map((item, i) => ({ at: first + lastAt - item.at, values: item.values, tween: i > 0 ? grabbed[i - 1].tween : false })).sort((a, b) => a.at - b.at);
        let anchors = anchors0;
        for (const item of mirrored) {
          if (keyframeAt(anchors, item.at) < 0) { const grown = addAnchor(anchors, item.at); if (grown) anchors = grown; }
        }
        // Old keyframes in the range that no mirror landed on stop being keyframes.
        const keep = new Set(mirrored.map((item) => item.at)), cleared: number[] = [];
        for (const item of grabbed) {
          if (keep.has(item.at)) continue;
          const k = keyframeAt(anchors, item.at);
          if (k > 0) { cleared.push(anchors[k][0]); anchors = clearKeyframe(anchors, k) || anchors; }
        }
        const landed = mirrored.map((item) => { const k = keyframeAt(anchors, item.at); return k >= 0 ? { ...item, file: anchors[k][0] } : null; }).filter((item): item is NonNullable<typeof item> => Boolean(item));
        batch(() => {
          commit(index, anchors);
          landed.forEach((item) => setSymbolValue(index, item.file, item.values as Partial<Record<SymbolValueKey, number>>));
          const touched = new Set([...landed.map((item) => item.file), ...cleared]);
          setSymbolTweens(index, (now) => [...now.filter((tween) => !touched.has(tween[0])), ...landed.filter((item) => item.tween).map((item) => [item.file, 0] as Tween)]);
        });
        reversed += 1;
      }
      if (!reversed) showNotice("Select frames that hold at least two keyframes, then choose Reverse Frames.");
      return;
    }
    if (op === "move") {
      // Animate: dragging selected frames moves their keyframes (a tween goes with its keyframes: it is kept against each keyframe's file frame).
      // Each keyframe slides by the same number of frames; one that meets a keyframe outside the selection stops against it.
      let movedAny = false;
      batch(() => doable.forEach((index) => {
        let anchors = anchorsOf(index);
        // Animate: keyframes the moved frames land on are replaced. Those outside the selection, inside where it lands, are cleared first.
        const lastFrame = anchors[anchors.length - 1][1];
        for (let frame = Math.min(sel.to + by, lastFrame - 1); frame >= Math.max(1, sel.from + by); frame -= 1) {
          if (frame >= sel.from && frame <= sel.to) continue;
          const o = keyframeAt(anchors, frame);
          if (o > 0 && o < anchors.length - 1) anchors = clearKeyframe(anchors, o) || anchors;
        }
        const picks: number[] = [];
        for (let k = 1; k < anchors.length - 1; k += 1) if (anchors[k][1] >= sel.from && anchors[k][1] <= sel.to) picks.push(k);
        if (by < 0) picks.sort((a, b) => a - b); else picks.sort((a, b) => b - a);
        for (const k of picks) { const next = moveAnchor(anchors, k, anchors[k][1] + by); if (next) anchors = next; }
        if (picks.length && anchors !== anchorsOf(index) && anchors.some((anchor, at) => anchor[1] !== anchorsOf(index)[at][1])) { commit(index, anchors); movedAny = true; }
      }));
      if (!movedAny) showNotice("No keyframes moved: select frames that hold keyframes (the first keyframe of a layer stays) with room to move into.");
      return;
    }
    if (op === "clear-keyframe" || op === "cut" || op === "copy") {
      // What the keyframes in the selection hold (position, rotation, scale, opacity), for copy and for clearing a tween's end.
      const grabbed: Array<{ layer: number; offset: number; values: Record<string, number>; tween?: boolean; blank?: boolean }> = [];
      if (op !== "clear-keyframe") {
        for (const index of movers) {
          const anchors = anchorsOf(index);
          const found: number[] = [];
          for (let k = 0; k < anchors.length - 1; k += 1) if (anchors[k + 1][1] > anchors[k][1] && anchors[k][1] >= sel.from && anchors[k][1] <= sel.to) found.push(k);
          if (!found.length) { const k = spanAt(anchors, sel.from); if (k >= 0) found.push(k); }
          for (const k of found) {
            const values = edited(index, anchors[k][0], await readKeyValues(index, anchors[k][0]));
            const shownHere = shownFrames(layers[index], anchors, object.symbolKeys?.[level.js]?.[String(index)]).find((item) => item.anchor === k);
            const blank = Boolean(shownHere?.blank);
            if (values || blank) grabbed.push({ layer: index, offset: Math.max(0, anchors[k][1] - sel.from), values: values || {}, blank, tween: Boolean(shownHere && (shownHere.tween === "classic" || shownHere.tween === "motion")) });
          }
        }
        if (!grabbed.length) { showNotice("Only moving parts can be copied: drawn artwork has no position keyframes to copy."); return; }
        frameClipboard.current = { layerBase: Math.min(...grabbed.map((item) => item.layer)), from: sel.from, items: grabbed };
        setClipboardFilled(true);
        if (op === "copy") return;
      }
      // Clear: each keyframe in the frames stops being one; the span before it takes over. A moving part's tween before it is
      // pointed at the keyframe after it (or holds, when none follows).
      const fills: Array<{ layer: number; fileFrame: number; values: Record<string, number> }> = [];
      const plans: Array<{ layer: number; anchors: Anchor[] }> = [];
      for (const index of doable) {
        let anchors = anchorsOf(index);
        for (let frame = sel.from; frame <= sel.to; frame += 1) {
          const k = keyframeAt(anchors, frame);
          // A blank keyframe at the very start can't be cleared into the span before it: it stops being blank, and the layer shows again.
          if (k === 0 && object.symbolKeys?.[level.js]?.[String(index)]?.blanks?.includes(anchors[0][0])) { const first = anchors[0][0]; setSymbolBlanks(index, (now) => now.filter((item) => item !== first)); continue; }
          if (k <= 0) continue;
          if (movers.includes(index)) {
            const before = shownFrames(layers[index], anchors, object.symbolKeys?.[level.js]?.[String(index)]).filter((item) => item.anchor < k).pop();
            if (before && (before.tween === "classic" || before.tween === "motion")) {
              let after = k + 1;
              while (after < anchors.length - 1 && anchors[after][1] <= anchors[k][1]) after += 1;
              const from = after < anchors.length - 1 ? after : before.anchor;
              const values = edited(index, anchors[from][0], await readKeyValues(index, anchors[from][0]));
              if (values) fills.push({ layer: index, fileFrame: anchors[k][0], values });
            }
          }
          anchors = clearKeyframe(anchors, k) || anchors;
        }
        plans.push({ layer: index, anchors });
      }
      batch(() => { fills.forEach((fill) => setSymbolValue(fill.layer, fill.fileFrame, fill.values as Partial<Record<SymbolValueKey, number>>)); plans.forEach((plan) => commit(plan.layer, plan.anchors)); });
      return;
    }
    if (op === "paste") {
      const clip = frameClipboard.current;
      if (!clip) { showNotice("Nothing to paste: copy frames first."); return; }
      const base = sel.layers.find((index) => layers[index]) ?? 0, endOf = (index: number) => anchorsOf(index)[anchorsOf(index).length - 1][1];
      const working = new Map<number, Anchor[]>(), sets: Array<{ layer: number; fileFrame: number; values: Record<string, number> }> = [];
      let skipped = 0;
      const tweenSets: Array<{ layer: number; fileFrame: number }> = [];
      const tweenUnsets: Array<{ layer: number; fileFrame: number }> = [];
      const blankSets: Array<{ layer: number; fileFrame: number; blank: boolean }> = [];
      // Animate: pasted frames replace what they land on. Keyframes inside the dropped span that the paste does not rewrite
      // itself stop being keyframes (the first keyframe of a layer stays, and so does anything past the pose's end).
      const span = Math.max(...clip.items.map((item) => item.offset));
      for (const layerIndex of new Set(clip.items.map((item) => base + (item.layer - clip.layerBase)))) {
        if (!layers[layerIndex] || layers[layerIndex].type === "folder" || !ready?.editable[layerIndex] || !ready.moves[layerIndex] || ready.drawn[layerIndex]) continue;
        const pastedAt = new Set(clip.items.filter((item) => base + (item.layer - clip.layerBase) === layerIndex).map((item) => sel.from + item.offset));
        let anchors = anchorsOf(layerIndex);
        for (let frame = Math.min(sel.from + span, endOf(layerIndex) - 1); frame >= sel.from; frame -= 1) {
          if (pastedAt.has(frame)) continue;
          const k = keyframeAt(anchors, frame);
          if (k > 0) anchors = clearKeyframe(anchors, k) || anchors;
        }
        working.set(layerIndex, anchors);
      }
      for (const item of clip.items) {
        const index = base + (item.layer - clip.layerBase), at = sel.from + item.offset;
        if (!layers[index] || layers[index].type === "folder" || !ready?.editable[index] || !ready.moves[index] || ready.drawn[index] || at >= endOf(index)) { skipped += 1; continue; }
        let anchors = working.get(index) || anchorsOf(index);
        let k = keyframeAt(anchors, at);
        if (k < 0) { anchors = addAnchor(anchors, at) || anchors; k = keyframeAt(anchors, at); }
        if (k < 0) { skipped += 1; continue; }
        working.set(index, anchors);
        if (Object.keys(item.values).length) sets.push({ layer: index, fileFrame: anchors[k][0], values: item.values });
        blankSets.push({ layer: index, fileFrame: anchors[k][0], blank: Boolean(item.blank) });
        // A pasted keyframe that began a tween begins one again, when its end came with it.
        if (item.tween && clip.items.some((other) => other.layer === item.layer && other.offset > item.offset)) tweenSets.push({ layer: index, fileFrame: anchors[k][0] });
        else tweenUnsets.push({ layer: index, fileFrame: anchors[k][0] }); // a hold that lands on a tween replaces it
      }
      if (!sets.length && !blankSets.length) { showNotice("These frames can't take the pasted keyframes (drawn artwork, or past the end of the pose)."); return; }
      batch(() => { working.forEach((anchors, index) => commit(index, anchors)); sets.forEach((set) => setSymbolValue(set.layer, set.fileFrame, set.values as Partial<Record<SymbolValueKey, number>>)); tweenSets.forEach((t) => setSymbolTweens(t.layer, (now) => (now.some((tween) => tween[0] === t.fileFrame) ? now : [...now, [t.fileFrame, 0] as Tween])));
        // A pasted keyframe replaces what was there: a blank keyframe takes the drawing, a drawing becomes blank when the copy was blank.
        blankSets.forEach((b) => setSymbolBlanks(b.layer, (now) => (b.blank ? (now.includes(b.fileFrame) ? now : [...now, b.fileFrame]) : now.filter((file) => file !== b.fileFrame))));
        tweenUnsets.forEach((t) => setSymbolTweens(t.layer, (now) => (now.some((tween) => tween[0] === t.fileFrame) ? now.filter((tween) => tween[0] !== t.fileFrame) : now))); });
      if (skipped) showNotice(`${skipped} keyframe${skipped > 1 ? "s" : ""} could not be pasted (drawn artwork, or past the end).`);
    }
  }, [keysEditable, readKeyValues, setSymbolBlanks, setSymbolCut, setSymbolKeys, setSymbolTweens, setSymbolValue, showNotice, symbolLevelNow, symbolObjectNow]);
  // ⌥-drag of a keyframe in the timeline: a copy of its values (position, scale, rotation, opacity) dropped on a frame of a layer.
  // An empty frame gets a keyframe (inside a tween it splits it); a keyframe there takes the values. One undo step.
  const copyKeyframe = useCallback(async (fromLayer: number, fromFile: number, toLayer: number, at: number) => {
    const level = symbolLevelNow, object = symbolObjectNow;
    if (!level || !object) return;
    const layers = level.data.layers, ready = keysEditable?.js === level.js ? keysEditable : null, locked = object.symbolLayers?.[level.js]?.locked || [];
    const movable = (index: number) => Boolean(layers[index] && layers[index].type !== "folder" && !locked.includes(index) && ready?.editable[index] && ready.moves[index] && !ready.drawn[index]);
    if (!movable(fromLayer)) { showNotice("Only the keyframes of moving parts can be copied: drawn artwork has no position keyframes."); return; }
    if (!movable(toLayer)) { showNotice("That layer can't take a keyframe (a folder, a locked layer, or drawn artwork)."); return; }
    const anchorsOf = (index: number): Anchor[] => object.symbolKeys?.[level.js]?.[String(index)]?.anchors || fileAnchors(layers[index]);
    let anchors = anchorsOf(toLayer);
    if (at >= anchors[anchors.length - 1][1]) { showNotice("A keyframe can't go past the end of the layer."); return; }
    // A blank keyframe copies as a blank one; a keyframe with a drawing makes the keyframe it lands on one with a drawing (a blank one stops being blank).
    const sourceBlank = Boolean(object.symbolKeys?.[level.js]?.[String(fromLayer)]?.blanks?.includes(fromFile));
    const base = sourceBlank ? {} : await readKeyValues(fromLayer, fromFile);
    if (!base) { showNotice("Couldn't read that keyframe's values."); return; }
    const values = { ...base, ...(object.symbolValues?.[level.js]?.[`${fromLayer}:${fromFile}`]?.v || {}) } as Partial<Record<SymbolValueKey, number>>;
    let k = keyframeAt(anchors, at);
    if (k < 0) { anchors = addAnchor(anchors, at) || anchors; k = keyframeAt(anchors, at); }
    if (k < 0) { showNotice("There is no room for a keyframe there."); return; }
    const next = anchors, fileFrame = anchors[k][0];
    // Animate: the copy replaces the keyframe it lands on, tween and all. A keyframe that begins a tween there begins one again (when a keyframe
    // follows it); one that holds makes the target hold, so a tween that was there stops.
    const fromAnchors = anchorsOf(fromLayer), fromAt = fromAnchors.findIndex((anchor) => anchor[0] === fromFile);
    const fromShown = fromAt >= 0 ? shownFrames(layers[fromLayer], fromAnchors, object.symbolKeys?.[level.js]?.[String(fromLayer)]).find((item) => item.anchor === fromAt) : undefined;
    const sourceTween = Boolean(fromShown && (fromShown.tween === "classic" || fromShown.tween === "motion"));
    const targetHasNext = k + 1 < anchors.length - 1;
    const writes: Array<(data: EditorData) => void> = [];
    symbolBatch.current = writes;
    try {
      setSymbolTweens(toLayer, (now) => (sourceTween && targetHasNext ? (now.some((tween) => tween[0] === fileFrame) ? now : [...now, [fileFrame, 0] as Tween]) : now.filter((tween) => tween[0] !== fileFrame)));
      setSymbolKeys(toLayer, isUnchanged(layers[toLayer], next) ? null : next);
      if (Object.keys(values).length) setSymbolValue(toLayer, fileFrame, values);
      setSymbolBlanks(toLayer, (now) => (sourceBlank ? (now.includes(fileFrame) ? now : [...now, fileFrame]) : now.filter((file) => file !== fileFrame)));
    } finally { symbolBatch.current = null; }
    mutate((data) => { writes.forEach((write) => write(data)); });
  }, [keysEditable, mutate, readKeyValues, setSymbolBlanks, setSymbolKeys, setSymbolTweens, setSymbolValue, showNotice, symbolLevelNow, symbolObjectNow]);
  // The picked keyframe's values as the file has them: the player reads them off its tween.
  const [keyValues, setKeyValues] = useState<{ layer: number; frame: number; values: Record<string, number> | null } | null>(null);
  const keyValuesAsk = useRef<{ layer: number; frame: number } | null>(null);
  const askKeyValues = useCallback((layerIndex: number, frame: number | null) => {
    if (frame == null || !symbolView) { keyValuesAsk.current = null; setKeyValues(null); return; }
    const level = symbolView.levels[symbolView.levels.length - 1];
    keyValuesAsk.current = { layer: layerIndex, frame };
    frameAccessRef.current?.(symbolView.objectId)?.contentWindow?.postMessage({
      source: "characterbazaarstudio-editor", type: "SYMBOL_VALUES_QUERY", js: level.js, layer: layerIndex, frame,
      props: level.data.layers[layerIndex]?.props || [], token: `${level.js}:${layerIndex}:${frame}`,
    }, "*");
  }, [symbolView]);
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const d = event.data, ask = keyValuesAsk.current;
      if (d?.source !== "characterbazaarstudio-animate" || d.type !== "SYMBOL_KEY_VALUES" || !ask || d.layer !== ask.layer || d.frame !== ask.frame) return;
      setKeyValues({ layer: ask.layer, frame: ask.frame, values: d.values || null });
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);
  useEffect(() => { if (!symbolView) { keyValuesAsk.current = null; setKeyValues(null); } }, [symbolView]);
  // A drag on the Ease box shows on the stage as it moves and is one undo step.
  const previewSymbolEase = useCallback((layerIndex: number, keyframe: { i: number; d: number }, value: number | null) => {
    if (value == null) { window.setTimeout(() => { scrubHistoryRef.current = "idle"; }, 0); return; }
    if (scrubHistoryRef.current === "idle") scrubHistoryRef.current = "armed";
    setSymbolEase(layerIndex, keyframe, value);
  }, [setSymbolEase]);
  // What the player gets: each level's frame (and how to reach it), and the hidden layers' objects
  // (a closed eye on a folder hides everything in it).
  const stageSymbolView = useMemo(() => {
    if (!symbolView) return null;
    // Hidden layers are saved with the character now (symbolLayers); the view itself hides nothing.
    // nativeState: the scene keeps drawing the character as it is (its edits, swapped parts) until the pose editor has drawn it.
    const nativeState: "checking" | "opening" | "drawn" | undefined = nativeInPlace === "checking" || nativeDecidedKey !== nativeKey ? "checking"
      : nativePoseOpen ? (nativeDrawnKey === `${(nativeInPlace as NativeInPlace).objectId}|${(nativeInPlace as NativeInPlace).js}` ? "drawn" : "opening") : undefined;
    return { objectId: symbolView.objectId, levels: symbolView.levels.map((level) => ({ props: level.props, frame: level.frame })), hidden: [] as string[], native: nativePoseOpen, nativeState };
  }, [symbolView, nativePoseOpen, nativeInPlace, nativeDrawnKey, nativeDecidedKey, nativeKey]);

  const deleteLayer = useCallback((id: string) => {
    mutate((data) => {
      data.objects = data.objects.filter((item) => item.id !== id);
    });
    if (selectedObjectId === id) {
      selectObject(null);
      setActiveCharacterPart(null);
      setPartReplacementBrowserOpen(false);
    }
  }, [mutate, selectObject, selectedObjectId]);

  // Remove one body part from a placed character (Delete in double-click mode): the part is hidden,
  // any replacement on it is dropped, and editing returns to the whole character. Undo or the
  // panel's "Removed parts" row brings it back.
  const removeCharacterPart = useCallback((id: string, partKey: CharacterPartKey) => {
    mutate((data) => {
      const item = data.objects.find((object) => object.id === id);
      if (!item || item.type !== "character") return;
      if (item.partReplacements?.[partKey]) {
        const next = { ...item.partReplacements };
        delete next[partKey];
        item.partReplacements = next;
      }
      item.partOverrides = { ...(item.partOverrides || {}), [partKey]: { ...(item.partOverrides?.[partKey] || {}), visible: false } };
    });
    setActiveCharacterPart(null);
    setPartReplacementBrowserOpen(false);
  }, [mutate]);

  const restoreCharacterPart = useCallback((id: string, partKey: CharacterPartKey) => {
    mutate((data) => {
      const item = data.objects.find((object) => object.id === id);
      if (!item || item.type !== "character") return;
      item.partOverrides = { ...(item.partOverrides || {}), [partKey]: { ...(item.partOverrides?.[partKey] || {}), visible: true, animate: true } };
    });
  }, [mutate]);

  useEffect(() => {
    const isEditableTarget = isTypingTarget;

    const deleteSelectedObject = (event: KeyboardEvent) => {
      if (scaleRotateOpenRef.current || (event.key !== "Delete" && event.key !== "Backspace") || isEditableTarget(event.target)) return;
      // ⌥Delete is the Library's Delete (components/LibraryPanel) while it is open.
      if (event.altKey && document.querySelector(".cb-symbol-library")) return;
      // Direct Selection has points or a segment selected: Delete removes those (components/DirectOverlay), not the layer.
      if (document.body.dataset.cbPoints) return;
      // Frames are selected in the pose timeline: Delete is theirs (it clears the drawing of the selected keyframes), never the layer's part.
      if (document.querySelector(".cb-symbol-sel")) return;
      const frames = frameSelectionFromCanvasRef.current ? null : frameSelectionRef.current;
      if (frames) {
        // Frames are selected on the timeline: Delete clears the keyframe there (Animate).
        event.preventDefault();
        event.stopImmediatePropagation();
        frameActionRef.current("clear-keyframe", selectionLayerIds(frames), frames.from, frames.to);
        return;
      }
      if (symbolDeleteRef.current?.()) { event.preventDefault(); event.stopImmediatePropagation(); return; }
      // A native pose open in place: Delete is its editor's (the picked parts' layers, or points). Never the character in the scene.
      if (nativePoseOpenRef.current) return;
      if (selectedObjectIds.length === 0) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      // A body part is open (double-click mode): remove only that part, not the character.
      if (activeCharacterPart && selectedObjectIds.length === 1) {
        for (const member of partMembers(activeCharacterPart)) removeCharacterPart(selectedObjectIds[0], member);
        return;
      }
      // Removes the selected layers from this scene only; library characters are untouched.
      const ids = new Set(selectedObjectIds);
      mutate((data) => { data.objects = data.objects.filter((item) => !ids.has(item.id)); });
      selectObject(null);
      setActiveCharacterPart(null);
      setPartReplacementBrowserOpen(false);
    };

    window.addEventListener("keydown", deleteSelectedObject, { capture: true });
    return () => window.removeEventListener("keydown", deleteSelectedObject, { capture: true });
  }, [activeCharacterPart, mutate, removeCharacterPart, selectObject, selectedObjectIds]);

  // Several selected parts: the change is relative (arrow keys move each part by the same amount);
  // the canvas sends per-part edits for turns and scales (transformCharacterParts).
  const transformCharacterPart = useCallback((id: string, partKey: CharacterPartKey, patch: PartPatch) => {
    mutate((data) => {
      const item = data.objects.find((object) => object.id === id);
      if (!item || item.type !== "character") return;
      if (!isMultiPartKey(partKey)) { writePartTransform(item, partKey, patch, playhead); return; }
      for (const member of partMembers(partKey)) {
        const current = resolvePartTransformAtTime(item, member, playhead);
        writePartTransform(item, member, {
          offsetX: current.offsetX + Number(patch.offsetX || 0),
          offsetY: current.offsetY + Number(patch.offsetY || 0),
          ...(patch.rotation != null ? { rotation: current.rotation + patch.rotation } : {}),
          ...(patch.scale != null ? { scale: current.scale * patch.scale } : {}),
        }, playhead);
      }
    });
  }, [mutate, playhead]);
  // ⌘G groups the selected parts of the character (saved with it in this scene); ⌘⇧G ungroups the
  // selected (or entered) group. A click on any member then selects the whole group.
  // Outside a character the same keys group (ungroup) the selected objects on the canvas.
  useEffect(() => {
    const groupObjects = (event: KeyboardEvent) => {
      if (!draft) return;
      event.preventDefault();
      event.stopPropagation();
      const picked = draft.objects.filter((item) => selectedObjectIds.includes(item.id) && item.type !== "background" && item.type !== "audio" && item.type !== "empty");
      // Illustrator groups inside one layer: shapes (and text, pictures) sharing a layer group there; the timeline keeps the layer's row.
      const shapeGroups = new Set(picked.map((item) => item.shapeGroup).filter((group): group is string => Boolean(group)));
      if (event.shiftKey && shapeGroups.size) {
        mutate((data) => { for (const item of data.objects) if (item.shapeGroup && shapeGroups.has(item.shapeGroup)) delete item.shapeGroup; });
        showNotice(shapeGroups.size === 1 ? "Ungrouped." : `Ungrouped ${shapeGroups.size} groups.`);
        return;
      }
      if (!event.shiftKey && picked.length >= 2 && new Set(picked.map(layerKeyOf)).size === 1 && picked.every(sharesLayers)) {
        const groupId = `shapes-${Date.now().toString(36)}`, ids = new Set(picked.map((item) => item.id));
        mutate((data) => {
          for (const item of data.objects) if (ids.has(item.id)) item.shapeGroup = groupId;
          // A group left with one member is no group.
          const left = new Map<string, number>();
          data.objects.forEach((item) => { if (item.shapeGroup) left.set(item.shapeGroup, (left.get(item.shapeGroup) || 0) + 1); });
          for (const item of data.objects) if (item.shapeGroup && (left.get(item.shapeGroup) || 0) < 2) delete item.shapeGroup;
        });
        showNotice(`Grouped ${picked.length} objects on this layer — a click selects the group; Open Select (A) reaches inside it.`);
        return;
      }
      if (event.shiftKey) {
        const groups = new Set(picked.map((item) => item.group).filter(Boolean));
        if (!groups.size) { showNotice("Select a group to ungroup it (⇧⌘G)."); return; }
        // The group's motion goes with it: each object stays where it was drawn now.
        mutate((data) => {
          for (const item of data.objects) {
            if (!item.group || !groups.has(item.group)) continue;
            if (item.groupMotion) {
              const drawn = resolveObjectTransformAtTime(item, playhead);
              const own = resolveObjectTransformAtTime({ ...item, groupMotion: undefined }, playhead);
              if (drawn.x !== own.x || drawn.y !== own.y) {
                if (item.type === "character" && (item.keyframes || []).length > 0) item.keyframes = (item.keyframes || []).map((key) => ({ ...key, x: key.x + drawn.x - own.x, y: key.y + drawn.y - own.y }));
                else { item.x = drawn.x; item.y = drawn.y; }
              }
              item.rotation = drawn.rotation;
              item.scale = drawn.scale;
            }
            delete item.group; delete item.groupName; delete item.groupMotion;
          }
        });
        setEnteredObjectGroup(null);
        showNotice(groups.size === 1 ? "Ungrouped." : `Ungrouped ${groups.size} groups.`);
        return;
      }
      if (picked.length < 2) { showNotice("Select two or more objects to group them — Shift+click or drag a box around them."); return; }
      // One level of groups: grouping objects that are in a group takes them into the new one.
      const id = `group-${Date.now().toString(36)}`;
      const ids = new Set(picked.map((item) => item.id));
      // Its name on the timeline: "Sardar parts" for parts of one character ("Sardar · Head", …), else "Group 2".
      const owners = Array.from(new Set(picked.map((item) => (item.name.includes(" · ") ? item.name.split(" · ")[0] : ""))));
      const groupName = owners.length === 1 && owners[0] ? `${owners[0]} parts` : `Group ${new Set(draft.objects.map((item) => item.group).filter(Boolean)).size + 1}`;
      mutate((data) => {
        for (const item of data.objects) if (ids.has(item.id)) { item.group = id; item.groupName = groupName; delete item.groupMotion; }
        const left = new Map<string, number>();
        data.objects.forEach((item) => { if (item.group) left.set(item.group, (left.get(item.group) || 0) + 1); });
        for (const item of data.objects) if (item.group && (left.get(item.group) || 0) < 2) { delete item.group; delete item.groupName; delete item.groupMotion; }
      });
      setEnteredObjectGroup(null);
      showNotice(`Grouped ${picked.length} objects as “${groupName}” — one row on the timeline; double-click the group (or its ⤵ on the timeline) to go inside.`);
    };
    const onGroupKey = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "g" || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target && (["input", "textarea", "select"].includes((target.tagName || "").toLowerCase()) || target.isContentEditable)) return;
      const object = draft?.objects.find((item) => item.id === selectedObjectId);
      if (!object || object.type !== "character" || !(activeCharacterPart || characterIsolated)) { groupObjects(event); return; }
      event.preventDefault();
      event.stopPropagation();
      const members = partReplacementBrowserOpen ? [] : partMembers(activeCharacterPart);
      const groups = object.partGroups || [];
      if (event.shiftKey) {
        const selectedGroup = groups.find((group) => group.id === enteredGroupId)
          || groups.find((group) => group.members.length === members.length && group.members.every((member) => members.includes(member)));
        if (!selectedGroup) { showNotice("Select a group to ungroup it (⌘⇧G)."); return; }
        mutate((data) => {
          const item = data.objects.find((entry) => entry.id === object.id);
          if (item) item.partGroups = (item.partGroups || []).filter((group) => group.id !== selectedGroup.id);
        });
        setEnteredGroupId(null);
        setActiveCharacterPart(joinPartKeys(selectedGroup.members));
        setPartReplacementBrowserOpen(false);
        return;
      }
      if (members.length < 2) { showNotice("Select two or more parts to group them — Shift+click or drag a box around them."); return; }
      // A part can be in one group: grouping parts that are already grouped regroups them.
      const id = `group-${Date.now().toString(36)}`;
      const used = new Set(groups.map((group) => group.name));
      let number = groups.length + 1;
      while (used.has(`Group ${number}`)) number += 1;
      mutate((data) => {
        const item = data.objects.find((entry) => entry.id === object.id);
        if (!item) return;
        const rest = (item.partGroups || []).map((group) => ({ ...group, members: group.members.filter((member) => !members.includes(member)) })).filter((group) => group.members.length > 1);
        item.partGroups = [...rest, { id, name: `Group ${number}`, members }];
      });
      setEnteredGroupId(null);
      showNotice(`Grouped ${members.length} parts as “Group ${number}” — a click on any of them selects the group; double-click to go inside it.`);
    };
    window.addEventListener("keydown", onGroupKey, { capture: true });
    return () => window.removeEventListener("keydown", onGroupKey, { capture: true });
  }, [activeCharacterPart, characterIsolated, draft, enteredGroupId, mutate, partReplacementBrowserOpen, playhead, selectedObjectId, selectedObjectIds, showNotice]);
  /** One undo step for edits to several parts at once (a multi-part move, turn or scale). */
  const transformCharacterParts = useCallback((id: string, patches: Record<CharacterPartKey, PartPatch>) => {
    mutate((data) => {
      const item = data.objects.find((object) => object.id === id);
      if (item && item.type === "character") for (const [member, patch] of Object.entries(patches)) writePartTransform(item, member, patch, playhead);
    });
  }, [mutate, playhead]);

  const moveCharacterPart = useCallback((id: string, partKey: CharacterPartKey, offsetX: number, offsetY: number) => {
    transformCharacterPart(id, partKey, { offsetX, offsetY });
  }, [transformCharacterPart]);

  useEffect(() => {
    const isTypingTarget = (target: EventTarget | null) => {
      const node = target as HTMLElement | null;
      if (!node) return false;
      const tag = (node.tagName || "").toLowerCase();
      return tag === "input" || tag === "textarea" || tag === "select" || node.isContentEditable;
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (scaleRotateOpenRef.current || isTypingTarget(event.target)) return;

      // Esc steps out one level (Illustrator's isolation mode): an entered group or part, the part a
      // selected piece sits in, then the character itself.
      if (event.key === "Escape" && (activeCharacterPart || characterIsolated)) {
        event.preventDefault();
        stepOutPartIsolation();
        return;
      }
      if (event.key === "Escape" && enteredObjectGroupRef.current) {
        event.preventDefault();
        stepOutObjectGroup();
        return;
      }
      // Circle / Rectangle: Escape lets go of the shape just drawn, so the panel sets up the next one without changing it.
      if (event.key === "Escape" && isShapeTool(activeToolRef.current) && selectedIdsRef.current.length) {
        event.preventDefault();
        selectObject(null);
        return;
      }

      if (event.key === "Enter" && document.querySelector(MODAL_DIALOG)) return; // Return belongs to the open dialog
      if (event.key === "Enter" && !event.metaKey && !event.ctrlKey && !event.altKey && (activeToolRef.current === "scale" || activeToolRef.current === "rotate" || activeToolRef.current === "reflect")) {
        // Scale, Rotate or Reflect tool + Return = its dialog (Illustrator; Shift+Return too).
        event.preventDefault();
        if (!event.repeat) openTransformDialogRef.current(activeToolRef.current);
        return;
      }
      if (event.key === "Enter" && !event.metaKey && !event.ctrlKey && !event.altKey && activeToolRef.current === "bucket") {
        // Paint Bucket + Return = its options.
        event.preventDefault();
        if (!event.repeat) setBucketOptionsOpen(true);
        return;
      }
      if (event.key === "Enter" && activeToolRef.current === "pen") return; // the Pen tool ends its path with Return
      if (event.key === "Enter" && activeToolRef.current === "pencil") {
        // Pencil + Return = Pencil Tool Options (Illustrator).
        event.preventDefault();
        if (!blockedByDontShow("pencil-options", "Return")) setPencilOptionsOpen(true);
        return;
      }
      if (event.key === "Enter" && activeToolRef.current === "eyedropper") {
        // Colour Dropper + Return = Eyedropper Options (Illustrator).
        event.preventDefault();
        if (!blockedByDontShow("eyedropper-options", "Return")) setDropperOptionsOpen(true);
        return;
      }
      if (event.key === "Enter" && activeToolRef.current === "text" && !editingTextRef.current) {
        event.preventDefault();
        if (textPanelOpenRef.current) setTextPanelOpen(false); else if (!blockedByDontShow("text", "Return")) setTextPanelOpen(true);
        return;
      }
      // Any other tool: Return does nothing (Space plays, below), and does not press a button clicked before it.
      if (event.key === "Enter") { event.preventDefault(); return; }

      const arrows: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
      // Direct Selection has points selected: the arrows nudge them (components/DirectOverlay), not the layers.
      if (arrows[event.key] && document.body.dataset.cbPoints) return;
      // A native pose open in place: arrows nudge its parts, H flips them, ⌘D / ⌘G duplicate / group them, all in its editor. The scene's
      // nudge, flip, duplicate and group of the selected character must not run as well.
      if (nativePoseOpenRef.current && (arrows[event.key] || event.code === "KeyH" || ((event.metaKey || event.ctrlKey) && (event.code === "KeyD" || event.code === "KeyG")))) return;
      if ((event.metaKey || event.ctrlKey) && !event.altKey && event.code === "KeyG" && symbolGroupRef.current?.(event.shiftKey)) { event.preventDefault(); return; }
      if (!event.metaKey && !event.ctrlKey && !event.altKey && event.code === "KeyH" && !/^(input|textarea|select)$/i.test((event.target as HTMLElement | null)?.tagName || "") && symbolFlipRef.current?.(event.shiftKey ? "v" : "h")) { event.preventDefault(); return; }
      if ((event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === "d" && symbolDuplicateRef.current?.()) { event.preventDefault(); return; }
      if (arrows[event.key] && !event.metaKey && !event.ctrlKey && !event.altKey && !/^(input|textarea|select)$/i.test((event.target as HTMLElement | null)?.tagName || "")) {
        // Inside a pose, the arrows nudge the picked part: 1 px, Shift = 10 px.
        const step = event.shiftKey ? 10 : 1, [dx, dy] = arrows[event.key];
        if (symbolNudgeRef.current?.(dx * step, dy * step)) { event.preventDefault(); return; }
      }
      if (!activeCharacterPart && selectedObjectIds.length > 0 && arrows[event.key] && !event.metaKey && !event.ctrlKey && !event.altKey) {
        // Animate-style nudge of the whole selection: 1 px, Shift = 10 px.
        event.preventDefault();
        const step = event.shiftKey ? 10 : 1;
        const [dx, dy] = arrows[event.key];
        // Through the same commit as a drag: a whole ⌘G group's nudge goes into its motion.
        moveObjects((draft?.objects || []).filter((item) => selectedObjectIds.includes(item.id)).map((item) => {
          const drawn = resolveObjectTransformAtTime(item, playhead);
          return { id: item.id, x: drawn.x + dx * step, y: drawn.y + dy * step };
        }));
        return;
      }

      if (!selectedObjectId || !activeCharacterPart) return;
      const selectedCharacter = draft?.objects.find((item) => item.id === selectedObjectId && item.type === "character");
      if (!selectedCharacter || selectedCharacter.type !== "character") return;

      // Cmd/Ctrl +/- is handled by the canvas-zoom shortcut above.
      if ((event.metaKey || event.ctrlKey) && (event.key === "+" || event.key === "=" || event.key === "-" || event.code === "NumpadAdd" || event.code === "NumpadSubtract")) return;

      // Cmd/Ctrl + arrows arrange the layers (above); only plain / Shift arrows move the part.
      if (event.metaKey || event.ctrlKey) return;
      const current = resolvePartTransformAtTime(selectedCharacter, activeCharacterPart, playhead);
      const fineStep = 1;
      const bigStep = 10;
      const moveStep = event.shiftKey ? bigStep : fineStep;

      if (event.key === "ArrowLeft") {
        event.preventDefault();
        moveCharacterPart(selectedObjectId, activeCharacterPart, Number(current.offsetX || 0) - moveStep, Number(current.offsetY || 0));
        return;
      }
      if (event.key === "ArrowRight") {
        event.preventDefault();
        moveCharacterPart(selectedObjectId, activeCharacterPart, Number(current.offsetX || 0) + moveStep, Number(current.offsetY || 0));
        return;
      }
      if (event.key === "ArrowUp") {
        event.preventDefault();
        moveCharacterPart(selectedObjectId, activeCharacterPart, Number(current.offsetX || 0), Number(current.offsetY || 0) - moveStep);
        return;
      }
      if (event.key === "ArrowDown") {
        event.preventDefault();
        moveCharacterPart(selectedObjectId, activeCharacterPart, Number(current.offsetX || 0), Number(current.offsetY || 0) + moveStep);
      }
    };
    window.addEventListener("keydown", onKeyDown, { capture: true });
    return () => window.removeEventListener("keydown", onKeyDown, { capture: true });
  }, [activeCharacterPart, characterIsolated, draft, duration, isPlaying, moveCharacterPart, moveObjects, mutate, partReplacementBrowserOpen, playhead, selectedObjectId, selectedObjectIds, setPlaying, stepOutObjectGroup, stepOutPartIsolation, transformCharacterPart]);

  // A tap of Space plays and pauses: the scene, or inside a pose the pose's own timeline (a native pose open in place plays in its editor,
  // the older pose view by its own state). Held down it is the Hand tool (⌘Space: Zoom), so it plays on release, and only when the press
  // was short with no mouse button or other key in it.
  const togglePlayRef = useRef<() => void>(() => undefined);
  togglePlayRef.current = () => {
    if (symbolViewRef.current) {
      if (nativePoseOpenRef.current) setNativePlayToggle((count) => count + 1);
      else setSymbolView((state) => (state ? { ...state, playing: !state.playing } : state));
      return;
    }
    setFrameSelection(null); // playback moves the playhead: the frame selection ends
    if (!isPlaying && atLastFrame) setPlayhead(0);
    setPlaying(!isPlaying);
  };
  useEffect(() => {
    let pressedAt: number | null = null, mouseDown = false;
    const down = (event: KeyboardEvent) => {
      if (event.code === "Space" && event.repeat) return;
      pressedAt = event.code === "Space" && !mouseDown && !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey
        && !scaleRotateOpenRef.current && !isTypingTarget(event.target) && !document.querySelector(MODAL_DIALOG) ? event.timeStamp : null;
    };
    const up = (event: KeyboardEvent) => {
      if (event.code !== "Space" || pressedAt === null) return;
      const tapped = event.timeStamp - pressedAt < SPACE_TAP_MS;
      pressedAt = null;
      event.preventDefault(); // a button clicked before it keeps the focus: Space must not press that too
      if (tapped) togglePlayRef.current();
    };
    const pointerDown = () => { mouseDown = true; pressedAt = null; };
    const pointerUp = () => { mouseDown = false; };
    const away = () => { mouseDown = false; pressedAt = null; };
    window.addEventListener("keydown", down, true);
    window.addEventListener("keyup", up, true);
    window.addEventListener("pointerdown", pointerDown, true);
    window.addEventListener("pointerup", pointerUp, true);
    window.addEventListener("pointercancel", pointerUp, true);
    window.addEventListener("blur", away);
    return () => {
      window.removeEventListener("keydown", down, true);
      window.removeEventListener("keyup", up, true);
      window.removeEventListener("pointerdown", pointerDown, true);
      window.removeEventListener("pointerup", pointerUp, true);
      window.removeEventListener("pointercancel", pointerUp, true);
      window.removeEventListener("blur", away);
    };
  }, []);

  const addOrUpdatePartKeyframe = useCallback((id: string, partKey: CharacterPartKey, time = playhead) => {
    mutate((data) => {
      const item = data.objects.find((object) => object.id === id);
      if (!item || item.type !== "character") return;
      const base = item.partOverrides?.[partKey] || {};
      const current = resolvePartTransformAtTime(item, partKey, time);
      const baseScale = Math.max(0.02, Number(base.scale ?? 1));
      item.partKeyframes = item.partKeyframes || {};
      item.partKeyframes[partKey] = upsertPartKeyframe(item, partKey, time, {
        offsetX: current.offsetX - Number(base.offsetX || 0),
        offsetY: current.offsetY - Number(base.offsetY || 0),
        rotation: current.rotation - Number(base.rotation || 0),
        scale: current.scale / baseScale,
        flipX: current.flipX,
      });
    });
  }, [mutate, playhead]);

  const deletePartKeyframe = useCallback((id: string, partKey: CharacterPartKey, keyframeId: string) => {
    mutate((data) => {
      const item = data.objects.find((object) => object.id === id);
      if (!item || item.type !== "character") return;
      item.partKeyframes = { ...(item.partKeyframes || {}), [partKey]: (item.partKeyframes?.[partKey] || []).filter((frame) => frame.id !== keyframeId) };
    });
  }, [mutate]);

  const clearPartKeyframes = useCallback((id: string, partKey: CharacterPartKey) => {
    mutate((data) => {
      const item = data.objects.find((object) => object.id === id);
      if (!item || item.type !== "character") return;
      const next = { ...(item.partKeyframes || {}) };
      delete next[partKey];
      item.partKeyframes = next;
    });
  }, [mutate]);

  useEffect(() => {
    const isEditableTarget = isTypingTarget;
    const handleKeyframeShortcut = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "k" || isEditableTarget(event.target)) return;
      if (!selectedObjectId) return;
      const character = draft?.objects.find((item) => item.id === selectedObjectId);
      if (!character || character.type !== "character") return;
      event.preventDefault();
      event.stopPropagation();
      if (activeCharacterPart) for (const member of partMembers(activeCharacterPart)) addOrUpdatePartKeyframe(character.id, member, playhead);
      else addOrUpdateCharacterKeyframe(character.id, playhead);
    };
    window.addEventListener("keydown", handleKeyframeShortcut, { capture: true });
    return () => window.removeEventListener("keydown", handleKeyframeShortcut, { capture: true });
  }, [activeCharacterPart, addOrUpdateCharacterKeyframe, addOrUpdatePartKeyframe, draft, playhead, selectedObjectId]);

  const applyAIAnimationPlan = useCallback((plan: AnimationPlan) => {
    if (!project || !draft) return;
    const next = cloneScene(draft);
    const compiled = compileAnimationPlan(next, plan, project.width, project.height);
    historyPastRef.current.push(cloneScene(draft));
    if (historyPastRef.current.length > UNDO_LEVELS) historyPastRef.current.shift();
    historyFutureRef.current = [];
    setDraft(compiled.data);
    setDirty(true);
    setDuration((current) => Math.max(current, plan.duration));
    setPlayhead(0);
    setPlaying(false);
    setAIAnimateOpen(false);
    if (compiled.skippedActions.length) showNotice(`AI animation applied: ${compiled.appliedActions} action${compiled.appliedActions === 1 ? "" : "s"} · ${compiled.skippedActions.length} skipped.`);
  }, [draft, project, setPlaying]);

  const uploadBackground = async (chosen: File) => {
    if (!project) return;
    const [file] = await acceptPictures([chosen]);
    if (!file) return;
    try {
      const dimensions = await readImageDimensions(file);
      const asset = await storePicture(file);
      const layer: EditorObject = {
        id: `background-${Date.now()}`, type: "background", name: file.name, placed: true,
        x: project.width / 2, y: project.height / 2, scale: 1, assetKind: "image", assetUrl: asset.url,
        sourceWidth: dimensions.width, sourceHeight: dimensions.height,
        opacity: 1, startTime: 0, actionDurationMs: duration * 1000, mimeType: String(asset.metadata?.mimeType || file.type),
      };
      mutate((data) => { data.backgroundImage = null; placeInLayer(data, layer, selectedIdsRef.current[0]); });
      selectObject(layer.id);
    } catch (error) { showNotice(error instanceof Error ? error.message : "Background upload failed", "error"); }
  };

  /** Adds a Backgrounds / FX / SFX library item to the current scene (files are already on the server). */
  const addMediaLibraryItem = async (item: MediaLibraryItem, at?: { x: number; y: number }) => {
    if (!project) return;
    const stamp = Date.now();
    const placeX = at ? Math.round(at.x) : project.width / 2, placeY = at ? Math.round(at.y) : project.height / 2;
    if (item.type === "backgrounds") {
      const dimensions = await readUrlImageDimensions(item.url);
      const layer: EditorObject = {
        id: `background-${stamp}`, type: "background", name: item.name, placed: true,
        x: placeX, y: placeY, scale: 1, assetKind: "image", assetUrl: item.url,
        sourceWidth: dimensions.width || undefined, sourceHeight: dimensions.height || undefined,
        opacity: 1, startTime: 0, actionDurationMs: duration * 1000, mimeType: item.mimeType,
      };
      mutate((data) => { data.backgroundImage = null; placeInLayer(data, layer, selectedIdsRef.current[0]); });
      selectObject(layer.id);
      return;
    }
    if (item.type === "fx") {
      const dimensions = await readUrlImageDimensions(item.url);
      const width = dimensions.width || 300;
      const height = dimensions.height || 300;
      // Fit large effects to ~40% of the canvas; never upscale small ones.
      const scale = Math.min(1, (project.height * 0.4) / height, (project.width * 0.4) / width);
      const layer: EditorObject = {
        id: `fx-${stamp}`, type: "prop", name: item.name,
        x: placeX, y: placeY, scale, rotation: 0, opacity: 1,
        assetKind: "image", assetUrl: item.url, sourceWidth: width, sourceHeight: height,
        startTime: Math.max(0, playhead), mimeType: item.mimeType,
      };
      mutate((data) => placeInLayer(data, layer, selectedIdsRef.current[0]));
      selectObject(layer.id);
      return;
    }
    const audioDuration = await readUrlAudioDuration(item.url);
    const clipDuration = audioDuration > 0 ? audioDuration : duration;
    const audioStart = Math.max(0, playhead);
    const layer: EditorObject = {
      id: `audio-${stamp}`, type: "audio", name: item.name, x: 0, y: 0, scale: 1,
      assetKind: "audio", assetUrl: item.url, startTime: audioStart, actionDurationMs: clipDuration * 1000,
      volume: 1, mimeType: item.mimeType,
    };
    mutate((data) => placeInLayer(data, layer, selectedIdsRef.current[0]));
    setDuration((current) => Math.max(current, audioStart + clipDuration));
    selectObject(layer.id);
  };

  const uploadVoice = async (file: File) => {
    if (!project) return;
    try {
      const [asset, audioDuration] = await Promise.all([api.uploadAsset(project.id, "audio", file), readAudioDuration(file)]);
      const clipDuration = audioDuration > 0 ? audioDuration : duration;
      const audioStart = Math.max(0, playhead);
      const layer: EditorObject = {
        id: `audio-${Date.now()}`, type: "audio", name: file.name, x: 0, y: 0, scale: 1,
        assetKind: "audio", assetUrl: asset.url, startTime: audioStart, actionDurationMs: clipDuration * 1000,
        volume: 1, mimeType: String(asset.metadata?.mimeType || file.type),
      };
      mutate((data) => placeInLayer(data, layer, selectedIdsRef.current[0]));
      setDuration((current) => Math.max(current, audioStart + clipDuration));
      selectObject(layer.id);
    } catch (error) { showNotice(error instanceof Error ? error.message : "Audio upload failed", "error"); }
  };

  const replaceCharacterPartAsset = useCallback(async (partKey: string, file: File) => {
    if (!selectedObjectId) return;
    try {
      const assetUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ""));
        reader.onerror = () => reject(new Error("Replacement image could not be read."));
        reader.readAsDataURL(file);
      });
      mutate((data) => {
        const item = data.objects.find((object) => object.id === selectedObjectId);
        if (!item || item.type !== "character") return;
        item.partReplacements = {
          ...(item.partReplacements || {}),
          [partKey]: { assetUrl, name: file.name, renderKind: "image" },
        };
        item.partOverrides = {
          ...(item.partOverrides || {}),
          [partKey]: { ...(item.partOverrides?.[partKey] || {}), visible: false, animate: false },
        };
      });
      setActiveCharacterPart(null);
      setPartReplacementBrowserOpen(false);
    } catch (error) {
      showNotice(error instanceof Error ? error.message : "Replacement upload failed", "error");
    }
  }, [mutate, selectedObjectId]);

  const clearCharacterPartReplacement = useCallback((partKey: string) => {
    if (!selectedObjectId) return;
    mutate((data) => {
      const item = data.objects.find((object) => object.id === selectedObjectId);
      if (!item || item.type !== "character" || !item.partReplacements) return;
      const next = { ...item.partReplacements };
      delete next[partKey];
      item.partReplacements = next;
      item.partOverrides = {
        ...(item.partOverrides || {}),
        [partKey]: { ...(item.partOverrides?.[partKey] || {}), visible: true, animate: true },
      };
    });
  }, [mutate, selectedObjectId]);

  // Move a part's registration point. (dx, dy) = old − new point in stage units. Each saved state of
  // the part gets offset += (I − A)(dx, dy) for that state's own rotation/scale/flip/skew, so moving
  // the point never moves the part — as in Animate. Keyframes hold values relative to the base edit,
  // so a keyframe's offset changes by its effective correction minus the base's.
  const setCharacterPartPivot = useCallback((id: string, partKey: CharacterPartKey, pivotX: number, pivotY: number, dx: number, dy: number) => {
    mutate((data) => {
      const item = data.objects.find((object) => object.id === id);
      if (!item || item.type !== "character") return;
      const correction = (state: Parameters<typeof partEditMatrix>[0]) => {
        const a = partEditMatrix(state);
        return { x: dx - (a.a11 * dx + a.a12 * dy), y: dy - (a.a21 * dx + a.a22 * dy) };
      };
      const base = item.partOverrides?.[partKey] || {};
      const baseFix = correction(base);
      item.partOverrides = {
        ...(item.partOverrides || {}),
        [partKey]: { ...base, offsetX: Number(base.offsetX || 0) + baseFix.x, offsetY: Number(base.offsetY || 0) + baseFix.y, pivotX, pivotY },
      };
      const frames = item.partKeyframes?.[partKey];
      if (frames?.length) {
        item.partKeyframes = {
          ...item.partKeyframes,
          [partKey]: frames.map((frame) => {
            const fix = correction({
              rotation: Number(base.rotation || 0) + Number(frame.rotation || 0),
              scale: Math.max(0.02, Number(base.scale ?? 1)) * Math.max(0.02, Number(frame.scale ?? 1)),
              flipX: typeof frame.flipX === "boolean" ? frame.flipX : Boolean(base.flipX),
              skewX: Number(base.skewX || 0) + Number(frame.skewX || 0),
              skewY: Number(base.skewY || 0) + Number(frame.skewY || 0),
            });
            return { ...frame, offsetX: frame.offsetX + fix.x - baseFix.x, offsetY: frame.offsetY + fix.y - baseFix.y };
          }),
        };
      }
    });
  }, [mutate]);

  // Swap a part for another of the same character's variants (null = back to the pose's own part).
  // The swap lives inside the rig, so it replaces any overlay replacement on that part.
  const swapCharacterPartSymbol = useCallback((partKey: string, symbol: string | null) => {
    if (!selectedObjectId) return;
    mutate((data) => {
      const item = data.objects.find((object) => object.id === selectedObjectId);
      if (!item || item.type !== "character") return;
      const hadReplacement = Boolean(item.partReplacements?.[partKey]);
      if (hadReplacement) {
        const next = { ...item.partReplacements };
        delete next[partKey];
        item.partReplacements = next;
      }
      const override = { ...(item.partOverrides?.[partKey] || {}) };
      if (symbol) override.swapSymbol = symbol;
      else delete override.swapSymbol;
      if (hadReplacement) { override.visible = true; override.animate = true; }
      item.partOverrides = { ...(item.partOverrides || {}), [partKey]: override };
    });
  }, [mutate, selectedObjectId]);

  const applyLibraryPartReplacement = useCallback((partKey: string, assetUrl: string, name: string, renderKind: "image" | "source-symbol" = "image") => {
    if (!selectedObjectId) return;
    mutate((data) => {
      const item = data.objects.find((object) => object.id === selectedObjectId);
      if (!item || item.type !== "character") return;
      item.partReplacements = {
        ...(item.partReplacements || {}),
        [partKey]: { assetUrl, name, renderKind },
      };
      const existing = item.partOverrides?.[partKey] || {};
      item.partOverrides = {
        ...(item.partOverrides || {}),
        [partKey]: { ...(existing || {}), visible: false, animate: false },
      };
    });
    setActiveCharacterPart(null);
      setPartReplacementBrowserOpen(false);
  }, [mutate, selectedObjectId]);

  const toggleLayerLoop = useCallback((id: string) => {
    mutate((data) => {
      const item = data.objects.find((object) => object.id === id);
      if (item) item.loopMode = item.loopMode === "loop" ? "once" : "loop";
    });
  }, [mutate]);

  // Source animation length per character layer, so the timeline can mark where each loop restarts.
  const sourceDurations = useMemo(() => {
    const byAsset = new Map(characterLibraryActions.map((action) => [action.assetUrl, action.durationMs]));
    const result: Record<string, number> = {};
    for (const object of draft?.objects || []) {
      const ms = object.type === "character" && object.assetUrl ? byAsset.get(object.assetUrl) : undefined;
      if (ms && ms > 0) result[object.id] = ms / 1000;
    }
    return result;
  }, [characterLibraryActions, draft?.objects]);

  const updateLayerTiming = useCallback((id: string, patch: { startTime?: number; actionDurationMs?: number }) => {
    const apply = (data: EditorData) => {
      const item = data.objects.find((object) => object.id === id);
      if (!item) return;
      if (typeof patch.startTime === "number") {
        const nextStart = Math.max(0, patch.startTime);
        // Moving a whole clip carries its keyframes and motion range along with it.
        if (typeof patch.actionDurationMs !== "number") {
          const delta = nextStart - Math.max(0, Number(item.startTime || 0));
          if (delta && item.keyframes?.length) item.keyframes = item.keyframes.map((frame) => ({ ...frame, time: Math.max(0, frame.time + delta) }));
          if (delta && item.manualMotionRange) item.manualMotionRange = { ...item.manualMotionRange, start: item.manualMotionRange.start + delta, end: item.manualMotionRange.end + delta };
        }
        item.startTime = nextStart;
      }
      if (typeof patch.actionDurationMs === "number") item.actionDurationMs = Math.max(1000 / TIMELINE_FPS, patch.actionDurationMs);
    };
    if (clipDraggingRef.current && dragHistoryRef.current) {
      setDirty(true);
      setDraft((current) => {
        if (!current) return current;
        const next = cloneScene(current);
        apply(next);
        return next;
      });
    } else {
      mutate(apply);
      if (clipDraggingRef.current) dragHistoryRef.current = true;
    }
    setDuration((current) => {
      const next = draft?.objects.reduce((maxValue, item) => {
        const start = item.id === id && typeof patch.startTime === "number" ? Math.max(0, patch.startTime) : Math.max(0, item.startTime ?? 0);
        const durMs = item.id === id && typeof patch.actionDurationMs === "number" ? Math.max(1000 / TIMELINE_FPS, patch.actionDurationMs) : Math.max(1000 / TIMELINE_FPS, item.actionDurationMs ?? current * 1000);
        return Math.max(maxValue, start + durMs / 1000);
      }, current) ?? current;
      return Math.max(current, next);
    });
  }, [draft, mutate]);

  const generateBackground = async (prompt: string) => {
    if (!project) return;
    showNotice("Generating AI image background…");
    try {
      const result = await api.generateBackground(prompt, project.width, project.height);
      let assetUrl = result.image_url;
      let mimeType = result.image_url.startsWith("data:image/png") ? "image/png" : "image/svg+xml";
      if (result.image_url.startsWith("data:")) {
        try {
          const blob = await fetch(result.image_url).then((response) => response.blob());
          mimeType = blob.type || mimeType;
          const extension = mimeType.includes("png") ? "png" : mimeType.includes("webp") ? "webp" : "svg";
          const file = new File([blob], `ai-background-${Date.now()}.${extension}`, { type: mimeType });
          const stored = await api.uploadAsset(project.id, "background", file);
          assetUrl = stored.url;
        } catch { /* provider data URL remains usable */ }
      }
      const layer: EditorObject = {
        id: `ai-background-${Date.now()}`, type: "background", name: `AI Background`, placed: true,
        x: project.width / 2, y: project.height / 2, scale: 1, assetKind: "image", assetUrl,
        opacity: 1, startTime: 0, actionDurationMs: duration * 1000, prompt, mimeType,
      };
      mutate((data) => { data.backgroundImage = null; placeInLayer(data, layer, selectedIdsRef.current[0]); });
      selectObject(layer.id);
      showNotice(`AI background generated via ${result.provider}`);
    } catch (error) {
      showNotice(error instanceof Error ? error.message : "AI background failed", "error");
      throw error;
    }
  };

  const saveCurrentScene = async () => {
    if (!scene || !draft) return null;
    await flushAutosave();
    if (dirtyRef.current) throw new Error("Could not save to the server. Check your connection and try again.");
    return useEditorStore.getState().scene;
  };

  // Save Project: store on the server, then write a .cb file to a place the user picks
  // (asked the first time; later saves overwrite that file, Save As asks again).
  const save = async (saveAs = false) => {
    try {
      await saveCurrentScene();
      const current = useEditorStore.getState().project;
      if (!current) return;
      const result = await saveProjectFile(current.id, buildProjectFile(current, current.scenes), saveAs);
      if (result.status === "saved") showNotice(`Saved to ${result.name}`);
      else if (result.status === "downloaded") showNotice(`${result.name} saved to your Downloads folder (this browser can't choose a folder).`);
    } catch (error) { showNotice(error instanceof Error ? error.message : "Save failed", "error"); }
  };

  // Open Project: a .cb file becomes a new project in a new tab.
  const openProjectFile = async () => {
    try {
      const createdId = await openProjectFileAsNew(flushAutosave);
      if (!createdId) return;
      setPlaying(false);
      router.push(`/editor/${createdId}`);
    } catch (error) { showNotice(error instanceof Error ? error.message : "Could not open the project file", "error"); }
  };

  // ---- Project thumbnails: a snapshot of the first scene's first frame, taken a few seconds
  // after autosave (at most every 20 s), or once when a project without one is opened.
  const thumbnailTimerRef = useRef<number | null>(null);
  const lastThumbnailRef = useRef(0);
  const captureThumbnail = useCallback(async () => {
    const { project: currentProject, scene: currentScene } = useEditorStore.getState();
    const data = draftRef.current;
    if (!currentProject || !currentScene || !data) return;
    const firstScene = [...currentProject.scenes].sort((a, b) => a.order - b.order)[0];
    if (firstScene?.id !== currentScene.id) return;
    const image = await renderProjectThumbnail(data, currentProject.width, currentProject.height,
      (id) => document.querySelector<HTMLElement>(`.cb-stage-world [data-editor-object-id="${CSS.escape(id)}"]`));
    if (!image) return;
    try {
      await api.uploadProjectThumbnail(currentProject.id, image);
      lastThumbnailRef.current = Date.now();
    } catch { /* thumbnails are best-effort */ }
  }, []);
  const scheduleThumbnail = useCallback((delay?: number) => {
    if (thumbnailTimerRef.current) window.clearTimeout(thumbnailTimerRef.current);
    const wait = delay ?? Math.max(3000, 20000 - (Date.now() - lastThumbnailRef.current));
    thumbnailTimerRef.current = window.setTimeout(() => { void captureThumbnail(); }, wait);
  }, [captureThumbnail]);
  scheduleThumbnailRef.current = () => scheduleThumbnail();
  useEffect(() => {
    // A project that has no thumbnail yet gets one once its characters have loaded.
    if (project && !project.thumbnail_url) scheduleThumbnail(6000);
    return () => { if (thumbnailTimerRef.current) window.clearTimeout(thumbnailTimerRef.current); };
  }, [project?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggleOpenPanel = () => {
    if (openPanel) { setOpenPanel(false); return; }
    setOpenPanel(true);
    setRecentProjects(null);
    void api.listProjects().then((list) => {
      setRecentProjects(recentProjectsOf(list, 5, projectId));
    }).catch(() => setRecentProjects([]));
  };

  // Keep the current project's tab visible when the tab strip has to scroll.
  useEffect(() => {
    document.querySelector(".cb-project-tab.active")?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [openTabs, project?.id]);

  // Project tabs: switching saves first; closing a tab never deletes the project.
  const switchProject = async (id: string) => {
    if (id === projectId) return;
    await flushAutosave();
    setPlaying(false);
    setPlayhead(0);
    router.push(`/editor/${id}`);
  };
  const closeProjectTab = async (id: string) => {
    const before = readOpenProjects();
    const remaining = removeOpenProject(id);
    setOpenTabs(remaining);
    if (id !== projectId) return;
    await flushAutosave();
    const index = Math.max(0, before.findIndex((tab) => tab.id === id));
    const next = remaining[Math.min(index, remaining.length - 1)];
    setPlaying(false);
    router.push(next ? `/editor/${next.id}` : "/dashboard");
  };
  const startRender = async (format: ExportFormat = "mp4", resolution: ExportResolution = "fullhd") => {
    try {
      await saveCurrentScene();
      setRenderFormat(format);
      // The desktop app makes its exports itself (multi-core step 8), on this computer's own cores and video encoder.
      if (await exportsHere()) { void renderHere(format, resolution); return; }
      showNotice(`${exportFormatLabel(format)} export queued…`);
      setRender(await api.startRender(projectId, { format, resolution, time: playhead, scene: scene?.id }));
    } catch (error) { showNotice(error instanceof Error ? error.message : "Export failed to start", "error"); }
  };
  const renderHere = async (format: ExportFormat, resolution: ExportResolution) => {
    const job: RenderJob = { id: `here-${Date.now()}`, project: projectId, status: "running", progress: 0, output_url: "", error: "" };
    setRender(job);
    let shown = 0;
    try {
      const blob = await exportHere({ projectId, format, resolution, time: playhead, sceneId: scene?.id, onProgress: (percent) => {
        if (percent === shown) return;
        shown = percent;
        setRender((current) => (current?.id === job.id ? { ...current, progress: percent } : current));
      } });
      const done: RenderJob = { ...job, status: "complete", progress: 100, output_url: URL.createObjectURL(blob) };
      setRender(done);
      if (format === "mp4" && lastExportSummary()) showNotice(`Video made: ${lastExportSummary()}`);
      await settleRenderRef.current(done);
      window.setTimeout(() => URL.revokeObjectURL(done.output_url), 60_000);
    } catch (error) {
      const failed: RenderJob = { ...job, status: "failed", error: error instanceof Error ? error.message : String(error) };
      setRender(failed);
      await settleRenderRef.current(failed);
    }
  };
  // Export: first the Save window (file name and folder), then the export; cancelling the window
  // cancels the export. The click also unlocks the "Finished" chime.
  const beginExport = async (format: ExportFormat, resolution: ExportResolution) => {
    unlockChime();
    let target: ExportTarget | null;
    try {
      target = await pickExportTarget(`${(project?.title || "Untitled Project").trim()}.${exportExtension(format)}`, exportExtension(format));
    } catch (error) { showNotice(error instanceof Error ? error.message : "Could not choose where to save", "error"); return; }
    if (!target) return;
    exportTargetRef.current = target;
    setExportOpen(false);
    void startRender(format, resolution);
  };
  // File › Export (⇧⌘E): the Export panel picks MP4, GIF, JPEG or PNG.
  const exportVideo = () => {
    if (render?.status === "queued" || render?.status === "running") { showNotice("An export is already running"); return; }
    setExportOpen(true);
  };
  const newFile = () => { void flushAutosave().then(() => router.push("/dashboard?newProject=1")); };
  // File › Import › Import to Stage (Animate): a picture becomes a picture layer you can select,
  // move and transform (like FX), at its own size and shrunk to fit the stage; a sound becomes a
  // voice / sound layer. Pictures are stored with the project's backgrounds (the upload kinds).
  /** A picture's size on the canvas: its real size, shrunk to fit when it is bigger than the canvas. */
  const pictureFit = (width: number, height: number) => (project ? Math.min(1, project.width / width, project.height / height) : 1);
  const pictureObject = async (file: File, at: { x: number; y: number }): Promise<EditorObject> => {
    const dimensions = await readImageDimensions(file);
    const asset = await storePicture(file);
    const width = dimensions.width || 300;
    const height = dimensions.height || 300;
    return {
      id: `image-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, type: "prop", name: file.name,
      x: at.x, y: at.y, scale: pictureFit(width, height), rotation: 0, opacity: 1,
      assetKind: "image", assetUrl: asset.url, sourceWidth: width, sourceHeight: height,
      startTime: Math.max(0, playhead), mimeType: String(asset.metadata?.mimeType || file.type),
    };
  };
  const importToStage = async (chosen: File) => {
    if (!project) return;
    if (chosen.type.startsWith("audio/")) { void uploadVoice(chosen); return; }
    const [file] = await acceptPictures([chosen]);
    if (!file) return;
    try {
      const layer = await pictureObject(file, { x: project.width / 2, y: project.height / 2 });
      mutate((data) => placeInLayer(data, layer, selectedIdsRef.current[0]));
      selectObject(layer.id);
    } catch (error) { showNotice(error instanceof Error ? error.message : "Import failed", "error"); }
  };
  /**
   * Pictures dropped on the canvas from the computer (Illustrator): each one's middle where it was let go, on the selected layer
   * (a new one when that can't hold pictures), all selected with the Selection tool; one undo step.
   */
  const dropPictures = async (dropped: File[], at: { x: number; y: number }) => {
    if (!project) return;
    const sceneId = sceneRef.current?.id;
    const files = await acceptPictures(dropped);
    const added: EditorObject[] = [];
    const failed: string[] = [];
    for (const file of files) {
      try { added.push(await pictureObject(file, { x: at.x + added.length * DROP_STEP, y: at.y + added.length * DROP_STEP })); }
      catch (error) { failed.push(`“${file.name}” could not be added${error instanceof Error && error.message ? `: ${error.message}` : ""}`); }
    }
    if (failed.length) showNotice(failed.length === 1 ? failed[0] : `${failed.length} pictures could not be added`, "error");
    if (!added.length) return;
    // Another scene was opened while they were stored: that one is not where they were dropped.
    if (sceneRef.current?.id !== sceneId) { showNotice("The scene was changed before the picture was ready — drop it again.", "error"); return; }
    // A selected layer that can't hold pictures: a new layer, not the one drawn on last.
    const data = draftRef.current;
    const picked = [...selectedIdsRef.current.flatMap((id) => data?.objects.filter((item) => item.id === id).map(layerKeyOf) || []), ...selectionLayerIds(frameSelectionRef.current)];
    if (data && picked.length && !picked.includes(currentDrawLayer(data) || "")) drawLayerRef.current = null;
    mutate((next) => { for (const object of added) placeDrawing(next, object); });
    changeSelection(added.map((object) => object.id));
    setActiveTool("select");
  };
  const comingSoon = (name: string) => showNotice(`${name} is coming soon`);

  const fileActions = { save, open: openProjectFile, importFile: () => importInputRef.current?.click(), externalLibrary: () => comingSoon("Open External Library"), exportVideo, newFile };
  const fileActionsRef = useRef(fileActions);
  fileActionsRef.current = fileActions;

  const resetScene = () => {
    if (!scene) return;
    setDraft(placeBackgrounds(clone(normalizeEditorData(scene.editor_data))));
    setDuration(scene.duration_seconds);
    setPlayhead(0);
    setPlaying(false);
    selectObject(null);
    resetCanvasView();
    setDirty(false);
  };

  const addScene = async () => {
    try {
      await flushAutosave();
      const created = await api.addScene(projectId);
      await load(created.id);
      setPlayhead(0);
      setPlaying(false);
    } catch (error) { showNotice(error instanceof Error ? error.message : "Scene create failed", "error"); }
  };

  // Closing a scene tab deletes the scene (scenes only live inside their project), so it asks
  // first. The open scene moves to its left neighbour (or the right one for the first scene).
  const deleteScene = async (target: Scene) => {
    const scenes = useEditorStore.getState().project?.scenes || [];
    if (scenes.length <= 1) return;
    if (!window.confirm(`Delete "${target.name}" and everything in it? This can't be undone.`)) return;
    const deletingOpenScene = sceneRef.current?.id === target.id;
    try {
      setPlaying(false);
      if (deletingOpenScene) {
        // Its unsaved changes are going away with it: stop autosave from writing to it.
        if (retryTimerRef.current) window.clearTimeout(retryTimerRef.current);
        while (savingRef.current) await savingRef.current;
        dirtyRef.current = false;
        setDirty(false);
      } else {
        await flushAutosave();
      }
      await api.deleteScene(target.id);
      clearSceneBackup(target.id);
      const latest = useEditorStore.getState().project;
      if (!latest) return;
      const index = latest.scenes.findIndex((item) => item.id === target.id);
      const remaining = latest.scenes.filter((item) => item.id !== target.id);
      setProject({ ...latest, scenes: remaining });
      if (deletingOpenScene) {
        const neighbour = remaining[Math.max(0, index - 1)];
        if (neighbour) await changeScene(neighbour);
      }
      showNotice(`Deleted ${target.name}`);
    } catch (error) {
      showNotice(error instanceof Error ? error.message : "Could not delete the scene", "error");
    }
  };

  const changeScene = async (target: Scene) => {
    setPlaying(false);
    await flushAutosave();
    // Use the freshest copy of the scene (autosave keeps the store's project up to date).
    const next = useEditorStore.getState().project?.scenes.find((item) => item.id === target.id) || target;
    setScene(next);
    openSceneDraft(next);
    setPlayhead(0);
    selectObject(null);
    setActiveCharacterPart(null);
      setPartReplacementBrowserOpen(false);
    resetCanvasView();
  };

  // ---- Timeline rows are layers, or a whole ⌘G group (lib/layerRows.ts). A row of several objects acts on all of them.
  const rowMembers = (key: string) => rowMembersOf(draft?.objects || [], key);
  const onRow = (key: string) => { const ids = new Set(rowMembers(key).map((item) => item.id)); return (item: EditorObject) => ids.has(item.id); };
  const isCombinedRow = (key: string) => { const members = rowMembers(key); return members.length > 1 || (members[0] && members[0].id !== key); };
  // A click on a layer's name selects the layer and all its frames (Animate), like a pick on the canvas.
  /** Shift / ⌘-click on layer names: those layers, every object on them, and all their frames. */
  const selectRows = (keys: string[]) => {
    const ids = Array.from(new Set(keys.flatMap((key) => { const members = rowMembers(key).map((item) => item.id); return members.length ? members : [key]; })));
    if (ids.length > 1) changeSelection(ids); else selectEditorObject(ids[0] ?? null);
    const selection = layerFramesSelection(ids);
    frameSelectionFromCanvasRef.current = Boolean(selection);
    setFrameSelection(selection);
  };
  const selectRow = (key: string) => {
    const ids = rowMembers(key).map((item) => item.id);
    if (ids.length > 1) changeSelection(ids); else selectEditorObject(ids[0] ?? key);
    const selection = layerFramesSelection(ids.length ? ids : [key]);
    frameSelectionFromCanvasRef.current = Boolean(selection);
    setFrameSelection(selection);
  };
  const deleteRow = (key: string) => {
    if (!isCombinedRow(key)) { deleteLayer(key); return; }
    const ids = new Set(rowMembers(key).map((item) => item.id));
    mutate((data) => { data.objects = data.objects.filter((item) => !ids.has(item.id)); });
    if (selectedObjectIds.some((id) => ids.has(id))) { selectObject(null); setActiveCharacterPart(null); setPartReplacementBrowserOpen(false); }
  };
  const toggleRowFlag = (key: string, flag: "hidden" | "locked") => {
    const next = !rowMembers(key).every((item) => item[flag]);
    const member = onRow(key);
    mutate((data) => data.objects.forEach((item) => { if (member(item)) item[flag] = next; }));
  };
  // ⌥-click an eye: only this layer shows; again (when it already is the only one): every layer shows.
  const soloRow = (key: string) => {
    const objects = draft?.objects || [];
    const member = onRow(key);
    const alone = objects.every((item) => member(item) ? !item.hidden : item.hidden);
    mutate((data) => data.objects.forEach((item) => { item.hidden = alone ? false : !member(item); }));
  };
  // Renaming on the timeline: a group's name, a merged layer's own name ("" = its objects' names
  // again), or the name of a layer's one object (an older layer name on it goes).
  const renameRow = (key: string, name: string) => {
    const member = onRow(key);
    const field = isGroupRow(key) ? "groupName" : "layerName";
    mutate((data) => data.objects.forEach((item) => {
      if (!member(item)) return;
      if (name) item[field] = name; else delete item[field];
    }));
  };
  const renameRowObject = (key: string, name: string) => {
    if (!name || isCombinedRow(key)) return;
    mutate((data) => { const item = data.objects.find((object) => object.id === key); if (item) { item.name = name; delete item.layerName; } });
  };
  const toggleRowLoop = (key: string) => {
    const characters = rowMembers(key).filter((item) => item.type === "character");
    const next = characters.some((item) => item.loopMode === "loop") ? "once" : "loop";
    const member = onRow(key);
    mutate((data) => data.objects.forEach((item) => { if (member(item) && item.type === "character") item.loopMode = next; }));
  };
  // Moving the row moves every object; trimming its start or end trims (or extends) the objects at that edge.
  const updateRowTiming = (key: string, patch: { startTime?: number; actionDurationMs?: number }) => {
    if (!isCombinedRow(key)) { updateLayerTiming(key, patch); return; }
    const members = rowMembers(key);
    const spans = members.map((item) => { const start = Math.max(0, Number(item.startTime || 0)); return { item, start, end: item.actionDurationMs ? start + item.actionDurationMs / 1000 : duration }; });
    const oldStart = Math.min(...spans.map((span) => span.start));
    const oldEnd = Math.max(...spans.map((span) => span.end));
    const frame = 1 / TIMELINE_FPS;
    if (typeof patch.startTime === "number" && typeof patch.actionDurationMs !== "number") {
      // Measured from where the drag began, so every update of one drag lands in the same place.
      if (rowDragBaseRef.current?.key !== key) rowDragBaseRef.current = { key, rowStart: oldStart, starts: Object.fromEntries(spans.map((span) => [span.item.id, span.start])) };
      const base = rowDragBaseRef.current;
      const delta = patch.startTime - base.rowStart;
      spans.forEach((span) => updateLayerTiming(span.item.id, { startTime: Math.max(0, (base.starts[span.item.id] ?? span.start) + delta) }));
      return;
    }
    if (typeof patch.startTime === "number") {
      const newStart = Math.max(0, patch.startTime);
      spans.forEach((span) => {
        if (span.start > oldStart + 1e-6 && span.start >= newStart) return;
        if (span.end - newStart >= frame) updateLayerTiming(span.item.id, { startTime: newStart, actionDurationMs: (span.end - newStart) * 1000 });
      });
      return;
    }
    if (typeof patch.actionDurationMs === "number") {
      const newEnd = oldStart + patch.actionDurationMs / 1000;
      spans.forEach((span) => {
        if (span.end < oldEnd - 1e-6 && span.end <= newEnd) return;
        if (newEnd - span.start >= frame) updateLayerTiming(span.item.id, { actionDurationMs: (newEnd - span.start) * 1000 });
      });
    }
  };
  // ---- A ⌘G group's own motion on its row: F6, Clear Keyframe, Create / Remove Tween,
  // dragging its keyframes and their ease (lib/groupMotion.ts).
  /** The middle of a group's objects as they stand without group motion: its first registration point. */
  const groupRestCentre = (objects: EditorObject[], group: string) => {
    let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
    for (const item of objects.filter((object) => object.group === group && object.type !== "empty")) {
      const own = resolveObjectTransformAtTime({ ...item, groupMotion: undefined }, playhead);
      const box = layerGeometryRef.current?.(item.id);
      const corners = box ? [[box.left, box.top], [box.left + box.width, box.top], [box.left, box.top + box.height], [box.left + box.width, box.top + box.height]] : [[0, 0]];
      const r = (own.rotation * Math.PI) / 180;
      for (const [cx, cy] of corners) {
        const x = own.x + cx * Math.cos(r) - cy * Math.sin(r);
        const y = own.y + cx * Math.sin(r) + cy * Math.cos(r);
        left = Math.min(left, x); top = Math.min(top, y); right = Math.max(right, x); bottom = Math.max(bottom, y);
      }
    }
    return Number.isFinite(left) ? { x: (left + right) / 2, y: (top + bottom) / 2 } : { x: 0, y: 0 };
  };
  const groupFrameAction = (group: string, action: FrameAction, from: number, to: number) => {
    const objects = draft?.objects || [];
    const members = objects.filter((item) => item.group === group);
    if (!members.length) return;
    const fps = TIMELINE_FPS;
    const frameOf = (time: number) => Math.round(time * fps);
    const motion: GroupMotion = JSON.parse(JSON.stringify(groupMotionIn(objects, group) || {}));
    if (motion.pivotX == null || motion.pivotY == null) { const centre = groupRestCentre(objects, group); motion.pivotX = centre.x; motion.pivotY = centre.y; }
    let keys = sortGroupKeyframes(motion.keyframes || []);
    const time = from / fps;
    if (action === "keyframe") {
      if (keys.some((key) => frameOf(key.time) === from)) return;
      const keyAt = (at: number, tween: GroupKeyframe["tween"]): GroupKeyframe => ({ id: `gk-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, time: at, ...resolveGroupPose(motion, at), tween });
      // The first keyframe also fixes the group's first frame, so the frames before it stay put.
      const startFrame = Math.min(...members.map((item) => Math.round(Math.max(0, Number(item.startTime || 0)) * fps)));
      if (!keys.length && from !== startFrame) keys.push(keyAt(startFrame / fps, false));
      const previous = [...keys].reverse().find((key) => key.time < time - 1e-6);
      const next = keys.find((key) => key.time > time + 1e-6);
      keys.push(keyAt(time, previous && next && previous.tween !== false ? (previous.tween ? { ...previous.tween } : { easeIn: 0, easeOut: 0 }) : false));
    } else if (action === "clear-keyframe") {
      keys = keys.filter((key) => frameOf(key.time) < from || frameOf(key.time) > to);
    } else {
      const left = [...keys].reverse().find((key) => frameOf(key.time) <= from);
      const right = keys.find((key) => frameOf(key.time) > from);
      if (!left || !right) { showNotice(action === "tween" ? "A tween needs a keyframe before and after — press K at two frames first." : "There's no tween here."); return; }
      keys = keys.map((key) => (key.id !== left.id ? key : { ...key, tween: action === "tween" ? (key.tween || { easeIn: 0, easeOut: 0 }) : false }));
    }
    motion.keyframes = sortGroupKeyframes(keys);
    if (!motion.keyframes.length) delete motion.keyframes;
    mutate((data) => writeGroupMotion(data.objects, group, motion));
  };
  const editGroupKeyframes = (group: string, edit: (keys: GroupKeyframe[]) => GroupKeyframe[]) => {
    const motion = groupMotionIn(draft?.objects || [], group);
    if (!motion?.keyframes?.length) return;
    mutate((data) => writeGroupMotion(data.objects, group, { ...motion, keyframes: sortGroupKeyframes(edit(motion.keyframes || [])) }));
  };
  const moveRowKeyframe = (key: string, fromFrame: number, toFrame: number) => {
    if (isGroupRow(key)) {
      const frameOf = (time: number) => Math.round(time * TIMELINE_FPS);
      editGroupKeyframes(groupOfRow(key), (keys) => keys.filter((item) => frameOf(item.time) !== toFrame).map((item) => (frameOf(item.time) === fromFrame ? { ...item, time: toFrame / TIMELINE_FPS } : item)));
      return;
    }
    if (!isCombinedRow(key)) { moveKeyframe(key, fromFrame, toFrame); return; }
    rowMembers(key).filter((item) => (item.keyframes || []).some((frame) => Math.round(frame.time * TIMELINE_FPS) === fromFrame)).forEach((item) => moveKeyframe(item.id, fromFrame, toFrame));
  };
  const setRowTweenEase = (key: string, keyframeId: string, easeIn: number, easeOut: number) => {
    // A shape tween's Ease box names its drawing (scene drawings tween into the next keyframe's drawing).
    const shaped = rowMembers(key).find((item) => item.id === keyframeId && item.shapeTween) || draftRef.current?.objects.find((item) => item.id === keyframeId && item.shapeTween);
    if (shaped) {
      const clamp = (value: number) => Math.max(0, Math.min(100, Math.round(value)));
      mutate((data) => {
        const item = data.objects.find((object) => object.id === shaped.id);
        if (!item) return;
        if (!easeIn && !easeOut) delete item.shapeEase; else item.shapeEase = { easeIn: clamp(easeIn), easeOut: clamp(easeOut) };
      });
      return;
    }
    if (isGroupRow(key)) { editGroupKeyframes(groupOfRow(key), (keys) => keys.map((item) => (item.id === keyframeId ? { ...item, tween: { easeIn, easeOut } } : item))); return; }
    const owner = rowMembers(key).find((item) => (item.keyframes || []).some((frame) => frame.id === keyframeId));
    setTweenEase(owner?.id || key, keyframeId, easeIn, easeOut);
  };
  const rowFrameAction = (action: FrameAction, keys: string | string[], from: number, to: number) => {
    const list = Array.isArray(keys) ? keys : [keys];
    // A group's row: its keyframes and tweens are the group's own motion.
    const motionAction = action === "keyframe" || action === "clear-keyframe" || action === "tween" || action === "remove-tween";
    if (motionAction) list.filter(isGroupRow).forEach((key) => groupFrameAction(groupOfRow(key), action, from, to));
    const rest = motionAction ? list.filter((key) => !isGroupRow(key)) : list;
    if (!rest.length) return;
    // Stage C3c / C4a: frames are inserted and removed on whole layers, and keyframes / blank keyframes / clearing them, as Animate does
    // (lib/scene/edit; on a character's frames its keyframes are its motion keys). Tweens stay the code below (frameAction).
    const objectsNow = draft?.objects || [];
    const membersOf = (key: string) => { const members = rowMembers(key); if (members.length) return members; const one = objectsNow.find((item) => item.id === key); return one ? [one] : []; };
    // Shape tweens of drawing layers (Animate's Create Shape Tween): the drawing at the clicked frame turns into the drawing of the next
    // keyframe on its layer; with no keyframe after it, one is added on its last frame first (a copy, to be redrawn), as inside poses.
    if (action === "shape-tween" || action === "remove-tween") {
      const fps = TIMELINE_FPS;
      const sceneEnd = Math.max(1, Math.round(duration * fps));
      const startOf = (item: EditorObject) => Math.round(Math.max(0, Number(item.startTime || 0)) * fps);
      const endOf = (item: EditorObject) => (item.actionDurationMs ? Math.round((Math.max(0, Number(item.startTime || 0)) + item.actionDurationMs / 1000) * fps) : sceneEnd);
      const marks: string[] = [], clears: string[] = [], needEnd: Array<{ key: string; frame: number; id: string }> = [];
      for (const key of rest) {
        const drawings = membersOf(key).filter((item) => item.type === "drawing");
        const here = drawings.find((item) => startOf(item) <= from && from < endOf(item));
        if (!here) continue;
        if (action === "remove-tween") { if (here.shapeTween) clears.push(here.id); continue; }
        if (drawings.some((item) => item !== here && startOf(item) === endOf(here))) marks.push(here.id);
        else if (endOf(here) - startOf(here) > 1) needEnd.push({ key, frame: endOf(here) - 1, id: here.id });
      }
      if (action === "shape-tween") {
        for (const item of needEnd) rowFrameAction("keyframe", item.key, item.frame, item.frame);
        const ids = [...marks, ...needEnd.map((item) => item.id)];
        if (ids.length) mutate((data) => { for (const item of data.objects) if (ids.includes(item.id) && item.type === "drawing") item.shapeTween = true; });
        showNotice(!ids.length ? "Shape tweens are for drawings: pick a frame of a drawing layer that is more than one frame long."
          : needEnd.length ? "Shape tween made, with a keyframe added where it ends: change the drawing there and it turns into it."
            : "Shape tween made: the drawing turns into the next keyframe's drawing.");
        return;
      }
      if (clears.length) mutate((data) => { for (const item of data.objects) if (clears.includes(item.id)) delete item.shapeTween; });
    }
    const onLayers = action === "insert-frame" || action === "remove-frames" || action === "keyframe" || action === "blank" || action === "clear-keyframe";
    const layerKeys = new Set<string>(), leftover: string[] = [];
    if (onLayers && draft) {
      const scene = toScene(draft, duration);
      for (const key of rest) {
        const members = membersOf(key);
        const keys = [...new Set(members.map(layerKeyOf))];
        const layers = keys.map((layerKey) => layerOf(scene, layerKey));
        if (members.length && layers.every(Boolean)) keys.forEach((layerKey) => layerKeys.add(layerKey));
        else leftover.push(key);
      }
    } else leftover.push(...rest);
    if (layerKeys.size) {
      const fps = TIMELINE_FPS;
      const stamp = Date.now().toString(36);
      const copies = new Map<string, string>();
      // The dry run makes the ids; the edit itself (and React's second run of it) uses the same ones, so the copies can be selected.
      const ids: string[] = [];
      const apply = (data: EditorData, dry: boolean) => {
        const scene = toScene(data, duration);
        let made = 0;
        const newId = (copied?: { id: string }) => {
          const index = made++;
          if (dry) ids.push(`${copied ? copied.id.split("-")[0] || "layer" : "blank"}-${stamp}${index.toString(36)}${Math.random().toString(36).slice(2, 5)}`);
          const id = ids[index] ?? `blank-${stamp}${index.toString(36)}x`;
          if (copied) copies.set(copied.id, id);
          return id;
        };
        const results: FrameEdit[] = [];
        for (const layerKey of layerKeys) {
          const layer = layerOf(scene, layerKey);
          if (!layer) continue;
          results.push(action === "insert-frame" ? insertOnLayer(layer, from, to - from + 1)
            : action === "remove-frames" ? removeOnLayer(layer, from, to)
              : action === "keyframe" ? keyframeOn(layer, from, newId)
                : action === "blank" ? blankOnLayer(layer, from, newId)
                  : clearOnLayer(layer, from, to));
        }
        return { scene, results };
      };
      // A dry run first: nothing that cannot be done makes an undo step.
      const trial = apply(clone(draft!), true);
      if (trial.results.some((result) => result.done)) {
        mutate((data) => { const { scene } = apply(data, false); data.objects = fromScene(scene).objects; });
        // The new keyframe's copies take the place of what was selected (Animate: the content on the new keyframe); a character's copy
        // that became one with it again (lib/scene/edit joinPieces) leaves it selected.
        const after = new Set(fromScene(trial.scene).objects.map((item) => item.id));
        const picked = selectedIdsRef.current.map((id) => (copies.has(id) && after.has(copies.get(id)!) ? copies.get(id)! : id));
        if (action === "keyframe" && picked.some((id, index) => id !== selectedIdsRef.current[index])) window.setTimeout(() => changeSelection(picked), 0);
        // A cleared keyframe's content is gone: what those layers now show there is selected instead.
        if (action === "clear-keyframe") {
          const shown = [...layerKeys].flatMap((layerKey) => {
            const layer = layerOf(trial.scene, layerKey);
            const span = layer ? [...layer.spans].reverse().find((item) => item.i <= from && from < item.i + item.d) : undefined;
            return span ? span.elements.filter((element) => element.k !== "empty").map((element) => element.id) : [];
          });
          if (shown.length) window.setTimeout(() => changeSelection(shown), 0);
        }
        if (action === "keyframe" || action === "insert-frame") { setPlaying(false); setPlayhead(from / fps); }
      } else if (!leftover.length) {
        const why = trial.results.find((result): result is { done: false; why: string } => !result.done)?.why;
        if (why) showNotice(why);
      }
    }
    if (!leftover.length) return;
    const ids = leftover.flatMap((key) => { const members = rowMembers(key).map((item) => item.id); return members.length ? members : [key]; });
    frameAction(action, ids, from, to);
  };
  // Keys (K, F5–F7) and Delete name timeline rows too: a merged layer's row is all its objects.
  frameActionRef.current = rowFrameAction;
  // Inside a ⌘G group the timeline lists only the group's layers; inside a character (double-click),
  // only the layer that holds it.
  const rows = draft ? timelineRows(draft.objects, enteredObjectGroup) : [];
  const insideCharacterKey = selected?.type === "character" && (characterIsolated || activeCharacterPart) ? rowKeyOf(selected, enteredObjectGroup) : null;
  const rowSourceDurations: Record<string, number> = { ...sourceDurations };
  for (const row of rows) if (!(row.id in rowSourceDurations)) { const first = rowMembers(row.id).find((item) => sourceDurations[item.id]); if (first) rowSourceDurations[row.id] = sourceDurations[first.id]; }
  const rowMemberCounts: Record<string, number> = Object.fromEntries(rows.map((row) => [row.id, rowMembers(row.id).length]));

  if (busy || !project || !scene || !draft) {
    return <div className="cb-loading"><div className="cb-logo-mark">CB</div><strong>Loading CB Studio</strong><span>{loadError}</span></div>;
  }

  return (
    <main className="cb-editor-shell">
      <input ref={importInputRef} type="file" accept="image/*,audio/*" hidden onChange={(event) => {
        const file = event.currentTarget.files?.[0];
        if (file) void importToStage(file);
        event.currentTarget.value = "";
      }} />
      <input ref={voiceUploadRef} type="file" accept="audio/*" hidden onChange={(event) => {
        const file = event.currentTarget.files?.[0];
        if (file) void uploadVoice(file);
        event.currentTarget.value = "";
      }} />
      <header className="cb-editor-topbar">
        <button type="button" className="cb-global-home cb-editor-home-button" onClick={() => router.push("/dashboard")} aria-label="Home" title="Home">
          <img src="/opening-screen/home-button.svg" alt="" />
        </button>
        <div className="cb-opening-logo"><img src="/opening-screen/cb-studio-logo.svg" alt="Character Bazaar Studio" /></div>
        <div className="cb-top-actions">
          <HeaderUserIcon />
        </div>
      </header>
      {transformDialog?.kind === "scale" && <ScaleDialog canCorners={transformDialog.corners} canStrokes={transformDialog.strokes} onPreview={previewTransformDialog} onApply={applyTransformDialog} onCancel={cancelTransformDialog} />}
      {transformDialog?.kind === "rotate" && <RotateDialog onPreview={previewTransformDialog} onApply={applyTransformDialog} onCancel={cancelTransformDialog} />}
      {transformDialog?.kind === "reflect" && <ReflectDialog canCopy={Boolean(transformDialog.copyIds)} onPreview={previewTransformDialog} onApply={applyTransformDialog} onCancel={cancelTransformDialog} />}
      {textPanelOpen && (
        <TextPanel values={textTarget || textDefaults} installed={installedFamilies} textToolActive={activeTool === "text"} anchorRef={textRailRef}
          onTextTool={() => { setActiveTool("text"); setRailHighlight("text"); }} onChange={applyTextPatch}
          onPickFace={(family, face) => void pickFontFace(family, face)} onClose={() => setTextPanelOpen(false)}
          onExpand={() => openExpandRef.current()} canExpand={selected?.type === "text" && !selected.locked && !editingText} />
      )}
      {editingLayer && (
        <TextColourPalette colour={editingLayer.fillColor || "#ffffff"} onPick={(hex) => applyTextPatch({ fillColor: hex })}
          effects={{ stroke: Boolean(editingLayer.textStrokeColor), shadow: Boolean(editingLayer.textShadowColor) }}
          // Fill/Stroke › Create: the text colour, plus an outline / a shadow in it when ticked (unticked removes them).
          onFillStroke={(hex, effects) => applyTextPatch({
            fillColor: hex,
            textStrokeColor: effects.stroke ? hex : undefined,
            textShadowColor: effects.shadow ? hex : undefined,
            ...(effects.shadow ? {} : { textShadow: false }),
          })} />
      )}
      {exportOpen && <ExportPanel portrait={Boolean(project && project.height > project.width)} onClose={() => setExportOpen(false)} onExport={(format, resolution) => void beginExport(format, resolution)} />}
      {transformOpen && (
        <TransformPanel read={readTransform} onChange={changeTransform} onClose={() => setTransformOpen(false)} shortcut={transformShortcut}
          reference={transformReference} onReference={(rx, ry) => setTransformReference({ rx, ry })}
          linked={transformLinked} onLinked={setTransformLinked} scaleStrokes={transformScaleStrokes} onScaleStrokes={setTransformScaleStrokes} />
      )}
      {scaleRotateOpen && <ScaleRotateDialog onApply={applyScaleRotate} onClose={() => setScaleRotateOpen(false)}
        target={selectedObjectIds.length === 1 && selected?.type === "character" && activeCharacterPart ? partLabel(selected, activeCharacterPart) : undefined} />}

      <div className="cb-editor-grid" ref={editorGridRef} style={{
        ...(timelineHeight ? { ["--cb-timeline-height" as string]: `max(120px, min(${timelineHeight}px, calc(100dvh - 396px)))` } : {}),
        ...(libraryCompact ? { ["--cb-side-panel-width" as string]: "44px" }
          : sidePanelWidth ? { ["--cb-side-panel-width" as string]: `min(${sidePanelWidth}px, 50vw)` } : {}),
      }}>
        <aside className="cb-tool-rail">
          {/* Tool groups (Illustrator): a corner mark means more inside — hold, or click the mark. */}
          <ToolGroup label="File" panelTitle="File" panelClassName="cb-vflyout" icon={<FileIcon />} buttonRef={openButtonRef} active={railHighlight === "file"} onPress={() => setRailHighlight("file")} title="New, open, save or export the project"
            items={[
              { id: "save", label: "Save", shortcut: "⌘ S", icon: <SaveIcon />, title: "Save to a .cb file on this device", onSelect: () => void save() },
              { id: "import", label: "Import", shortcut: "⌘ I", icon: <ImportIcon />, title: "Import to the stage or the library",
                submenu: [
                  { id: "stage", label: "Import to Stage…", shortcut: "⌘R", title: "A picture (a layer you can select and transform) or a sound", onSelect: () => importInputRef.current?.click() },
                  { id: "library", label: "Import to Library…", disabled: true, note: "Coming soon", onSelect: () => comingSoon("Import to Library") },
                  { id: "external", label: "Open External Library…", shortcut: "⇧⌘O", disabled: true, note: "Coming soon", onSelect: () => comingSoon("Open External Library") },
                  { id: "video", label: "Import Video…", disabled: true, note: "Coming soon", onSelect: () => comingSoon("Import Video") },
                ] },
              { id: "export", label: render?.status === "running" ? `Exporting ${render.progress}%` : render?.status === "queued" ? "Queued…" : "Export", shortcut: render?.status === "running" || render?.status === "queued" ? undefined : "⌘ ⇧ E", icon: <ExportIcon />, disabled: render?.status === "queued" || render?.status === "running", title: "Export as MP4, GIF, JPEG or PNG", onSelect: exportVideo },
              { id: "save-as", label: "Save As", shortcut: "⌘ ⇧ S", icon: <SaveAsIcon />, title: "Save to a new .cb file", onSelect: () => void save(true) },
              { id: "open", label: "Open file", shortcut: "⌘ O", icon: <OpenFileIcon />, title: "Recent projects, or open a .cb file from this device", onSelect: () => { if (!openPanel) toggleOpenPanel(); } },
              { id: "new", label: "New file", shortcut: transformShortcut === "⌘T" ? "⌘ N" : "⌥ ⌘ N", icon: <NewFileIcon />, title: "Start a new project", onSelect: newFile },
            ]} />
          <ToolGroup label="Edit" panelTitle="Edit" panelClassName="cb-edit-flyout cb-vflyout" openOnClick
            icon={lastEditTool === "scale" ? <ScaleIcon /> : lastEditTool === "rotate" ? <RotateIcon /> : lastEditTool === "reflect" ? <ReflectIcon /> : lastEditTool === "direct" ? <DirectSelectIcon /> : <SelectIcon />}
            active={railHighlight === "edit"} onPress={() => setRailHighlight("edit")}
            title={lastEditTool === "direct" ? "Direct Selection (A): click a point or segment of a drawn path to edit it, drag to move points, handles and segments; a marquee picks points" : lastEditTool === "scale" ? "Scale tool (S), then Enter for the Scale dialog" : lastEditTool === "rotate" ? "Rotate tool (R): drag to turn the selection; Enter for the Rotate dialog" : lastEditTool === "reflect" ? "Reflect tool (O), then Enter for the Reflect dialog" : "Selection tool (V): click to select (Shift+click adds), drag to move; handles scale, rotate, stretch and skew"}
            onPrimary={() => setActiveTool(lastEditTool)}
            items={[
              // One dark box: Transform while its panel is open, else the current tool.
              { id: "select", label: "Select", shortcut: "V", icon: <SelectIcon />, active: !transformOpen && activeTool === "select", onSelect: () => setActiveTool("select") },
              { id: "direct", label: "Open Select", shortcut: "A", icon: <DirectSelectIcon />, active: !transformOpen && activeTool === "direct", title: "Direct Selection (A, Illustrator): click a point (Shift adds) or a segment; drag points, handles and segments; a marquee picks points; arrows nudge, Delete removes them. Hold ⌘ with the Pen or Pencil for it", onSelect: () => setActiveTool("direct") },
              { id: "transform", label: "Transform", shortcut: spacedShortcut(transformShortcut), icon: <TransformIcon />, active: transformOpen, title: "Open or close the Transform panel", onSelect: () => setTransformOpen((open) => !open) },
              { id: "scale", label: "Scale", shortcut: "S", icon: <ScaleIcon />, active: !transformOpen && activeTool === "scale", title: "Scale tool (S): drag to scale; Enter for the Scale dialog", onSelect: () => setActiveTool("scale") },
              { id: "rotate", label: "Rotate", shortcut: "R", icon: <RotateIcon />, active: !transformOpen && activeTool === "rotate", title: "Rotate tool (R): drag to turn; Enter for the Rotate dialog", onSelect: () => setActiveTool("rotate") },
              { id: "reflect", label: "Reflect", shortcut: "O", icon: <ReflectIcon />, active: !transformOpen && activeTool === "reflect", title: "Reflect tool (O): Enter for the Reflect dialog", onSelect: () => setActiveTool("reflect") },
            ]} />
          <ToolGroup label="Text" icon={<TextIcon />} active={railHighlight === "text"} onPress={() => setRailHighlight("text")} buttonRef={textRailRef}
            title="Text tool (T): click the canvas to type; double-click, hold, or T then Return, for the Text panel"
            onPrimary={() => setActiveTool("text")} onOpenPanel={() => setTextPanelOpen((open) => !open)} panelOpen={textPanelOpen} />
          <ToolGroup label="Colour" panelTitle="Colour" panelClassName="cb-colour-flyout" icon={<ColourStateIcon fill={railFill} stroke={railStroke} front={activeBox} />} active={railHighlight === "colour"}
            onPrimary={fillStrokeRailClick} primaryDoubleClick buttonClassName="cb-colour-rail" moreHint="click+hold, or click the corner mark, for the Colour tools" onPress={() => setRailHighlight("colour")} title="Fill / Stroke: click the square (fill) or the ring (stroke) to make it active, double-click it for its colour; the arrow swaps (Shift+X). X switches, D = white fill / black stroke, / = None"
            items={[
              { id: "light-dark", label: "Light/Dark", shortcut: "⇧⌘ L", icon: <LightDarkIcon />, active: activeTool === "tone", title: "Light/Dark: click colours on the selected character, or a text layer, to make them lighter or darker (Option reverses)", onSelect: () => { setActiveTool("tone"); setRailHighlight("colour"); } },
              { id: "find-replace", label: "Find/Replace", shortcut: "⇧⌘F", icon: <FindReplaceIcon />, active: findReplaceOpen, title: "Find and Replace: colour, text or font", onSelect: () => setFindReplaceOpen(true) },
              { id: "adjust", label: "Adjust colour", icon: <AdjustColourIcon />, active: Boolean(adjust), title: "Adjust colour balance of the selected character or text", onSelect: openAdjust },
              { id: "dropper", label: "Colour Dropper", shortcut: "i", icon: <EyedropperIcon />, active: activeTool === "eyedropper", title: "Colour Dropper (i), Illustrator's Eyedropper: click an object to copy its look onto the selection (nothing selected: onto the next drawings); Shift+click copies only the colour seen; Option+click puts the look picked up on what you click; Shift+Option+click adds only what is missing. Double-click (or i then Return) for Eyedropper Options", onSelect: () => { setActiveTool("eyedropper"); setRailHighlight("colour"); }, onDoubleClick: () => { setActiveTool("eyedropper"); setRailHighlight("colour"); setDropperOptionsOpen(true); } },
              { id: "bucket", label: "Paint Bucket", shortcut: "K", icon: <PaintBucketIcon />, active: activeTool === "bucket", title: "Paint Bucket (K): click a colour of a character, or a drawing, to fill it with the Fill colour (an empty area closed in by lines gets a new fill); Shift+click colours a line with the Stroke colour. Double-click (or K then Return) for Paint Bucket options", onSelect: () => { setActiveTool("bucket"); setRailHighlight("colour"); }, onDoubleClick: () => { setActiveTool("bucket"); setRailHighlight("colour"); setBucketOptionsOpen(true); } },
            ]}>
          </ToolGroup>
          <ToolGroup label="Draw" panelTitle="Draw" panelClassName="cb-colour-flyout cb-draw-flyout" icon={<DrawIcon />} active={railHighlight === "draw"} onPress={() => setRailHighlight("draw")} title="Draw: pen, pencil, brush, shapes, stroke and library"
            items={[
              { id: "pen", label: "Pen tool", shortcut: "P", icon: <PenToolIcon />, active: activeTool === "pen", title: "Pen tool (P): click to place points, drag to curve them; Return or double-click ends the path, a click on the first point closes it", onSelect: () => { setActiveTool("pen"); setPenMode("pen"); setRailHighlight("draw"); setQuietPanel(null); } },
              { id: "pencil", label: "Pencil tool", shortcut: "N", icon: <PencilToolIcon />, active: activeTool === "pencil", title: "Pencil tool (N): drag to draw a smooth line; drag from the end of a line to carry it on, or across a line to reshape it. Picking it here opens Pencil Tool Options (also N then Return)", onSelect: () => { setActiveTool("pencil"); setRailHighlight("draw"); setPencilOptionsOpen(true); } },
              { id: "brush", label: "Brush tool", shortcut: "B", icon: <BrushToolIcon />, active: activeTool === "brush", title: "Brush tool (B): drag to paint with the Brush Stroke panel's brush and tip", onSelect: () => { setActiveTool("brush"); setRailHighlight("draw"); setQuietPanel(null); } },
              { id: "shapes", label: "Shapes", shortcut: "alt+B", icon: <ShapesToolIcon />, active: shapesOpen || isShapeTool(activeTool), title: "Shapes (alt+B): Circle (L), Rectangle (M), Polygon, Line (\\), Rectangle Grid or Star; alt+B picks the one used last",
                onSelect: () => { setShapesOpen(true); setRailHighlight("draw"); } },
              { id: "cut", label: "Scissors", shortcut: "C", icon: <ScissorsIcon />, active: activeTool === "cut", title: "Scissors (C): click a line to cut it there; a closed shape opens there, a line becomes two (move the pieces with V or A)", onSelect: () => { setActiveTool("cut"); setRailHighlight("draw"); } },
              { id: "stroke", label: "Stroke", shortcut: "alt+S", icon: <StrokeToolIcon />, active: strokeOpen, title: "Stroke (alt+S): the stroke shape, Round edge, Weight, Arrowheads and Dashed Line for new lines and the selected drawing", onSelect: () => setStrokeOpen((open) => !open) },
              { id: "library", label: "Library", shortcut: "⌘L", icon: <LibraryToolIcon />, active: libraryOpen, title: "Library (⌘L): the project's symbols — F8 makes one from the selected drawings; drag one onto the canvas to place it", onSelect: () => { setLibraryOpen((open) => !open); setRailHighlight("draw"); } },
            ]} />
          <ToolGroup label="Align" panelTitle="Align" panelClassName="cb-align-flyout" icon={<AlignIcon />} active={railHighlight === "align"} onPress={() => setRailHighlight("align")} title="Align and distribute the selected layers">
            <AlignPanel run={runAlign} alignToStage={alignToStage} setAlignToStage={setAlignToStage} />
          </ToolGroup>
        </aside>
        {activeTool === "pen" && quietPanel !== "pen" && !floatingOpen && (
          <div className="cb-light-dark cb-pen-panel" style={{ left: penPanelPosition.left, top: penPanelPosition.top }} role="dialog" aria-label="Pen">
            <header><PanelClose onClose={() => setActiveTool("select")} label="Close Pen" />Pen</header>
            <div className="cb-pen-panel-grid">
              {([
                { id: "pen", label: "Pen tool (P)", icon: <PenPanelIcon />, title: "Pen tool (P): click to place points, drag to curve them" },
                { id: "add", label: "Add Anchor (+)", icon: <AddAnchorIcon />, title: "Add Anchor (+): click a line of the selected drawing to add a point" },
                { id: "convert", label: <>Convert Anchor (<ShiftGlyph />+C)</>, icon: <ConvertAnchorIcon />, title: "Convert anchor (Shift+C): click a point to switch corner / curve, or drag from it to pull handles" },
                { id: "delete", label: "Delete Anchor (−)", icon: <DeleteAnchorIcon />, title: "Delete Anchor (−): click a point of the selected drawing to remove it" },
              ] as const).map((item) => (
                <button key={item.id} type="button" className={penMode === item.id ? "active" : ""} title={item.title} onClick={() => setPenMode(item.id)}>
                  {item.icon}<span>{item.label}</span>
                </button>
              ))}
            </div>
            <DontShowAgain id="pen" />
          </div>
        )}
        {strokeOpen && (
          <PencilStrokePanel left={(strokeSpot || penPanelPosition).left} top={(strokeSpot || penPanelPosition).top} onClose={() => setStrokeOpen(false)}
            profile={drawProfile} onProfile={(profile) => applyDrawStroke({ profile })}
            cap={drawCap} onCap={(cap) => applyDrawStroke({ cap })} corner={drawCorner} onCorner={(corner) => applyDrawStroke({ corner })}
            brushed={colourItem?.type === "drawing" ? Boolean(colourItem.brushKind) : activeTool === "brush"}
            expanded={pencilOptions} onExpanded={setPencilOptions}
            weight={drawStyle.strokeWidth} onWeight={(value) => applyDrawStroke({ strokeWidth: value })}
            arrows={drawArrows} onArrow={(which, kind) => applyDrawStroke(which === "start" ? { arrowStart: kind } : { arrowEnd: kind })}
            dash={drawDash} onDash={(patch) => applyDrawStroke({ dash: patch })} onJoin={() => joinStrokesRef.current()} onExpand={() => openExpandRef.current()} />
        )}
        {bucketOptionsOpen && <PaintBucketDialog initial={bucketWithin} onCancel={() => setBucketOptionsOpen(false)} onDone={(within) => { setBucketOptionsOpen(false); saveBucketWithin(within); }} />}
        {dropperOptionsOpen && (
          <EyedropperOptionsDialog initial={dropperPrefs} onCancel={() => setDropperOptionsOpen(false)}
            onDone={(prefs) => { setDropperOptionsOpen(false); saveDropperPrefs(prefs); }}
            onScreenColour={(hex) => { const colour = normalizeHex(hex); if (colour) colourIntoActiveBox(colour); }} />
        )}
        {pencilOptionsOpen && (
          <PencilOptionsDialog initial={{ ...pencilPrefs, fidelity: Math.round(pencilSmooth / 25) }} onCancel={() => setPencilOptionsOpen(false)}
            onDone={(prefs) => { setPencilOptionsOpen(false); setPencilPrefs(prefs); setPencilSmooth(prefs.fidelity * 25); }} />
        )}
        {activeTool === "brush" && quietPanel !== "brush" && !floatingOpen && (
          <BrushStrokePanel left={penPanelPosition.left} top={penPanelPosition.top} onClose={() => setActiveTool("select")}
            brushes={brushPrefs.list} selected={brushPrefs.selected} onSelect={(id) => applyBrush({ select: id })}
            tip={brushPrefs.tip} onTip={(tip) => applyBrush({ tip })}
            liked={brushPrefs.liked} onLike={brushActions.like} onAddFromLibrary={brushActions.addFromLibrary}
            onCreate={brushActions.create} onDelete={brushActions.remove} onRename={brushActions.rename} />
        )}
        {!shapesOpen && activeTool === "circle" && quietPanel !== "circle" && !floatingOpen && (
          <CirclePanel left={penPanelPosition.left} top={penPanelPosition.top} onClose={() => setActiveTool("select")}
            options={ovalOptions} onChange={applyOval} fillColor={drawStyle.fillColor} strokeColor={drawStyle.strokeColor}
            editing={Boolean(colourItem?.type === "drawing" && colourItem.oval)} />
        )}
        {libraryOpen && draft && (
          <LibraryPanel left={libraryPosition.left} top={libraryPosition.top} onClose={() => setLibraryOpen(false)}
            model={nativePoseOpen ? (nativeLibrary || openingLibraryModel) : sceneCharacterLibrary || sceneLibraryModel(draft)}
            documents={nativePoseOpen ? undefined : libraryDocuments} documentId={libraryDocId}
            onDocument={(doc) => setLibraryDocChoice({ doc, selection: selectedObjectId ?? null })} />
        )}
        {convertNaming != null && (
          <SymbolPropertiesDialog title={convertNaming.empty ? "New Symbol" : "Convert to Symbol"} initial={convertNaming.name}
            onOk={convertToSymbol} onCancel={() => setConvertNaming(null)} />
        )}
        {!shapesOpen && activeTool === "rect" && quietPanel !== "rect" && !floatingOpen && (
          <RectanglePanel left={penPanelPosition.left} top={penPanelPosition.top} onClose={() => setActiveTool("select")}
            options={rectOptions} onChange={applyRect} fillColor={drawStyle.fillColor} strokeColor={drawStyle.strokeColor}
            editing={Boolean(colourItem?.type === "drawing" && colourItem.rect)} />
        )}
        {drawnRig && draft && <DrawnRig objects={draft.objects} ids={drawnRig} onRename={renameDrawn} onExit={() => setDrawnRig(null)} />}
        {rigCodeFor && rigCharacterOf(rigCodeFor) && <RigCodeDialog key={rigCodeFor} character={rigCharacterOf(rigCodeFor)!} characters={characterLibraryCharacters} onSave={(change) => saveRigCode(rigCodeFor, change)} onCancel={() => setRigCodeFor(null)} />}
        {largeAsk && <LargePictureDialog files={largeAsk.files} onAnswer={largeAsk.answer} />}
        {expandOpen && (() => {
          const items = expandTargets();
          return <ExpandDialog initial={expandPrefs} has={expandHas(items)} onDone={(options) => void runExpand(options)} onCancel={() => setExpandOpen(false)} />;
        })()}
        {shapesOpen && (
          <ShapesDialog left={penPanelPosition.left} top={penPanelPosition.top} active={isShapeTool(activeTool) ? activeTool : null}
            onPick={(tool) => { setActiveTool(tool); setShapesOpen(false); setQuietPanel(null); setRailHighlight("draw"); }} onClose={() => setShapesOpen(false)} />
        )}
        {!shapesOpen && activeTool === "polygon" && quietPanel !== "polygon" && !floatingOpen && (
          <PolygonPanel left={penPanelPosition.left} top={penPanelPosition.top} onClose={() => setActiveTool("select")}
            options={polygonOptions} onChange={(patch) => applyShapeOptions("polygon", patch)} fillColor={drawStyle.fillColor} strokeColor={drawStyle.strokeColor}
            editing={Boolean(colourItem?.type === "drawing" && colourItem.polygon)} />
        )}
        {!shapesOpen && activeTool === "star" && quietPanel !== "star" && !floatingOpen && (
          <StarPanel left={penPanelPosition.left} top={penPanelPosition.top} onClose={() => setActiveTool("select")}
            options={starOptions} onChange={(patch) => applyShapeOptions("star", patch)} fillColor={drawStyle.fillColor} strokeColor={drawStyle.strokeColor}
            editing={Boolean(colourItem?.type === "drawing" && colourItem.star)} />
        )}
        {!shapesOpen && activeTool === "grid" && quietPanel !== "grid" && !floatingOpen && (
          <GridPanel left={penPanelPosition.left} top={penPanelPosition.top} onClose={() => setActiveTool("select")}
            options={gridOptions} onChange={(patch) => applyShapeOptions("grid", patch)} fillColor={drawStyle.fillColor} strokeColor={drawStyle.strokeColor}
            editing={Boolean(colourItem?.type === "drawing" && colourItem.grid)} />
        )}
        {shapeNumbers && (
          <ShapeNumbersDialog key={shapeNumbers.kind} title={SHAPE_NAMES[shapeNumbers.kind]} specs={shapeNumberSpecs[shapeNumbers.kind]}
            initial={shapeNumbersInitial(shapeNumbers.kind)} onDone={finishShapeNumbers} onCancel={() => setShapeNumbers(null)} />
        )}
        {circleSize && (
          <CircleSizeDialog key={circleSize.kind} title={circleSize.kind === "rect" ? "Rectangle" : "Circle"}
            initial={circleSize.kind === "rect" ? lastRectSize.current : lastCircleSize.current} onCancel={() => setCircleSize(null)}
            onDone={(size) => {
              const { kind, at, fromCentre } = circleSize;
              (kind === "rect" ? lastRectSize : lastCircleSize).current = size;
              setCircleSize(null);
              // Illustrator: the click is the top-left corner; Option-click centres it there.
              const x0 = fromCentre ? at.x - size.width / 2 : at.x, y0 = fromCentre ? at.y - size.height / 2 : at.y;
              const box = { x0, y0, x1: x0 + size.width, y1: y0 + size.height };
              if (kind === "rect") createRect(box); else createOval(box);
            }} />
        )}
        {activeTool === "tone" && (
          <div className="cb-light-dark" style={{ left: toneBarPosition.left, top: toneBarPosition.top }} role="dialog" aria-label="Light/Dark">
            <header><PanelClose onClose={() => setActiveTool("select")} label="Close Light/Dark" />Light/Dark</header>
            <div className="cb-light-dark-body">
              <div className="cb-light-dark-toggle" role="radiogroup" aria-label="Direction">
                <button type="button" role="radio" className={toneDarkNow ? "active" : ""} aria-checked={toneDirection === "dark"} onClick={() => setToneDirection("dark")}>Dark</button>
                <button type="button" role="radio" className={!toneDarkNow ? "active" : ""} aria-checked={toneDirection === "light"} onClick={() => setToneDirection("light")}>Light</button>
              </div>
              <div className="cb-light-dark-checks">
                <label><input type="checkbox" checked={toneStroke} onChange={(event) => setToneStroke(event.target.checked)} /> Include Stroke</label>
                <label title="Text shadows"><input type="checkbox" checked={toneShadow} onChange={(event) => setToneShadow(event.target.checked)} /> Include Shadow</label>
              </div>
              <p>Select a character first, then click its colours{selected?.type === "character" && activeCharacterPart ? " (selected part only)" : ""}, or click a text layer. Include Stroke: its outlines change too; Include Shadow: its shadows and light tones change too. Press Option for reverse, Shift for a small step.</p>
            </div>
          </div>
        )}
        {textFillStrokeOpen && textTarget && (
          <ColourPicker initial={normalizeHex(textTarget.fillColor) || "#ffffff"}
            effects={{ stroke: Boolean(textTarget.textStrokeColor), shadow: Boolean(textTarget.textShadowColor) }}
            onOk={(hex, effects) => {
              setTextFillStrokeOpen(false);
              applyTextPatch({ fillColor: hex, textStrokeColor: effects?.stroke ? hex : undefined, textShadowColor: effects?.shadow ? hex : undefined, ...(effects?.shadow ? {} : { textShadow: false }) });
            }}
            onCancel={() => setTextFillStrokeOpen(false)} />
        )}
        {textOutlineOpen && textTarget && (
          <ColourPicker initial={normalizeHex(textTarget.textStrokeColor) || "#000000"}
            onOk={(hex) => { setTextOutlineOpen(false); applyTextPatch({ textStrokeColor: hex }); }} onCancel={() => setTextOutlineOpen(false)} />
        )}
        {adjust && (
          <AdjustColourDialog hasShadow={adjust.hasShadow} targetLabel={adjust.label} onPreview={previewAdjust} onCreate={createAdjust} onCancel={cancelAdjust} />
        )}
        {drawPicker && (
          <ColourPicker
            initial={(drawPicker === "fill" ? drawStyle.fillColor : drawStyle.strokeColor) || (drawPicker === "fill" ? "#ffffff" : "#000000")}
            onOk={(hex) => { applyDrawStyle(drawPicker === "fill" ? { fillColor: hex } : { strokeColor: hex }); setDrawPicker(null); }}
            onCancel={() => setDrawPicker(null)}
          />
        )}
        {boxPicker && (boxPicker === "fill" ? boxState.fill : boxState.stroke) && (
          <ColourPicker
            initial={(boxPicker === "fill" ? boxState.fill : boxState.stroke) || "#000000"}
            effects={boxState.kind === "character" ? boxEffects : undefined}
            effectsNote={boxState.kind === "background" ? "The stage background has no outline or shadow" : "A picture has no outline or shadow"}
            onOk={(hex, chosen) => { if (chosen) setBoxEffects(chosen); applyBoxColour(boxPicker, hex, chosen); setBoxPicker(null); }}
            onCancel={() => setBoxPicker(null)}
          />
        )}
        {frPicking && frHover?.hex && (
          <div className="cb-fr-hover" style={{ left: frHover.x + 14, top: frHover.y + 18 }} aria-hidden="true">
            <span style={{ background: frHover.hex }} />
            <b>{frHover.hex.replace("#", "")}</b>
          </div>
        )}
        {findReplaceOpen && (
          <FindReplaceDialog
            onClose={() => { setFindReplaceOpen(false); setFrPicking(null); }}
            onReplace={runFindReplace}
            onPrepareLibrary={prepareLibraryReplace}
            onRequestPick={(target) => setFrPicking(target)}
            picking={frPicking}
            picked={frPicked}
          />
        )}

        <section className="cb-workspace" ref={workspaceRef}>
          <div className="cb-panel-border-y" role="separator" aria-orientation="horizontal" aria-label="Resize the timeline"
            title="Drag to resize the timeline · double-click for the default size"
            onPointerDown={(event) => beginBorderDrag(event, "y")} onDoubleClick={() => resetBorder("y")} />
          <div className="cb-project-tab-row">
            <div className="cb-project-tabs" role="tablist" aria-label="Open projects">
              {(() => {
                const others = openTabs.filter((tab) => tab.id !== project.id);
                return (
                  <div className="cb-project-tab active" title={project.title}>
                    <button type="button" role="tab" aria-selected className="cb-project-tab-label">{project.title || "Untitled Project-01"}</button>
                    <span className={`cb-tab-save-state ${saveState}`} role="status" title={saveState === "error" ? "Could not reach the server — your work is kept in this browser and saving will retry" : "Your work saves automatically"}>
                      {/* All four words sit hidden in the same slot, so the tab keeps the widest one's width and the options bar beside it never shifts while saving. */}
                      {["Saving…", "Unsaved", "Not saved", "Saved"].map((word) => <i key={word} className="cb-tab-save-sizer" aria-hidden="true">{word}</i>)}
                      <b>{saveState === "saving" ? "Saving…" : saveState === "unsaved" ? "Unsaved" : saveState === "error" ? "Not saved" : "Saved"}</b>
                    </span>
                    <button type="button" className="cb-project-tab-close" onClick={() => void closeProjectTab(project.id)} aria-label={`Close ${project.title}`} title="Close tab (the project is kept)">×</button>
                    {others.length > 0 && (
                      <div className="cb-open-more" ref={openMoreRef}>
                        <button type="button" className="cb-open-more-btn" aria-haspopup="menu" aria-expanded={openMoreOpen} title={`${others.length} other open project${others.length === 1 ? "" : "s"}`} onClick={() => setOpenMoreOpen((open) => !open)}>
                          <svg viewBox="0 0 12 10" aria-hidden="true"><path d="M1 1.5h10M1 5h10M1 8.5h10" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" fill="none" /></svg>
                          <b>{others.length}</b>
                        </button>
                        {openMoreOpen && (
                          <div className="cb-open-more-list" role="menu" aria-label="Other open projects">
                            {others.map((tab) => (
                              <button key={tab.id} type="button" role="menuitem" title={tab.title} onClick={() => { setOpenMoreOpen(false); void switchProject(tab.id); }}>{tab.title}</button>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>
            {/* A drawing tool's own options, else the Control bar (the selection's). */}
            <div className="cb-tool-props-bar" aria-label="Tool properties">
              {drawToolActive && <DrawOptionsBar tool={isShapeTool(activeTool) ? "shape" : activeTool}
                weight={activeTool === "brush" ? brushWeight : drawStyle.strokeWidth} onWeight={(value) => (activeTool === "brush" ? applyBrushWeight(value) : applyDrawStroke({ strokeWidth: value }))}
                profile={drawProfile} onProfile={(profile) => applyDrawStroke({ profile })}
                brushes={brushPrefs.list} brush={brushPrefs.selected} brushTip={brushPrefs.tip} onBrush={(id) => applyBrush({ select: id })} />}
              {!drawToolActive && controlBar && <ControlBar {...controlBar} />}
            </div>
            {/* New / Open / Save / Export live in the tool rail's File group; only the export status stays here. */}
            <div className="cb-editor-project-actions">
              <Popover open={openPanel} anchorRef={openButtonRef} onClose={() => setOpenPanel(false)} placement="right" offset={10} className="cb-open-panel" aria-label="Open project">
                <div className="cb-open-panel-head">Recent projects</div>
                {recentProjects == null ? <p className="cb-open-panel-note">Loading…</p>
                  : recentProjects.length === 0 ? <p className="cb-open-panel-note">No recent projects.</p>
                  : recentProjects.map((item) => (
                    <button key={item.id} type="button" role="menuitem" className="cb-open-recent" onClick={() => { setOpenPanel(false); void switchProject(item.id); }} title={`Open ${item.title}`}>
                      <span className="cb-open-recent-thumb">
                        {item.thumbnail_url ? <img src={item.thumbnail_url} alt="" draggable={false} /> : <i aria-hidden="true">{(item.title || "U").trim().charAt(0).toUpperCase()}</i>}
                      </span>
                      <span className="cb-open-recent-meta"><strong>{item.title || "Untitled"}</strong><small>{formatEditedAgo(item.updated_at)}</small></span>
                    </button>
                  ))}
                <button type="button" role="menuitem" className="cb-open-device" onClick={() => { setOpenPanel(false); void openProjectFile(); }}>
                  Open from device…<kbd>⌘O</kbd>
                </button>
              </Popover>
              {/* Export progress (mockup): the finished file goes straight to the chosen folder, so no Download link. */}
              {(render?.status === "queued" || render?.status === "running") && (
                <span className="cb-export-progress" role="progressbar" aria-label={`Creating ${exportExtension(renderFormat)}`}
                  aria-valuemin={0} aria-valuemax={100} aria-valuenow={render.status === "queued" ? 0 : render.progress}>
                  {render.status === "queued" ? "Waiting…" : `Creating ${exportExtension(renderFormat)}`}
                  <i><b style={{ width: `${render.status === "queued" ? 0 : render.progress}%` }} /></i>
                  <em>{render.status === "queued" ? "" : `${render.progress}%`}</em>
                </span>
              )}
              {render?.status === "failed" && <button className="cb-render-error" title={render.error || "Export failed"} onClick={() => showNotice(`Export failed: ${render.error || "Unknown error"}`, "error")}>Export Error</button>}
            </div>
          </div>

          <div
            className="cb-canvas-wrap"
            onPointerEnter={() => { canvasHoverRef.current = true; }}
            onPointerLeave={() => { canvasHoverRef.current = false; }}
            onDragOver={(event) => {
              if (event.dataTransfer.types.includes("application/x-cb-symbol") || event.dataTransfer.types.includes("application/x-cb-media") || filesOver(event)) { event.preventDefault(); event.dataTransfer.dropEffect = "copy"; return; }
              if (event.dataTransfer.types.includes("application/x-cb-reference-character")) {
                event.preventDefault();
                event.dataTransfer.dropEffect = "copy";
              }
            }}
            onDrop={(event) => {
              // Pictures from the computer. (A pose open in its own editor takes them itself.)
              if (filesOver(event)) {
                event.preventDefault();
                const files = Array.from(event.dataTransfer.files);
                const at = stageViewRef.current?.toWorld?.(event.clientX, event.clientY) || { x: project.width / 2, y: project.height / 2 };
                if (!files.length) return;
                if (!symbolView) void dropPictures(files, at);
                else if (nativeInPlace) showNotice("The pose is still opening — drop the picture again in a moment.");
                else void (async () => { for (const file of files) await uploadPosePicture(file, null); })();
                return;
              }
              // A Background or FX card from the Library: placed where it was dropped (a click adds it in the middle).
              const media = event.dataTransfer.getData("application/x-cb-media");
              if (media) {
                event.preventDefault();
                if (symbolView) { showNotice("Backgrounds and effects go on the scene: step out of the pose first (Esc)."); return; }
                try { void addMediaLibraryItem(JSON.parse(media) as MediaLibraryItem, stageViewRef.current?.toWorld?.(event.clientX, event.clientY)); } catch { /* not a card */ }
                return;
              }
              // A symbol dragged from the Library: an instance where it was dropped.
              const symbolId = event.dataTransfer.getData("application/x-cb-symbol");
              if (symbolId) { event.preventDefault(); placeSymbol(symbolId, stageViewRef.current?.toWorld?.(event.clientX, event.clientY)); return; }
              const payload = event.dataTransfer.getData("application/x-cb-reference-character");
              if (!payload || !project) return;
              event.preventDefault();
              try {
                const data = JSON.parse(payload) as { characterId?: string; actionId?: string };
                const characterId = data.characterId || characterLibraryCharacters[0]?.id;
                if (characterId) addReferenceBrowserCharacter(characterId, data.actionId);
              } catch {
                const first = characterLibraryCharacters[0];
                if (first) addReferenceBrowserCharacter(first.id, first.actions[0]?.id);
              }
            }}
          >
            {selected?.type === "character" && (characterIsolated || activeCharacterPart) && !symbolView && (() => {
              // Illustrator's isolation bar: where you are inside the character; a name goes back to it.
              const container = partReplacementBrowserOpen ? activeCharacterPart || "" : (() => {
                const parents = Array.from(new Set(partMembers(activeCharacterPart).map(parentPartKey)));
                return parents.length === 1 ? parents[0] : "";
              })();
              const segments = container ? container.split("/") : [];
              const title = (segment: string) => segment.replace(/^shape(_\d+)?.*$/i, "Shape").replace(/([a-z])([A-Z])/g, "$1 $2").replace(/^./, (letter) => letter.toUpperCase());
              const group = enteredGroupId ? (selected.partGroups || []).find((item) => item.id === enteredGroupId) : null;
              return (
                <nav className="cb-isolation-bar" aria-label="Inside the character">
                  <button type="button" className="cb-isolation-back" onClick={stepOutPartIsolation} title="Back one level (Esc, or double-click empty canvas)" aria-label="Back one level">
                    <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M7 3 2 8l5 5M2.5 8H14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
                  </button>
                  <svg className="cb-isolation-icon" viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 5.5 8 3l5.5 2.5L8 8zM2.5 8.5 8 11l5.5-2.5M2.5 11.5 8 14l5.5-2.5" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" /></svg>
                  <button type="button" className={!segments.length && !group ? "current" : ""} onClick={() => goToPartLevel("")}>{selected.name}</button>
                  {segments.map((segment, index) => {
                    const level = segments.slice(0, index + 1).join("/");
                    return (
                      <span key={level}>
                        <i aria-hidden="true">›</i>
                        <button type="button" className={index === segments.length - 1 && !group ? "current" : ""} onClick={() => goToPartLevel(level)}>{title(segment)}</button>
                      </span>
                    );
                  })}
                  {group && <span><i aria-hidden="true">›</i><button type="button" className="current">{group.name}</button></span>}
                </nav>
              );
            })()}
            {enteredObjectGroup && !(selected?.type === "character" && (characterIsolated || activeCharacterPart)) && !symbolView && (
              <nav className="cb-isolation-bar" aria-label="Inside the group">
                <button type="button" className="cb-isolation-back" onClick={stepOutObjectGroup} title="Out of the group (Esc, or double-click empty canvas)" aria-label="Out of the group">
                  <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M7 3 2 8l5 5M2.5 8H14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
                </button>
                <svg className="cb-isolation-icon" viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 5.5 8 3l5.5 2.5L8 8zM2.5 8.5 8 11l5.5-2.5M2.5 11.5 8 14l5.5-2.5" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" /></svg>
                <button type="button" onClick={stepOutObjectGroup}>{scene.name || "Scene"}</button>
                <span><i aria-hidden="true">›</i><button type="button" className="current">{draft.objects.find((item) => item.group === enteredObjectGroup)?.groupName || "Group"}</button></span>
              </nav>
            )}
            {notice && (
              <div key={notice.id} className={`cb-canvas-notice ${notice.tone === "error" ? "error" : ""}`} role={notice.tone === "error" ? "alert" : "status"}>
                {notice.text}
              </div>
            )}
            <StageCanvas
              data={draft}
              width={project.width}
              height={project.height}
              selectedObjectId={selectedObjectId}
              selectedObjectIds={selectedObjectIds}
              // Inside a pose the onion skin is the pose's own (its keyframes, drawn by the pose editor), as Animate skins the timeline being edited.
              onionSkin={symbolView ? null : onionSkin}
              posePainter={posePainter && symbolView?.objectId === posePainter.objectId ? posePainter : null}
              engineRedrawRef={engineRedrawRef}
              onSelectionChange={changeSelectionFromCanvas}
              directSelect={activeTool === "direct"}
              selectionBox={activeTool === "scale" || activeTool === "reflect" ? "pivot" : !(activeTool === "eyedropper" || activeTool === "tone" || activeTool === "bone" || activeTool === "import" || activeTool === "text" || activeTool === "zoom")}
              toolMode={activeTool === "scale" ? "scale" : activeTool === "zoom" ? "zoom" : activeTool === "text" ? "text" : "transform"}
              editingText={editingText}
              onCreateText={createTextAt}
              onExpand={() => openExpandRef.current()}
              onDrawnRig={() => startDrawnRigRef.current()}
              penMode={nativePoseOpen ? null : activeTool === "pen" ? penMode : activeTool === "pencil" || activeTool === "brush" ? "pencil" : isShapeTool(activeTool) ? activeTool : activeTool === "direct" && !symbolView && !nativePoseOpen ? "direct" : null}
              penStyle={{ strokeColor: drawStyle.strokeColor || "none", strokeWidth: activeTool === "brush" ? brushWeight : drawStyle.strokeWidth, smooth: pencilSmooth, fillColor: drawStyle.fillColor || undefined, brush: activeTool === "brush", pencil: activeTool === "pencil" ? pencilPrefs : undefined }}
              penShape={isShapeTool(activeTool) ? stageShapeOf(activeTool) : undefined}
              onPenMode={(mode) => { setPenMode(mode); setActiveTool("pen"); }}
              onPenCreate={createDrawing}
              onPenEdit={editDrawing}
              onRectCorners={(_id, radii, single) => applyRect(single ? { radii, locked: false } : { radii })}
              onEditText={startTextEdit}
              onTextInput={typeText}
              onTextEditEnd={() => endTextEdit(true)}
              textSizeRef={textSizeRef}
              transparencyGrid={transparencyGrid}
              clipToStage={clipToStage}
              isPlaying={isPlaying}
              playhead={playhead}
              playClock={playClock}
              sceneSeconds={duration}
              engineCoversRef={engineCoversRef}
              onSelect={selectFromCanvas}
              onMove={moveObject}
              onMoveMany={moveObjects}
              onDuplicateMoved={duplicateMovedObjects}
              onCopyDrawings={copyDrawingsInPlace}
              onTransform={transformObject}
              onTransformMany={transformObjects}
              enteredObjectGroup={enteredObjectGroup}
              onEnterObjectGroup={enterObjectGroup}
              onObjectGroupStepOut={stepOutObjectGroup}
              onSetGroupPivot={setGroupPivot}
              activeCharacterPart={selected?.type === "character" ? activeCharacterPart : null}
              onMoveCharacterPart={moveCharacterPart}
              onTransformCharacterPart={transformCharacterPart}
              onSetCharacterPartPivot={setCharacterPartPivot}
              onActiveCharacterPart={handleActiveCharacterPart}
              onCharacterPartDoubleClick={handleCharacterPartDoubleClick}
              characterPartEntered={selected?.type === "character" && Boolean(activeCharacterPart) && partReplacementBrowserOpen}
              frameAccessRef={frameAccessRef}
              engineFitRef={engineFitRef}
              colourFrameAccessRef={colourFrameAccessRef}
              partsAccessRef={partsAccessRef}
              viewCenterRef={viewCenterRef}
              rotateTool={activeTool === "rotate"}
              transformPointTool={activeTool === "rotate" || activeTool === "scale" || activeTool === "reflect" ? activeTool : null}
              onCutPath={activeTool === "cut" ? cutDrawingAt : null}
              onTransformPointDialog={() => { const tool = activeToolRef.current; if (tool === "rotate" || tool === "scale" || tool === "reflect") openTransformDialogRef.current(tool); }}
              transformAccessRef={transformAccessRef}
              layerGeometryRef={layerGeometryRef}
              blockDoubleClick={sceneColourTool || boxPicking || Boolean(frPicking)}
              symbolView={stageSymbolView}
              characterIsolated={characterIsolated && selected?.type === "character"}
              onTogglePartSelection={togglePartSelection}
              onPartsInBox={selectPartsInBox}
              onIsolationEmptyClick={isolationEmptyClick}
              onIsolationStepOut={stepOutPartIsolation}
              onTransformCharacterParts={transformCharacterParts}
              onSymbolDoubleClick={symbolDoubleClick}
              onSymbolDragStart={beginSymbolDrag}
              onSymbolHandleStart={beginSymbolHandle}
              onSymbolBoxSelect={selectPoseParts}
              onSymbolDeselect={() => setPickedPart(null)}
              onSymbolContext={(action) => {
                if (["cut", "copy", "paste", "pasteFront", "pasteBack", "forward", "backward", "toFront", "toBack"].includes(action)) { symbolContextClipRef.current?.(action); return; }
                const level = symbolLevelNow, ids = pickedLayerIds(), index = ids.length ? ids[0] : -1;
                if (index < 0) return;
                if (action === "delete") { symbolDeleteRef.current?.(); return; }
                if (action === "flipH" || action === "flipV") { symbolFlipRef.current?.(action === "flipH" ? "h" : "v"); return; }
                if (action === "group" || action === "ungroup") { symbolGroupRef.current?.(action === "ungroup"); return; }
                if (action === "pivot") { symbolPivotResetRef.current?.(); return; }
                if (action === "duplicate") { duplicateSymbolLayers(ids); return; }
                void level;
                setLayerEdit((current) => (action === "hide" ? { ...current, hidden: toggled(current.hidden, ids) } : { ...current, locked: toggled(current.locked, ids) }));
              }}
              symbolBox={symbolBox}
              onSymbolPivotReset={() => void symbolPivotResetRef.current?.()}
              onEnterSymbol={(id) => void enterSymbol(id)}
              canEnterSymbol={(id) => {
                const object = draft?.objects.find((item) => item.id === id);
                const action = object?.type === "character" ? characterLibraryActions.find((item) => item.assetUrl === object.assetUrl) : null;
                return Boolean(action?.flaTimeline && action.flaSymbol);
              }}
              onDistributeParts={(mode) => void distributeRef.current(mode)}
              onAutoRig={startRig}
              colorPickActive={sceneColourTool || Boolean(frPicking) || boxPicking}
              colorPickCursor={frPicking || boxPicking ? "pick" : activeTool === "eyedropper" ? dropperCursor : activeTool === "bucket" ? "bucket" : toneDarkNow ? "darken" : "lighten"}
              onColorPick={handleStageColorPress}
              onCharacterPartsReady={setCharacterPartsReady}
              zoom={canvasZoom}
              viewStorageKey={canvasViewKey(projectId)}
              onZoomChange={(value) => setCanvasZoom(clampCanvasZoom(value))}
              onFitScaleChange={setCanvasFitScale}
              viewResetRevision={canvasViewResetRevision}
              viewApiRef={stageViewRef}
            />
            {symbolView && nativeInPlace && <div ref={setNativeStageHost} className="cb-native-stage-host" data-testid="native-stage-host" style={{ position: "absolute", inset: 0, zIndex: 40 }} />}
          </div>

          {/* The canvas zoom bar lives at the right end of the timeline header (scene and poses alike), so the top bar is free. */}
          {headSlot && createPortal(
            <div className="cb-canvas-zoom-toolbar" ref={zoomToolbarRef} title="Editor viewport zoom. Hold Space + drag to pan.">
              {/* option 2: one up/down stepper instead of − and ＋; "Fit" lives in the menu */}
              <span className="cb-zoom-stepper" role="group" aria-label="Canvas zoom steps">
                <button type="button" aria-label="Zoom in" title="Zoom in" onClick={() => setViewZoom((value) => value * 1.25)}>
                  <svg viewBox="0 0 14 8" aria-hidden="true"><path d="M1 7l6-6 6 6" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
                </button>
                <button type="button" aria-label="Zoom out" title="Zoom out" onClick={() => setViewZoom((value) => value / 1.25)}>
                  <svg viewBox="0 0 14 8" aria-hidden="true"><path d="M1 1l6 6 6-6" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
                </button>
              </span>
              <button type="button" ref={zoomValueRef} className="cb-canvas-zoom-value" aria-haspopup="menu" aria-expanded={zoomMenuOpen} onClick={() => setZoomMenuOpen((open) => !open)}>
                <span className="cb-zoom-word">Canvas </span>{Math.round(canvasFitScale * canvasZoom * 100)}%
                <svg className="cb-zoom-chevron" viewBox="0 0 14 8" aria-hidden="true"><path d="M1 1l6 6 6-6" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
              </button>
              <Popover open={zoomMenuOpen} anchorRef={zoomValueRef} onClose={() => setZoomMenuOpen(false)} placement="top" align="end" offset={14} className="cb-canvas-zoom-menu cb-zoom-menu-v2" aria-label="Canvas zoom">
                <button type="button" role="menuitem" className={canvasZoom === 1 ? "current" : ""} onClick={() => { fitView(); setZoomMenuOpen(false); }}>Fit in Window</button>
                {[25, 50, 75, 100, 200, 500, 1000, 1500, 2000].map((percent) => (
                  <button key={percent} type="button" role="menuitem" className={canvasZoom !== 1 && Math.round(canvasFitScale * canvasZoom * 100) === percent ? "current" : ""}
                    onClick={() => { setViewZoom((percent / 100) / Math.max(0.01, canvasFitScale)); setZoomMenuOpen(false); }}>
                    {percent}%
                  </button>
                ))}
              </Popover>
              <button type="button" className={`cb-canvas-grid-toggle ${transparencyGrid ? "active" : ""}`} aria-pressed={transparencyGrid} aria-label="Transparency grid"
                title="Transparency grid (Shift+T) — hides the canvas colour so transparent areas show" onClick={() => setTransparencyGrid((value) => !value)}>
                <svg viewBox="0 0 16 16" aria-hidden="true"><g fill="none" stroke="currentColor"><rect x="1.5" y="1.5" width="13" height="13" strokeWidth="1.2" /><path d="M6 1.5v13M10.5 1.5v13M1.5 6h13M1.5 10.5h13" strokeWidth=".7" /></g></svg>
              </button>
              <button type="button" className={`cb-canvas-grid-toggle ${clipToStage ? "active" : ""}`} aria-pressed={clipToStage} aria-label="Clip content outside the Stage"
                title="Clip content outside the Stage" onClick={toggleClipToStage}>
                <svg viewBox="0 0 16 16" aria-hidden="true"><g fill="none" stroke="currentColor" strokeWidth="1.2"><rect x="4" y="4" width="8" height="8" /><path d="M4 .5V4H.5M12 15.5V12h3.5M15.5 4H12V.5M.5 12H4v3.5" /></g></svg>
              </button>
            </div>,
            headSlot,
          )}
          {symbolView && nativeInPlace ? (() => {
            const object = draft.objects.find((item) => item.id === symbolView.objectId);
            if (nativeInPlace === "checking") return <div className="cb-native-timeline-host" data-testid="native-checking" style={{ display: "grid", placeItems: "center", color: "#888", font: "12px system-ui" }}>Opening the pose…</div>;
            const target = nativeInPlace;
            return (
              <div ref={setNativeTimelineHost} className="cb-native-timeline-host" data-testid="native-timeline-host" style={{ minHeight: 0, overflow: "hidden" }}>
                {nativeStageHost && nativeTimelineHost && object && (
                  <NativePoseInPlace key={`${target.objectId}|${target.js}`}
                    flaUrl={target.flaUrl} item={target.item} poseName={target.poseName} js={target.js}
                    initial={object.nativePose?.[target.js]} colours={object.colorReplacements}
                    history={{ turn: historyTurn, undo, redo }}
                    onDrawn={() => setNativeDrawnKey(`${target.objectId}|${target.js}`)}
                    enginePaint={enginePaintFor(target.objectId)}
                    legacy={object.symbolKeys || object.symbolEases || object.symbolValues || object.symbolLayers ? { keys: object.symbolKeys, eases: object.symbolEases, values: object.symbolValues, layers: object.symbolLayers } : undefined}
                    uploadPicture={async (file) => (await storePicture(file)).url} acceptPictures={acceptPictures}
                    pictureSize={(width, height) => {
                      const a = stageViewRef.current?.toWorld?.(0, 0), b = stageViewRef.current?.toWorld?.(100, 0);
                      return a && b && b.x > a.x ? (pictureFit(width, height) * 100) / (b.x - a.x) : null;
                    }}
                    hosts={{ stage: nativeStageHost, timeline: nativeTimelineHost }}
                    crumbs={[scene.name || "Scene", object.name || "Character"]}
                    onStepOut={() => setSymbolView(null)}
                    onSave={(edits) => saveNativePose(target, edits)}
                    transformRef={nativeTransformRef}
                    onItemsRenamed={(renames) => renameColourScopes(target.objectId, renames)}
                    colourPick={sceneColourTool || frPicking || boxPicking ? handleStageColorPress : null}
                    onColourFrame={(frame) => { nativeColourRef.current = frame ? { objectId: target.objectId, frame } : null; }}
                    onScope={setNativeScope}
                    pointTool={false}
                    drawTool={nativeDrawTool}
                    onLibrary={setNativeLibrary}
                    onPointTool={(on) => setActiveTool(on ? "direct" : "select")}
                    onNotice={showNotice}
                    placement={() => {
                      const box = document.querySelector<HTMLElement>(`.cb-stage-character[data-editor-object-id="${CSS.escape(target.objectId)}"]`);
                      return box ? { box, fit: playerFitOf(frameAccessRef.current?.(target.objectId, true)) ?? draftRef.current?.objects.find((item) => item.id === target.objectId)?.nativePoseFit ?? engineFitRef.current?.(target.objectId) ?? null } : null;
                    }}
                    onViewZoom={(factor, x, y) => stageViewRef.current?.zoomAt(factor, x, y)}
                    onViewZoomRect={(x0, y0, x1, y1) => stageViewRef.current?.zoomRect?.(x0, y0, x1, y1)}
                    onViewZoomStep={(out, x, y) => stageViewRef.current?.zoomStep?.(out, x, y)}
                    onViewPan={(dx, dy) => stageViewRef.current?.panBy(dx, dy)}
                    zoomTool={activeTool === "zoom"}
                    stageTool={nativeStageTool}
                    playToggle={nativePlayToggle}
                    rig={nativeRigOf(target.objectId)}
                    startAt={{ seekMs: resolveSourceSeekMs(object, playhead), loop: object.loopMode === "loop" }}
                  />
                )}
              </div>
            );
          })() : symbolView ? (() => {
            const object = draft.objects.find((item) => item.id === symbolView.objectId);
            const current = symbolView.levels[symbolView.levels.length - 1];
            const crumbs = [scene.name || "Scene", object?.name || "Character", object?.actionName || current.data.name,
              ...symbolView.levels.slice(1).map((level) => level.data.name.split("/").pop() || level.data.name)];
            return (
              <>
              <PoseTimeline
                key={symbolView.levels.length}
                crumbs={crumbs}
                symbol={current.data}
                frame={current.frame}
                playing={symbolView.playing}
                layerEdit={object?.symbolLayers?.[current.js]}
                onLayerEdit={setLayerEdit}
                onDuplicateLayers={duplicateSymbolLayers}
                onListLibrary={listPoseLibrary}
                onAddSymbol={addLibrarySymbol}
                onAddPicture={(item, above) => void addLibraryPicture(item, above)}
                onUploadPicture={(file, above) => void uploadPosePicture(file, above)}
                onNotice={showNotice}
                eases={object?.symbolEases?.[current.js]}
                keys={object?.symbolKeys?.[current.js]}
                editable={keysEditable?.js === current.js ? keysEditable.editable : undefined}
                values={object?.symbolValues?.[current.js]}
                keyValues={keyValues}
                pickedProp={pickedProp}
                pickedProps={selectedProps}
                onPickLayers={(ids) => {
                  const level = symbolView ? symbolView.levels[symbolView.levels.length - 1] : null;
                  setPartSelection(ids.map((index) => level?.data.layers[index]?.props?.[0]).filter((prop): prop is string => Boolean(prop)));
                }}
                onFrameOp={runFrameOp}
                canPaste={clipboardFilled}
                onSelectLayer={(index) => {
                  const level = symbolView ? symbolView.levels[symbolView.levels.length - 1] : null;
                  const prop = index != null ? level?.data.layers[index]?.props?.[0] : null;
                  setPickedPart(prop && symbolView ? { objectId: symbolView.objectId, prop } : null);
                }}
                onSelectKey={askKeyValues}
                onSetValue={setSymbolValue}
                onSetKeys={setSymbolKeys}
                onPreviewKeys={previewSymbolKeys}
                onSeek={seekSymbol}
                onSetEase={setSymbolEase}
                onPreviewEase={previewSymbolEase}
                onSetTweenEase={setMadeTweenEase}
                onCopyKey={(fromLayer, fromFile, toLayer, at) => void copyKeyframe(fromLayer, fromFile, toLayer, at)}
                onPreviewTweenEase={previewTweenEase}
                onPlay={() => setSymbolView((state) => (state ? { ...state, playing: !state.playing } : state))}
                // Scene and the character's name step all the way out; a symbol steps back to it.
                onCrumb={(index) => setSymbolView((state) => (!state || index < 2 ? null : { ...state, playing: false, hidden: new Set(), levels: state.levels.slice(0, index - 1) }))}
                onStepInto={(layerIndex, frame, js) => void stepIntoSymbol(layerIndex, frame, js)}
              />
              </>
            );
          })() : (
          <Timeline
            scenes={project.scenes}
            activeId={scene.id}
            layers={insideCharacterKey ? rows.filter((row) => row.id === insideCharacterKey) : rows}
            selectedObjectId={selected ? rowKeyOf(selected, enteredObjectGroup) : null}
            onEnterGroup={enterGroupRow}
            onSelectLayers={selectRows}
            isPlaying={isPlaying}
            playhead={playhead}
            activeDuration={duration}
            onSelect={changeScene}
            onSelectLayer={selectRow}
            onAdd={addScene}
            onDelete={(target) => void deleteScene(target)}
            onSeek={(seconds) => seekPlayhead(Math.max(0, seconds))}
            onPlay={() => { if (!isPlaying && atLastFrame) setPlayhead(0); setPlaying(!isPlaying); }}
            playClock={playClock}
            onAddKeyframe={(id, time) => addOrUpdateCharacterKeyframe(id, time)}
            onImportAudio={() => voiceUploadRef.current?.click()}
            onCreateMotion={(id) => createMotion(id)}
            onReorderLayers={reorderLayers}
            onMoveFramesToLayer={moveFramesToLayer}
            onDeleteLayer={deleteRow}
            onUpdateLayerTiming={updateRowTiming}
            onToggleLayerLoop={toggleRowLoop}
            onClipDragChange={onClipDragChange}
            frameSelection={frameSelection}
            onSelectFrames={selectFrames}
            onFrameAction={rowFrameAction}
            onMoveKeyframe={moveRowKeyframe}
            onSetTweenEase={setRowTweenEase}
            onAddLayer={addLayer}
            onToggleLayerHidden={(id) => toggleRowFlag(id, "hidden")}
            onSoloLayer={soloRow}
            onRenameLayer={renameRow}
            onRenameObject={renameRowObject}
            onToggleLayerLocked={(id) => toggleRowFlag(id, "locked")}
            onMergeLayers={(keys) => mergeLayers(keys)}
            onSplitLayers={splitLayers}
            layerMemberCounts={rowMemberCounts}
            sourceDurations={rowSourceDurations}
            head={timelineHead}
            onHeadChange={changeTimelineHead}
          />
          )}
        </section>
        {!libraryCompact && <div className="cb-panel-border-x" role="separator" aria-orientation="vertical" aria-label="Resize the side panel"
          title="Drag to resize the panel · double-click for the default size"
          onPointerDown={(event) => beginBorderDrag(event, "x")} onDoubleClick={() => resetBorder("x")} />}

        {/* Compact: the strip stays even when a character is picked; « brings back whichever panel applies. */}
        {libraryCompact ? (
          <LibraryCompactStrip
            onExpand={() => setLibraryCompact(false)}
            onOpenLibrary={() => { selectObject(null); setActiveCharacterPart(null); setPartReplacementBrowserOpen(false); setLibraryCompact(false); }}
          />
        ) : selected?.type === "character" ? (
          <CharacterEditPanel
            character={selected}
            activePart={activeCharacterPart}
            onActivePart={handleActiveCharacterPart}
            replacementBrowserOpen={partReplacementBrowserOpen}
            onReplacementBrowserOpenChange={setPartReplacementBrowserOpen}
            referenceCharacterId={referenceCharacterId}
            onReferenceCharacterChange={setReferenceCharacterId}
            onReferenceActionChange={setReferenceActionOnSelected}
            onBack={() => { selectObject(null); setActiveCharacterPart(null); setPartReplacementBrowserOpen(false); }}
            onLibrariesHome={() => { showLibrariesHome(); selectObject(null); setActiveCharacterPart(null); setPartReplacementBrowserOpen(false); }}
            onPatch={patchSelected}
            onUploadVoice={() => voiceUploadRef.current?.click()}
            canvasZoom={canvasZoom}
            onCanvasZoomChange={(value) => setCanvasZoom(clampCanvasZoom(value))}
            onCanvasFit={resetCanvasView}
            playhead={playhead}
            duration={duration}
            currentTransform={selectedCharacterTransform || { x: selected.x, y: selected.y, scale: selected.scale || 1, rotation: selected.rotation || 0 }}
            onAddOrUpdateKeyframe={() => addOrUpdateCharacterKeyframe(selected.id, playhead)}
            onDeleteKeyframe={(keyframeId) => deleteCharacterKeyframe(selected.id, keyframeId)}
            onSeek={(seconds) => { setPlaying(false); setPlayhead(Math.max(0, Math.min(duration, seconds))); }}
            onClearKeyframes={() => clearCharacterKeyframes(selected.id)}
            onAddOrUpdatePartKeyframe={(partKey) => addOrUpdatePartKeyframe(selected.id, partKey, playhead)}
            onDeletePartKeyframe={(partKey, keyframeId) => deletePartKeyframe(selected.id, partKey, keyframeId)}
            onClearPartKeyframes={(partKey) => clearPartKeyframes(selected.id, partKey)}
            onReplacePartAsset={replaceCharacterPartAsset}
            onClearPartReplacement={clearCharacterPartReplacement}
            onApplyLibraryReplacement={applyLibraryPartReplacement}
            onSwapPartSymbol={swapCharacterPartSymbol}
            onRestorePart={(partKey) => restoreCharacterPart(selected.id, partKey)}
            onDelete={() => deleteLayer(selected.id)}
          />
        ) : (
          <AssetPanel
            onAddReferenceCharacter={addReferenceBrowserCharacter}
            selectedReferenceCharacterId={referenceCharacterId}
            onAddProp={addProp}
            onAddText={addText}
            onUploadBackground={uploadBackground}
            onUploadVoice={uploadVoice}
            onAIBackground={generateBackground}
            onAddMediaItem={(item) => void addMediaLibraryItem(item)}
            onCompact={() => setLibraryCompact(true)}
          />
        )}
      </div>
      {aiAnimateOpen && (
        <AIAnimatePanel
          width={project.width}
          height={project.height}
          duration={duration}
          characters={draft.objects.filter((item) => item.type === "character" && item.assetKind === "animate-createjs")}
          onApply={applyAIAnimationPlan}
          onClose={() => setAIAnimateOpen(false)}
        />
      )}
    </main>
  );
}
