"use client";

import PartMenu from "./PartMenu";
import { createPortal } from "react-dom";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { isPictureUrl } from "@/lib/pictureUrl";
import type { MouseEvent as ReactMouseEvent, MutableRefObject, PointerEvent as ReactPointerEvent, SyntheticEvent, WheelEvent as ReactWheelEvent } from "react";
import type { CharacterPartDescriptor, CharacterPartKey, ColorReplacement, EditorData, EditorObject } from "@/types";
import { textCss } from "@/lib/textStyle";
import { SKEW_CURSOR_H, SKEW_CURSOR_V, hairline } from "@/lib/boxLook";
import RenderDiagnostics, { type RenderDiagnosticsInfo } from "@/components/RenderDiagnostics";
import type { LayerGeometry } from "@/lib/layerTransform";
import { type CharacterTransform } from "@/lib/keyframes";
import { groupPivotAtTime, resolveObjectTransformAtTime } from "@/lib/groupMotion";
import NativeCharacterCanvas from "./NativeCharacterCanvas";
import { BOX_H, BOX_W, drawsNatively, hasNativePose, type CoverageSource, type Fit as NativeFit, type NativeCharacter } from "@/lib/native/character";
import { resolvePartOverridesAtTime, resolvePartTransformAtTime, resolveSourceSeekMs, type PartTransform } from "@/lib/partKeyframes";
import { isMultiPartKey, memberPatches, parentPartKey, partMembers } from "@/lib/partSelection";
import { inLayerSpan } from "@/lib/layerRows";
import { peekSnapshot, readSnapshot, snapshotKey, writeSnapshot } from "@/lib/characterSnapshot";
import { isTypingTarget } from "@/lib/typingTarget";
import { hitSegment, pathD, pathsBounds, rectCornerRadii, worldToDrawing } from "@/lib/drawing";
import { SCRUB_END, SCRUB_START } from "@/lib/scrub";
import { drawingShapes, MITER_LIMIT } from "@/lib/drawStroke";
import PenOverlay, { type PenMode, type ShapeBox, type ShapeDrag } from "@/components/PenOverlay";
import DirectOverlay from "@/components/DirectOverlay";
import TextBaselines from "@/components/TextBaselines";
import { LiveScene } from "@/lib/scene/live";
import { drawSceneWith, paintsWithin, pickAt, type LivePatch } from "@/lib/scene/render";
import { backgroundBox } from "@/lib/scene/backgroundBox";
import { drawOnionSkin, type OnionSkin } from "@/lib/scene/onion";
import { pivotAt as nativePivotAt, skewAt as nativeSkewAt } from "@/lib/native/partMath";
import type { PartEdit } from "@/lib/native/render";
import type { PlaybackClock } from "@/lib/playbackClock";
import { FramePool, type FrameView } from "@/lib/scene/framePool";
import { sceneFps } from "@/lib/frameRate";
import type { DrawAnchor, DrawPath } from "@/types";

/** A pose open in place (Stage C4d-3): its editor paints it into the scene engine's canvas, where the character stands in the stack. */
export type PosePainter = { objectId: string; paint: (ctx: CanvasRenderingContext2D, boxToCanvas: DOMMatrix) => void };

type Props = {
  /** The pose open in place, painted by its editor into the engine's picture (Stage C4d-3). */
  posePainter?: PosePainter | null;
  /** Set here: asks the engine to draw again (the pose editor calls it when the pose changes). */
  engineRedrawRef?: MutableRefObject<(() => void) | null>;
  /** While the scene plays, the clock the engine draws from (lib/playbackClock): the editor's playhead stands still meanwhile. */
  playClock?: PlaybackClock;
  /** The scene's length in seconds: past its last frame the stage shows nothing (Animate: frames past the end are empty). */
  sceneSeconds?: number;
  /** Set here: whether the engine draws everything on the stage now (then playback can run on the clock alone). */
  engineCoversRef?: MutableRefObject<(() => boolean) | null>;
  /** Onion skin (item 27b): the keyframes around the playhead, drawn faintly under the current frame by the scene engine. */
  onionSkin?: OnionSkin | null;
  data: EditorData;
  width: number;
  height: number;
  selectedObjectId: string | null;
  /** The tool in hand boxes a selected drawing (V). "pivot": Scale / Reflect, its registration point only. */
  selectionBox?: boolean | "pivot";
  /** Full multi-selection (Shift+click / marquee). Defaults to [selectedObjectId]. */
  selectedObjectIds?: string[];
  onSelectionChange?: (ids: string[]) => void;
  /** Batch move (multi-selection drag) committed as one edit. */
  onMoveMany?: (moves: Array<{ id: string; x: number; y: number }>) => void;
  /** Option/Alt + drag: duplicate (a copy stays at the start) instead of a plain move. */
  onDuplicateMoved?: (moves: Array<{ id: string; x: number; y: number }>) => void;
  /** Option+drag with Direct Selection (A): copies of these drawings stay where they are, just below them. */
  onCopyDrawings?: (ids: string[]) => void;
  /** Adobe Animate tools: "select" (V) shows a blue outline; "transform" (Q) shows the handles;
   *  "scale" (S, Illustrator) drags anywhere to scale the selection about its registration point. */
  /** Direct select (A): same picking as Select, drawn as a thin light-blue outline without handles. */
  directSelect?: boolean;
  toolMode?: "select" | "transform" | "scale" | "zoom" | "text";
  /** Draw tools: the Pen tool (and its Add / Delete / Convert anchor modes) lays its layer over the stage. */
  penMode?: PenMode | null;
  penStyle?: { strokeColor: string; strokeWidth: number; smooth?: number; fillColor?: string; brush?: boolean; pencil?: import("@/lib/pencilOptions").PencilReach };
  /** Circle tool: the paths for a dragged box, the box when let go, and a click on the empty canvas. */
  penShape?: { paths: (box: ShapeBox) => DrawPath[]; onShape: (box: ShapeBox) => void; onClick: (at: { x: number; y: number }, fromCentre: boolean) => void; drag?: ShapeDrag };
  onPenMode?: (mode: PenMode) => void;
  onPenCreate?: (anchors: DrawAnchor[], closed: boolean) => void;
  onPenEdit?: (id: string, paths: DrawPath[] | null) => void;
  /** Live corners (Illustrator): a corner knob of a selected Rectangle-tool rectangle was dragged to these radii (live; one undo step per drag). */
  onRectCorners?: (id: string, radii: [number, number, number, number], single: boolean) => void;
  /** Text tool (Illustrator point type): the text layer being typed into (caret at clientX/Y, else
   *  at the end). The text is uncontrolled while editing; every change goes out through onTextInput. */
  editingText?: { id: string; clientX?: number; clientY?: number; nonce: number } | null;
  /** Right-click on a drawing or text: Expand… (Illustrator's Object › Expand) for the selection. */
  onExpand?: () => void;
  /** Right-click › Auto rig on drawings: a character drawn in CB Studio (DrawnRig). */
  onDrawnRig?: () => void;
  /** Text tool: a press on the stage (not on a text layer) starts new text there (stage px). */
  onCreateText?: (x: number, y: number) => void;
  /** Text tool press, or a double-click with the selection tools, on a text layer. */
  onEditText?: (id: string, clientX?: number, clientY?: number) => void;
  onTextInput?: (id: string, text: string) => void;
  /** Esc in the text being typed. */
  onTextEditEnd?: () => void;
  /** Filled by the canvas: a text layer's box in its own (unscaled) stage px. */
  textSizeRef?: MutableRefObject<((objectId: string) => { width: number; height: number } | null) | null>;
  /** Show the graph-paper transparency grid instead of the canvas colour (editor view only). */
  transparencyGrid?: boolean;
  /** Animate's "Clip content outside the Stage". Off: objects overlap the pasteboard while editing. Render mode always clips. */
  clipToStage?: boolean;
  isPlaying: boolean;
  playhead: number;
  onSelect: (id: string | null) => void;
  onMove: (id: string, x: number, y: number) => void;
  onTransform?: (id: string, patch: TransformPatch) => void;
  /** The group box of a multi-selection: every object scaled / turned about one point, as one edit. */
  onTransformMany?: (entries: Array<{ id: string; patch: TransformPatch }>) => void;
  /** ⌘G groups of objects: a press on a member takes the whole group, unless it is this (entered) one. */
  enteredObjectGroup?: string | null;
  /** Double-click on a member of a group goes inside the group, with that object picked. */
  onEnterObjectGroup?: (group: string, id: string) => void;
  /** Inside a group: a double-click on empty canvas steps out of it. */
  onObjectGroupStepOut?: () => void;
  /** A selected ⌘G group's registration point dragged (or double-clicked back to the centre), in stage px where it is drawn now. */
  onSetGroupPivot?: (group: string, x: number, y: number) => void;
  activeCharacterPart?: CharacterPartKey | null;
  onMoveCharacterPart?: (id: string, partKey: CharacterPartKey, offsetX: number, offsetY: number) => void;
  onTransformCharacterPart?: (id: string, partKey: CharacterPartKey, patch: Partial<{ offsetX: number; offsetY: number; rotation: number; scale: number; stretchX: number; stretchY: number; flipX: boolean; skewX: number; skewY: number }>) => void;
  /** Moves a part's registration point; (dx, dy) = old − new point in stage units, for offset compensation. */
  onSetCharacterPartPivot?: (id: string, partKey: CharacterPartKey, pivotX: number, pivotY: number, dx: number, dy: number) => void;
  onActiveCharacterPart?: (partKey: CharacterPartKey | null) => void;
  /** Double-click on a part; alreadySelected = that part was the selected part before the gesture. */
  onCharacterPartDoubleClick?: (partKey: CharacterPartKey, alreadySelected: boolean) => void;
  /** The selected part has been entered: the rest of the character is dimmed. */
  characterPartEntered?: boolean;
  /** Lets the editor reach a character's player frame (palette, eyedropper). */
  frameAccessRef?: MutableRefObject<((objectId: string, peek?: boolean) => HTMLIFrameElement | undefined) | null>;
  /** Where a character's pose sits in its box as the scene engine draws it (the player's placement, without the player). */
  engineFitRef?: MutableRefObject<((objectId: string) => NativeFit | null) | null>;
  /** What the colour tools look at: for a character drawn natively a stand-in with the player's colour-finder functions, else the player's frame. */
  colourFrameAccessRef?: MutableRefObject<((objectId: string) => HTMLIFrameElement | undefined) | null>;
  /** The rig-part questions about a character (Distribute to Layers / as Still, a copied part's symbol): its native drawing answers when
   *  the scene engine draws it and its rig is named, else its Animate player (loaded for next time when it is not up yet). Stage C4b. */
  partsAccessRef?: MutableRefObject<((objectId: string) => CharacterPartsAccess | null) | null>;
  /** Lighten/Darken tool or a colour eyedropper is on: double-clicks never select or enter parts. */
  blockDoubleClick?: boolean;
  /** Step inside a character (view only): the character whose own timeline is shown, the symbol
   *  path inside it (cb-animate-bridge SYMBOL_VIEW levels) and the objects of hidden layers. The
   *  rest of the scene is dimmed and the stage only answers double-clicks. */
  /** `native`: the pose is open in the native editor, whose stage draws it in the character's place (the character itself is hidden). */
  symbolView?: { objectId: string; levels: Array<{ props?: string[]; frame: number }>; hidden: string[]; native?: boolean; nativeState?: "checking" | "opening" | "drawn" } | null;
  /** Inside a character: a press on a part starts dragging it; the handle moves it by the pointer's travel (fractions of the player) and ends. */
  onSymbolDragStart?: (normalizedX: number, normalizedY: number, shift?: boolean, context?: boolean) => Promise<{ move: (dx: number, dy: number, shift: boolean) => void; end: () => void; click?: () => void } | null>;
  /** A box dragged on empty stage inside a pose (fractions of the player): the parts it touches; additive with Shift. */
  onSymbolBoxSelect?: (rect: { x0: number; y0: number; x1: number; y1: number }, additive: boolean) => void;
  /** A handle of the picked part (a scale handle's side or corner, or "rotate") was pressed, at a point of the player. */
  onSymbolHandleStart?: (handle: string, normalizedX: number, normalizedY: number) => Promise<{ move: (dx: number, dy: number, shift: boolean) => void; end: () => void } | null>;
  /** A click on nothing inside a character: the picked part is dropped. */
  onSymbolDeselect?: () => void;
  /** The right-click menu inside a pose: what to do to the part picked there. */
  onSymbolContext?: (action: "hide" | "lock" | "delete" | "duplicate" | "flipH" | "flipV" | "group" | "ungroup" | "pivot" | "cut" | "copy" | "paste" | "pasteFront" | "pasteBack" | "forward" | "backward" | "toFront" | "toBack") => void;
  onSymbolPivotReset?: () => void;
  /** The picked part's box (its four corners, top left first, and its pivot) as fractions of the player. */
  symbolBox?: { corners: Array<[number, number]>; pivot: [number, number] | null; editable: boolean; multi?: boolean } | null;
  /** Inside a character: a double-click on one of its objects (its property name), or elsewhere (null). */
  onSymbolDoubleClick?: (prop: string | null) => void;
  /** Double-click a character with an Animate timeline, or right-click › Edit Symbol: step inside it. */
  onEnterSymbol?: (objectId: string) => void;
  /** Does this character have an Animate timeline to step inside (imported from an .fla)? Then a plain double-click steps inside. */
  canEnterSymbol?: (objectId: string) => boolean;
  /** Right-click › Distribute to Layers (animated part layers) / Distribute as Still (vector pictures). */
  onDistributeParts?: (mode: "animated" | "still") => void;
  /** Right-click › Auto rig: names the parts of the character's pose. */
  onAutoRig?: (id: string) => void;
  /** Inside the selected character with no part selected (Illustrator's isolation mode). */
  characterIsolated?: boolean;
  /** Shift+click a part inside a character: add it to the selection or take it out. */
  onTogglePartSelection?: (partKey: CharacterPartKey) => void;
  /** Drag-select inside a character: the parts the box touched. */
  onPartsInBox?: (partKeys: CharacterPartKey[], additive: boolean) => void;
  /** Inside a character: a click on empty canvas (deselect, stay inside) … */
  onIsolationEmptyClick?: () => void;
  /** … and a double-click there (out one level). */
  onIsolationStepOut?: () => void;
  /** Several parts edited at once (one undo step). */
  onTransformCharacterParts?: (id: string, patches: Record<CharacterPartKey, Partial<{ offsetX: number; offsetY: number; rotation: number; scale: number }>>) => void;
  /** Filled by the canvas: the stage point at the centre of what is visible (Paste in Center). */
  viewCenterRef?: MutableRefObject<(() => { x: number; y: number }) | null>;
  /** Rotate tool (R): a drag anywhere turns the selection. */
  rotateTool?: boolean;
  /** Rotate (R), Scale (S) or Reflect (O) is on: a click (no drag) puts the selection's transformation point there (Illustrator). */
  transformPointTool?: "rotate" | "scale" | "reflect" | null;
  /** Option+click with Rotate, Scale or Reflect: the point is set there and the tool's dialog opens. */
  onTransformPointDialog?: () => void;
  /** Scissors (C): a click on a drawn line cuts it there (Illustrator); told the drawing, which of its paths, the segment and where on it. */
  onCutPath?: ((objectId: string, pathIndex: number, segment: number, t: number) => void) | null;
  /** For the Scale and Rotate dialogs: the point the selection scales and turns about (stage), and several parts' own edits for one change. */
  transformAccessRef?: MutableRefObject<{ pivot: () => { x: number; y: number } | null; partPatches: (object: EditorObject, key: string, change: { rotation?: number; scale?: number }) => Record<string, Partial<{ offsetX: number; offsetY: number; rotation: number; scale: number }>> } | null>;
  /** Filled by the canvas: a layer's artwork box (Transform panel, Align). */
  layerGeometryRef?: MutableRefObject<((objectId: string) => LayerGeometry | null) | null>;
  /** Eyedropper mode: the next press on the stage is handed to onColorPick instead of selecting. */
  colorPickActive?: boolean;
  /** Cursor while picking: eyedropper, or the Lighten / Darken tool's + / −. */
  colorPickCursor?: "pick" | "apply" | "colour" | "add" | "empty" | "lighten" | "darken" | "bucket";
  onColorPick?: (clientX: number, clientY: number, modifiers: { altKey: boolean; shiftKey: boolean }) => void;
  onCharacterPartsReady?: (id: string, parts: CharacterPartDescriptor[], autoDetected: boolean, contentBounds?: { width: number; height: number }) => void;
  renderMode?: boolean;
  renderSeekRevision?: number;
  zoom?: number;
  onZoomChange?: (zoom: number) => void;
  onFitScaleChange?: (scale: number) => void;
  viewResetRevision?: number;
  /** localStorage key that remembers zoom + pan across page refreshes. */
  viewStorageKey?: string;
  /** Filled with this view's zoom and pan, for a native pose open in place: its stage lies over the canvas, so the wheel, the Zoom tool
   *  and Space-drag over it move this view through here. */
  viewApiRef?: MutableRefObject<StageViewApi | null>;
};

/** The canvas view, moved from outside (a native pose open in place): zoom by a factor about a screen point; move by screen pixels. */
export type StageViewApi = { /** Zoom tool drag: this screen rectangle fills the window. */ zoomRect?: (x0: number, y0: number, x1: number, y1: number) => void; /** Zoom tool click: next zoom level in or out, centred on that point. */ zoomStep?: (out: boolean, clientX: number, clientY: number) => void; zoomAt: (factor: number, clientX: number, clientY: number) => void; panBy: (dx: number, dy: number) => void; /** A screen point on the stage (a drop from the Library panel). */ toWorld?: (clientX: number, clientY: number) => { x: number; y: number }; /** How far the middle of a character's artwork at the playhead is from the middle of its box, in the box's own px; null until it has loaded. */ artworkOffset?: (objectId: string) => { x: number; y: number } | null; /** Every colour picker's eyedropper: the whole scene at the playhead as the scene engine paints it (native characters, drawings' real lines, text, pictures, the pose open in place), `scale` × the project size, on the stage colour; never the selection box, handles or onion skins. Undefined when the engine is off. */ renderScene?: (scale: number) => HTMLCanvasElement | undefined; /** Colour Dropper: the colour seen at a screen point as the scene engine paints it (the stage colour under see-through parts; never the selection box, handles or onion skins), the average of `size` × `size` screen pixels. Undefined when the engine is off, null outside the stage. */ colourAt?: (clientX: number, clientY: number, size: 1 | 3 | 5) => string | null | undefined; /** Colour Dropper: the id of the top-most object painted at a screen point (shown, locked or not; only its own ink, not its box, for drawings and characters), or null. Undefined when the engine is off. */ objectAt?: (clientX: number, clientY: number) => string | null | undefined };

/** A picture that fails to load hides itself (no broken-picture box on the stage; see lib/pictureUrl for player pages given as pictures). */
const hideBrokenPicture = (event: SyntheticEvent<HTMLImageElement>) => { event.currentTarget.style.visibility = "hidden"; };

export type TransformPatch = Partial<Pick<EditorObject, "x" | "y" | "scale" | "rotation" | "pivotX" | "pivotY" | "stretchX" | "stretchY" | "skewX" | "skewY" | "flipX">>;
type Fit = { scale: number; left: number; top: number };
type VisualBounds = { x: number; y: number; width: number; height: number };
type NormalizedBounds = { x: number; y: number; width: number; height: number };
type PartBoundsEntry = { space: "source" | "camera"; bounds: NormalizedBounds };

/** Snapshot keys by object version (each scene change makes new objects, so a stored key is never stale). */
const snapshotKeyCache = new WeakMap<object, string>();
const nativePoseKeyCache = new WeakMap<object, string>();
const MIN_ZOOM = 0.1;
const MAX_ZOOM = 200;
const clampZoom = (value: number) => Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, value));

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

/**
 * The stage is zoomed with CSS `zoom`, not `transform: scale`. A transform makes the browser
 * resample each character player's finished bitmap on its way to the screen (a half-pixel blur,
 * plain on 1× / Full HD screens), while `zoom` lays the players out at their real screen size so
 * the vectors are drawn straight onto the pixel grid, as in Animate. Needs standard zoom (Chrome
 * 128+ / Electron 32+, Firefox 126+): the zoomed element's own left/top and its children's
 * layout scale, element sizes stay unzoomed. Otherwise the stage keeps the transform.
 */
let standardZoomSupport: boolean | null = null;
const supportsStandardZoom = () => {
  if (standardZoomSupport !== null) return standardZoomSupport;
  if (typeof document === "undefined" || !document.body) return false;
  const host = document.createElement("div");
  host.style.cssText = "position:absolute;left:-9999px;top:0;width:100px;height:100px;visibility:hidden";
  host.innerHTML = '<div style="position:absolute;left:10px;top:0;zoom:2"><div style="width:10px;height:10px"></div></div>';
  document.body.appendChild(host);
  const zoomed = host.firstElementChild as HTMLElement;
  const child = zoomed.firstElementChild as HTMLElement;
  const hostRect = host.getBoundingClientRect();
  const childRect = child.getBoundingClientRect();
  standardZoomSupport = Math.abs(childRect.width - 20) < 0.5 && child.offsetWidth === 10 && Math.abs(childRect.left - hostRect.left - 20) < 0.5;
  host.remove();
  return standardZoomSupport;
};
const normalizeDegrees = (value: number) => {
  let next = value % 360;
  if (next > 180) next -= 360;
  if (next <= -180) next += 360;
  return next;
};
/** A box on the stage, in stage px. */
type WorldBox = { left: number; top: number; width: number; height: number };
const pointerAngle = (clientX: number, clientY: number, centerX: number, centerY: number) => Math.atan2(clientY - centerY, clientX - centerX) * 180 / Math.PI;

// ---- Free Transform geometry (Animate): objects are positioned by their centre, rotated
// about it and sized by scale × stretch. Scaling/rotating about any other point (opposite
// handle, registration point) is expressed by also moving the centre.
const PIVOT_MIN = -2;
const PIVOT_MAX = 3;
/** Illustrator's selection colour (its first layer's Light Blue). */
const SELECTION_BLUE = "#4f80ff";
const stretchOf = (object: EditorObject) => ({
  x: clamp(Number(object.stretchX ?? 1) || 1, 0.02, 50),
  y: clamp(Number(object.stretchY ?? 1) || 1, 0.02, 50),
});
/** Skew in degrees (Animate's skew: drag a bounding-box edge). */
type Skew = { x: number; y: number };
const MAX_SKEW = 80;
const skewOf = (object: EditorObject): Skew => ({
  x: clamp(Number(object.skewX || 0), -MAX_SKEW, MAX_SKEW),
  y: clamp(Number(object.skewY || 0), -MAX_SKEW, MAX_SKEW),
});
/** CSS transform for non-character layers (characters are sized in px instead). */
const layerTransformCss = (object: EditorObject, rotation: number, scale: number, stretchX: number, stretchY: number, skew: Skew = skewOf(object)) =>
  `translate(-50%, -50%) rotate(${rotation}deg) skew(${skew.x}deg, ${skew.y}deg) scale(${scale * stretchX}, ${scale * stretchY})${object.flipX ? " scaleX(-1)" : ""}`;
/**
 * CSS transform for a character element (sized in px; rotation, skew and flip only). It is centred
 * on left/top by negative margins (characterBoxCss), not translate(-50%, -50%): a transform makes
 * the browser resample the player's bitmap (soft on Full HD screens), layout snaps to the pixel
 * grid. So an upright, unskewed, unflipped character has no transform at all.
 */
const characterTransformCss = (object: EditorObject, rotation: number, skew: Skew = skewOf(object)) =>
  rotation || skew.x || skew.y || object.flipX
    ? `rotate(${rotation}deg) skew(${skew.x}deg, ${skew.y}deg) scaleX(${object.flipX ? -1 : 1})`
    : "none";
/** Size of a character element, centred on its left/top. */
const characterBoxCss = (width: number, height: number) => ({
  width: `${width}px`,
  height: `${height}px`,
  marginLeft: `${-width / 2}px`,
  marginTop: `${-height / 2}px`,
});
/** Margin of a character player's page around its own box (the bridge's ?pad=): parts dragged out of the box still draw. */
const PLAYER_PAD = 0.5;
type FrameLike = { getBoundingClientRect(): DOMRect; dataset?: DOMStringMap };
/** The player's own box on screen (its frame without the margin): everything the bridge says is relative to this box. */
const frameBox = (frame: FrameLike): DOMRect => {
  const rect = frame.getBoundingClientRect();
  const pad = Number(frame.dataset?.pad || 0);
  if (!(pad > 0)) return rect;
  const factor = 1 + 2 * pad, width = rect.width / factor, height = rect.height / factor;
  return new DOMRect(rect.left + rect.width / 2 - width / 2, rect.top + rect.height / 2 - height / 2, width, height);
};
const frameBoxOf = (frame: FrameLike | null | undefined): DOMRect | undefined => (frame ? frameBox(frame) : undefined);
/** A client (screen) point in a character player's own CSS px, undoing the element's
 *  rotate · skew · flip around its centre. null when the point is outside the player. */
const playerPointFromClient = (frame: HTMLIFrameElement, rotation: number, skew: Skew, flipX: boolean, clientX: number, clientY: number) => {
  const width = frame.offsetWidth;
  const height = frame.offsetHeight;
  if (width <= 0 || height <= 0) return null;
  const radians = rotation * Math.PI / 180;
  const tanX = Math.tan(skew.x * Math.PI / 180);
  const tanY = Math.tan(skew.y * Math.PI / 180);
  const flip = flipX ? -1 : 1;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const m00 = cos * flip - sin * tanY * flip;
  const m01 = cos * tanX - sin;
  const m10 = sin * flip + cos * tanY * flip;
  const m11 = sin * tanX + cos;
  const determinant = m00 * m11 - m01 * m10 || 1;
  const rect = frame.getBoundingClientRect();
  const screenScale = rect.width / Math.max(0.001, Math.abs(m00) * width + Math.abs(m01) * height);
  const dx = (clientX - (rect.left + rect.width / 2)) / screenScale;
  const dy = (clientY - (rect.top + rect.height / 2)) / screenScale;
  const x = (m11 * dx - m01 * dy) / determinant + width / 2;
  const y = (-m10 * dx + m00 * dy) / determinant + height / 2;
  return x < 0 || y < 0 || x > width || y > height ? null : { x, y };
};

/** Skew cursor for an edge, turned with the object (top/bottom edges skew sideways). */
const skewCursorFor = (edge: "top" | "bottom" | "left" | "right", rotation: number) => {
  const direction = (((edge === "top" || edge === "bottom" ? 0 : 90) + rotation) % 180 + 180) % 180;
  return direction < 45 || direction > 135 ? SKEW_CURSOR_H : SKEW_CURSOR_V;
};
/** World vector → the object's local axes (rotation in degrees, clockwise on screen). */
const toLocal = (dx: number, dy: number, rotation: number) => {
  const r = rotation * Math.PI / 180;
  return { x: dx * Math.cos(r) + dy * Math.sin(r), y: -dx * Math.sin(r) + dy * Math.cos(r) };
};
const toWorld = (lx: number, ly: number, rotation: number) => {
  const r = rotation * Math.PI / 180;
  return { x: lx * Math.cos(r) - ly * Math.sin(r), y: lx * Math.sin(r) + ly * Math.cos(r) };
};
/** Resize cursor for a handle, turned with the object (and mirrored when flipped). */
const HANDLE_ANGLE: Record<string, number> = { e: 0, se: 45, s: 90, sw: 135, w: 180, nw: 225, n: 270, ne: 315 };
const handleCursor = (handle: string, rotation: number, flipX?: boolean) => {
  const base = flipX ? 180 - HANDLE_ANGLE[handle] : HANDLE_ANGLE[handle];
  const step = Math.round((((base + rotation) % 180) + 180) % 180 / 45) % 4;
  return ["ew-resize", "nwse-resize", "ns-resize", "nesw-resize"][step];
};

// Moving a character part needs a half-second press first, so the clicks of a double-click (which
// select and enter parts) never nudge it. Moving more than a few px before then cancels the move.
const PART_HOLD_MS = 500;
const PART_HOLD_SLOP = 4;
/** Calls arm(x, y) once the pointer has been held still for PART_HOLD_MS; until then moves are ignored.
 *  Returns per-event callbacks: move(e) → true while armed; end() → whether it was armed. */
const holdToMove = (startX: number, startY: number, box: HTMLElement | null, arm: (x: number, y: number) => void) => {
  let armed = false, cancelled = false, lastX = startX, lastY = startY;
  const timer = window.setTimeout(() => {
    if (cancelled) return;
    armed = true;
    box?.classList.add("cb-part-armed");
    arm(lastX, lastY);
  }, PART_HOLD_MS);
  return {
    move: (event: PointerEvent) => {
      lastX = event.clientX; lastY = event.clientY;
      if (!armed && !cancelled && Math.hypot(event.clientX - startX, event.clientY - startY) > PART_HOLD_SLOP) { cancelled = true; window.clearTimeout(timer); }
      return armed;
    },
    end: () => { window.clearTimeout(timer); box?.classList.remove("cb-part-armed"); return armed; },
  };
};

/** What the editor asks about a character's rig parts (the Animate player's cbPartsByStack / cbPartsToSvg / cbPartSymbolName). */
export type CharacterPartsAccess = {
  cbPartsByStack?: (keys?: string[]) => Array<{ key: string; label: string }>;
  cbPartsToSvg?: (keys: string[]) => { svg: string; x: number; y: number; width: number; height: number; playerWidth: number; playerHeight: number; skipped: Record<string, number> } | { error: string } | null;
  cbPartSymbolName?: (key: string) => string;
};

export default function StageCanvas({ data, width, height, selectedObjectId, selectedObjectIds, onSelectionChange, onMoveMany, onDuplicateMoved, onCopyDrawings, toolMode = "transform", penMode = null, penStyle = { strokeColor: "#000000", strokeWidth: 1 }, penShape, onPenMode, onPenCreate, onPenEdit, onRectCorners, directSelect = false, editingText = null, onCreateText, onExpand, onDrawnRig, onEditText, onTextInput, onTextEditEnd, textSizeRef, transparencyGrid = false, clipToStage = false, isPlaying, playhead, onSelect, onMove, onTransform, onTransformMany, enteredObjectGroup = null, onEnterObjectGroup, onObjectGroupStepOut, onSetGroupPivot, activeCharacterPart = null, onMoveCharacterPart, onTransformCharacterPart: onTransformCharacterPartProp, onSetCharacterPartPivot, onActiveCharacterPart, onCharacterPartDoubleClick, characterPartEntered = false, frameAccessRef, engineFitRef, colourFrameAccessRef, partsAccessRef, rotateTool = false, transformPointTool = null, onTransformPointDialog, onCutPath = null, transformAccessRef, viewCenterRef, layerGeometryRef, blockDoubleClick = false, symbolView = null, onSymbolDoubleClick, onSymbolDragStart, onSymbolBoxSelect, canEnterSymbol, onSymbolHandleStart, onSymbolDeselect, onSymbolContext, onSymbolPivotReset, symbolBox, onEnterSymbol, characterIsolated = false, onDistributeParts, onAutoRig, onTogglePartSelection, onPartsInBox, onIsolationEmptyClick, onIsolationStepOut, onTransformCharacterParts, selectionBox: boxTool = true, colorPickActive = false, colorPickCursor = "pick", onColorPick, onCharacterPartsReady, renderMode = false, renderSeekRevision = 0, zoom = 1, onZoomChange, onFitScaleChange, viewResetRevision = 0, viewStorageKey, viewApiRef, onionSkin = null, posePainter = null, engineRedrawRef, playClock, engineCoversRef, sceneSeconds }: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const frameRefs = useRef<Map<string, HTMLIFrameElement>>(new Map());
  // Characters drawn natively (those with edits from the native editor): the canvas that stands in for the player's, and whether it is showing yet.
  const nativeCanvases = useRef(new Map<string, HTMLCanvasElement>());
  /** Paths shown instead of the saved ones while a Pen / Direct Selection drag runs (by layer). */
  const [penLive, setPenLive] = useState<Record<string, DrawPath[]> | null>(null);
  /** Live corners: the knob clicked on its own (a drag then changes only that corner). */
  const [liveCorner, setLiveCorner] = useState<{ id: string; index: number } | null>(null);
  useEffect(() => { setLiveCorner(null); }, [selectedObjectId]);
  const penFamily = penMode === "pen" || penMode === "add" || penMode === "delete" || penMode === "convert";
  // Holding ⌘ / Ctrl with a drawing tool gives the Direct Selection tool for as long as it is held (Illustrator).
  const [commandHeld, setCommandHeld] = useState(false);
  const drawTool = Boolean(penMode && penMode !== "direct");
  const selectionBox = boxTool === true, keepsPivot = boxTool === "pivot";
  useEffect(() => {
    if (!drawTool) { setCommandHeld(false); return; }
    const key = (event: KeyboardEvent) => setCommandHeld(event.metaKey || event.ctrlKey);
    const blur = () => setCommandHeld(false);
    window.addEventListener("keydown", key);
    window.addEventListener("keyup", key);
    window.addEventListener("blur", blur);
    return () => { window.removeEventListener("keydown", key); window.removeEventListener("keyup", key); window.removeEventListener("blur", blur); };
  }, [drawTool]);
  const directActive = penMode === "direct" || (drawTool && commandHeld);
  const [editsDrawn, setEditsDrawn] = useState<ReadonlySet<string>>(new Set());
  const [nativeReady, setNativeReady] = useState<ReadonlySet<string>>(new Set());
  // The scene engine (Stage C3a/C3b, set up below): declared here because the artwork measures read it.
  const engineRef = useRef<LiveScene | null>(null);
  // Stretch as shown at the playhead: a keyframe can have its own (Animate's classic tween sizes too: lib/keyframes).
  const stretchNow = (object: EditorObject) => {
    const t = object.keyframes?.length ? resolveObjectTransformAtTime(object, playhead) : null;
    return t?.stretchX != null || t?.stretchY != null ? stretchOf({ ...object, stretchX: t.stretchX, stretchY: t.stretchY } as EditorObject) : stretchOf(object);
  };
  const playheadNowRef = useRef({ seconds: playhead, playing: Boolean(isPlaying) });
  playheadNowRef.current = { seconds: playhead, playing: Boolean(isPlaying) };
  /** The artwork's box (source px) measured from the engine's drawing, per character; kept while playing. */
  const engineBoundsRef = useRef(new Map<string, { key: string; bounds: VisualBounds | null }>());
  const nativeHandles = useRef(new Map<string, NativeCharacter>());
  const onNativeHandle = useCallback((id: string, handle: NativeCharacter | null) => { if (handle) nativeHandles.current.set(id, handle); else nativeHandles.current.delete(id); }, []);
  // Each natively drawn character's way to be told which part of its box is on screen (NativeCharacterCanvas onViewApi), and the part last told
  // (null: the whole box). ?cbview=0 in the address draws the whole box always.
  const nativeViewApis = useRef(new Map<string, (view: { view: { x: number; y: number; width: number; height: number }; scale: number } | null) => void>());
  const nativeViewsRef = useRef(new Map<string, { x: number; y: number; width: number; height: number } | null>());
  const onNativeCanvas = useCallback((id: string, node: HTMLCanvasElement | null) => { if (node) nativeCanvases.current.set(id, node); else nativeCanvases.current.delete(id); }, []);
  const onNativeReady = useCallback((id: string, ready: boolean) => setNativeReady((current) => (current.has(id) === ready ? current : new Set(ready ? [...current, id] : [...current].filter((item) => item !== id)))), []);
  const replacementFrameRefs = useRef<Map<string, HTMLIFrameElement>>(new Map());
  const [readyCharacterIds, setReadyCharacterIds] = useState<Set<string>>(() => new Set());
  const [characterVisualBounds, setCharacterVisualBounds] = useState<Record<string, VisualBounds>>({});
  const [characterPartBounds, setCharacterPartBounds] = useState<Record<string, PartBoundsEntry>>({});
  const [savedPartBounds, setSavedPartBounds] = useState<Record<string, Record<string, PartBoundsEntry>>>({});
  const [previewPartOverrides, setPreviewPartOverrides] = useState<Record<string, Record<string, Partial<PartTransform & { pivotX: number; pivotY: number }>>>>({});
  const [readyReplacementKeys, setReadyReplacementKeys] = useState<Set<string>>(() => new Set());
  // On load, a character with swapped-in parts stays hidden until the swapped parts are drawn, so the
  // part that was removed never shows for a moment (the preview picture and the player both draw it).
  // A swapped part that never loads stops holding it back after a few seconds.
  const [swapGateTimedOut, setSwapGateTimedOut] = useState(false);
  useEffect(() => { const timer = window.setTimeout(() => setSwapGateTimedOut(true), 6000); return () => window.clearTimeout(timer); }, []);
  const [fit, setFit] = useState<Fit>({ scale: 1, left: 0, top: 0 });
  const [hostSize, setHostSize] = useState({ width: 1, height: 1 });
  const [pan, setPan] = useState(() => {
    try {
      if (viewStorageKey && typeof window !== "undefined") {
        const saved = JSON.parse(window.localStorage.getItem(viewStorageKey) || "null");
        if (saved && Number.isFinite(Number(saved.panX)) && Number.isFinite(Number(saved.panY))) return { x: Number(saved.panX), y: Number(saved.panY) };
      }
    } catch { /* storage unavailable */ }
    return { x: 0, y: 0 };
  });
  const [spacePanning, setSpacePanning] = useState(false);
  const [rotationToolActive, setRotationToolActive] = useState(false);
  // R (Illustrator's Rotate tool): stays on after the key is released; a drag anywhere turns the selection about its
  // registration point. R again, V or Esc puts the normal tool back.
  const rotateHeld = rotateTool;
  const panDragRef = useRef<{ pointerId: number; startClientX: number; startClientY: number; startPanX: number; startPanY: number } | null>(null);
  // Part selected when the current click gesture began, and characters whose pending
  // HIT_TEST_PART answer came from a double-click.
  const gestureStartPartRef = useRef<{ objectId: string | null | undefined; part: string | null }>({ objectId: null, part: null });
  const pendingPartDoubleClickRef = useRef<Set<string>>(new Set());
  const previousZoomRef = useRef(clampZoom(Number(zoom || 1)));
  const wheelZoomTargetRef = useRef<number | null>(null);
  // Set when a zoom step has just corrected the pan: the players' view waits for that re-render.
  const zoomPanPendingRef = useRef(false);
  // Keep the editor canvas visually stable when the browser page zoom changes.
  // Chrome/Safari desktop page zoom changes devicePixelRatio; we use the DPR at
  // editor mount as the baseline and counter-scale the entire stage viewport.
  const initialDevicePixelRatioRef = useRef(typeof window !== "undefined" ? Math.max(0.25, Number(window.devicePixelRatio || 1)) : 1);
  const [browserZoomFactor, setBrowserZoomFactor] = useState(1);
  // The screen's own density without page zoom: 1 on Full HD, 2 on 4K / Retina.
  const [screenDpr, setScreenDpr] = useState(1);
  const [useCssZoom, setUseCssZoom] = useState(false);
  useEffect(() => { setUseCssZoom(supportsStandardZoom()); }, []);
  // A real double-click is two presses within 0.4 s and a few pixels of each other, with no drag between.
  // The browser also reports one when a click is followed by a quick press-drag; that must not step
  // into a part or pose, so such a "double-click" on the stage is dropped before any handler sees it.
  useEffect(() => {
    const presses: { time: number; x: number; y: number; moved: boolean }[] = [];
    const onDown = (event: PointerEvent) => { presses.push({ time: event.timeStamp, x: event.clientX, y: event.clientY, moved: false }); if (presses.length > 2) presses.shift(); };
    const onMove = (event: PointerEvent) => { const last = presses[presses.length - 1]; if (last && event.buttons && Math.hypot(event.clientX - last.x, event.clientY - last.y) > 4) last.moved = true; };
    const onDouble = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      // Only the browser's own double-clicks are judged; one a script dispatches (the browser tests) has no presses to count.
      if (!event.isTrusted || !target?.closest?.("[data-editor-object-id], .cb-symbol-overlay, .studio-stage-host")) return;
      const [first, second] = presses.length === 2 ? presses : [];
      const real = first && second && !first.moved && !second.moved
        && second.time - first.time <= 400 && Math.hypot(second.x - first.x, second.y - first.y) <= 5;
      if (!real) { event.stopImmediatePropagation(); event.preventDefault(); }
    };
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("pointermove", onMove, true);
    window.addEventListener("dblclick", onDouble, true);
    return () => { window.removeEventListener("pointerdown", onDown, true); window.removeEventListener("pointermove", onMove, true); window.removeEventListener("dblclick", onDouble, true); };
  }, []);

  // ---- Stage C4b: part editing on a character the engine draws (a named rig, at its top level) is answered by its native drawing.
  /** The native drawing that answers part editing for this character now, or null (its Animate player answers). Set below each render. */
  const partsNativeRef = useRef<(object: EditorObject) => NativeCharacter | null>(() => null);
  /** The part questions' "player": the native answers in the player's own shape (cb-animate-bridge.js), or the player itself. */
  const partFrameRef = useRef<(objectId: string) => HTMLIFrameElement | undefined>(() => undefined);
  const partFrameOf = (objectId: string) => partFrameRef.current(objectId);
  /** A native part drag (the player's BEGIN/MOVE/END_PART_DRAG); false when the player drags this one. Set below each render. */
  const nativePartDragRef = useRef<(event: ReactPointerEvent<HTMLElement>, object: EditorObject) => boolean>(() => false);
  /** A native part pick at a point (the player's HIT_TEST_PART); false when the player picks. Set below each render. */
  const nativePartPickRef = useRef<(object: EditorObject, clientX: number, clientY: number, viaDoubleClick: boolean) => boolean>(() => false);

  if (frameAccessRef) frameAccessRef.current = (objectId: string, peek?: boolean) => {
    const frame = frameRefs.current.get(objectId);
    // A character the engine draws has no player until something needs one (Stage C3b): asking loads it for next time. `peek`: only
    // a player already loaded (a native pose's placement asks this way, and needs none).
    if (!frame && !peek) wantPlayer(objectId);
    return frame;
  };
  if (engineFitRef) engineFitRef.current = (objectId: string) => engineRef.current?.prepared.characters.get(objectId)?.fit ?? null;
  if (colourFrameAccessRef) colourFrameAccessRef.current = (objectId: string) => {
    // Drawn by the scene engine: its drawing of the character answers, over the character's box (Stage C3b).
    const painted = objects.find((item) => item.id === objectId);
    const entry = painted && enginePaints(painted) ? engineRef.current?.prepared.characters.get(objectId) : undefined;
    const owner = entry ? hostRef.current?.querySelector<HTMLElement>(`.cb-stage-character[data-editor-object-id="${CSS.escape(objectId)}"]`) : null;
    if (entry && owner) return { getBoundingClientRect: () => owner.getBoundingClientRect(), contentWindow: { cbColorAt: entry.handle.colourAt, cbColorPalette: entry.handle.palette, cbColorRelatives: entry.handle.relatives } } as unknown as HTMLIFrameElement;
    const handle = nativeHandles.current.get(objectId), canvas = nativeCanvases.current.get(objectId);
    if (!handle || !canvas || !nativeReady.has(objectId) || (symbolView && symbolView.objectId === objectId)) return frameRefs.current.get(objectId);
    // The character's box (the canvas may cover only the part on screen).
    return { getBoundingClientRect: () => (canvas.parentElement ?? canvas).getBoundingClientRect(), contentWindow: { cbColorAt: handle.colourAt, cbColorPalette: handle.palette, cbColorRelatives: handle.relatives } } as unknown as HTMLIFrameElement;
  };
  if (partsAccessRef) partsAccessRef.current = (objectId: string) => {
    const player = () => {
      const frame = frameRefs.current.get(objectId);
      if (!frame) wantPlayer(objectId);
      return (frame?.contentWindow as unknown as CharacterPartsAccess | null | undefined) ?? null;
    };
    const painted = objects.find((item) => item.id === objectId);
    const handle = painted && enginePaints(painted) ? engineRef.current?.prepared.characters.get(objectId)?.handle : undefined;
    // A named rig drawn by the engine: its drawing answers; what it cannot (parts inside parts) still goes to the player.
    if (!handle?.parts()) return player();
    return {
      cbPartsByStack: (keys) => handle.partsByStack(keys) ?? player()?.cbPartsByStack?.(keys) ?? [],
      cbPartsToSvg: (keys) => handle.partsToSvg(keys) ?? player()?.cbPartsToSvg?.(keys) ?? null,
      cbPartSymbolName: (key) => handle.partSymbolName(key) ?? player()?.cbPartSymbolName?.(key) ?? "",
    };
  };
  if (partsAccessRef && typeof window !== "undefined") (window as unknown as { __CBS_PARTS__?: unknown }).__CBS_PARTS__ = partsAccessRef.current;
  // For the browser tests (tools/native-test): the colour tools' view of a character, called as the tools call it.
  if (colourFrameAccessRef && typeof window !== "undefined") (window as unknown as { __CBS_COLOUR_FRAME__?: unknown }).__CBS_COLOUR_FRAME__ = colourFrameAccessRef.current;

  const getPlayerQualityScale = useCallback((sourceWidth: number, sourceHeight: number) => {
    const requestedZoom = Math.max(1, Number(zoom || 1));
    const deviceScale = typeof window !== "undefined" ? Math.max(1, Number(window.devicePixelRatio || 1)) : 1;
    const requestedScale = Math.max(deviceScale, Math.ceil(requestedZoom));
    const maxCanvasEdge = 12000;
    const maxQualityByDimension = Math.max(1, Math.floor(maxCanvasEdge / Math.max(1, sourceWidth, sourceHeight)));
    return Math.max(1, Math.min(16, maxQualityByDimension, requestedScale));
  }, [zoom]);

  const objects = data.objects || [];
  // The character the rest of the scene fades around: stepped into (symbol view), or inside it
  // editing parts (Illustrator's isolation mode).
  const isolateFocusId = symbolView?.objectId
    ?? (selectedObjectId && (activeCharacterPart || characterIsolated) && objects.find((item) => item.id === selectedObjectId)?.type === "character" ? selectedObjectId : null);
  // Inside a ⌘G group the scene fades around the group's objects (inside one of its characters, around that one).
  const isolating = Boolean(isolateFocusId || enteredObjectGroup);
  const inFocus = (object: EditorObject) => (isolateFocusId ? isolateFocusId === object.id : Boolean(enteredObjectGroup) && object.group === enteredObjectGroup);
  /** The objects a press on this one picks: its whole ⌘G group (not the entered one), unlocked. */
  const groupIdsOf = (object: EditorObject) => (object.group && object.group !== enteredObjectGroup
    ? objects.filter((item) => item.group === object.group && !item.locked).map((item) => item.id)
    : [object.id]);
  const selectedIds = useMemo(
    () => selectedObjectIds ?? (selectedObjectId ? [selectedObjectId] : []),
    [selectedObjectId, selectedObjectIds],
  );
  const [marquee, setMarquee] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
  const characterObjects = useMemo(
    () => objects.filter((item) => item.type === "character" && item.assetKind === "animate-createjs" && item.assetUrl),
    [objects],
  );
  // v104: uploaded libraries use one generic CreateJS bridge. No character-specific
  // camera renderer is selected by a hard-coded ID.
  const cameraCharacterObjects = useMemo(() => [] as EditorObject[], []);

  const replacementReadyKey = useCallback((objectId: string, partKey: string, assetUrl: string) => `${objectId}::${partKey}::${assetUrl}`, []);
  // Another character's script that a pasted pose part needs is fetched at once, so the held-back character
  // appears sooner (the player asks for the same URL a moment later and finds it cached).
  useEffect(() => {
    for (const object of characterObjects) {
      for (const edit of Object.values(object.symbolLayers || {})) {
        for (const clone of edit.clones || []) {
          const lib = clone.foreign?.lib;
          if (!lib || document.querySelector(`link[rel="preload"][data-cb-lib="${CSS.escape(lib)}"]`)) continue;
          const link = document.createElement("link");
          link.rel = "preload"; link.as = "script"; link.href = lib; link.dataset.cbLib = lib;
          document.head.appendChild(link);
        }
      }
    }
  }, [characterObjects]);
  // Part editing on a character with no native edits shows its player for now: the player draws the part drag, the focus wash and the
  // picked part; the native drawing (the same picture otherwise) does not yet.
  // A pose of this character opening in the native editor, not drawn by it yet: the scene keeps drawing the character as it is
  // (its native drawing, with swapped and pasted parts), never the player's original parts, and hands over once the editor has drawn.
  const nativeOpeningFor = (object: EditorObject) => Boolean(symbolView && symbolView.objectId === object.id && (symbolView.nativeState === "checking" || symbolView.nativeState === "opening"));
  const symbolViewHides = (object: EditorObject) => Boolean(symbolView && symbolView.objectId === object.id) && !nativeOpeningFor(object);
  const nativeStandsDown = (object: EditorObject) => !renderMode && !hasNativePose(object as CoverageSource) && object.id === selectedObjectId && Boolean(activeCharacterPart);
  const heldForSwaps = (object: EditorObject) => {
    if (renderMode || swapGateTimedOut) return false;
    // A pose edited in the native editor is drawn by its own canvas once ready; until then the player would show the original parts.
    if (object.nativePose && Object.keys(object.nativePose).length > 0 && !nativeReady.has(object.id)) return true;
    // Layers arranged inside the pose (pasted parts, deleted layers): wait until the player has drawn them.
    if (Object.values(object.symbolLayers || {}).some((edit) => (edit.clones || []).length || (edit.spec?.hidden || []).length || (edit.hidden || []).length) && !editsDrawn.has(object.id)) return true;
    const swaps = Object.entries(object.partReplacements || {}).filter(([, replacement]) => replacement?.renderKind === "source-symbol" && replacement.assetUrl);
    if (!swaps.length) return false;
    return !readyCharacterIds.has(object.id) || swaps.some(([partKey, replacement]) => !readyReplacementKeys.has(replacementReadyKey(object.id, partKey, replacement!.assetUrl)));
  };

  // ---- Snapshot of each character at frame 0, shown while its player loads (see lib/characterSnapshot.ts).
  // Only characters drawn entirely in their own canvas qualify (not swapped-in parts, which are separate players).
  // Hashing a character's edits means writing them all out as text (a natively edited pose is often hundreds of KB), so the key is
  // worked out once per version of the object (and of its pose edits) and remembered: not again on every render, pan or zoom.
  const snapshotKeyOf = (object: EditorObject) => {
    const cached = snapshotKeyCache.get(object);
    if (cached !== undefined) return cached;
    let key = "";
    if (!Object.values(object.partReplacements || {}).some((replacement) => replacement?.renderKind === "source-symbol")) {
      let pose = "";
      if (object.nativePose && typeof object.nativePose === "object") {
        pose = nativePoseKeyCache.get(object.nativePose) ?? "";
        if (!pose) { pose = snapshotKey(object.nativePose); nativePoseKeyCache.set(object.nativePose, pose); }
      }
      key = snapshotKey([object.assetUrl, object.partOverrides, object.symbolLayers, object.symbolKeys, object.symbolValues, object.symbolEases, object.colorReplacements, object.colorOverrides, object.onlyParts, object.strokeScale, pose, object.nativePoseFit, resolveSourceSeekMs(object, 0)]);
    }
    snapshotKeyCache.set(object, key);
    return key;
  };
  const [snapshotUrls, setSnapshotUrls] = useState<Record<string, string>>({});
  // Characters whose saved snapshot has been looked up (found or not): until then the stage shows nothing rather than the blurry thumbnail.
  const [snapshotLooked, setSnapshotLooked] = useState<ReadonlySet<string>>(new Set());
  // The player reports its edits applied a little before its picture is final; the saved snapshot stays on top until then.
  const [snapshotSettled, setSnapshotSettled] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    const timers = [...editsDrawn].filter((id) => !snapshotSettled.has(id)).map((id) => window.setTimeout(() => setSnapshotSettled((current) => new Set(current).add(id)), 800));
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, [editsDrawn, snapshotSettled]);
  const [snapshotViews, setSnapshotViews] = useState<Record<string, { x: number; y: number; width: number; height: number } | null>>({});
  const [snapshotShown, setSnapshotShown] = useState<ReadonlySet<string>>(new Set());
  // Read what an earlier session saved, for each character whose edits (key) match; again whenever the key changes
  // (the project can load its edits a moment after the first render).
  const snapshotReadKeys = useRef(new Map<string, string>());
  useLayoutEffect(() => {
    for (const object of characterObjects) {
      const key = snapshotKeyOf(object);
      if (!key || snapshotReadKeys.current.get(object.id) === key) continue;
      const hadOne = snapshotReadKeys.current.has(object.id);
      snapshotReadKeys.current.set(object.id, key);
      if (hadOne) setSnapshotUrls((current) => ({ ...current, [object.id]: "" }));
      else setSnapshotUrls((current) => (object.id in current ? current : { ...current, [object.id]: "" }));
      // Already in memory: use it before the first paint.
      const peeked = peekSnapshot(object.id, key);
      if (peeked !== undefined) {
        if (peeked) { setSnapshotUrls((current) => ({ ...current, [object.id]: peeked.url })); setSnapshotViews((current) => ({ ...current, [object.id]: peeked.view })); }
        setSnapshotLooked((current) => new Set(current).add(object.id));
        continue;
      }
      void readSnapshot(object.id, key).then((found) => {
        if (found && snapshotReadKeys.current.get(object.id) === key) {
          setSnapshotUrls((current) => ({ ...current, [object.id]: found.url }));
          setSnapshotViews((current) => ({ ...current, [object.id]: found.view }));
        }
        setSnapshotLooked((current) => new Set(current).add(object.id));
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [characterObjects]);
  // The snapshot stays up while the character is held back, and a moment after, so the fade-in
  // crosses from the same picture.
  const heldIdsKey = characterObjects.filter((object) => heldForSwaps(object)).map((object) => object.id).join("|");
  useEffect(() => {
    const held = new Set(heldIdsKey ? heldIdsKey.split("|") : []);
    setSnapshotShown((current) => {
      const next = new Set(current);
      held.forEach((id) => next.add(id));
      return next.size === current.size ? current : next;
    });
    const timer = window.setTimeout(() => setSnapshotShown((current) => {
      const next = new Set([...current].filter((id) => held.has(id)));
      return next.size === current.size ? current : next;
    }), 300);
    return () => window.clearTimeout(timer);
  }, [heldIdsKey]);
  // Save a new snapshot once a character at rest at frame 0 is fully drawn (debounced).
  const snapshotWatch = characterObjects.map((object) => `${object.id}:${snapshotKeyOf(object)}`).join("|");
  const canSnapshot = !renderMode && !isPlaying && !symbolView && !characterIsolated && !activeCharacterPart && playhead === 0;
  useEffect(() => {
    if (!canSnapshot) return;
    const timer = window.setTimeout(() => {
      for (const object of characterObjects) {
        const key = snapshotKeyOf(object);
        const native = hasNativePose(object as CoverageSource) || nativeReady.has(object.id);
        if (engineRef.current?.drawn.has(object.id)) continue; // the engine's own picture (below)
        if (!key || !readyCharacterIds.has(object.id) || heldForSwaps(object) || (native && !nativeReady.has(object.id))) continue;
        try {
          // A pose edited natively is drawn by its own canvas; the player's would be the original.
          const canvas = native ? nativeCanvases.current.get(object.id) : frameRefs.current.get(object.id)?.contentDocument?.querySelector("canvas");
          if (!canvas || canvas.width < 8 || canvas.height < 8) continue;
          const scale = Math.min(1, 1000 / Math.max(canvas.width, canvas.height));
          const copy = document.createElement("canvas");
          copy.width = Math.round(canvas.width * scale); copy.height = Math.round(canvas.height * scale);
          copy.getContext("2d")?.drawImage(canvas, 0, 0, copy.width, copy.height);
          const sent = native ? nativeViewsRef.current.get(object.id) : lastViewSentRef.current.get(object.id) as { x: number; y: number; width: number; height: number } | undefined;
          void writeSnapshot(object.id, key, copy.toDataURL("image/png"), sent ? { x: sent.x, y: sent.y, width: sent.width, height: sent.height } : null);
        } catch { /* a canvas that cannot be read is skipped */ }
      }
    }, 900);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snapshotWatch, canSnapshot, readyCharacterIds, editsDrawn, nativeReady]);

  const getCharacterVisualBounds = useCallback((object: EditorObject): VisualBounds => {
    const sourceWidth = Math.max(1, Number(object.sourceWidth || 1920));
    const sourceHeight = Math.max(1, Number(object.sourceHeight || 1920));
    // Drawn by the scene engine: its artwork at the playhead (measured again when the frame or its edits change, not while playing).
    const engine = engineRef.current;
    const entry = engine?.drawn.has(object.id) ? engine.prepared.characters.get(object.id) : undefined;
    if (entry) {
      const now = playheadNowRef.current, cached = engineBoundsRef.current.get(object.id);
      const key = `${resolveSourceSeekMs(object, now.seconds)}|${entry.parts ?? ""}|${JSON.stringify(object.onlyParts || [])}|${entry.fit ? `${entry.fit.s},${entry.fit.tx},${entry.fit.ty}` : ""}|${engine!.prepared.characters.size}`;
      let bounds = cached?.bounds ?? null;
      if (!cached || (cached.key !== key && !now.playing)) {
        const ink = entry.handle.extent(resolveSourceSeekMs(object, now.seconds), entry.fit);
        bounds = ink ? { x: ink.x0 * sourceWidth, y: ink.y0 * sourceHeight, width: (ink.x1 - ink.x0) * sourceWidth, height: (ink.y1 - ink.y0) * sourceHeight } : null;
        engineBoundsRef.current.set(object.id, { key, bounds });
      }
      if (bounds && bounds.width > 1 && bounds.height > 1) {
        const x0 = clamp(bounds.x, 0, sourceWidth), y0 = clamp(bounds.y, 0, sourceHeight);
        const x1 = clamp(bounds.x + bounds.width, 0, sourceWidth), y1 = clamp(bounds.y + bounds.height, 0, sourceHeight);
        if (x1 - x0 > 1 && y1 - y0 > 1) return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
      }
    }
    const detected = characterVisualBounds[object.id];
    if (detected && detected.width > 1 && detected.height > 1) {
      const widthValue = Math.min(sourceWidth, Math.max(1, detected.width));
      const heightValue = Math.min(sourceHeight, Math.max(1, detected.height));
      return {
        x: clamp(Number.isFinite(detected.x) ? detected.x : (sourceWidth - widthValue) / 2, 0, Math.max(0, sourceWidth - widthValue)),
        y: clamp(Number.isFinite(detected.y) ? detected.y : (sourceHeight - heightValue) / 2, 0, Math.max(0, sourceHeight - heightValue)),
        width: widthValue,
        height: heightValue,
      };
    }
    // Before the source player reports raster bounds, use the same centered fit
    // region as the CreateJS player. READY replaces this with pixel-accurate bounds.
    const fallbackWidth = sourceWidth * 0.52;
    const fallbackHeight = sourceHeight * 0.78;
    return {
      x: (sourceWidth - fallbackWidth) / 2,
      y: (sourceHeight - fallbackHeight) / 2,
      width: fallbackWidth,
      height: fallbackHeight,
    };
  }, [characterVisualBounds]);

  const expandSourcePartBounds = useCallback((object: EditorObject, bounds: NormalizedBounds): NormalizedBounds => {
    const sourceWidth = Math.max(1, Number(object.sourceWidth || 1920));
    const sourceHeight = Math.max(1, Number(object.sourceHeight || 1920));
    const resolvedTransform = resolveObjectTransformAtTime(object, playhead);
    const displayWidth = Math.max(1, sourceWidth * Math.max(0.05, Number(resolvedTransform.scale || 1)));
    const displayHeight = Math.max(1, sourceHeight * Math.max(0.05, Number(resolvedTransform.scale || 1)));
    const padX = Math.min(0.05, 12 / displayWidth);
    const padY = Math.min(0.05, 12 / displayHeight);
    const minWidth = Math.min(0.32, 56 / displayWidth);
    const minHeight = Math.min(0.32, 56 / displayHeight);
    let x = bounds.x - padX;
    let y = bounds.y - padY;
    let width = bounds.width + padX * 2;
    let height = bounds.height + padY * 2;
    if (width < minWidth) {
      const extra = (minWidth - width) / 2;
      x -= extra;
      width = minWidth;
    }
    if (height < minHeight) {
      const extra = (minHeight - height) / 2;
      y -= extra;
      height = minHeight;
    }
    return {
      x: clamp(x, 0, 1),
      y: clamp(y, 0, 1),
      width: clamp(width, 0.001, 1),
      height: clamp(height, 0.001, 1),
    };
  }, [playhead]);

  const expandCameraPartBounds = useCallback((bounds: NormalizedBounds): NormalizedBounds => {
    const padX = 14 / Math.max(1, hostSize.width);
    const padY = 14 / Math.max(1, hostSize.height);
    const minWidth = 64 / Math.max(1, hostSize.width);
    const minHeight = 64 / Math.max(1, hostSize.height);
    let x = bounds.x - padX;
    let y = bounds.y - padY;
    let width = bounds.width + padX * 2;
    let height = bounds.height + padY * 2;
    if (width < minWidth) {
      const extra = (minWidth - width) / 2;
      x -= extra;
      width = minWidth;
    }
    if (height < minHeight) {
      const extra = (minHeight - height) / 2;
      y -= extra;
      height = minHeight;
    }
    return {
      x: clamp(x, 0, 1),
      y: clamp(y, 0, 1),
      width: clamp(width, 0.001, 1),
      height: clamp(height, 0.001, 1),
    };
  }, [hostSize.height, hostSize.width]);

  const getCharacterBoxStyle = useCallback((object: EditorObject) => {
    const sourceWidth = Math.max(1, Number(object.sourceWidth || 1920));
    const sourceHeight = Math.max(1, Number(object.sourceHeight || 1920));
    const visualBounds = getCharacterVisualBounds(object);
    return {
      left: `${clamp((visualBounds.x / sourceWidth) * 100, 0, 100)}%`,
      top: `${clamp((visualBounds.y / sourceHeight) * 100, 0, 100)}%`,
      width: `${clamp((visualBounds.width / sourceWidth) * 100, 0.25, 100)}%`,
      height: `${clamp((visualBounds.height / sourceHeight) * 100, 0.25, 100)}%`,
      transform: "none",
    };
  }, [getCharacterVisualBounds]);

  const rememberPartBounds = useCallback((objectId: string, rawBounds: any, space: "source" | "camera", partKey?: string) => {
    if (!rawBounds) return;
    const next = {
      x: Number(rawBounds.x),
      y: Number(rawBounds.y),
      width: Number(rawBounds.width),
      height: Number(rawBounds.height),
    };
    if (![next.x, next.y, next.width, next.height].every(Number.isFinite) || next.width <= 0 || next.height <= 0) return;
    const entry: PartBoundsEntry = { space, bounds: next };
    setCharacterPartBounds((current) => {
      const previous = current[objectId];
      if (previous
        && previous.space === space
        && Math.abs(previous.bounds.x - next.x) < 0.0001
        && Math.abs(previous.bounds.y - next.y) < 0.0001
        && Math.abs(previous.bounds.width - next.width) < 0.0001
        && Math.abs(previous.bounds.height - next.height) < 0.0001) return current;
      return { ...current, [objectId]: entry };
    });
    if (partKey) {
      setSavedPartBounds((current) => ({
        ...current,
        [objectId]: { ...(current[objectId] || {}), [partKey]: entry },
      }));
    }
  }, []);

  // Guessed zones, only for library characters whose player found no real parts (unnamed rigs).
  const resolveHtml5FallbackPartAtPoint = useCallback((object: EditorObject, normalizedX: number, normalizedY: number) => {
    if (!String(object.characterId || "").startsWith("html5:") || object.autoDetectedParts) return null;
    const zones = [
      { key: "head", x: 0.36, y: 0.067, width: 0.28, height: 0.172 },
      // Garments are checked before the broader torso/leg zones so clicking
      // directly on the vest or lungi selects that garment, not the whole torso.
      { key: "baniyan", x: 0.335, y: 0.255, width: 0.33, height: 0.285 },
      { key: "lungi", x: 0.31, y: 0.585, width: 0.38, height: 0.195 },
      { key: "leftHand", x: 0.235, y: 0.50, width: 0.115, height: 0.155 },
      { key: "rightHand", x: 0.65, y: 0.50, width: 0.115, height: 0.155 },
      { key: "torso", x: 0.29, y: 0.25, width: 0.42, height: 0.34 },
      { key: "leftLeg", x: 0.345, y: 0.69, width: 0.145, height: 0.245 },
      { key: "rightLeg", x: 0.51, y: 0.69, width: 0.145, height: 0.245 },
    ];
    return zones.find((zone) => normalizedX >= zone.x && normalizedX <= zone.x + zone.width && normalizedY >= zone.y && normalizedY <= zone.y + zone.height) || null;
  }, []);

  // A part picked on the canvas: plain selection, or (double-click) select-then-enter.
  const pickCharacterPart = useCallback((objectId: string, partKey: string, viaDoubleClick: boolean) => {
    onSelect(objectId);
    if (viaDoubleClick && onCharacterPartDoubleClick) {
      const start = gestureStartPartRef.current;
      onCharacterPartDoubleClick(partKey, start.objectId === objectId && start.part === partKey);
    } else {
      onActiveCharacterPart?.(partKey);
    }
  }, [onActiveCharacterPart, onCharacterPartDoubleClick, onSelect]);

  const requestCharacterPartAtPoint = useCallback((object: EditorObject, clientX: number, clientY: number, viaDoubleClick = false) => {
    if (nativePartPickRef.current(object, clientX, clientY, viaDoubleClick)) return;
    const frame = frameRefs.current.get(object.id);
    if (!frame) return;
    const rect = frameBox(frame);
    if (rect.width <= 0 || rect.height <= 0) return;
    const normalizedX = clamp((clientX - rect.left) / rect.width, 0, 1);
    const normalizedY = clamp((clientY - rect.top) / rect.height, 0, 1);
    const fallback = resolveHtml5FallbackPartAtPoint(object, normalizedX, normalizedY);
    if (fallback) {
      rememberPartBounds(object.id, { x: fallback.x, y: fallback.y, width: fallback.width, height: fallback.height }, "source", fallback.key);
      pickCharacterPart(object.id, fallback.key, viaDoubleClick);
      return;
    }
    if (viaDoubleClick) pendingPartDoubleClickRef.current.add(object.id);
    frame.contentWindow?.postMessage({
      source: "characterbazaarstudio-editor",
      type: "HIT_TEST_PART",
      normalizedX,
      normalizedY,
    }, "*");
  }, [pickCharacterPart, rememberPartBounds, resolveHtml5FallbackPartAtPoint]);

  // ---- Pieces inside a part (Animate's double-click into a symbol): inside an entered part a click
  // selects the piece under the pointer (Hair, Eyes, Lips…) or, where there is no named piece, the
  // drawn shape; Shift+click adds or removes shapes. The player answers with a path key such as
  // "head/hair" or "head/lips/shape_3+shape_7".
  type SubPart = { key: string; label?: string; bounds?: { x: number; y: number; width: number; height: number } };
  const subPartAt = (object: EditorObject, parentKey: string, clientX: number, clientY: number, add = false): SubPart | null => {
    const frame = partFrameOf(object.id);
    const rect = frameBoxOf(frame);
    if (!frame || !rect || rect.width <= 0 || rect.height <= 0) return null;
    try {
      const fn = (frame.contentWindow as (Window & { cbSubPartAt?: (parentKey: string, x: number, y: number, current: string, add: boolean) => SubPart | null }) | null)?.cbSubPartAt;
      const result = typeof fn === "function" ? fn(parentKey, (clientX - rect.left) / rect.width, (clientY - rect.top) / rect.height, activeCharacterPart || "", add) : null;
      return result && result.key ? result : null;
    } catch { return null; }
  };
  const parentPartOf = (key: string | null) => (key && key.includes("/") ? key.slice(0, key.lastIndexOf("/")) : null);
  /** Selects (or, enter = true, selects and enters) a piece found by subPartAt. */
  const chooseSubPart = (object: EditorObject, found: SubPart, enter: boolean) => {
    if (found.bounds) rememberPartBounds(object.id, found.bounds, "source", found.key);
    if (enter && onCharacterPartDoubleClick) onCharacterPartDoubleClick(found.key, true);
    else onActiveCharacterPart?.(found.key);
  };
  /** A press inside part editing that picks a piece; false = not handled here. */
  const pressSubPart = (object: EditorObject, clientX: number, clientY: number, shiftKey: boolean) => {
    if (!activeCharacterPart || isMultiPartKey(activeCharacterPart)) return false;
    const parent = parentPartOf(activeCharacterPart);
    // Shift+click: add / remove a drawn shape next to the selected shape(s) of the same part.
    if (shiftKey && parent) { const found = subPartAt(object, parent, clientX, clientY, true); if (found) { chooseSubPart(object, found, false); return true; } }
    if (characterPartEntered) {
      const found = subPartAt(object, activeCharacterPart, clientX, clientY);
      if (found) { chooseSubPart(object, found, false); return true; }
      return false;
    }
    // A selected piece: another piece of the same part is picked; anything else is ignored.
    if (parent) { const found = subPartAt(object, parent, clientX, clientY); if (found) chooseSubPart(object, found, false); return true; }
    return false;
  };
  /** The level you are in inside a character: the entered part, the part the selection sits in, or "". */
  const currentPartContainer = () => {
    if (!activeCharacterPart) return "";
    if (characterPartEntered) return activeCharacterPart;
    const parents = Array.from(new Set(partMembers(activeCharacterPart).map(parentPartKey)));
    return parents.length === 1 ? parents[0] : "";
  };
  /** Shift+click inside a character: the piece at this level under the pointer, or else the whole
   *  part there (selections can mix levels), added to the selection or taken out. */
  const togglePartAt = (object: EditorObject, clientX: number, clientY: number) => {
    const frame = partFrameOf(object.id);
    const rect = frameBoxOf(frame);
    if (!onTogglePartSelection || !frame || !rect || rect.width <= 0 || rect.height <= 0) return false;
    const x = (clientX - rect.left) / rect.width;
    const y = (clientY - rect.top) / rect.height;
    type Found = { key?: string; bounds?: { x: number; y: number; width: number; height: number } } | null;
    const player = frame.contentWindow as (Window & { cbSubPartAt?: (parent: string, x: number, y: number, current: string, add: boolean) => Found; cbPartAt?: (x: number, y: number) => Found }) | null;
    let found: Found = null;
    try {
      const container = currentPartContainer();
      if (container) found = player?.cbSubPartAt?.(container, x, y, "", false) || null;
      if (!found?.key) found = player?.cbPartAt?.(x, y) || null;
    } catch { found = null; }
    if (!found?.key) return false;
    if (found.bounds) rememberPartBounds(object.id, found.bounds, "source", found.key);
    onTogglePartSelection(found.key);
    return true;
  };
  /** Double-click in part editing: enter the selected piece, or pick a piece and enter it. */
  const doubleClickSubPart = (object: EditorObject, clientX: number, clientY: number) => {
    if (!activeCharacterPart || isMultiPartKey(activeCharacterPart)) return false;
    const parent = parentPartOf(activeCharacterPart);
    if (!characterPartEntered && parent && isPartPixelAt(object, activeCharacterPart, clientX, clientY)) { onCharacterPartDoubleClick?.(activeCharacterPart, true); return true; }
    const container = characterPartEntered ? activeCharacterPart : parent;
    if (!container) return false;
    const found = subPartAt(object, container, clientX, clientY);
    if (found) { chooseSubPart(object, found, true); return true; }
    return Boolean(parent); // inside a piece, double-clicks never jump to another top-level part
  };
  // The part box follows the selected part: refreshed from the player when the selection changes
  // (Esc back to the parent…) or when edits move a piece's parent.
  const selectedEditSignature = useMemo(() => {
    const item = objects.find((entry) => entry.id === selectedObjectId);
    return item ? JSON.stringify([item.partOverrides || {}, item.partKeyframes || {}]) : "";
  }, [objects, selectedObjectId]);
  useEffect(() => {
    if (renderMode || !selectedObjectId || !activeCharacterPart) return;
    const timer = window.setTimeout(() => {
      const frame = partFrameOf(selectedObjectId);
      try {
        const fn = (frame?.contentWindow as (Window & { cbPartBoundsOf?: (key: string) => SubPart | null }) | null | undefined)?.cbPartBoundsOf;
        const found = typeof fn === "function" ? fn(activeCharacterPart) : null;
        if (found?.bounds) rememberPartBounds(selectedObjectId, found.bounds, "source", found.key);
      } catch { /* player not reachable */ }
    }, 90);
    return () => window.clearTimeout(timer);
  }, [activeCharacterPart, renderMode, rememberPartBounds, selectedEditSignature, selectedObjectId]);

  const beginCharacterPartDrag = useCallback((event: ReactPointerEvent<HTMLElement>, object: EditorObject) => {
    if (renderMode || !activeCharacterPart || object.id !== selectedObjectId || spacePanning) return;
    if (nativePartDragRef.current(event, object)) return;
    const frame = frameRefs.current.get(object.id);
    if (!frame) return;
    const rect = frameBox(frame);
    if (rect.width <= 0 || rect.height <= 0) return;

    event.preventDefault();
    event.stopPropagation();
    const pointerId = event.pointerId;
    const captureTarget = event.currentTarget;
    captureTarget.setPointerCapture?.(pointerId);
    const normalizedPoint = (clientX: number, clientY: number) => ({
      normalizedX: (clientX - rect.left) / rect.width,
      normalizedY: (clientY - rect.top) / rect.height,
    });
    const hold = holdToMove(event.clientX, event.clientY, captureTarget.closest<HTMLElement>(".cb-character-part-hitbox") || captureTarget, (x, y) => {
      frame.contentWindow?.postMessage({
        source: "characterbazaarstudio-editor",
        type: "BEGIN_PART_DRAG",
        partKey: activeCharacterPart,
        ...normalizedPoint(x, y),
      }, "*");
    });

    const move = (moveEvent: PointerEvent) => {
      if (moveEvent.pointerId !== pointerId) return;
      if (!hold.move(moveEvent)) return; // not held long enough yet: the part stays put
      const point = normalizedPoint(moveEvent.clientX, moveEvent.clientY);
      frame.contentWindow?.postMessage({
        source: "characterbazaarstudio-editor",
        type: "MOVE_PART_DRAG",
        partKey: activeCharacterPart,
        ...point,
      }, "*");
    };
    const up = (upEvent: PointerEvent) => {
      if (upEvent.pointerId !== pointerId) return;
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      if (hold.end()) {
        const point = normalizedPoint(upEvent.clientX, upEvent.clientY);
        frame.contentWindow?.postMessage({
          source: "characterbazaarstudio-editor",
          type: "END_PART_DRAG",
          partKey: activeCharacterPart,
          ...point,
        }, "*");
      }
      try { captureTarget.releasePointerCapture?.(pointerId); } catch { /* ignore */ }
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  }, [activeCharacterPart, renderMode, selectedObjectId, spacePanning]);

  useEffect(() => {
    if (renderMode || typeof window === "undefined") return;
    // Page zoom changes the page's width against the window's (outerWidth / innerWidth); moving the
    // window to a screen of another density (4K ↔ Full HD) changes devicePixelRatio but not that. A
    // screen move must not count as page zoom, so it moves the baseline instead.
    const zoomRatio = () => (window.innerWidth > 0 && window.outerWidth > 0 ? window.outerWidth / window.innerWidth : 1);
    let lastDpr = Math.max(0.25, Number(window.devicePixelRatio || 1));
    let lastRatio = zoomRatio();
    let densityQuery: MediaQueryList | null = null;
    const updateBrowserZoom = () => {
      const currentDpr = Math.max(0.25, Number(window.devicePixelRatio || 1));
      const ratio = zoomRatio();
      if (Math.abs(currentDpr - lastDpr) > 0.001 && Math.abs(ratio - lastRatio) < 0.02) {
        initialDevicePixelRatioRef.current = Math.max(0.25, initialDevicePixelRatioRef.current || 1) * currentDpr / lastDpr;
      }
      lastDpr = currentDpr;
      lastRatio = ratio;
      const baselineDpr = Math.max(0.25, initialDevicePixelRatioRef.current || 1);
      const next = clamp(currentDpr / baselineDpr, 0.5, 3);
      setBrowserZoomFactor((current) => Math.abs(current - next) < 0.001 ? current : next);
      setScreenDpr((current) => Math.abs(current - currentDpr / next) < 0.001 ? current : currentDpr / next);
      watchDensity();
    };
    // A screen move fires no resize event: listen for the pixel ratio itself.
    function watchDensity() {
      densityQuery?.removeEventListener("change", updateBrowserZoom);
      densityQuery = window.matchMedia?.(`(resolution: ${window.devicePixelRatio}dppx)`) || null;
      densityQuery?.addEventListener("change", updateBrowserZoom);
    }
    updateBrowserZoom();
    window.addEventListener("resize", updateBrowserZoom);
    window.visualViewport?.addEventListener("resize", updateBrowserZoom);
    // Backstop where the media query does not report the change.
    const densityCheck = window.setInterval(() => { if (Math.abs(Number(window.devicePixelRatio || 1) - lastDpr) > 0.001) updateBrowserZoom(); }, 1000);
    return () => {
      window.clearInterval(densityCheck);
      densityQuery?.removeEventListener("change", updateBrowserZoom);
      window.removeEventListener("resize", updateBrowserZoom);
      window.visualViewport?.removeEventListener("resize", updateBrowserZoom);
    };
  }, [renderMode]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const update = () => {
      const rect = host.getBoundingClientRect();
      const logicalWidth = Math.max(1, rect.width * (renderMode ? 1 : browserZoomFactor));
      const logicalHeight = Math.max(1, rect.height * (renderMode ? 1 : browserZoomFactor));
      setHostSize({ width: logicalWidth, height: logicalHeight });
      const paddingScale = renderMode ? 1 : 0.965;
      const scale = Math.max(0.01, Math.min(logicalWidth / width, logicalHeight / height) * paddingScale);
      onFitScaleChange?.(scale);
      setFit({
        scale,
        left: (logicalWidth - width * scale) / 2,
        top: (logicalHeight - height * scale) / 2,
      });
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(host);
    return () => observer.disconnect();
  }, [browserZoomFactor, height, onFitScaleChange, renderMode, width]);

  useEffect(() => {
    if (renderMode) return;
    const isEditableTarget = isTypingTarget;
    const down = (event: KeyboardEvent) => {
      if (event.code === "Space" && !isEditableTarget(event.target)) {
        event.preventDefault();
        setSpacePanning(true);
        return;
      }
      if (event.key === "Escape") setRotationToolActive(false);
    };
    const up = (event: KeyboardEvent) => {
      if (event.code === "Space") setSpacePanning(false);
    };
    window.addEventListener("keydown", down, true);
    window.addEventListener("keyup", up, true);
    return () => {
      window.removeEventListener("keydown", down, true);
      window.removeEventListener("keyup", up, true);
    };
  }, [renderMode, selectedObjectId]);

  const viewResetSeenRef = useRef(viewResetRevision);
  useEffect(() => {
    // Only a real Fit/reset (revision changed) clears the pan; mount, and Strict Mode's second run, do not.
    if (viewResetSeenRef.current === viewResetRevision) return;
    viewResetSeenRef.current = viewResetRevision;
    setPan({ x: 0, y: 0 });
    // Fit in Window also sets zoom back to 1 in the same click. Mark that zoom as already
    // applied, so the zoom-anchor effect below doesn't move the stage off-centre again.
    previousZoomRef.current = clampZoom(Number(zoom || 1));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewResetRevision]);

  // Remember the zoomed-in view (debounced) so a page refresh comes back to the same place.
  useEffect(() => {
    if (!viewStorageKey || renderMode) return;
    const timer = window.setTimeout(() => {
      try { window.localStorage.setItem(viewStorageKey, JSON.stringify({ zoom: Number(zoom || 1), panX: pan.x, panY: pan.y })); } catch { /* not persisted */ }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [viewStorageKey, renderMode, zoom, pan.x, pan.y]);

  useEffect(() => {
    if (!selectedObjectId) setRotationToolActive(false);
  }, [selectedObjectId]);

  const editorZoom = renderMode ? 1 : clampZoom(Number(zoom || 1));
  const effectiveScale = Math.max(0.001, fit.scale * editorZoom);
  if (viewCenterRef) viewCenterRef.current = () => ({ x: (hostSize.width / 2 - fit.left - pan.x) / effectiveScale, y: (hostSize.height / 2 - fit.top - pan.y) / effectiveScale });
  // A layer's artwork box (the box the selection hugs) in its own unrotated stage px, relative to its
  // position. Characters: their measured artwork; text and props: the element, scaled.
  if (layerGeometryRef) layerGeometryRef.current = (objectId: string) => {
    const object = objects.find((item) => item.id === objectId);
    if (!object || (object.type === "background" && !object.placed) || object.type === "audio" || object.type === "empty") return null;
    const stretch = stretchNow(object);
    if (object.type === "character") {
      const sourceWidth = Math.max(1, Number(object.sourceWidth || 1920));
      const sourceHeight = Math.max(1, Number(object.sourceHeight || 1920));
      const kx = Math.max(0.02, Number(object.scale || 1)) * stretch.x, ky = Math.max(0.02, Number(object.scale || 1)) * stretch.y;
      const visual = getCharacterVisualBounds(object);
      return { left: (visual.x - sourceWidth / 2) * kx, top: (visual.y - sourceHeight / 2) * ky, width: visual.width * kx, height: visual.height * ky };
    }
    const element = hostRef.current?.querySelector<HTMLElement>(`[data-editor-object-id="${CSS.escape(objectId)}"]`);
    if (!element) return null;
    const kx = Number(object.scale || 1) * stretch.x, ky = Number(object.scale || 1) * stretch.y;
    return { left: (-element.offsetWidth / 2) * kx, top: (-element.offsetHeight / 2) * ky, width: element.offsetWidth * kx, height: element.offsetHeight * ky };
  };
  // Text being typed: filled once when editing starts (then left to the browser), focused, with the
  // caret where the text was clicked (else at the end).
  const textEditRef = useRef<HTMLSpanElement | null>(null);
  useLayoutEffect(() => {
    const element = textEditRef.current;
    if (!editingText || !element) return;
    const object = objects.find((item) => item.id === editingText.id);
    element.textContent = object?.text ?? "";
    element.focus({ preventScroll: true });
    const selection = window.getSelection();
    if (!selection) return;
    const range = editingText.clientX != null && editingText.clientY != null
      ? (document as Document & { caretRangeFromPoint?: (x: number, y: number) => Range | null }).caretRangeFromPoint?.(editingText.clientX, editingText.clientY)
      : null;
    const caret = range && element.contains(range.startContainer) ? range : document.createRange();
    if (caret !== range) { caret.selectNodeContents(element); caret.collapse(false); }
    selection.removeAllRanges();
    selection.addRange(caret);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editingText?.id, editingText?.nonce]);
  if (textSizeRef) textSizeRef.current = (objectId: string) => {
    const element = hostRef.current?.querySelector<HTMLElement>(`.cb-stage-text[data-editor-object-id="${CSS.escape(objectId)}"]`);
    return element ? { width: element.offsetWidth, height: element.offsetHeight } : null;
  };
  const showTransparencyGrid = transparencyGrid && !renderMode;
  const gridScreenScale = Math.max(0.001, effectiveScale / Math.max(0.001, browserZoomFactor));

  // ---- Stage C3a: the one scene engine (lib/scene) paints the canvas, the same picture the MP4 export draws.
  // The editor's own elements stay in place, invisible, so every click, handle and drag works as before; a drag's preview is
  // handed to the engine (showLive). What the engine cannot draw yet (a character only its Animate player draws, a picture still
  // loading) and what something else draws for now (text being typed, a pose open in place, part editing on the scene) keep the
  // editor's own picture. Switch off with ?cbengine=0 or localStorage "cb-engine" = "off".
  const [engineAllowed, setEngineAllowed] = useState(true);
  useEffect(() => {
    try { if (new URLSearchParams(window.location.search).get("cbengine") === "0" || window.localStorage.getItem("cb-engine") === "off") setEngineAllowed(false); } catch { /* storage closed */ }
  }, []);
  const engineOn = engineAllowed && !renderMode;
  const engineCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [engineDrawn, setEngineDrawn] = useState<ReadonlySet<string>>(new Set());
  const [engineBlocked, setEngineBlocked] = useState<ReadonlySet<string>>(new Set());
  const engineLiveRef = useRef(new Map<string, LivePatch>());
  const engineDirtyRef = useRef(true);
  const engineFrameRef = useRef(0);
  const enginePressedRef = useRef(false);
  const engineDrawRef = useRef<() => void>(() => undefined);
  // Multi-core steps 2-4: frame workers (lib/scene/framePool.ts), for scenes heavy enough to need them. Off with ?cbpool=0 or
  // localStorage "cb-pool" = "off"; ?cbpool=1 uses them for any scene (checks).
  const framePoolRef = useRef<FramePool | null>(null);
  const poolModeRef = useRef<"auto" | "off" | "on">("auto");
  /** The page's own drawing time per frame (a running average): the workers are started when it is a good part of a frame. */
  const drawMsRef = useRef(0);
  const poolIdleRef = useRef(0);
  /** The page's drawing time when workers last fell behind playback (FramePool.struggling): tried again only for a lighter scene. */
  const poolGaveUpRef = useRef(0);
  const poolStartMsRef = useRef(0);
  useEffect(() => {
    try {
      const asked = new URLSearchParams(window.location.search).get("cbpool");
      poolModeRef.current = asked === "0" || window.localStorage.getItem("cb-pool") === "off" ? "off" : asked === "1" ? "on" : "auto";
    } catch { /* storage closed */ }
    return () => { window.clearTimeout(poolIdleRef.current); framePoolRef.current?.dispose(); framePoolRef.current = null; };
  }, []);
  const framePool = () => {
    const mode = poolModeRef.current;
    if (mode === "off" || typeof Worker === "undefined" || typeof OffscreenCanvas === "undefined") return null;
    if (!framePoolRef.current) {
      // A light scene draws at once; the workers pay off when drawing takes a good part of a 60 Hz screen frame.
      if (mode === "auto" && drawMsRef.current < 6) return null;
      if (poolGaveUpRef.current && drawMsRef.current > poolGaveUpRef.current * 0.6) return null;
      poolGaveUpRef.current = 0;
      poolStartMsRef.current = drawMsRef.current;
      framePoolRef.current = new FramePool();
      (window as unknown as { __CBS_POOL__?: FramePool }).__CBS_POOL__ = framePoolRef.current;
    }
    return framePoolRef.current;
  };
  const scheduleEngineDraw = useCallback(() => {
    engineDirtyRef.current = true;
    if (!engineFrameRef.current) engineFrameRef.current = window.requestAnimationFrame(() => { engineFrameRef.current = 0; engineDrawRef.current(); });
  }, []);
  /** A drag's preview (what the editor writes onto the element's style), drawn by the engine until the edit is saved. */
  const showLive = (id: string, transform: LivePatch["transform"]) => {
    if (!engineRef.current) return;
    const current = engineLiveRef.current.get(id);
    engineLiveRef.current.set(id, { ...current, transform: { ...current?.transform, ...transform } });
    scheduleEngineDraw();
  };
  /** A part gesture's edits (drag, turn, scale, skew, pivot), drawn by the engine until the edit is saved (Stage C4b). */
  const showLiveParts = (id: string, partEdits: Record<string, PartEdit>) => {
    if (!engineRef.current) return;
    engineLiveRef.current.set(id, { ...engineLiveRef.current.get(id), partEdits });
    scheduleEngineDraw();
  };
  // A layout effect, so the engine exists before the one below hands it the scene.
  useLayoutEffect(() => {
    if (!engineOn) return;
    const engine = new LiveScene(() => { setEngineDrawn(engine.drawn); setEngineBlocked(engine.blocked); scheduleEngineDraw(); });
    engineRef.current = engine;
    const w = window as unknown as { __CBS_ENGINE__?: unknown; __CBS_ENGINE_REDRAW__?: () => void };
    w.__CBS_ENGINE__ = engine;
    w.__CBS_ENGINE_REDRAW__ = scheduleEngineDraw; // for checks (tools/stage-c): draw the stage again as it is
    // A press ends: previews not followed by a saved edit (a click that moved nothing) are dropped.
    const down = () => { enginePressedRef.current = true; };
    let timer = 0;
    const up = () => {
      enginePressedRef.current = false;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => { if (!enginePressedRef.current && engineLiveRef.current.size) { engineLiveRef.current.clear(); scheduleEngineDraw(); } }, 300);
    };
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("pointerup", up, true);
    window.addEventListener("pointercancel", up, true);
    return () => {
      engine.dispose();
      engineRef.current = null;
      window.clearTimeout(poolIdleRef.current);
      framePoolRef.current?.dispose();
      framePoolRef.current = null;
      if (w.__CBS_ENGINE__ === engine) { delete w.__CBS_ENGINE__; delete w.__CBS_ENGINE_REDRAW__; }
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("pointerup", up, true);
      window.removeEventListener("pointercancel", up, true);
      window.clearTimeout(timer);
      setEngineDrawn(new Set());
    };
  }, [engineOn, scheduleEngineDraw]);
  // Every edit: the engine takes the scene as it is now (loading only what changed); a saved edit replaces its preview.
  useLayoutEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.setData(data);
    setEngineDrawn(engine.drawn);
    if (!enginePressedRef.current) engineLiveRef.current.clear();
    scheduleEngineDraw();
  }, [data, engineOn, scheduleEngineDraw]);
  /**
   * Stage C4b: whether the engine's native drawing answers part editing for this character (and the engine keeps drawing it while its
   * parts are edited): a named rig the engine draws. Inside a part (pieces, drawn shapes) only once the export's shape names are read
   * (prepareNesting, started when the character is selected); until then, or when they cannot be read, its Animate player answers.
   */
  const nativePartsFor = (object: EditorObject): NativeCharacter | null => {
    if (!engineOn || renderMode || object.type !== "character" || !engineDrawn.has(object.id)) return null;
    if (symbolView && symbolView.objectId === object.id) return null;
    const handle = engineRef.current?.prepared.characters.get(object.id)?.handle;
    if (!handle?.parts()) return null;
    const inside = object.id === selectedObjectId && (characterPartEntered || (activeCharacterPart && partMembers(activeCharacterPart).some((key) => key.includes("/"))));
    if (inside && (!handle.canNest() || !partMembers(activeCharacterPart || "").every((key) => handle.partLabel(key) != null))) return null;
    return handle;
  };
  partsNativeRef.current = nativePartsFor;
  // A selected named rig drawn by the engine reads its export's shape names (once per file, in the background), so going into its parts
  // needs no Animate player either.
  const [nestReadyTick, setNestReadyTick] = useState(0);
  useEffect(() => {
    if (!engineOn || renderMode || !selectedObjectId || !engineDrawn.has(selectedObjectId)) return;
    const handle = engineRef.current?.prepared.characters.get(selectedObjectId)?.handle;
    if (!handle?.parts() || handle.canNest()) return;
    let live = true;
    void handle.prepareNesting().then((ok) => { if (live && ok) setNestReadyTick((n) => n + 1); });
    return () => { live = false; };
  }, [engineOn, renderMode, selectedObjectId, engineDrawn]);
  /** The character's box on screen (what the native answers are 0..1 of; the player's frame box when there is no margin). */
  const characterBoxOf = (objectId: string) => hostRef.current?.querySelector<HTMLElement>(`.cb-stage-character[data-editor-object-id="${CSS.escape(objectId)}"]`)?.getBoundingClientRect();
  /** A part's unedited box (0..1); several parts: the box around them where they are drawn now (their saved moves included), as the player. */
  const nativePartBounds = (handle: NativeCharacter, object: EditorObject, key: string) => {
    if (!isMultiPartKey(key)) return handle.partBounds(key);
    const stage = handle.stageSize() || { width: BOX_W, height: BOX_H }, saved = resolvePartOverridesAtTime(object, playhead);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const member of partMembers(key)) {
      const b = handle.partBounds(member);
      if (!b) continue;
      const dx = Number(saved[member]?.offsetX || 0) / stage.width, dy = Number(saved[member]?.offsetY || 0) / stage.height;
      x0 = Math.min(x0, b.x + dx); y0 = Math.min(y0, b.y + dy); x1 = Math.max(x1, b.x + dx + b.width); y1 = Math.max(y1, b.y + dy + b.height);
    }
    return x1 > x0 ? { x: x0, y: y0, width: Math.max(0.001, x1 - x0), height: Math.max(0.001, y1 - y0) } : null;
  };
  partFrameRef.current = (objectId: string) => {
    const object = objects.find((item) => item.id === objectId);
    const handle = object ? nativePartsFor(object) : null;
    if (!object || !handle) return frameRefs.current.get(objectId);
    const stage = handle.stageSize() || { width: BOX_W, height: BOX_H };
    const labelOf = (key: string) => (isMultiPartKey(key) ? `${partMembers(key).length} parts` : handle.partLabel(key) ?? key);
    const found = (key: string) => ({ key, label: labelOf(key), bounds: nativePartBounds(handle, object, key) ?? undefined });
    const saved = (key: string, given?: object) => (given || resolvePartOverridesAtTime(object, playhead)[key] || {}) as PartEdit;
    const player = {
      cbPartAt: (x: number, y: number) => { const key = handle.partAt(x, y, 2 / Math.max(stage.width, stage.height)); return key ? found(key) : null; },
      cbSubPartAt: (parentKey: string, x: number, y: number, current: string, add: boolean) => {
        const sub = handle.subPartAt(parentKey, x, y, current, add);
        return sub?.key ? { ...sub, label: labelOf(sub.key) } : sub;
      },
      cbPartBoundsOf: (key: string) => (partMembers(key).every((member) => handle.partLabel(member) != null) ? found(key) : null),
      cbPartsInRect: (container: string, x0: number, y0: number, x1: number, y1: number) => handle.partsInRect(x0, y0, x1, y1, container || undefined) ?? [],
      cbAnyPartAt: (x: number, y: number, tol: number) => handle.partAt(x, y, tol),
      cbPartHitTest: (key: string, x: number, y: number) => partMembers(key).some((member) => handle.partHitTest(member, x, y)),
      cbPartPivotAt: (key: string, x: number, y: number, reset: boolean, given?: object) => { const b = nativePartBounds(handle, object, key); return b ? nativePivotAt(b, stage, saved(key, given), x, y, reset) : null; },
      cbPartSkewAt: (key: string, edge: string, x0: number, y0: number, x1: number, y1: number, given?: object) => { const b = nativePartBounds(handle, object, key); return b ? nativeSkewAt(b, stage, saved(key, given), edge, x0, y0, x1, y1) : null; },
    };
    return { getBoundingClientRect: () => characterBoxOf(objectId) ?? new DOMRect(), dataset: {}, contentWindow: player } as unknown as HTMLIFrameElement;
  };
  // For the browser tests (tools/stage-c): the part questions as part editing asks them (native, or the player).
  if (typeof window !== "undefined") (window as unknown as { __CBS_PART_FRAME__?: unknown }).__CBS_PART_FRAME__ = partFrameRef.current;
  nativePartPickRef.current = (object, clientX, clientY, viaDoubleClick) => {
    const handle = nativePartsFor(object), rect = characterBoxOf(object.id);
    if (!handle || !rect || rect.width <= 0 || rect.height <= 0) return false;
    const stage = handle.stageSize() || { width: BOX_W, height: BOX_H };
    const key = handle.partAt(clamp((clientX - rect.left) / rect.width, 0, 1), clamp((clientY - rect.top) / rect.height, 0, 1), 2 / Math.max(stage.width, stage.height));
    if (!key) return true; // nothing there: as the player, nothing is picked
    const bounds = handle.partBounds(key);
    if (bounds) rememberPartBounds(object.id, bounds, "source", key);
    pickCharacterPart(object.id, key, viaDoubleClick);
    return true;
  };
  nativePartDragRef.current = (event, object) => {
    const handle = nativePartsFor(object), rect = characterBoxOf(object.id), key = activeCharacterPart;
    if (!handle || !key || !rect || rect.width <= 0 || rect.height <= 0) return false;
    event.preventDefault();
    event.stopPropagation();
    const stage = handle.stageSize() || { width: BOX_W, height: BOX_H };
    const pointerId = event.pointerId, captureTarget = event.currentTarget;
    captureTarget.setPointerCapture?.(pointerId);
    const at = (clientX: number, clientY: number) => ({ x: (clientX - rect.left) / rect.width, y: (clientY - rect.top) / rect.height });
    const saved = resolvePartOverridesAtTime(object, playhead), multi = isMultiPartKey(key), members = partMembers(key);
    const bounds = nativePartBounds(handle, object, key) ?? undefined;
    let start: { x: number; y: number } | null = null;
    // The player's drag: the part keeps its turn, scale and flip and moves by the pointer (several parts each by the same amount).
    const show = (dx: number, dy: number) => {
      const edits: Record<string, PartEdit> = { ...(saved as Record<string, PartEdit>) };
      for (const member of members) edits[member] = { ...(object.partOverrides?.[member] || {}), ...(saved[member] || {}), offsetX: Number(saved[member]?.offsetX || 0) + dx, offsetY: Number(saved[member]?.offsetY || 0) + dy } as PartEdit;
      showLiveParts(object.id, edits);
      const shown = multi ? { offsetX: dx, offsetY: dy } : { offsetX: Number(saved[key]?.offsetX || 0) + dx, offsetY: Number(saved[key]?.offsetY || 0) + dy };
      if (bounds) rememberPartBounds(object.id, bounds, "source", key);
      setPreviewPartOverrides((state) => ({ ...state, [object.id]: { ...(state[object.id] || {}), [key]: { ...(state[object.id]?.[key] || {}), ...shown } } }));
      return shown;
    };
    const hold = holdToMove(event.clientX, event.clientY, captureTarget.closest<HTMLElement>(".cb-character-part-hitbox") || captureTarget, (x, y) => { start = at(x, y); });
    const move = (moveEvent: PointerEvent) => {
      if (moveEvent.pointerId !== pointerId || !hold.move(moveEvent) || !start) return;
      const p = at(moveEvent.clientX, moveEvent.clientY);
      show((p.x - start.x) * stage.width, (p.y - start.y) * stage.height);
    };
    const up = (upEvent: PointerEvent) => {
      if (upEvent.pointerId !== pointerId) return;
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      try { captureTarget.releasePointerCapture?.(pointerId); } catch { /* ignore */ }
      if (!hold.end() || !start) return;
      const p = at(upEvent.clientX, upEvent.clientY);
      const shown = show((p.x - start.x) * stage.width, (p.y - start.y) * stage.height);
      // As the player's PART_DRAG_END: the move is saved (a group's shared move is added to each of its parts).
      setPreviewPartOverrides((state) => ({ ...state, [object.id]: { ...(state[object.id] || {}), [key]: {} } }));
      onSelect(object.id);
      onActiveCharacterPart?.(key);
      onMoveCharacterPart?.(object.id, key, shown.offsetX, shown.offsetY);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    return true;
  };
  // What the editor's own elements still draw (see above): the engine leaves these out.
  const engineSkip = new Set<string>();
  if (engineOn) for (const object of objects) {
    if (object.type !== "character" && object.type !== "text") continue;
    if (object.type === "text" && editingText?.id === object.id) engineSkip.add(object.id);
    if (object.type !== "character") continue;
    if (posePainter?.objectId === object.id) continue;
    if (symbolView && symbolView.objectId === object.id && !nativeOpeningFor(object)) engineSkip.add(object.id);
    else if (object.id === selectedObjectId && (activeCharacterPart || characterIsolated) && !nativePartsFor(object)) engineSkip.add(object.id);
    else if (nativeStandsDown(object) && !nativePartsFor(object)) engineSkip.add(object.id);
  }
  const engineSkipKey = [...engineSkip].join(",");
  /** Whether the engine draws this element in place of the editor's own picture of it. */
  const enginePaints = (object: EditorObject) => engineOn && engineDrawn.has(object.id) && !engineSkip.has(object.id);
  // A named rig drawn by the engine lists its parts itself (Stage C4b): no Animate player is loaded just to list them. Only a character
  // with no list yet gets one (a list its player made stays as it is).
  useEffect(() => {
    if (!onCharacterPartsReady || renderMode) return;
    for (const id of engineDrawn) {
      const object = objects.find((item) => item.id === id);
      if (!object || object.type !== "character" || object.sourceParts?.length) continue;
      const parts = engineRef.current?.prepared.characters.get(id)?.handle.parts();
      if (parts && parts.length >= 2) onCharacterPartsReady(id, parts.map((part) => ({ key: part.key, label: part.label, thumb: "" })), true);
    }
  }, [engineDrawn, objects, onCharacterPartsReady, renderMode]);
  // Snapshots with the engine (Stage C3): the character's last picture is shown while the engine loads it after a reload (the snapshot
  // above), and the engine's picture is the one saved, the player and the native canvas no longer drawing it. Once the engine has drawn
  // a character its snapshot is done with (it would otherwise come back over the player or the pose editor when those take over).
  useEffect(() => {
    if (!engineDrawn.size) return;
    setSnapshotSettled((current) => ([...engineDrawn].every((id) => current.has(id)) ? current : new Set([...current, ...engineDrawn])));
  }, [engineDrawn]);
  const engineSnapshotKeys = useRef(new Map<string, string>());
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine || !canSnapshot) return;
    const timer = window.setTimeout(() => {
      for (const object of characterObjects) {
        const key = snapshotKeyOf(object);
        const entry = engine.prepared.characters.get(object.id);
        if (!key || !entry || !engine.drawn.has(object.id) || engineSkip.has(object.id) || posePainter?.objectId === object.id || engineSnapshotKeys.current.get(object.id) === key) continue;
        try {
          // Frame 0 as the engine draws it, cut to its ink (which can reach past the box), at most 1000 px on its longer side.
          const seekMs = resolveSourceSeekMs(object, 0);
          const ink = entry.handle.extent(seekMs, entry.fit);
          if (!ink) continue;
          const pad = 0.01, x0 = ink.x0 - pad, y0 = ink.y0 - pad, x1 = ink.x1 + pad, y1 = ink.y1 + pad;
          const w = (x1 - x0) * BOX_W, h = (y1 - y0) * BOX_H;
          const scale = Math.min(2, 1000 / Math.max(w, h));
          const canvas = document.createElement("canvas");
          canvas.width = Math.max(1, Math.round(w * scale)); canvas.height = Math.max(1, Math.round(h * scale));
          const ctx = canvas.getContext("2d");
          if (!ctx) continue;
          entry.handle.drawInto(ctx, new DOMMatrix().scale(canvas.width / w, canvas.height / h).translate(-x0 * BOX_W, -y0 * BOX_H), seekMs, entry.fit);
          engineSnapshotKeys.current.set(object.id, key);
          void writeSnapshot(object.id, key, canvas.toDataURL("image/png"), { x: x0, y: y0, width: x1 - x0, height: y1 - y0 });
        } catch { /* a drawing that cannot be read is skipped */ }
      }
    }, 900);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snapshotWatch, canSnapshot, engineDrawn, engineSkipKey]);
  // A character's Animate player loads only when something needs it (Stage C3b): the engine draws, picks and measures characters.
  // It is wanted for the selected character (its menus, part editing, the older pose view), a character the engine cannot draw, one
  // whose parts were never listed (the player lists them), or when a tool asks for it; once loaded it stays.
  const [playersWanted, setPlayersWanted] = useState<ReadonlySet<string>>(() => new Set());
  const wantPlayer = useCallback((id: string) => setPlayersWanted((current) => (current.has(id) ? current : new Set([...current, id]))), []);
  useEffect(() => {
    for (const id of selectedIds) {
      if (!objects.some((item) => item.id === id && item.type === "character")) continue;
      // A named rig the engine draws answers its parts itself (Stage C4b): selecting it loads no player.
      if (engineOn && !renderMode && engineDrawn.has(id) && engineRef.current?.prepared.characters.get(id)?.handle.parts()) continue;
      wantPlayer(id);
    }
    // The older pose view (a character with no Animate file the native editor reads) is drawn by the player. A native pose (Stage C4d-1)
    // needs none: the engine keeps drawing the character while the pose is checked and opened, then the pose editor draws it.
    if (symbolView && !symbolView.native && symbolView.nativeState !== "checking") wantPlayer(symbolView.objectId);
  }, [selectedIds, symbolView, objects, wantPlayer, engineOn, renderMode, engineDrawn]);
  // Part editing the engine cannot answer (inside a part before the export's shape names are read, a guessed rig): the player is loaded.
  const partsNeedPlayer = Boolean(selectedObjectId && (activeCharacterPart || characterIsolated) && (() => {
    const object = objects.find((item) => item.id === selectedObjectId);
    return object?.type === "character" && !nativePartsFor(object);
  })());
  useEffect(() => { if (partsNeedPlayer && selectedObjectId) wantPlayer(selectedObjectId); }, [partsNeedPlayer, selectedObjectId, wantPlayer]);
  const playerMounted = (object: EditorObject) => !engineOn || playersWanted.has(object.id) || !object.sourceParts?.length
    || engineBlocked.has(object.id);
  // The part gone into (or the part a selected piece sits in) keeps full strength, the rest of the character washed out: what the player
  // shows with CHARACTER_EDITS.focusPart, drawn by the engine when it answers the parts.
  const engineFocus = (() => {
    const object = !renderMode && selectedObjectId && activeCharacterPart ? objects.find((item) => item.id === selectedObjectId) : undefined;
    if (!object || !activeCharacterPart || !nativePartsFor(object)) return null;
    const parents = Array.from(new Set(partMembers(activeCharacterPart).map(parentPartKey)));
    const key = characterPartEntered ? activeCharacterPart : parents.length === 1 ? parents[0] : "";
    return key ? { id: object.id, key } : null;
  })();
  void nestReadyTick;
  // Animate: the playhead may stand past the scene's last frame (a click there); those frames are empty, so nothing is drawn.
  const sceneLastFrame = sceneSeconds != null && !renderMode ? Math.max(0, Math.ceil(sceneSeconds * sceneFps - 1e-6) - 1) : Infinity;
  const showsAt = (object: EditorObject, seconds: number) => Math.floor(seconds * sceneFps + 1e-4) <= sceneLastFrame && inLayerSpan(object, seconds);
  const showsAtRef = useRef(showsAt);
  showsAtRef.current = showsAt;
  const engineState = { focus: engineFocus, playhead, left: fit.left + pan.x, top: fit.top + pan.y, scale: effectiveScale, hostWidth: hostSize.width, hostHeight: hostSize.height,
    browserZoomFactor, grid: showTransparencyGrid, skip: engineSkip, isolating, inFocus, penLive, stage: { width, height },
    onion: onionSkin && !isPlaying ? onionSkin : null, pose: engineOn ? posePainter : null, data };
  const engineStateRef = useRef(engineState);
  engineStateRef.current = engineState;
  engineDrawRef.current = () => {
    const canvas = engineCanvasRef.current, engine = engineRef.current;
    if (!canvas || !engine || !engineDirtyRef.current) return;
    engineDirtyRef.current = false;
    const s = engineStateRef.current;
    // Canvas pixels per host pixel: the screen's sharpness (the host is already counter-scaled for the browser's own zoom).
    const ratio = Math.max(0.25, (window.devicePixelRatio || 1) / Math.max(0.001, s.browserZoomFactor));
    const cw = Math.max(1, Math.round(s.hostWidth * ratio)), ch = Math.max(1, Math.round(s.hostHeight * ratio));
    if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    let live: ReadonlyMap<string, LivePatch> = engineLiveRef.current;
    if (s.penLive) {
      const merged = new Map(live);
      for (const [id, paths] of Object.entries(s.penLive)) merged.set(id, { ...merged.get(id), paths });
      live = merged;
    }
    if (s.focus) {
      const merged = new Map(live);
      merged.set(s.focus.id, { ...merged.get(s.focus.id), focus: s.focus.key });
      live = merged;
    }
    const started = performance.now();
    const base = new DOMMatrix([s.scale * ratio, 0, 0, s.scale * ratio, s.left * ratio, s.top * ratio]);
    const onion = s.onion, pose = s.pose;
    // The scene's onion skins leave out the open pose (its own frames' skins are drawn inside it).
    const onionSkip = pose ? new Set([...s.skip, pose.objectId]) : s.skip;
    // Playing on the clock: the time is the clock's (the editor's playhead stands still until playback stops).
    const playing = Boolean(playClock?.live());
    const seconds = playing ? playClock!.get() : s.playhead;
    // Multi-core: the frame as a worker drew it, when the picture is the scene's own (nothing being edited, faded or drawn over) and
    // the engine draws all of it; else the page draws it, as before.
    const view: FrameView = { width: cw, height: ch, base: [base.a, base.b, base.c, base.d, base.e, base.f], fillStage: !s.grid, stage: s.stage };
    const frame = Math.round(seconds * sceneFps);
    const plain = !onion && !pose && !s.focus && !s.isolating && !s.penLive && live.size === 0 && Math.abs(frame / sceneFps - seconds) < 1e-9
      && Boolean(engineCoversNow());
    let pool = plain ? framePool() : null;
    if (pool?.struggling) {
      // The workers fell behind playback: the page draws again by itself (their canvases let go), as for a light scene.
      poolGaveUpRef.current = Math.max(1, poolStartMsRef.current);
      pool.dispose();
      framePoolRef.current = null;
      pool = null;
    }
    if (pool && engine.loading === 0) pool.sync(s.data, sceneFps, engine.prepared.images);
    const finished = pool?.take(frame, view, s.data, playing);
    if (finished === "wait") pool!.stats.waited += 1;
    else if (finished) {
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, cw, ch);
      ctx.drawImage(finished, 0, 0);
      ctx.restore();
      pool!.stats.fromWorkers += 1;
    } else drawSceneWith(ctx, engine.prepared, s.stage, {
      seconds,
      shows: (element) => showsAtRef.current(element.source, seconds),
      base,
      under: onion ? (under) => drawOnionSkin(under, engine.prepared, s.stage, onion, { base, skip: onionSkip, line: 1.25 * ratio }) : undefined,
      hideHidden: true,
      fillStage: !s.grid,
      skip: s.skip,
      faded: (element) => s.isolating && (!element || !s.inFocus(element.source)),
      live,
      drawOver: pose ? new Map([[pose.objectId, pose.paint]]) : undefined,
    });
    const ms = performance.now() - started;
    (window as unknown as { __CBS_ENGINE_MS__?: number }).__CBS_ENGINE_MS__ = ms;
    if (!finished) {
      drawMsRef.current = drawMsRef.current ? drawMsRef.current * 0.7 + ms * 0.3 : ms;
      if (pool) pool.stats.drawnHere += 1;
    }
    // The frames after this one, drawn by the workers: while playing, ahead of the playhead; when the editor rests, from the playhead
    // on (so playback starts on finished frames).
    window.clearTimeout(poolIdleRef.current);
    if (pool && playing) pool.ahead(frame + 1, view, playClock!.span(), sceneFps, true);
    else if (pool && playClock) poolIdleRef.current = window.setTimeout(() => { if (!playClock.live()) pool.ahead(frame, view, playClock.span(), sceneFps, false); }, 400);
  };
  // Anything the picture depends on changed: draw again (once per screen frame at most).
  const engineKey = `${playhead}|${engineState.left}|${engineState.top}|${effectiveScale}|${hostSize.width}x${hostSize.height}|${browserZoomFactor}|${showTransparencyGrid}|${engineSkipKey}|${isolateFocusId}|${enteredObjectGroup}|${width}x${height}|${engineFocus ? `${engineFocus.id}:${engineFocus.key}` : ""}|${engineState.onion?.key ?? ""}|${engineState.pose?.objectId ?? ""}`;
  useLayoutEffect(() => { if (engineOn) scheduleEngineDraw(); }, [engineOn, engineKey, penLive, scheduleEngineDraw]);
  useEffect(() => () => { if (engineFrameRef.current) window.cancelAnimationFrame(engineFrameRef.current); engineFrameRef.current = 0; }, []);
  // Playing on the clock: each new frame is drawn straight away, with no render of the editor.
  useEffect(() => playClock?.subscribe(() => { if (playClock.live()) scheduleEngineDraw(); }), [playClock, scheduleEngineDraw]);
  // Playback may run on the clock alone only when the engine draws all there is: nothing still loading, nothing left to the editor's
  // own elements or an Animate player, no pose open in place or older pose view.
  function engineCoversNow() {
    const engine = engineRef.current;
    if (!engineOn || !engine || engine.loading > 0 || engineSkip.size > 0 || posePainter || symbolView || engine.blocked.size > 0) return false;
    for (const layer of engine.prepared.doc.layers) for (const span of layer.spans) for (const element of span.elements) {
      if (element.k !== "audio" && element.k !== "empty" && !engine.drawn.has(element.id)) return false;
    }
    return true;
  }
  if (engineCoversRef) engineCoversRef.current = engineCoversNow;
  useEffect(() => {
    if (!engineRedrawRef) return;
    engineRedrawRef.current = scheduleEngineDraw;
    return () => { if (engineRedrawRef.current === scheduleEngineDraw) engineRedrawRef.current = null; };
  }, [engineRedrawRef, scheduleEngineDraw]);

  // ---- Stage C3b: clicks pick what is painted (Animate / Illustrator), as the engine draws it: a drawing by its lines and fills, a
  // character by its artwork (4 screen pixels of allowance), text, pictures and props by their box. The editor's own elements keep
  // their handlers (drag, double-click, menus); a press the browser gave to the wrong one (an empty spot in a drawing's box, the
  // see-through part of a character) is handed to the element painted there, or to the empty canvas.
  const PICK_REACH = 4;
  /** The engine's picture as it is on screen now: what to draw it with, and a screen point in its canvas pixels. */
  const engineView = () => {
    const engine = engineRef.current, host = hostRef.current;
    if (!engine || !host) return null;
    const s = engineStateRef.current;
    const rect = host.getBoundingClientRect();
    const ratio = Math.max(0.25, (window.devicePixelRatio || 1) / Math.max(0.001, s.browserZoomFactor));
    let live: ReadonlyMap<string, LivePatch> = engineLiveRef.current;
    if (s.penLive) { const merged = new Map(live); for (const [id, paths] of Object.entries(s.penLive)) merged.set(id, { ...merged.get(id), paths }); live = merged; }
    const options = {
      seconds: s.playhead, shows: (item: { source: EditorObject }) => showsAtRef.current(item.source, s.playhead),
      base: new DOMMatrix([s.scale * ratio, 0, 0, s.scale * ratio, s.left * ratio, s.top * ratio]),
      hideHidden: true, skip: s.skip, live,
    };
    const toCanvas = (clientX: number, clientY: number) => ({ x: (clientX - rect.left) * s.browserZoomFactor * ratio, y: (clientY - rect.top) * s.browserZoomFactor * ratio });
    return { engine, stage: s.stage, zoomFactor: s.browserZoomFactor, options, toCanvas };
  };
  const enginePick = (clientX: number, clientY: number, can: (object: EditorObject) => boolean): EditorObject | null => {
    const view = engineView();
    if (!view) return null;
    const element = pickAt(view.engine.prepared, view.stage, {
      ...view.options, ...view.toCanvas(clientX, clientY), reach: PICK_REACH * (window.devicePixelRatio || 1) / Math.max(0.001, view.zoomFactor),
      can: (item) => can(item.source),
    });
    return element ? objects.find((item) => item.id === element.id) ?? null : null;
  };
  /** Whether other art hides this spot (stage units) of a drawing: something above it in the stack is painted there. */
  const engineCovers = (id: string, at: { x: number; y: number }) => {
    const view = engineOn ? engineView() : null;
    if (!view) return false;
    const spot = view.options.base.transformPoint(new DOMPoint(at.x, at.y));
    const z = objects.findIndex((item) => item.id === id);
    const above = new Set(objects.slice(z + 1).filter(pickable).map((item) => item.id));
    return Boolean(above.size && pickAt(view.engine.prepared, view.stage, { ...view.options, x: spot.x, y: spot.y, reach: 0, ink: true, can: (item) => above.has(item.id) }));
  };
  /** Whether this object paints anything inside the screen rectangle (a marquee over a drawn line). */
  const enginePaintedWithin = (object: EditorObject, left: number, top: number, right: number, bottom: number) => {
    const view = engineView();
    if (!view) return true;
    const a = view.toCanvas(left, top), b = view.toCanvas(right, bottom);
    return paintsWithin(view.engine.prepared, view.stage, { ...view.options, x0: a.x, y0: a.y, x1: b.x, y1: b.y }, object.id);
  };
  /** What a click may pick: shown, unlocked, drawn by the engine; inside a ⌘G group or a character, only what is in focus. */
  const pickable = (object: EditorObject) => (enginePaints(object) || Boolean(object.type === "background" && object.placed)) && !object.locked && !object.hidden && (!isolating || inFocus(object));
  /** Whether this object's own artwork is painted at the point (whatever lies over it). */
  const enginePaintedAt = (object: EditorObject, clientX: number, clientY: number) => Boolean(enginePick(clientX, clientY, (item) => item.id === object.id));
  /** The element a press on this object goes to (its handlers), or null when it has none on screen. */
  const pressElementOf = (object: EditorObject) => {
    const owner = hostRef.current?.querySelector<HTMLElement>(`[data-editor-object-id="${CSS.escape(object.id)}"]`);
    if (!owner) return null;
    return object.type === "character" ? owner.querySelector<HTMLElement>(":scope > .cb-character-tight-hitbox") : owner;
  };
  /** Presses on these are judged by the engine: the empty canvas, and the editor's own (invisible) elements of what it draws, not their handles. */
  const engineJudges = (target: HTMLElement | null) => {
    if (!target) return false;
    if (target === hostRef.current || target.classList.contains("cb-browser-zoom-stable-viewport") || target.classList.contains("cb-stage-world")
      || target.classList.contains("cb-engine-canvas") || target.classList.contains("cb-stage-background")) return true;
    const owner = target.closest<HTMLElement>("[data-editor-object-id]");
    return Boolean(owner?.hasAttribute("data-engine-drawn")) && !target.closest("button, [role=button], .cb-skew-edge, .cb-character-part-hitbox, .cb-stage-text-editing");
  };
  /** Hands a press, double-click or right-click to what is painted under it. True when it was handed on. */
  const redirectToPainted = (event: ReactPointerEvent<HTMLElement> | ReactMouseEvent<HTMLElement>, kind: "pointerdown" | "dblclick" | "contextmenu") => {
    if (!engineOn || renderMode || !event.nativeEvent.isTrusted) return false;
    const target = event.target as HTMLElement;
    if (!engineJudges(target)) return false;
    const picked = enginePick(event.clientX, event.clientY, pickable);
    const owner = target.closest<HTMLElement>("[data-editor-object-id]")?.getAttribute("data-editor-object-id") ?? null;
    if (picked && picked.id === owner) return false;
    const world = hostRef.current?.querySelector<HTMLElement>(".cb-stage-world") ?? null;
    if (!picked && (!owner || target.classList.contains("cb-stage-world"))) return false;
    const destination = picked ? pressElementOf(picked) : world;
    if (!destination || destination === target) return false;
    event.preventDefault();
    event.stopPropagation();
    const init = {
      bubbles: true, cancelable: true, composed: true, detail: event.detail,
      clientX: event.clientX, clientY: event.clientY, screenX: event.screenX, screenY: event.screenY,
      button: event.button, buttons: event.buttons, shiftKey: event.shiftKey, altKey: event.altKey, ctrlKey: event.ctrlKey, metaKey: event.metaKey,
    };
    if (kind === "pointerdown") {
      const pointer = event as ReactPointerEvent<HTMLElement>;
      destination.dispatchEvent(new PointerEvent("pointerdown", { ...init, pointerId: pointer.pointerId, pointerType: pointer.pointerType, isPrimary: pointer.isPrimary }));
    } else destination.dispatchEvent(new MouseEvent(kind, init));
    return true;
  };
  // The hand cursor only over what can be picked (the editor's own boxes are larger than the artwork).
  const [engineOffArt, setEngineOffArt] = useState(false);
  const hoverFrameRef = useRef(0);
  const hoverAt = (event: ReactPointerEvent<HTMLElement>) => {
    if (!engineOn || renderMode || event.buttons || toolMode !== "transform" || penMode || directSelect) { if (engineOffArt) setEngineOffArt(false); return; }
    const { clientX, clientY } = event, target = event.target as HTMLElement;
    if (hoverFrameRef.current) return;
    hoverFrameRef.current = window.requestAnimationFrame(() => {
      hoverFrameRef.current = 0;
      const owner = target.closest<HTMLElement>("[data-editor-object-id]");
      const off = Boolean(owner?.hasAttribute("data-engine-drawn")) && engineJudges(target) && !enginePick(clientX, clientY, pickable);
      setEngineOffArt((now) => (now === off ? now : off));
    });
  };
  const hasDetachedSourcePartEdits = useMemo(() => cameraCharacterObjects.some((object) => {
    const replacements = object.partReplacements || {};
    const hasOverride = Object.entries(object.partOverrides || {}).some(([partKey, override]) => {
      // Replaced parts are rendered by React in the same stage-world coordinate system
      // as the body. Their move/scale/rotation must NOT switch the whole character into
      // the legacy camera renderer, otherwise zooming can split the replacement from the body.
      if (replacements[partKey]?.assetUrl) return false;
      return Math.abs(Number(override.offsetX || 0)) > 0.001
        || Math.abs(Number(override.offsetY || 0)) > 0.001
        || Math.abs(Number(override.rotation || 0)) > 0.001
        || Math.abs(Number(override.scale ?? 1) - 1) > 0.001
        || Math.abs(Number(override.stretchX ?? 1) - 1) > 0.001
        || Math.abs(Number(override.stretchY ?? 1) - 1) > 0.001
        || Boolean(override.flipX);
    });
    const hasPartKeys = Object.entries(object.partKeyframes || {}).some(([partKey, frames]) =>
      !replacements[partKey]?.assetUrl && frames.length > 0
    );
    return hasOverride || hasPartKeys;
  }), [cameraCharacterObjects]);
  // v62: editor zoom itself NEVER changes the character renderer. The body and all
  // replacements remain in one coordinate system while zooming in/out. Camera mode
  // is reserved only for truly detached ORIGINAL source parts that need full-stage travel.
  const useCameraRendering = !renderMode && hasDetachedSourcePartEdits;

  /** Centre of the selection's visible bounding box, in stage coordinates, given the scale the DOM is drawn at. */
  const findSelectionCentre = (drawnScale: number): { x: number; y: number } | null => {
    const hostNode = hostRef.current;
    // Inside a symbol or pose a part is selected while selectedIds is empty, so go by the handles on screen.
    if (!hostNode) return null;
    // .cb-symbol-box is a big frame around the whole character; the visible selection box is the polygon drawn inside it.
    const symbolPolys = Array.from(hostNode.querySelectorAll<SVGPolygonElement>(".cb-symbol-box polygon"));
    const boxes = symbolPolys.length ? (symbolPolys as unknown as HTMLElement[]) : Array.from(hostNode.querySelectorAll<HTMLElement>(".cb-symbol-box"));
    const groups = boxes.length ? [] : Array.from(hostNode.querySelectorAll<HTMLElement>(".cb-group-box"));
    const boxed = boxes.length || groups.length ? [] : Array.from(hostNode.querySelectorAll<HTMLElement>(".cb-transform-box"));
    const picked = boxes.length ? boxes : groups.length ? groups : boxed.length ? boxed
      : Array.from(hostNode.querySelectorAll<HTMLElement>(".cb-character-tight-hitbox.selected, .cb-stage-prop.selected, .cb-stage-text.selected"));
    let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
    for (const node of picked) {
      const r = node.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) continue;
      left = Math.min(left, r.left); top = Math.min(top, r.top); right = Math.max(right, r.right); bottom = Math.max(bottom, r.bottom);
    }
    if (!(Number.isFinite(left) && right > left && bottom > top)) return null;
    const hostRect = hostNode.getBoundingClientRect();
    const hx = ((left + right) / 2 - hostRect.left) * browserZoomFactor;
    const hy = ((top + bottom) / 2 - hostRect.top) * browserZoomFactor;
    return { x: (hx - fit.left - pan.x) / drawnScale, y: (hy - fit.top - pan.y) / drawnScale };
  };

  const selectionAnchorRef = useRef<{ x: number; y: number } | null>(null);
  // After every render (handles settled): remember where the selection's registration point is on the stage.
  useEffect(() => {
    if (renderMode) { selectionAnchorRef.current = null; return; }
    if (Math.abs(previousZoomRef.current - editorZoom) > 0.00001) return; // a zoom step is being applied
    selectionAnchorRef.current = findSelectionCentre(effectiveScale);
  });

  // Toolbar +/- zoom keeps the current viewport center stable instead of scaling
  // everything away from the top-left corner. Mouse-wheel zoom has its own cursor anchor.
  // A layout effect: the corrected pan renders before the browser paints, so a zoom step never
  // shows one frame of the new zoom at the old position (Cmd +/- made the stage jump).
  useLayoutEffect(() => {
    if (renderMode) return;
    const previousZoom = previousZoomRef.current;
    if (Math.abs(previousZoom - editorZoom) < 0.00001) return;
    if (wheelZoomTargetRef.current != null && Math.abs(wheelZoomTargetRef.current - editorZoom) < 0.00001) {
      wheelZoomTargetRef.current = null;
      previousZoomRef.current = editorZoom;
      return;
    }
    const oldScale = Math.max(0.001, fit.scale * previousZoom);
    const newScale = Math.max(0.001, fit.scale * editorZoom);
    const selectedAnchor = objects.find((item) => item.id === selectedObjectId && (item.type !== "background" || item.placed) && item.type !== "audio") || null;
    // Like Animate: zoom about the centre of what is selected (its visible box on screen), so the
    // selection stays put while everything else grows or shrinks. The DOM already shows the new
    // scale at the old pan, so the box's centre maps back to the stage with the new scale.
    // The handles are positioned by later effects, so the DOM can still be at the old zoom here: use the anchor
    // recorded while the view was settled (stage coordinates, so it does not depend on zoom or pan).
    const selectionCentre = selectionAnchorRef.current ?? findSelectionCentre(newScale);
    if (selectionCentre) {
      // Animate: with a selection, every zoom step puts it in the middle of the canvas.
      setPan({
        x: hostSize.width / 2 - fit.left - selectionCentre.x * newScale,
        y: hostSize.height / 2 - fit.top - selectionCentre.y * newScale,
      });
      zoomPanPendingRef.current = true;
    } else if (selectedAnchor) {
      const anchor = resolveObjectTransformAtTime(selectedAnchor, playhead);
      const screenX = fit.left + pan.x + anchor.x * oldScale;
      const screenY = fit.top + pan.y + anchor.y * oldScale;
      setPan({
        x: screenX - fit.left - anchor.x * newScale,
        y: screenY - fit.top - anchor.y * newScale,
      });
      zoomPanPendingRef.current = true;
    } else {
      const centerX = hostSize.width / 2;
      const centerY = hostSize.height / 2;
      const worldX = (centerX - fit.left - pan.x) / oldScale;
      const worldY = (centerY - fit.top - pan.y) / oldScale;
      setPan({
        x: centerX - fit.left - worldX * newScale,
        y: centerY - fit.top - worldY * newScale,
      });
      zoomPanPendingRef.current = true;
    }
    previousZoomRef.current = editorZoom;
  }, [editorZoom, fit.left, fit.scale, fit.top, hostSize.height, hostSize.width, objects, pan.x, pan.y, playhead, renderMode, selectedObjectId, selectedIds, browserZoomFactor]);

  const handleWheel = (event: ReactWheelEvent<HTMLDivElement>) => {
    if (renderMode || !onZoomChange) return;
    event.preventDefault();
    const host = hostRef.current;
    if (!host) return;
    const rect = host.getBoundingClientRect();
    const pointerCompensation = renderMode ? 1 : browserZoomFactor;
    const mouseX = (event.clientX - rect.left) * pointerCompensation;
    const mouseY = (event.clientY - rect.top) * pointerCompensation;
    const oldScale = effectiveScale;
    // With something selected the wheel zooms about the selection's centre (as in Animate); otherwise about the cursor.
    const selectionCentre = findSelectionCentre(oldScale);
    const anchorX = selectionCentre ? fit.left + pan.x + selectionCentre.x * oldScale : mouseX;
    const anchorY = selectionCentre ? fit.top + pan.y + selectionCentre.y * oldScale : mouseY;
    const worldX = selectionCentre ? selectionCentre.x : (mouseX - fit.left - pan.x) / oldScale;
    const worldY = selectionCentre ? selectionCentre.y : (mouseY - fit.top - pan.y) / oldScale;
    const factor = event.deltaY < 0 ? 1.15 : 1 / 1.15;
    const nextZoom = clampZoom(editorZoom * factor);
    wheelZoomTargetRef.current = nextZoom;
    const nextScale = Math.max(0.001, fit.scale * nextZoom);
    setPan({
      x: anchorX - fit.left - worldX * nextScale,
      y: anchorY - fit.top - worldY * nextScale,
    });
    onZoomChange(nextZoom);
  };

  // ---- Zoom tool (Z, Illustrator): click = zoom in on that spot, Option/Alt + click = zoom out,
  // drag a rectangle = that area fills the window. Only the view changes, never the project.
  // Clicks step through Illustrator's zoom levels (screen %).
  const ZOOM_STEPS = [3.13, 4.17, 6.25, 8.33, 12.5, 16.67, 25, 33.33, 50, 66.67, 100, 150, 200, 300, 400, 600, 800, 1200, 1600, 2400, 3200, 6400];
  /** Zoom so the stage point under host point (anchorX, anchorY) — or `world`, if given — sits there. */
  const zoomViewAt = (nextZoomRaw: number, anchorX: number, anchorY: number, world?: { x: number; y: number }) => {
    if (!onZoomChange) return;
    const point = world || { x: (anchorX - fit.left - pan.x) / effectiveScale, y: (anchorY - fit.top - pan.y) / effectiveScale };
    const nextZoom = clampZoom(nextZoomRaw);
    const nextScale = Math.max(0.001, fit.scale * nextZoom);
    wheelZoomTargetRef.current = nextZoom; // keeps the zoom effect from re-centring the view
    setPan({ x: anchorX - fit.left - point.x * nextScale, y: anchorY - fit.top - point.y * nextScale });
    onZoomChange(nextZoom);
  };
  /** Zoom tool drag: the screen rectangle (client px) fills the window, centred. */
  const zoomToClientRect = (x0: number, y0: number, x1: number, y1: number) => {
    const host = hostRef.current;
    if (renderMode || !host) return;
    const hostRect = host.getBoundingClientRect(), compensation = browserZoomFactor;
    const left = (Math.min(x0, x1) - hostRect.left) * compensation, top = (Math.min(y0, y1) - hostRect.top) * compensation;
    const w = Math.max(4, Math.abs(x1 - x0) * compensation), h = Math.max(4, Math.abs(y1 - y0) * compensation);
    const centre = { x: (left + w / 2 - fit.left - pan.x) / effectiveScale, y: (top + h / 2 - fit.top - pan.y) / effectiveScale };
    const nextScale = effectiveScale * Math.min(hostSize.width / w, hostSize.height / h);
    zoomViewAt(nextScale / Math.max(0.001, fit.scale), hostSize.width / 2, hostSize.height / 2, centre);
  };
  /** Zoom tool click: the next zoom level in (or out), and as in Illustrator the clicked spot becomes the centre of the window. */
  const zoomStepAt = (out: boolean, clientX: number, clientY: number) => {
    const host = hostRef.current;
    if (renderMode || !host) return;
    const hostRect = host.getBoundingClientRect(), compensation = browserZoomFactor;
    const percent = effectiveScale * 100;
    const target = out ? [...ZOOM_STEPS].reverse().find((step) => step < percent * 0.995) ?? ZOOM_STEPS[0] : ZOOM_STEPS.find((step) => step > percent * 1.005) ?? ZOOM_STEPS[ZOOM_STEPS.length - 1];
    const clicked = { x: ((clientX - hostRect.left) * compensation - fit.left - pan.x) / effectiveScale, y: ((clientY - hostRect.top) * compensation - fit.top - pan.y) / effectiveScale };
    zoomViewAt((target / 100) / Math.max(0.001, fit.scale), hostSize.width / 2, hostSize.height / 2, clicked);
  };
  if (viewApiRef) viewApiRef.current = {
    zoomRect: zoomToClientRect,
    zoomStep: zoomStepAt,
    zoomAt: (factor, clientX, clientY) => {
      const host = hostRef.current;
      if (renderMode || !host) return;
      const rect = host.getBoundingClientRect();
      zoomViewAt(editorZoom * factor, (clientX - rect.left) * browserZoomFactor, (clientY - rect.top) * browserZoomFactor);
    },
    panBy: (dx, dy) => { if (!renderMode) setPan((p) => ({ x: p.x + dx * browserZoomFactor, y: p.y + dy * browserZoomFactor })); },
    toWorld: (clientX, clientY) => clientToWorld(clientX, clientY),
    artworkOffset: (objectId) => {
      const object = objects.find((item) => item.id === objectId);
      if (!object) return null;
      const w = Math.max(1, Number(object.sourceWidth || 1920)), h = Math.max(1, Number(object.sourceHeight || 1920));
      const engine = engineRef.current, entry = engine?.drawn.has(objectId) ? engine.prepared.characters.get(objectId) : undefined;
      if (entry) {
        const ink = entry.handle.extent(resolveSourceSeekMs(object, playheadNowRef.current.seconds), entry.fit, 1);
        return ink && { x: ((ink.x0 + ink.x1) / 2 - 0.5) * w, y: ((ink.y0 + ink.y1) / 2 - 0.5) * h };
      }
      const box = engineOn ? undefined : characterVisualBounds[objectId];
      return box ? { x: box.x + box.width / 2 - w / 2, y: box.y + box.height / 2 - h / 2 } : null;
    },
    renderScene: (scale) => {
      const view = engineOn ? engineView() : null;
      if (!view) return undefined;
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(view.stage.width * scale));
      canvas.height = Math.max(1, Math.round(view.stage.height * scale));
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) return undefined;
      const pose = engineStateRef.current.pose;
      drawSceneWith(ctx, view.engine.prepared, view.stage, { ...view.options, base: new DOMMatrix([scale, 0, 0, scale, 0, 0]), fillStage: true, drawOver: pose ? new Map([[pose.objectId, pose.paint]]) : undefined });
      return canvas;
    },
    colourAt: (clientX, clientY, size) => {
      const view = engineOn ? engineView() : null;
      if (!view) return undefined;
      const world = clientToWorld(clientX, clientY);
      if (world.x < 0 || world.y < 0 || world.x > view.stage.width || world.y > view.stage.height) return null;
      const point = view.toCanvas(clientX, clientY), half = (size - 1) / 2;
      const probe = document.createElement("canvas");
      probe.width = size; probe.height = size;
      const ctx = probe.getContext("2d", { willReadFrequently: true });
      if (!ctx) return undefined;
      // The probe's pixel (half, half) is the canvas pixel under the tip.
      const base = new DOMMatrix().translate(half - Math.floor(point.x), half - Math.floor(point.y)).multiply(view.options.base);
      const pose = engineStateRef.current.pose;
      drawSceneWith(ctx, view.engine.prepared, view.stage, { ...view.options, base, fillStage: true, drawOver: pose ? new Map([[pose.objectId, pose.paint]]) : undefined });
      const data = ctx.getImageData(0, 0, size, size).data;
      let r = 0, g = 0, b = 0, count = 0;
      for (let i = 0; i < data.length; i += 4) { if (data[i + 3] === 0) continue; r += data[i]; g += data[i + 1]; b += data[i + 2]; count += 1; }
      if (!count) return null;
      return `#${[r, g, b].map((value) => Math.round(value / count).toString(16).padStart(2, "0")).join("")}`;
    },
    objectAt: (clientX, clientY) => (engineOn ? enginePick(clientX, clientY, (object) => enginePaints(object) && !object.hidden)?.id ?? null : undefined),
  };
  const [zoomToolOut, setZoomToolOut] = useState(false);
  useEffect(() => {
    if (toolMode !== "zoom") { setZoomToolOut(false); return; }
    const sync = (event: KeyboardEvent | PointerEvent) => setZoomToolOut(event.altKey);
    window.addEventListener("keydown", sync); window.addEventListener("keyup", sync); window.addEventListener("pointermove", sync);
    return () => { window.removeEventListener("keydown", sync); window.removeEventListener("keyup", sync); window.removeEventListener("pointermove", sync); };
  }, [toolMode]);
  const beginZoomTool = (event: ReactPointerEvent<HTMLElement>) => {
    const host = hostRef.current;
    if (!host || !onZoomChange) return;
    event.preventDefault();
    event.stopPropagation();
    const hostRect = host.getBoundingClientRect();
    const startX = event.clientX, startY = event.clientY;
    let dragging = false;
    const move = (moveEvent: PointerEvent) => {
      if (!dragging && Math.hypot(moveEvent.clientX - startX, moveEvent.clientY - startY) < 5) return;
      dragging = true;
      setMarquee({ left: Math.min(startX, moveEvent.clientX) - hostRect.left, top: Math.min(startY, moveEvent.clientY) - hostRect.top, width: Math.abs(moveEvent.clientX - startX), height: Math.abs(moveEvent.clientY - startY) });
    };
    const up = (upEvent: PointerEvent) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setMarquee(null);
      const out = upEvent.altKey || event.altKey;
      if (dragging && !out) zoomToClientRect(startX, startY, upEvent.clientX, upEvent.clientY);
      else zoomStepAt(out, startX, startY);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up, { once: true });
  };

  const beginPan = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (renderMode) return false;
    const shouldPan = event.button === 1 || (spacePanning && event.button === 0);
    if (!shouldPan) return false;
    event.preventDefault();
    event.stopPropagation();
    panDragRef.current = {
      pointerId: event.pointerId,
      startClientX: event.clientX,
      startClientY: event.clientY,
      startPanX: pan.x,
      startPanY: pan.y,
    };
    event.currentTarget.setPointerCapture?.(event.pointerId);
    return true;
  };

  const movePan = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = panDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    event.preventDefault();
    const pointerCompensation = renderMode ? 1 : browserZoomFactor;
    setPan({
      x: drag.startPanX + (event.clientX - drag.startClientX) * pointerCompensation,
      y: drag.startPanY + (event.clientY - drag.startClientY) * pointerCompensation,
    });
  };

  const endPan = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = panDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    panDragRef.current = null;
    try { event.currentTarget.releasePointerCapture?.(event.pointerId); } catch { /* ignore */ }
  };

  /** The last edits sent to each character's player (what it uses), so unchanged edits aren't sent again. */
  const lastEditsSentRef = useRef(new Map<string, string>());
  const postCharacterEdits = useCallback((
    frame: HTMLIFrameElement,
    object: EditorObject,
    temporaryPartOverrides?: EditorObject["partOverrides"],
    transformOverride?: CharacterTransform,
    onlyIfChanged = false,
  ) => {
    const resolvedTransform = transformOverride || resolveObjectTransformAtTime(object, playhead);
    const resolvedPartOverrides = temporaryPartOverrides || resolvePartOverridesAtTime(object, playhead);
    const message = {
      source: "characterbazaarstudio-editor",
      type: "CHARACTER_EDITS",
      partOverrides: resolvedPartOverrides,
      colorOverrides: object.colorOverrides || {},
      // Colour rules (Fill/Stroke, Light/Dark, Find/Replace, Adjust colour).
      colorReplacements: object.colorReplacements || [],
      // Tween eases edited inside the character (step inside → Ease).
      symbolEases: object.symbolEases || {},
      symbolKeys: object.symbolKeys || {},
      symbolValues: object.symbolValues || {},
      // Layers arranged inside the character (order, hidden): what the player needs of them.
      symbolLayers: Object.fromEntries(Object.entries(object.symbolLayers || {}).map(([name, edit]) => [name, edit.spec || {}])),
      strokeScale: object.strokeScale ?? 1,
      selectedPart: object.id === selectedObjectId ? (activeCharacterPart || "") : "",
      onlyParts: object.onlyParts || [],
      // Entered part: the player dims everything outside it (never in render mode).
      // Entered part, or the part a selected piece sits in (its parent), keeps full strength.
      focusPart: !renderMode && object.id === selectedObjectId && activeCharacterPart
        ? (characterPartEntered ? activeCharacterPart : (() => {
          const parents = Array.from(new Set(partMembers(activeCharacterPart).map(parentPartKey)));
          return parents.length === 1 ? parents[0] : "";
        })())
        : "",
      viewport: { width, height },
      camera: useCameraRendering ? {
        enabled: true,
        originX: fit.left + pan.x,
        originY: fit.top + pan.y,
        scale: effectiveScale,
        viewportWidth: hostSize.width,
        viewportHeight: hostSize.height,
      } : { enabled: false },
      characterTransform: {
        x: resolvedTransform.x,
        y: resolvedTransform.y,
        scale: resolvedTransform.scale,
        rotation: resolvedTransform.rotation,
        flipX: !!object.flipX,
      },
    };
    // What the player uses (public/vendor/cb-animate-bridge.js handleEdits); it never reads the camera, viewport or transform.
    const { camera: _camera, viewport: _viewport, characterTransform: _transform, ...used } = message;
    void _camera; void _viewport; void _transform;
    const key = JSON.stringify(used);
    if (onlyIfChanged && lastEditsSentRef.current.get(object.id) === key) return;
    lastEditsSentRef.current.set(object.id, key);
    frame.contentWindow?.postMessage(message, "*");
  }, [activeCharacterPart, characterPartEntered, effectiveScale, fit.left, fit.top, height, hostSize.height, hostSize.width, pan.x, pan.y, playhead, readyReplacementKeys, renderMode, replacementReadyKey, selectedObjectId, useCameraRendering, width]);

  // Sent again when what the player uses changes (an edit, the playhead, the selection), not on every pan or zoom:
  // the player re-applies all edits and recolours every shape for each message.
  useEffect(() => {
    for (const object of characterObjects) {
      const frame = frameRefs.current.get(object.id);
      if (frame) postCharacterEdits(frame, object, undefined, undefined, true);
    }
  }, [characterObjects, postCharacterEdits]);

  const postReplacementSeek = useCallback((frame: HTMLIFrameElement) => {
    frame.contentWindow?.postMessage({
      source: "characterbazaarstudio-editor",
      type: "REPLACEMENT_SEEK",
      timeSeconds: Math.max(0, playhead),
      playing: isPlaying,
    }, "*");
  }, [isPlaying, playhead]);

  useEffect(() => {
    replacementFrameRefs.current.forEach((frame) => postReplacementSeek(frame));
  }, [postReplacementSeek]);

  // The character's colour rules (Find/Replace, Light/Dark, Fill/Stroke) also recolour swapped-in parts.
  const postReplacementColors = useCallback((frame: Window | null | undefined, rules: EditorObject["colorReplacements"]) => {
    frame?.postMessage({ source: "characterbazaarstudio-editor", type: "REPLACEMENT_COLORS", colorReplacements: rules || [] }, "*");
  }, []);
  useEffect(() => {
    replacementFrameRefs.current.forEach((frame, key) => {
      const object = characterObjects.find((item) => item.id === key.split("::")[0]);
      if (object) postReplacementColors(frame.contentWindow, object.colorReplacements);
    });
  }, [characterObjects, readyReplacementKeys, postReplacementColors]);

  /** Store artwork bounds (source px) reported by a player; returns them when valid. */
  const applyContentBounds = useCallback((object: EditorObject, rawBounds: any): VisualBounds | undefined => {
    const sourceWidth = Math.max(1, Number(object.sourceWidth || 1920));
    const sourceHeight = Math.max(1, Number(object.sourceHeight || 1920));
    const contentBounds: VisualBounds | undefined = rawBounds && Number(rawBounds.width) > 1 && Number(rawBounds.height) > 1
      ? {
          x: clamp(Number(rawBounds.x ?? (sourceWidth - Number(rawBounds.width)) / 2), 0, sourceWidth),
          y: clamp(Number(rawBounds.y ?? (sourceHeight - Number(rawBounds.height)) / 2), 0, sourceHeight),
          width: Math.min(sourceWidth, Number(rawBounds.width)),
          height: Math.min(sourceHeight, Number(rawBounds.height)),
        }
      : undefined;
    if (contentBounds) {
      setCharacterVisualBounds((current) => {
        const previous = current[object.id];
        if (
          previous
          && Math.abs(previous.x - contentBounds.x) < 0.01
          && Math.abs(previous.y - contentBounds.y) < 0.01
          && Math.abs(previous.width - contentBounds.width) < 0.01
          && Math.abs(previous.height - contentBounds.height) < 0.01
        ) return current;
        return { ...current, [object.id]: contentBounds };
      });
    }
    return contentBounds;
  }, []);

  // Sharp zoom: tell every character player how many device pixels one of its CSS pixels
  // covers on screen and which part of it is visible. The shared bridge redraws the vectors
  // at exactly that resolution for the visible region (cb-animate-bridge.js SET_VIEW), so
  // zooming in never stretches a bitmap and memory stays bounded by the screen size.
  // Same-origin players get the message at once (dispatched, not posted), so they redraw before the
  // browser paints this frame; players on another origin fall back to postMessage.
  const sendToPlayerNow = (frame: HTMLIFrameElement, message: Record<string, unknown>) => {
    const target = frame.contentWindow;
    if (!target) return;
    try {
      if (target.location.origin === window.location.origin) {
        const PlayerMessageEvent = (target as unknown as typeof globalThis).MessageEvent;
        target.dispatchEvent(new PlayerMessageEvent("message", { data: message, origin: window.location.origin, source: window }));
        return;
      }
    } catch { /* another origin */ }
    target.postMessage(message, "*");
  };
  // The player's margin is only needed while stepped inside that character (parts can leave its box there). On the scene it keeps the plain box,
  // so moving the character does not drag a frame four times the size around.
  // ?cbpad=0 in the address turns the margin off (to tell whether it is behind a problem).
  const padOff = typeof window !== "undefined" && new URLSearchParams(window.location.search).get("cbpad") === "0";
  const playerPadOf = (objectId: string) => (!padOff && symbolView && symbolView.objectId === objectId ? PLAYER_PAD : 0);
  const viewOff = typeof window !== "undefined" && new URLSearchParams(window.location.search).get("cbview") === "0";
  const step32 = 1 / 32;
  const lastViewKeyRef = useRef<Map<string, string>>(new Map());
  const lastNativeKeyRef = useRef<Map<string, string>>(new Map());
  const lastViewSentRef = useRef<Map<string, Record<string, unknown>>>(new Map());
  const postCharacterViews = useCallback(() => {
    const host = hostRef.current;
    if (!host) return;
    const hostRect = host.getBoundingClientRect();
    const dpr = Math.max(0.25, Number(window.devicePixelRatio || 1));
    for (const object of characterObjects) {
      const frame = frameRefs.current.get(object.id);
      if (!frame?.contentWindow) continue;
      const pad = Number(frame.dataset.pad || 0), padFactor = 1 + 2 * pad;
      const localWidth = frame.offsetWidth / padFactor;
      const localHeight = frame.offsetHeight / padFactor;
      if (localWidth <= 0 || localHeight <= 0) continue;
      const rect = frameBox(frame);
      const radians = (resolveObjectTransformAtTime(object, playhead).rotation || 0) * Math.PI / 180;
      // The element's 2D matrix on screen: rotate · skew · flip (scale comes from its px size).
      const skew = skewOf(object);
      const tanX = Math.tan(skew.x * Math.PI / 180);
      const tanY = Math.tan(skew.y * Math.PI / 180);
      const flipSign = object.flipX ? -1 : 1;
      const cos = Math.cos(radians);
      const sin = Math.sin(radians);
      const m00 = cos * flipSign - sin * tanY * flipSign;
      const m01 = cos * tanX - sin;
      const m10 = sin * flipSign + cos * tanY * flipSign;
      const m11 = sin * tanX + cos;
      const determinant = m00 * m11 - m01 * m10 || 1;
      // Screen CSS px per player CSS px, recovered from the (rotated / skewed) bounding box.
      const screenScale = rect.width / Math.max(0.001, Math.abs(m00) * localWidth + Math.abs(m01) * localHeight);
      let view = { x: 0, y: 0, width: 1, height: 1 };
      let bounds: { minU: number; minV: number; maxU: number; maxV: number } | null = null;
      if (!renderMode) {
        // Map the visible canvas corners into the player's own 0..1 space (invert the matrix).
        const centerX = rect.left + rect.width / 2;
        const centerY = rect.top + rect.height / 2;
        let minU = Infinity, minV = Infinity, maxU = -Infinity, maxV = -Infinity;
        for (const [px, py] of [[hostRect.left, hostRect.top], [hostRect.right, hostRect.top], [hostRect.right, hostRect.bottom], [hostRect.left, hostRect.bottom]]) {
          const dx = (px - centerX) / screenScale;
          const dy = (py - centerY) / screenScale;
          const u = ((m11 * dx - m01 * dy) / determinant) / localWidth + 0.5;
          const v = ((-m10 * dx + m00 * dy) / determinant) / localHeight + 0.5;
          minU = Math.min(minU, u); maxU = Math.max(maxU, u);
          minV = Math.min(minV, v); maxV = Math.max(maxV, v);
        }
        bounds = { minU, minV, maxU, maxV };
        // Round outward to 1/32 with a margin so small pans don't force a re-render.
        const step = 1 / 32;
        const x0 = clamp(Math.floor((minU - 0.03) / step) * step, -pad, 1 + pad);
        const y0 = clamp(Math.floor((minV - 0.03) / step) * step, -pad, 1 + pad);
        const x1 = clamp(Math.ceil((maxU + 0.03) / step) * step, -pad, 1 + pad);
        const y1 = clamp(Math.ceil((maxV + 0.03) / step) * step, -pad, 1 + pad);
        view = { x: x0, y: y0, width: Math.max(0, x1 - x0), height: Math.max(0, y1 - y0) };
      }
      // Exactly the device pixels the screen shows (not rounded to 5% steps, which made the
      // browser resize the drawing by up to ~2% and soften every edge).
      const pixelScale = Math.max(0.05, Math.round(screenScale * dpr * 1000) / 1000);
      // exact: with CSS zoom the player's own devicePixelRatio is exact, so it sizes and aligns its
      // canvas to whole screen pixels from that (cb-animate-bridge.js applyView).
      const exact = useCssZoom && !renderMode;
      // Thinnest outline in device pixels: 1.5 on 1× (Full HD) screens, Animate's outline weight there;
      // 1 on 4K / Retina screens, unchanged.
      const minStroke = screenDpr < 1.5 ? 1.5 : 1;
      // Seamless joins between touching pieces, as in Animate, on 1× screens (4K unchanged).
      const seal = screenDpr < 1.5 ? 0.5 : 0;
      const key = `${pixelScale}|${view.x}|${view.y}|${view.width}|${view.height}|${exact}|${minStroke}|${seal}|${dpr}|${pad}`;
      // The native drawing of this character covers just the part on screen (with a tenth of it as margin, on whole device pixels so the
      // canvas is never resampled), once that is smaller than the box or needs more than the default resolution. The player's own view above
      // is rounded to 1/32 of the box, far more than a screen at high zoom, which would leave the canvas too few pixels per box pixel.
      const nativeApi = nativeViewApis.current.get(object.id);
      if (nativeApi) {
        const deviceW = localWidth * pixelScale, deviceH = localHeight * pixelScale, nativeScale = deviceW / 720;
        let shown: { x: number; y: number; width: number; height: number } | null = null;
        if (bounds && !viewOff) {
          const marginU = (bounds.maxU - bounds.minU) * 0.1, marginV = (bounds.maxV - bounds.minV) * 0.1;
          const x0 = clamp(Math.floor((bounds.minU - marginU) * deviceW) / deviceW, 0, 1), y0 = clamp(Math.floor((bounds.minV - marginV) * deviceH) / deviceH, 0, 1);
          const x1 = clamp(Math.ceil((bounds.maxU + marginU) * deviceW) / deviceW, 0, 1), y1 = clamp(Math.ceil((bounds.maxV + marginV) * deviceH) / deviceH, 0, 1);
          const partial = x1 - x0 < 0.999 || y1 - y0 < 0.999;
          if (partial || nativeScale > 2.05) shown = { x: x0, y: y0, width: Math.max(x1 - x0, 1 / deviceW), height: Math.max(y1 - y0, 1 / deviceH) };
        }
        const nativeKey = `${nativeScale}|${shown ? `${shown.x}|${shown.y}|${shown.width}|${shown.height}` : "whole"}`;
        if (lastNativeKeyRef.current.get(object.id) !== nativeKey) {
          lastNativeKeyRef.current.set(object.id, nativeKey);
          nativeViewsRef.current.set(object.id, shown);
          nativeApi(shown ? { view: shown, scale: nativeScale } : null);
        }
      }
      if (lastViewKeyRef.current.get(object.id) === key) continue;
      lastViewKeyRef.current.set(object.id, key);
      lastViewSentRef.current.set(object.id, { pixelScale, ...view, exact, minStroke, seal });
      sendToPlayerNow(frame, { source: "characterbazaarstudio-editor", type: "SET_VIEW", pixelScale, ...view, exact, minStroke, seal });
    }
  }, [characterObjects, playhead, renderMode, useCssZoom, screenDpr, symbolView?.objectId]);
  const postCharacterViewsRef = useRef(postCharacterViews);
  postCharacterViewsRef.current = postCharacterViews;
  const onNativeViewApi = useCallback((id: string, api: ((view: { view: { x: number; y: number; width: number; height: number }; scale: number } | null) => void) | null) => {
    if (!api) { nativeViewApis.current.delete(id); nativeViewsRef.current.delete(id); return; }
    nativeViewApis.current.set(id, api);
    // A drawing that has just appeared is told the part on screen at once.
    lastNativeKeyRef.current.delete(id);
    window.requestAnimationFrame(() => postCharacterViewsRef.current());
  }, []);

  // Sharpness readout for diagnosing a screen (?cbdiag=1 in the address; never in render mode).
  const [showDiagnostics, setShowDiagnostics] = useState(false);
  useEffect(() => { setShowDiagnostics(!renderMode && new URLSearchParams(window.location.search).get("cbdiag") === "1"); }, [renderMode]);
  const diagnosticsRef = useRef<() => RenderDiagnosticsInfo>(() => ({ stageZoom: 1, cssZoom: false, screenDpr: 1, browserZoomFactor: 1, frame: null, lastView: null }));
  diagnosticsRef.current = () => {
    const first = characterObjects.find((object) => frameRefs.current.get(object.id));
    return {
      stageZoom: effectiveScale,
      cssZoom: useCssZoom,
      screenDpr,
      browserZoomFactor,
      frame: first ? frameRefs.current.get(first.id) || null : null,
      lastView: first ? lastViewSentRef.current.get(first.id) || null : null,
    };
  };
  const readDiagnostics = useCallback(() => diagnosticsRef.current(), []);

  // Before paint, so a zoom or resize shows the players already redrawn for it. Zooming out grows
  // the visible region; sent a frame later, the old region was all that showed for a frame (flicker).
  // Skipped while a zoom step's pan correction is still to render (that render sends it).
  useLayoutEffect(() => {
    if (zoomPanPendingRef.current) {
      zoomPanPendingRef.current = false;
      const frameId = window.requestAnimationFrame(() => postCharacterViewsRef.current());
      return () => window.cancelAnimationFrame(frameId);
    }
    postCharacterViews();
  }, [postCharacterViews, effectiveScale, pan.x, pan.y, hostSize.width, hostSize.height, browserZoomFactor, screenDpr, readyCharacterIds]);

  useEffect(() => {
    const findObjectForSource = (source: MessageEventSource | null) => {
      for (const object of characterObjects) {
        const frame = frameRefs.current.get(object.id);
        if (frame?.contentWindow === source) return object;
      }
      return null;
    };
    const handlePlayerMessage = (event: MessageEvent) => {
      if (event.data?.source === "characterbazaarstudio-replacement") {
        const objectId = String(event.data.objectId || "");
        const partKey = String(event.data.partKey || "");
        const assetUrl = String(event.data.assetUrl || "");
        if (objectId && partKey && assetUrl) {
          const key = replacementReadyKey(objectId, partKey, assetUrl);
          if (event.data.type === "READY") {
            const owner = characterObjects.find((item) => item.id === objectId);
            if (owner) postReplacementColors(event.source as Window | null, owner.colorReplacements);
            setReadyReplacementKeys((current) => {
              if (current.has(key)) return current;
              const next = new Set(current);
              next.add(key);
              return next;
            });
          } else if (event.data.type === "ERROR") {
            setReadyReplacementKeys((current) => {
              if (!current.has(key)) return current;
              const next = new Set(current);
              next.delete(key);
              return next;
            });
          }
        }
        return;
      }
      if (event.data?.source !== "characterbazaarstudio-animate") return;
      const object = findObjectForSource(event.source);
      if (!object) return;
      if (event.data?.type === "EDITS_APPLIED") setEditsDrawn((current) => (current.has(object.id) ? current : new Set([...current, object.id])));
      if (event.data?.type === "READY") {
        // A player that (re)loads while its character is open inside gets the view again.
        if (symbolViewRef.current?.objectId === object.id) postSymbolViewRef.current?.(object.id, symbolViewRef.current);
        setReadyCharacterIds((current) => {
          if (current.has(object.id)) return current;
          const next = new Set(current);
          next.add(object.id);
          return next;
        });
        const readyParts = Array.isArray(event.data.parts)
          ? event.data.parts.filter((part: any) => part && part.key).map((part: any, index: number) => ({
              key: String(part.key),
              label: String(part.label || `Body Part ${String(index + 1).padStart(2, "0")}`),
              thumb: String(part.thumb || ""),
            }))
          : [];
        const sourceFrame = frameRefs.current.get(object.id);
        const isCameraFrame = Boolean(sourceFrame?.contentWindow === event.source && sourceFrame.classList.contains("cb-character-camera-frame"));
        const readySpace: "source" | "camera" = isCameraFrame ? "camera" : "source";
        if (Array.isArray(event.data.parts)) {
          event.data.parts.forEach((part: any) => {
            if (part?.key && part?.bounds) rememberPartBounds(object.id, part.bounds, readySpace, String(part.key));
          });
        }
        const rawBounds = isCameraFrame ? event.data?.sourceContentBounds : event.data?.contentBounds;
        const contentBounds = applyContentBounds(object, rawBounds);
        // The player (re)loaded: send it the current sharp-render view again.
        lastViewKeyRef.current.delete(object.id);
        window.requestAnimationFrame(() => postCharacterViewsRef.current());
        if (readyParts.length > 0) {
          onCharacterPartsReady?.(
            object.id,
            readyParts,
            Boolean(event.data.autoDetected),
            contentBounds ? { width: contentBounds.width, height: contentBounds.height } : undefined,
          );
        }
        window.setTimeout(() => {
          const frame = frameRefs.current.get(object.id);
          if (frame) postCharacterEdits(frame, object);
        }, 0);
        return;
      }
      if (event.data?.type === "ERROR") {
        // Keep the supplied SVG preview visible if the CreateJS source player cannot
        // initialize. This prevents a selected character from disappearing completely.
        setReadyCharacterIds((current) => {
          if (!current.has(object.id)) return current;
          const next = new Set(current);
          next.delete(object.id);
          return next;
        });
        return;
      }
      if (event.data?.type === "SYMBOL_HIT") {
        if (symbolViewRef.current?.objectId === object.id) onSymbolDoubleClickRef.current?.(typeof event.data.prop === "string" ? event.data.prop : null);
        return;
      }
      if (event.data?.type === "CONTENT_BOUNDS") {
        // The pose's artwork bounds changed (new frame): keep the selection box tight to it.
        applyContentBounds(object, event.data.contentBounds);
        return;
      }
      const currentFrame = frameRefs.current.get(object.id);
      const sourceSpace: "source" | "camera" = currentFrame?.classList.contains("cb-character-camera-frame") ? "camera" : "source";
      if (event.data?.type === "PART_SELECTED" && event.data.partKey) {
        rememberPartBounds(object.id, event.data.partBounds, sourceSpace, String(event.data.partKey));
        const viaDoubleClick = pendingPartDoubleClickRef.current.delete(object.id);
        pickCharacterPart(object.id, String(event.data.partKey), viaDoubleClick);
        return;
      }
      if (event.data?.type === "PART_BOUNDS" && event.data.partKey) {
        rememberPartBounds(object.id, event.data.partBounds, sourceSpace, String(event.data.partKey));
        return;
      }
      if (event.data?.type === "PART_DRAG_PREVIEW" && event.data.partKey) {
        const key = String(event.data.partKey);
        rememberPartBounds(object.id, event.data.partBounds, sourceSpace, key);
        setPreviewPartOverrides((state) => ({
          ...state,
          [object.id]: {
            ...(state[object.id] || {}),
            [key]: {
              ...(state[object.id]?.[key] || {}),
              offsetX: Number(event.data.offsetX || 0),
              offsetY: Number(event.data.offsetY || 0),
            },
          },
        }));
        return;
      }
      if (event.data?.type === "PART_DRAG_END" && event.data.partKey && onMoveCharacterPart) {
        const key = String(event.data.partKey);
        rememberPartBounds(object.id, event.data.partBounds, sourceSpace, key);
        setPreviewPartOverrides((state) => ({ ...state, [object.id]: { ...(state[object.id] || {}), [key]: {} } }));
        onSelect(object.id);
        onActiveCharacterPart?.(key);
        onMoveCharacterPart(object.id, key, Number(event.data.offsetX || 0), Number(event.data.offsetY || 0));
      }
    };
    window.addEventListener("message", handlePlayerMessage);
    return () => window.removeEventListener("message", handlePlayerMessage);
  }, [applyContentBounds, characterObjects, onActiveCharacterPart, onCharacterPartsReady, onMoveCharacterPart, onSelect, pickCharacterPart, postCharacterEdits, rememberPartBounds, replacementReadyKey]);

  // Step inside a character: its player shows the symbol path; leaving puts the scene frame back.
  const symbolViewRef = useRef(symbolView);
  symbolViewRef.current = symbolView;
  const onSymbolDoubleClickRef = useRef(onSymbolDoubleClick);
  onSymbolDoubleClickRef.current = onSymbolDoubleClick;
  const symbolViewObjectRef = useRef<string | null>(null);
  const postSymbolView = useCallback((objectId: string, view: typeof symbolView) => {
    frameRefs.current.get(objectId)?.contentWindow?.postMessage({
      source: "characterbazaarstudio-editor", type: "SYMBOL_VIEW",
      view: view ? { levels: view.levels, hidden: view.hidden } : null,
    }, "*");
  }, []);
  const postSymbolViewRef = useRef(postSymbolView);
  useEffect(() => {
    const previous = symbolViewObjectRef.current;
    if (previous && previous !== symbolView?.objectId) {
      postSymbolView(previous, null);
      const object = objects.find((item) => item.id === previous);
      if (object) frameRefs.current.get(previous)?.contentWindow?.postMessage({ source: "characterbazaarstudio-editor", type: "SEEK", seekMs: resolveSourceSeekMs(object, playhead), loop: object.loopMode === "loop" }, "*");
    }
    if (symbolView) postSymbolView(symbolView.objectId, symbolView);
    symbolViewObjectRef.current = symbolView?.objectId ?? null;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [symbolView, postSymbolView]);
  const [poseMarquee, setPoseMarquee] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
  // Follows the pointer from a press inside a character: the handle made by begin gets its travel (fractions of the player) once
  // it is ready; a press with no travel is a click on the part (or on nothing).
  const trackSymbolPointer = (
    event: { clientX: number; clientY: number },
    begin: (normalizedX: number, normalizedY: number, shift: boolean) => Promise<{ move: (dx: number, dy: number, shift: boolean) => void; end: () => void; click?: () => void } | null>,
    onEmptyClick?: () => void,
    onMarquee?: (rect: { x0: number; y0: number; x1: number; y1: number }, additive: boolean) => void,
  ) => {
    if (!symbolView) return;
    const frame = frameRefs.current.get(symbolView.objectId), rect = frameBoxOf(frame);
    if (!rect || event.clientX < rect.left - 40 || event.clientX > rect.right + 40 || event.clientY < rect.top - 40 || event.clientY > rect.bottom + 40) return;
    const startX = event.clientX, startY = event.clientY;
    let handle: Awaited<ReturnType<typeof begin>> = null, ready = false, ended = false, moved = false, latest = { x: startX, y: startY, shift: false };
    const startShift = Boolean((event as { shiftKey?: boolean }).shiftKey);
    const apply = () => {
      if (handle && moved) handle.move((latest.x - startX) / rect.width, (latest.y - startY) / rect.height, latest.shift);
      else if (!handle && ready && moved && onMarquee) setPoseMarquee({ left: Math.min(startX, latest.x), top: Math.min(startY, latest.y), width: Math.abs(latest.x - startX), height: Math.abs(latest.y - startY) });
    };
    const finish = () => {
      if (!ready || !ended) return;
      setPoseMarquee(null);
      if (moved) {
        if (handle) handle.end();
        else if (onMarquee) onMarquee({ x0: (startX - rect.left) / rect.width, y0: (startY - rect.top) / rect.height, x1: (latest.x - rect.left) / rect.width, y1: (latest.y - rect.top) / rect.height }, startShift || latest.shift);
      }
      else if (handle) { handle.click?.(); handle.end(); }
      else if (!startShift) onEmptyClick?.();
    };
    void begin((startX - rect.left) / rect.width, (startY - rect.top) / rect.height, startShift).then((created) => { handle = created; ready = true; apply(); finish(); });
    const move = (moveEvent: PointerEvent) => {
      latest = { x: moveEvent.clientX, y: moveEvent.clientY, shift: moveEvent.shiftKey };
      if (!moved && Math.hypot(latest.x - startX, latest.y - startY) < 4) return;
      moved = true;
      apply();
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      ended = true;
      finish();
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };
  // Where the player's frame lies inside the stage, for drawing the picked part's handles over it.
  const handlesRef = useRef<HTMLDivElement>(null);
  const [handleFrame, setHandleFrame] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
  useLayoutEffect(() => {
    const wrap = handlesRef.current, frame = symbolView && symbolBox ? frameRefs.current.get(symbolView.objectId) : null;
    if (!wrap || !frame) { if (handleFrame) setHandleFrame(null); return; }
    const w = wrap.getBoundingClientRect(), f = frameBox(frame), k = w.width / (wrap.offsetWidth || 1) || 1;
    const next = { left: (f.left - w.left) / k, top: (f.top - w.top) / k, width: f.width / k, height: f.height / k };
    if (!handleFrame || Math.abs(next.left - handleFrame.left) > 0.5 || Math.abs(next.top - handleFrame.top) > 0.5 || Math.abs(next.width - handleFrame.width) > 0.5 || Math.abs(next.height - handleFrame.height) > 0.5) setHandleFrame(next);
  });
  const doubleClickInsideSymbol = (event: ReactMouseEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    if (!symbolView) return;
    const frame = frameRefs.current.get(symbolView.objectId);
    const rect = frameBoxOf(frame);
    if (!frame || !rect || event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) { onSymbolDoubleClick?.(null); return; }
    frame.contentWindow?.postMessage({ source: "characterbazaarstudio-editor", type: "SYMBOL_HIT", normalizedX: (event.clientX - rect.left) / rect.width, normalizedY: (event.clientY - rect.top) / rect.height }, "*");
  };
  // Right-click inside a pose: the part under the pointer is picked and a small menu offers what Animate does with it.
  const [partMenu, setPartMenu] = useState<{ x: number; y: number; hasPart: boolean } | null>(null);
  useEffect(() => {
    if (!partMenu) return;
    const close = () => setPartMenu(null);
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", close);
    return () => { window.removeEventListener("pointerdown", close); window.removeEventListener("keydown", close); };
  }, [partMenu]);
  const openPartMenu = (event: ReactMouseEvent<HTMLElement>) => {
    event.preventDefault();
    event.stopPropagation();
    if (!symbolView || !onSymbolDragStart) return;
    const rect = frameBoxOf(frameRefs.current.get(symbolView.objectId));
    if (!rect) return;
    const at = { x: event.clientX, y: event.clientY };
    void onSymbolDragStart((at.x - rect.left) / rect.width, (at.y - rect.top) / rect.height, false, true).then((handle) => {
      if (handle) { handle.click?.(); handle.end(); }
      setPartMenu({ ...at, hasPart: Boolean(handle) });
    });
  };
  // Right-click a character (or its selected parts) › Edit Symbol, Distribute to Layers (Animate).
  const [symbolMenu, setSymbolMenu] = useState<{ x: number; y: number; objectId: string } | null>(null);
  // Right-click on a drawing or text: its menu (Expand…). The object is selected first unless it is already in the selection.
  const [shapeMenu, setShapeMenu] = useState<{ x: number; y: number } | null>(null);
  const openShapeMenu = (event: ReactMouseEvent<HTMLElement>, object: EditorObject) => {
    if (!onExpand || renderMode) return;
    if (redirectToPainted(event, "contextmenu")) return;
    event.preventDefault();
    event.stopPropagation();
    if (!selectedIds.includes(object.id)) onSelect(object.id);
    setShapeMenu({ x: event.clientX, y: event.clientY });
  };
  useEffect(() => {
    if (!shapeMenu) return;
    const close = () => setShapeMenu(null);
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", close);
    window.addEventListener("blur", close);
    return () => { window.removeEventListener("pointerdown", close); window.removeEventListener("keydown", close); window.removeEventListener("blur", close); };
  }, [shapeMenu]);
  const openCharacterMenu = (event: ReactMouseEvent<HTMLElement>, object: EditorObject) => {
    if (!onEnterSymbol && !onDistributeParts) return;
    event.preventDefault();
    event.stopPropagation();
    if (object.id !== selectedObjectId) onSelect(object.id);
    setSymbolMenu({ x: event.clientX, y: event.clientY, objectId: object.id });
  };
  useEffect(() => {
    if (!symbolMenu) return;
    const close = () => setSymbolMenu(null);
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", close);
    window.addEventListener("blur", close);
    return () => { window.removeEventListener("pointerdown", close); window.removeEventListener("keydown", close); window.removeEventListener("blur", close); };
  }, [symbolMenu]);

  useEffect(() => {
    // The editor owns the master clock. Keep the CreateJS source timeline paused and
    // seek it from the real-time editor playhead. This prevents exported source clips
    // from running faster than the 30 FPS timeline on high-refresh-rate displays.
    for (const object of characterObjects) {
      const frame = frameRefs.current.get(object.id);
      if (!frame) continue;
      frame.contentWindow?.postMessage({
        source: "characterbazaarstudio-editor",
        type: "PAUSE",
      }, "*");
    }
  }, [characterObjects, isPlaying, renderMode]);

  useEffect(() => {
    // Exact frame synchronization is used while paused, while playing, and by the
    // headless renderer. The player converts this time to its native source frame.
    for (const object of characterObjects) {
      const frame = frameRefs.current.get(object.id);
      if (!frame) continue;
      frame.contentWindow?.postMessage({
        source: "characterbazaarstudio-editor",
        type: "SEEK",
        seekMs: resolveSourceSeekMs(object, playhead),
        loop: object.loopMode === "loop",
      }, "*");
    }
  }, [characterObjects, isPlaying, playhead, renderMode, renderSeekRevision]);

  const beginDrag = (event: ReactPointerEvent<HTMLElement>, object: EditorObject, onClickWithoutDrag?: (clientX: number, clientY: number) => void) => {
    if (renderMode || (object.type === "background" && !object.placed) || object.type === "audio" || object.locked) return;
    if (spacePanning) return;
    // The right button opens the menu (onContextMenu): it neither drags nor picks (a multi-selection stays, as in Illustrator).
    if (event.button === 2) { event.stopPropagation(); return; }
    event.preventDefault();
    event.stopPropagation();
    // Animate: Shift+click adds the object (its whole ⌘G group) to the selection, or takes it out; nothing moves.
    const picks = groupIdsOf(object);
    if (event.shiftKey && onSelectionChange) {
      onSelectionChange(picks.every((id) => selectedIds.includes(id)) ? selectedIds.filter((id) => !picks.includes(id)) : [...selectedIds, ...picks]);
      return;
    }
    // Pressing on a member of a multi-selection (or of a ⌘G group) drags all of it.
    const groupIds = selectedIds.length > 1 && selectedIds.includes(object.id) ? selectedIds : picks.length > 1 ? picks : null;
    if (!groupIds) onSelect(object.id);
    else if (!selectedIds.includes(object.id)) onSelect(object.id); // the editor picks the whole group
    const captureTarget = event.currentTarget;
    const target = captureTarget.closest<HTMLElement>("[data-editor-object-id]") || captureTarget;
    captureTarget.setPointerCapture?.(event.pointerId);
    const startClientX = event.clientX;
    const startClientY = event.clientY;

    // Body-part dragging for CreateJS characters is handled inside the same-origin
    // player iframe after a part has been selected.
    if (!groupIds && object.type === "character" && activeCharacterPart && object.id === selectedObjectId) return;

    const movers = (groupIds || [object.id]).flatMap((id) => {
      const item = objects.find((candidate) => candidate.id === id);
      if (!item || (item.type === "background" && !item.placed) || item.type === "audio") return [];
      const element = id === object.id
        ? target
        : hostRef.current?.querySelector<HTMLElement>(`[data-editor-object-id="${CSS.escape(id)}"]`) || null;
      const start = resolveObjectTransformAtTime(item, playhead);
      return [{ item, element, start, x: start.x, y: start.y }];
    });
    let moved = false;
    const move = (moveEvent: PointerEvent) => {
      const dx = moveEvent.clientX - startClientX;
      const dy = moveEvent.clientY - startClientY;
      if (!moved && Math.hypot(dx, dy) < 4) return;
      moved = true;
      const pointerCompensation = renderMode ? 1 : browserZoomFactor;
      for (const mover of movers) {
        mover.x = clamp(mover.start.x + (dx * pointerCompensation) / effectiveScale, -width, width * 2);
        mover.y = clamp(mover.start.y + (dy * pointerCompensation) / effectiveScale, -height, height * 2);
        if (mover.element) {
          mover.element.style.left = `${mover.x}px`;
          mover.element.style.top = `${mover.y}px`;
        }
        showLive(mover.item.id, { x: mover.x, y: mover.y });
        if (mover.item.type === "character") {
          const frame = frameRefs.current.get(mover.item.id);
          if (frame) postCharacterEdits(frame, mover.item, undefined, { ...mover.start, x: mover.x, y: mover.y });
        }
      }
    };
    const up = (upEvent: PointerEvent) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      if (moved && (event.altKey || upEvent.altKey) && onDuplicateMoved) {
        onDuplicateMoved(movers.map((mover) => ({ id: mover.item.id, x: mover.x, y: mover.y })));
      } else if (moved) {
        if (movers.length > 1 && onMoveMany) onMoveMany(movers.map((mover) => ({ id: mover.item.id, x: mover.x, y: mover.y })));
        else movers.forEach((mover) => onMove(mover.item.id, mover.x, mover.y));
      } else if (groupIds) {
        // A plain click on one member of a multi-selection selects just that object.
        onSelect(object.id);
      } else {
        onClickWithoutDrag?.(startClientX, startClientY);
      }
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up, { once: true });
  };

  // Empty-stage press: drag draws an Animate-style selection marquee, a plain click deselects.
  const beginMarquee = (event: ReactPointerEvent<HTMLElement>) => {
    const host = hostRef.current;
    if (!host || renderMode || spacePanning || event.button !== 0) return;
    const hostRect = host.getBoundingClientRect();
    const startX = event.clientX;
    const startY = event.clientY;
    const additive = event.shiftKey;
    let dragging = false;
    const rectTo = (x: number, y: number) => ({
      left: Math.min(startX, x), top: Math.min(startY, y), right: Math.max(startX, x), bottom: Math.max(startY, y),
    });
    const move = (moveEvent: PointerEvent) => {
      if (!dragging && Math.hypot(moveEvent.clientX - startX, moveEvent.clientY - startY) < 4) return;
      dragging = true;
      const rect = rectTo(moveEvent.clientX, moveEvent.clientY);
      setMarquee({ left: rect.left - hostRect.left, top: rect.top - hostRect.top, width: rect.right - rect.left, height: rect.bottom - rect.top });
    };
    const up = (upEvent: PointerEvent) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setMarquee(null);
      const rect = rectTo(upEvent.clientX, upEvent.clientY);
      // Inside a character: a click deselects but stays inside; a drag selects the parts it touches.
      const inside = selectedObjectId && objects.find((item) => item.id === selectedObjectId)?.type === "character" && (activeCharacterPart || characterIsolated) ? selectedObjectId : null;
      if (inside) {
        if (!dragging) { if (!additive) onIsolationEmptyClick?.(); return; }
        const frame = partFrameOf(inside);
        const box = frameBoxOf(frame);
        if (!frame || !box || box.width <= 0 || box.height <= 0) return;
        let keys: string[] = [];
        try {
          keys = (frame.contentWindow as (Window & { cbPartsInRect?: (container: string, x0: number, y0: number, x1: number, y1: number) => string[] }) | null)?.cbPartsInRect?.(
            currentPartContainer(), (rect.left - box.left) / box.width, (rect.top - box.top) / box.height, (rect.right - box.left) / box.width, (rect.bottom - box.top) / box.height) || [];
        } catch { keys = []; }
        onPartsInBox?.(keys, additive);
        return;
      }
      if (!dragging) {
        if (additive) return;
        if (activeCharacterPart) onActiveCharacterPart?.(null);
        else onSelect(null);
        return;
      }
      // Anything the marquee touches is selected; characters use their tight artwork box.
      const hits = objects.filter((item) => (item.type !== "background" || item.placed) && item.type !== "audio" && !item.locked).filter((item) => {
        const element = host.querySelector<HTMLElement>(`[data-editor-object-id="${CSS.escape(item.id)}"]`);
        if (!element) return false;
        const box = (element.querySelector<HTMLElement>(".cb-character-tight-hitbox") || element).getBoundingClientRect();
        const touches = box.width > 0 && box.right >= rect.left && box.left <= rect.right && box.bottom >= rect.top && box.top <= rect.bottom;
        // A drawn line (Illustrator): a marquee inside its box takes it only where it touches the line or its fill.
        if (!touches || item.type !== "drawing" || !enginePaints(item) || (rect.left <= box.left && rect.right >= box.right && rect.top <= box.top && rect.bottom >= box.bottom)) return touches;
        return enginePaintedWithin(item, Math.max(rect.left, box.left), Math.max(rect.top, box.top), Math.min(rect.right, box.right), Math.min(rect.bottom, box.bottom));
      }).map((item) => item.id);
      const next = additive ? Array.from(new Set([...selectedIds, ...hits])) : hits;
      if (onSelectionChange) onSelectionChange(next);
      else onSelect(next[0] ?? null);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const clientToWorld = (clientX: number, clientY: number) => {
    const rect = hostRef.current?.getBoundingClientRect();
    const compensation = renderMode ? 1 : browserZoomFactor;
    return {
      x: (((clientX - (rect?.left || 0)) * compensation) - fit.left - pan.x) / effectiveScale,
      y: (((clientY - (rect?.top || 0)) * compensation) - fit.top - pan.y) / effectiveScale,
    };
  };

  const OPPOSITE_HANDLE: Record<string, string> = { nw: "se", ne: "sw", se: "nw", sw: "ne", n: "s", s: "n", e: "w", w: "e" };

  // ---- Free Transform (Animate). Every drag previews by writing the DOM directly and commits
  // one onTransform on release, so a drag is a single undo step.
  type ScaleSession = {
    object: EditorObject;
    element: HTMLElement;
    start: CharacterTransform;
    stretch: { x: number; y: number };
  };
  const startScaleSession = (object: EditorObject, element: HTMLElement): ScaleSession => {
    const t = resolveObjectTransformAtTime(object, playhead);
    return {
      object,
      element,
      start: { x: t.x, y: t.y, scale: Math.max(0.02, Number(t.scale || 1)), rotation: Number(t.rotation || 0) },
      stretch: stretchNow(object),
    };
  };
  /** Scale by (fx, fy) along the object's own axes about a fixed world point, and preview it.
   *  Uniform changes go to `scale`; non-uniform ones to `stretchX/Y`. */
  const previewScale = (session: ScaleSession, anchor: { x: number; y: number }, fxRaw: number, fyRaw: number, uniform: boolean) => {
    const { object, element, start, stretch } = session;
    let fx = fxRaw;
    let fy = fyRaw;
    let scale = start.scale;
    let stretchX = stretch.x;
    let stretchY = stretch.y;
    if (uniform) {
      fx = fy = clamp(fxRaw, 0.02 / start.scale, 20 / start.scale);
      scale = start.scale * fx;
    } else {
      fx = clamp(fxRaw, 0.02 / stretch.x, 50 / stretch.x);
      fy = clamp(fyRaw, 0.02 / stretch.y, 50 / stretch.y);
      stretchX = stretch.x * fx;
      stretchY = stretch.y * fy;
    }
    const local = toLocal(start.x - anchor.x, start.y - anchor.y, start.rotation);
    const moved = toWorld(local.x * fx, local.y * fy, start.rotation);
    const x = anchor.x + moved.x;
    const y = anchor.y + moved.y;
    element.style.left = `${x}px`;
    element.style.top = `${y}px`;
    showLive(object.id, { x, y, scale, stretchX, stretchY });
    if (object.type === "character") {
      Object.assign(element.style, characterBoxCss((object.sourceWidth || 1920) * scale * stretchX, (object.sourceHeight || 1920) * scale * stretchY));
      const frame = frameRefs.current.get(object.id);
      if (frame) postCharacterEdits(frame, object, undefined, { ...start, x, y, scale });
    } else {
      element.style.transform = layerTransformCss(object, start.rotation, scale, stretchX, stretchY);
    }
    return { x, y, scale, stretchX, stretchY };
  };
  const worldCentreOf = (element: Element) => {
    const rect = element.getBoundingClientRect();
    return clientToWorld(rect.left + rect.width / 2, rect.top + rect.height / 2);
  };

  const beginScale = (event: ReactPointerEvent<HTMLButtonElement>, object: EditorObject, handle = "se") => {
    if (renderMode || !onTransform) return;
    event.preventDefault();
    event.stopPropagation();
    onSelect(object.id);
    const element = event.currentTarget.closest<HTMLElement>("[data-editor-object-id]");
    const box = element?.querySelector<HTMLElement>(".cb-transform-box");
    const pivotElement = box?.querySelector<HTMLElement>(".cb-transform-center-point");
    if (!element || !box || !pivotElement) return;

    // Animate: a handle scales from the opposite handle; Option/Alt scales from the
    // registration point (both sides move); Shift keeps the proportions (corners).
    // Modifiers are read live, so they can be pressed or released mid-drag.
    const oppositeHandle = OPPOSITE_HANDLE[handle] || "nw";
    const oppositeElement = box.querySelector<HTMLElement>(`.cb-corner-${oppositeHandle} .cb-corner-scale-handle, .cb-transform-handle-${oppositeHandle}`);
    const pivotAnchor = worldCentreOf(pivotElement);
    const handleAnchor = oppositeElement ? worldCentreOf(oppositeElement) : pivotAnchor;
    const session = startScaleSession(object, element);
    const pointerStart = clientToWorld(event.clientX, event.clientY);
    const corner = handle.length === 2;
    const scalesX = corner || handle === "e" || handle === "w";
    const scalesY = corner || handle === "n" || handle === "s";
    const minSpan = 1 / Math.max(0.001, effectiveScale);
    let latest: ReturnType<typeof previewScale> | null = null;

    const move = (moveEvent: PointerEvent) => {
      const anchor = moveEvent.altKey ? pivotAnchor : handleAnchor;
      const pointer = clientToWorld(moveEvent.clientX, moveEvent.clientY);
      const from = toLocal(pointerStart.x - anchor.x, pointerStart.y - anchor.y, session.start.rotation);
      const to = toLocal(pointer.x - anchor.x, pointer.y - anchor.y, session.start.rotation);
      const uniform = corner && moveEvent.shiftKey;
      let fx = scalesX && Math.abs(from.x) > minSpan ? to.x / from.x : 1;
      let fy = scalesY && Math.abs(from.y) > minSpan ? to.y / from.y : 1;
      if (uniform) {
        // Project the pointer onto the handle's diagonal so both axes share one factor.
        const length = from.x * from.x + from.y * from.y;
        fx = fy = length > minSpan * minSpan ? (to.x * from.x + to.y * from.y) / length : 1;
      }
      latest = previewScale(session, anchor, fx, fy, uniform);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      if (latest) onTransform(object.id, latest);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up, { once: true });
  };

  // ---- Animate selection: a character is picked only where it is actually drawn. The pixel
  // under the pointer is read from the character's own player canvas; transparent pixels let
  // the press through to whatever is underneath (another object, or the empty canvas).
  const isCharacterPixelOpaque = (object: EditorObject, clientX: number, clientY: number) => {
    // The engine draws it: its own artwork, with the click allowance (Stage C3b).
    if (enginePaints(object)) return enginePaintedAt(object, clientX, clientY);
    const frame = frameRefs.current.get(object.id);
    if (!frame) return true;
    try {
      const native = nativeReady.has(object.id) ? nativeCanvases.current.get(object.id) : null;
      const canvas = native ?? frame.contentDocument?.querySelector("canvas");
      if (!canvas || !canvas.width || !canvas.height) return true;
      const rotation = resolveObjectTransformAtTime(object, playhead).rotation || 0;
      const point = playerPointFromClient(frame, rotation, skewOf(object), Boolean(object.flipX), clientX, clientY);
      if (!point) return false;
      // The player's canvas may cover only the visible part of the player (sharp rendering); the native canvas always covers the whole box.
      const shownView = native ? nativeViewsRef.current.get(object.id) : null;
      const canvasRect = native ? (shownView ? { left: shownView.x * frame.offsetWidth, top: shownView.y * frame.offsetHeight, width: shownView.width * frame.offsetWidth, height: shownView.height * frame.offsetHeight } : { left: 0, top: 0, width: frame.offsetWidth, height: frame.offsetHeight }) : canvas.getBoundingClientRect();
      if (canvasRect.width <= 0 || canvasRect.height <= 0) return true;
      const px = Math.floor(((point.x - canvasRect.left) / canvasRect.width) * canvas.width);
      const py = Math.floor(((point.y - canvasRect.top) / canvasRect.height) * canvas.height);
      if (px < 0 || py < 0 || px >= canvas.width || py >= canvas.height) return false;
      const context = canvas.getContext("2d");
      if (!context) return true;
      // A 1-screen-px tolerance so thin outlines are still easy to click.
      const reach = Math.max(1, Math.round(canvas.width / Math.max(1, canvasRect.width)));
      const x0 = Math.max(0, px - reach), y0 = Math.max(0, py - reach);
      const data = context.getImageData(x0, y0, Math.min(canvas.width - x0, reach * 2 + 1), Math.min(canvas.height - y0, reach * 2 + 1)).data;
      for (let index = 3; index < data.length; index += 4) if (data[index] > 16) return true;
      return false;
    } catch {
      return true; // unreadable player: keep the bounding-box behaviour
    }
  };

  /** Where a press that fell on a transparent part of a character should go instead. */
  const pressTargetBelow = (clientX: number, clientY: number, skipId: string): HTMLElement | null => {
    for (const element of document.elementsFromPoint(clientX, clientY) as HTMLElement[]) {
      const owner = element.closest<HTMLElement>("[data-editor-object-id]");
      if (owner) {
        const id = owner.getAttribute("data-editor-object-id");
        if (!id || id === skipId) continue;
        if (element.classList.contains("cb-character-tight-hitbox")) {
          const below = objects.find((item) => item.id === id);
          if (below && isCharacterPixelOpaque(below, clientX, clientY)) return element;
          continue;
        }
        if (owner.matches(".cb-stage-text, .cb-stage-prop")) return element;
        continue;
      }
      if (element.classList.contains("cb-stage-world")) return element;
      if (element.closest(".cb-stage-background")) return element.closest<HTMLElement>(".cb-stage-world");
      if (element === hostRef.current || element.classList.contains("cb-browser-zoom-stable-viewport")) return element;
    }
    return hostRef.current;
  };

  const redirectTransparentPress = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (renderMode || event.button !== 0) return false;
    const hitbox = (event.target as HTMLElement).closest<HTMLElement>(".cb-character-tight-hitbox");
    if (!hitbox || hitbox.classList.contains("part-mode")) return false;
    const objectId = hitbox.closest<HTMLElement>("[data-editor-object-id]")?.getAttribute("data-editor-object-id");
    const object = objectId ? objects.find((item) => item.id === objectId) : undefined;
    if (!object || !objectId || isCharacterPixelOpaque(object, event.clientX, event.clientY)) return false;
    event.preventDefault();
    event.stopPropagation();
    const next = pressTargetBelow(event.clientX, event.clientY, objectId);
    next?.dispatchEvent(new PointerEvent("pointerdown", {
      bubbles: true, cancelable: true, composed: true,
      clientX: event.clientX, clientY: event.clientY, screenX: event.screenX, screenY: event.screenY,
      button: 0, buttons: event.buttons || 1, pointerId: event.pointerId, pointerType: event.pointerType, isPrimary: event.isPrimary,
      shiftKey: event.shiftKey, altKey: event.altKey, ctrlKey: event.ctrlKey, metaKey: event.metaKey,
    }));
    return true;
  };

  // Illustrator Scale tool (S): press anywhere and drag. The size follows the pointer's distance
  // from the registration point compared with where the press started: dragging away from it
  // makes the object bigger, towards it smaller (each of the object's own axes separately).
  // Shift keeps the proportions. It never flips through the registration point.
  const beginScaleToolDrag = (event: ReactPointerEvent<HTMLElement>) => {
    if (renderMode || !onTransform || toolMode !== "scale" || event.button !== 0 || selectedIds.length !== 1) return false;
    const target = event.target as HTMLElement;
    if (target.closest?.(".cb-transform-handle, .cb-rotate-handle, .cb-transform-center-point, .cb-whole-corner-control, .cb-skew-edge")) return false;
    const object = objects.find((item) => item.id === selectedIds[0]);
    const element = object ? hostRef.current?.querySelector<HTMLElement>(`[data-editor-object-id="${CSS.escape(object.id)}"]`) : null;
    const pivotElement = element?.querySelector<HTMLElement>(".cb-transform-center-point");
    if (!object || !element || !pivotElement) return false;
    event.preventDefault();
    event.stopPropagation();
    const anchor = worldCentreOf(pivotElement);
    const session = startScaleSession(object, element);
    const pointerStart = clientToWorld(event.clientX, event.clientY);
    const from = toLocal(pointerStart.x - anchor.x, pointerStart.y - anchor.y, session.start.rotation);
    // An axis the press started almost on top of the registration point can't be scaled (8 px).
    const minSpan = 8 / Math.max(0.001, effectiveScale);
    let latest: ReturnType<typeof previewScale> | null = null;
    const move = (moveEvent: PointerEvent) => {
      const pointer = clientToWorld(moveEvent.clientX, moveEvent.clientY);
      const to = toLocal(pointer.x - anchor.x, pointer.y - anchor.y, session.start.rotation);
      if (moveEvent.shiftKey) {
        const length = from.x * from.x + from.y * from.y;
        const factor = length > minSpan * minSpan ? (to.x * from.x + to.y * from.y) / length : 1;
        latest = previewScale(session, anchor, factor, factor, true);
      } else {
        const fx = Math.abs(from.x) > minSpan ? to.x / from.x : 1;
        const fy = Math.abs(from.y) > minSpan ? to.y / from.y : 1;
        latest = previewScale(session, anchor, fx, fy, false);
      }
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      if (latest) onTransform(object.id, latest);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up, { once: true });
    return true;
  };

  // Skew (Animate): drag a bounding-box edge. Top/bottom edges slant sideways (skew X),
  // left/right edges up and down (skew Y). The opposite edge stays put; Option/Alt skews
  // around the registration point instead. Shift snaps to 15°.
  const beginSkew = (event: ReactPointerEvent<HTMLElement>, object: EditorObject, edge: "top" | "bottom" | "left" | "right") => {
    if (renderMode || !onTransform) return;
    event.preventDefault();
    event.stopPropagation();
    onSelect(object.id);
    const element = event.currentTarget.closest<HTMLElement>("[data-editor-object-id]");
    const box = element?.querySelector<HTMLElement>(".cb-transform-box");
    if (!element || !box) return;
    const corner = (name: string) => {
      const handle = box.querySelector<HTMLElement>(`.cb-corner-${name} .cb-corner-scale-handle`);
      return handle ? worldCentreOf(handle) : null;
    };
    const nw = corner("nw"), ne = corner("ne"), se = corner("se"), sw = corner("sw");
    if (!nw || !ne || !se || !sw) return;
    const middle = (a: { x: number; y: number }, b: { x: number; y: number }) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
    const dragged = edge === "top" ? middle(nw, ne) : edge === "bottom" ? middle(sw, se) : edge === "left" ? middle(nw, sw) : middle(ne, se);
    const opposite = edge === "top" ? middle(sw, se) : edge === "bottom" ? middle(nw, ne) : edge === "left" ? middle(ne, se) : middle(nw, sw);
    const pivotElement = box.querySelector<HTMLElement>(".cb-transform-center-point");
    const pivot = pivotElement ? worldCentreOf(pivotElement) : opposite;
    const { start, stretch } = startScaleSession(object, element);
    const startSkew = skewOf(object);
    const tanX0 = Math.tan(startSkew.x * Math.PI / 180);
    const tanY0 = Math.tan(startSkew.y * Math.PI / 180);
    // Point in the object's unskewed local frame: q = K₀⁻¹ · R⁻¹ · (p − centre).
    const toUnskewed = (point: { x: number; y: number }) => {
      const local = toLocal(point.x - start.x, point.y - start.y, start.rotation);
      const det = 1 - tanX0 * tanY0 || 1;
      return { u: (local.x - tanX0 * local.y) / det, v: (-tanY0 * local.x + local.y) / det };
    };
    const draggedQ = toUnskewed(dragged);
    const pointerStart = clientToWorld(event.clientX, event.clientY);
    const sideways = edge === "top" || edge === "bottom";
    let latest: TransformPatch | null = null;

    const move = (moveEvent: PointerEvent) => {
      const anchor = moveEvent.altKey ? pivot : opposite;
      const anchorQ = toUnskewed(anchor);
      const pointer = clientToWorld(moveEvent.clientX, moveEvent.clientY);
      const delta = toLocal(pointer.x - pointerStart.x, pointer.y - pointerStart.y, start.rotation);
      let tanX = tanX0;
      let tanY = tanY0;
      if (sideways) {
        const span = draggedQ.v - anchorQ.v;
        if (Math.abs(span) > 0.001) tanX = tanX0 + delta.x / span;
      } else {
        const span = draggedQ.u - anchorQ.u;
        if (Math.abs(span) > 0.001) tanY = tanY0 + delta.y / span;
      }
      let skewX = clamp(Math.atan(tanX) * 180 / Math.PI, -MAX_SKEW, MAX_SKEW);
      let skewY = clamp(Math.atan(tanY) * 180 / Math.PI, -MAX_SKEW, MAX_SKEW);
      if (moveEvent.shiftKey) {
        if (sideways) skewX = Math.round(skewX / 15) * 15;
        else skewY = Math.round(skewY / 15) * 15;
      }
      tanX = Math.tan(skewX * Math.PI / 180);
      tanY = Math.tan(skewY * Math.PI / 180);
      // Keep the anchor where it was: centre = anchor − R · K · q(anchor).
      const skewed = { x: anchorQ.u + tanX * anchorQ.v, y: tanY * anchorQ.u + anchorQ.v };
      const offset = toWorld(skewed.x, skewed.y, start.rotation);
      const x = anchor.x - offset.x;
      const y = anchor.y - offset.y;
      const skew = { x: Math.round(skewX * 100) / 100, y: Math.round(skewY * 100) / 100 };
      element.style.left = `${x}px`;
      element.style.top = `${y}px`;
      element.style.transform = object.type === "character"
        ? characterTransformCss(object, start.rotation, skew)
        : layerTransformCss(object, start.rotation, start.scale, stretch.x, stretch.y, skew);
      latest = { x, y, skewX: skew.x, skewY: skew.y };
      showLive(object.id, latest);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      if (latest) onTransform(object.id, latest);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up, { once: true });
  };

  // Rotation turns about the registration point (Animate), so the centre orbits around it.
  const beginRotation = (event: ReactPointerEvent<HTMLElement>, object: EditorObject) => {
    if (renderMode || !onTransform) return;
    event.preventDefault();
    event.stopPropagation();
    onSelect(object.id);
    const element = event.currentTarget.closest<HTMLElement>("[data-editor-object-id]");
    const box = element?.querySelector<HTMLElement>(".cb-transform-box");
    if (!element || !box) return;
    const pivotRect = (box.querySelector<HTMLElement>(".cb-transform-center-point") || box).getBoundingClientRect();
    const pivotClientX = pivotRect.left + pivotRect.width / 2;
    const pivotClientY = pivotRect.top + pivotRect.height / 2;
    const pivot = clientToWorld(pivotClientX, pivotClientY);
    const startPointerAngle = pointerAngle(event.clientX, event.clientY, pivotClientX, pivotClientY);
    const { start, stretch } = startScaleSession(object, element);
    let latest = { x: start.x, y: start.y, rotation: start.rotation };

    const move = (moveEvent: PointerEvent) => {
      const nowAngle = pointerAngle(moveEvent.clientX, moveEvent.clientY, pivotClientX, pivotClientY);
      const raw = normalizeDegrees(start.rotation + (nowAngle - startPointerAngle));
      const rotation = moveEvent.shiftKey ? Math.round(raw / 45) * 45 : raw;
      const orbit = toWorld(start.x - pivot.x, start.y - pivot.y, rotation - start.rotation);
      latest = { x: pivot.x + orbit.x, y: pivot.y + orbit.y, rotation };
      showLive(object.id, latest);
      element.style.left = `${latest.x}px`;
      element.style.top = `${latest.y}px`;
      if (object.type === "character") {
        element.style.transform = characterTransformCss(object, rotation);
        const frame = frameRefs.current.get(object.id);
        if (frame) postCharacterEdits(frame, object, undefined, { ...start, ...latest });
      } else {
        element.style.transform = layerTransformCss(object, rotation, start.scale, stretch.x, stretch.y);
      }
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      onTransform(object.id, latest);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up, { once: true });
  };

  // ---- The group box: Free Transform on several objects (a ⌘G group or any multi-selection). A
  // corner scales everything from the opposite corner (Option/Alt: from the centre); the ↻ just
  // outside a corner turns everything about the centre (Shift: 45° steps). One edit on release.
  const groupBoxRef = useRef<HTMLDivElement | null>(null);
  const groupBoxIds = !renderMode && !drawTool && (selectionBox || keepsPivot || selectedIds.some((id) => objects.find((item) => item.id === id)?.type !== "drawing")) && onTransformMany && (toolMode === "transform" || toolMode === "scale") && selectedIds.length > 1 && !symbolView
    ? selectedIds.filter((id) => { const item = objects.find((object) => object.id === id); return Boolean(item) && !["audio", "empty"].includes(item!.type) && !(item!.type === "background" && !item!.placed) && !item!.hidden && !item!.locked; })
    : [];
  const [groupBox, setGroupBox] = useState<WorldBox | null>(null);
  // The selection is one whole ⌘G group: its registration point shows, and turning / Option-scaling use it.
  const boxGroup = (() => {
    const first = objects.find((item) => item.id === groupBoxIds[0]);
    const group = first?.group;
    if (!group || group === enteredObjectGroup) return null;
    const members = objects.filter((item) => item.group === group && !item.locked).map((item) => item.id);
    return members.length === selectedIds.length && members.every((id) => selectedIds.includes(id)) ? { id: group, motion: first!.groupMotion } : null;
  })();
  const groupPivotNow = (box: WorldBox) => (boxGroup && groupPivotAtTime(boxGroup.motion, playhead)) || { x: box.left + box.width / 2, y: box.top + box.height / 2 };
  // Measured after each render: the box around what is drawn of each object (characters: their artwork).
  useLayoutEffect(() => {
    const host = hostRef.current;
    let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
    for (const id of groupBoxIds.length > 1 && host ? groupBoxIds : []) {
      const element = host!.querySelector<HTMLElement>(`[data-editor-object-id="${CSS.escape(id)}"]`);
      const rect = (element?.querySelector<HTMLElement>(".cb-character-tight-hitbox") || element)?.getBoundingClientRect();
      if (!rect || (rect.width <= 0 && rect.height <= 0)) continue;
      const a = clientToWorld(rect.left, rect.top);
      const b = clientToWorld(rect.right, rect.bottom);
      left = Math.min(left, a.x); top = Math.min(top, a.y); right = Math.max(right, b.x); bottom = Math.max(bottom, b.y);
    }
    const next = Number.isFinite(left) ? { left, top, width: right - left, height: bottom - top } : null;
    setGroupBox((current) => {
      if (!next || !current) return next === current ? current : next;
      const same = Math.abs(current.left - next.left) + Math.abs(current.top - next.top) + Math.abs(current.width - next.width) + Math.abs(current.height - next.height) < 0.05;
      return same ? current : next;
    });
  });
  const groupSessions = (ids: string[]) => ids.flatMap((id) => {
    const object = objects.find((item) => item.id === id);
    const element = hostRef.current?.querySelector<HTMLElement>(`[data-editor-object-id="${CSS.escape(id)}"]`);
    return object && element ? [startScaleSession(object, element)] : [];
  });
  const endGroupDrag = (move: (event: PointerEvent) => void, commit: () => void) => {
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      if (groupBoxRef.current) groupBoxRef.current.style.transform = "";
      commit();
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up, { once: true });
  };
  const beginGroupScale = (event: ReactPointerEvent<HTMLElement>, ids: string[], box: WorldBox, corner: string) => {
    if (renderMode || !onTransformMany) return;
    event.preventDefault();
    event.stopPropagation();
    const sessions = groupSessions(ids);
    if (!sessions.length) return;
    // Option/Alt scales about the registration point (the box centre for a plain multi-selection).
    const centre = groupPivotNow(box);
    // A side handle (Illustrator) stretches along one axis from the opposite side; with anything turned in the selection
    // a one-axis stretch would bend it, so the side handle then scales evenly instead.
    const side = corner.length === 1 ? corner : null;
    const oneAxis = Boolean(side) && sessions.every((session) => Math.abs(session.start.rotation || 0) < 0.01);
    const opposite = {
      x: side === "n" || side === "s" ? box.left + box.width / 2 : corner.includes("w") ? box.left + box.width : box.left,
      y: side === "e" || side === "w" ? box.top + box.height / 2 : corner.includes("n") ? box.top + box.height : box.top,
    };
    const pointerStart = clientToWorld(event.clientX, event.clientY);
    const smallest = Math.max(...sessions.map((session) => 0.02 / session.start.scale));
    const largest = Math.min(...sessions.map((session) => 20 / session.start.scale));
    let latest: Array<{ id: string; patch: TransformPatch }> | null = null;
    endGroupDrag((moveEvent) => {
      const anchor = moveEvent.altKey ? centre : opposite;
      const pointer = clientToWorld(moveEvent.clientX, moveEvent.clientY);
      if (oneAxis) {
        const horizontal = side === "e" || side === "w";
        const from = horizontal ? pointerStart.x - anchor.x : pointerStart.y - anchor.y;
        const to = horizontal ? pointer.x - anchor.x : pointer.y - anchor.y;
        const raw = Math.abs(from) > 0.5 ? to / from : 1;
        const factor = Math.sign(raw || 1) * Math.max(0.02, Math.abs(raw));
        latest = sessions.map((session) => {
          const next = previewScale(session, anchor, horizontal ? factor : 1, horizontal ? 1 : factor, false);
          return { id: session.object.id, patch: { x: next.x, y: next.y, stretchX: next.stretchX, stretchY: next.stretchY } };
        });
        if (groupBoxRef.current) {
          groupBoxRef.current.style.transformOrigin = `${anchor.x - box.left}px ${anchor.y - box.top}px`;
          groupBoxRef.current.style.transform = horizontal ? `scaleX(${factor})` : `scaleY(${factor})`;
        }
        return;
      }
      const from = { x: pointerStart.x - anchor.x, y: pointerStart.y - anchor.y };
      const length = from.x * from.x + from.y * from.y;
      const factor = clamp(length > 1 ? ((pointer.x - anchor.x) * from.x + (pointer.y - anchor.y) * from.y) / length : 1, smallest, largest);
      latest = sessions.map((session) => {
        const next = previewScale(session, anchor, factor, factor, true);
        return { id: session.object.id, patch: { x: next.x, y: next.y, scale: next.scale } };
      });
      if (groupBoxRef.current) {
        groupBoxRef.current.style.transformOrigin = `${anchor.x - box.left}px ${anchor.y - box.top}px`;
        groupBoxRef.current.style.transform = `scale(${factor})`;
      }
    }, () => { if (latest) onTransformMany(latest); });
  };
  /** Drag the group's registration point anywhere (even off the group); double-click puts it back in the middle. */
  const beginGroupPivotDrag = (event: ReactPointerEvent<HTMLElement>, box: WorldBox) => {
    if (renderMode || !boxGroup || !onSetGroupPivot) return;
    event.preventDefault();
    event.stopPropagation();
    const handle = event.currentTarget;
    const start = groupPivotNow(box);
    const pointerStart = clientToWorld(event.clientX, event.clientY);
    let latest: { x: number; y: number } | null = null;
    const move = (moveEvent: PointerEvent) => {
      const pointer = clientToWorld(moveEvent.clientX, moveEvent.clientY);
      latest = { x: start.x + pointer.x - pointerStart.x, y: start.y + pointer.y - pointerStart.y };
      handle.style.left = `${latest.x - box.left}px`;
      handle.style.top = `${latest.y - box.top}px`;
    };
    const group = boxGroup.id;
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      if (latest) onSetGroupPivot(group, latest.x, latest.y);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up, { once: true });
  };
  const beginGroupRotation = (event: ReactPointerEvent<HTMLElement>, ids: string[], box: WorldBox) => {
    if (renderMode || !onTransformMany || !groupBoxRef.current) return;
    event.preventDefault();
    event.stopPropagation();
    const sessions = groupSessions(ids);
    if (!sessions.length) return;
    // Turns about the registration point (the box centre for a plain multi-selection).
    const centre = groupPivotNow(box);
    const rect = groupBoxRef.current.getBoundingClientRect();
    const zoomNow = rect.width / Math.max(0.001, box.width);
    const centreClientX = rect.left + (centre.x - box.left) * zoomNow;
    const centreClientY = rect.top + (centre.y - box.top) * zoomNow;
    const startAngle = pointerAngle(event.clientX, event.clientY, centreClientX, centreClientY);
    let latest: Array<{ id: string; patch: TransformPatch }> | null = null;
    endGroupDrag((moveEvent) => {
      const raw = normalizeDegrees(pointerAngle(moveEvent.clientX, moveEvent.clientY, centreClientX, centreClientY) - startAngle);
      const turn = moveEvent.shiftKey ? Math.round(raw / 45) * 45 : raw;
      latest = sessions.map(({ object, element, start, stretch }) => {
        const orbit = toWorld(start.x - centre.x, start.y - centre.y, turn);
        const x = centre.x + orbit.x;
        const y = centre.y + orbit.y;
        const rotation = normalizeDegrees(start.rotation + turn);
        showLive(object.id, { x, y, rotation });
        element.style.left = `${x}px`;
        element.style.top = `${y}px`;
        if (object.type === "character") {
          element.style.transform = characterTransformCss(object, rotation);
          const frame = frameRefs.current.get(object.id);
          if (frame) postCharacterEdits(frame, object, undefined, { ...start, x, y, rotation });
        } else {
          element.style.transform = layerTransformCss(object, rotation, start.scale, stretch.x, stretch.y);
        }
        return { id: object.id, patch: { x, y, rotation } };
      });
      groupBoxRef.current!.style.transformOrigin = `${centre.x - box.left}px ${centre.y - box.top}px`;
      groupBoxRef.current!.style.transform = `rotate(${turn}deg)`;
    }, () => { if (latest) onTransformMany(latest); });
  };

  // The registration point can sit anywhere, even off the object; double-click re-centres it.
  const beginPivotDrag = (event: ReactPointerEvent<HTMLButtonElement>, object: EditorObject) => {
    if (renderMode || !onTransform) return;
    event.preventDefault();
    event.stopPropagation();
    onSelect(object.id);
    const marker = event.currentTarget;
    const transformBox = marker.closest<HTMLElement>(".cb-transform-box");
    if (!transformBox) return;
    // Map the pointer into the box's own axes using its corner handles, which already
    // carry the object's rotation, flip and stretch: p = nw + a·(ne − nw) + b·(sw − nw).
    const cornerAt = (corner: string) => {
      const handle = transformBox.querySelector<HTMLElement>(`.cb-corner-${corner} .cb-corner-scale-handle`);
      if (!handle) return null;
      const rect = handle.getBoundingClientRect();
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    };
    const nw = cornerAt("nw");
    const ne = cornerAt("ne");
    const sw = cornerAt("sw");
    if (!nw || !ne || !sw) return;
    const ux = ne.x - nw.x, uy = ne.y - nw.y, vx = sw.x - nw.x, vy = sw.y - nw.y;
    const determinant = ux * vy - uy * vx;
    if (Math.abs(determinant) < 1) return;
    let latestX = object.pivotX ?? 0.5;
    let latestY = object.pivotY ?? 0.5;
    let moved = false;

    const move = (moveEvent: PointerEvent) => {
      moved = true;
      const px = moveEvent.clientX - nw.x;
      const py = moveEvent.clientY - nw.y;
      latestX = clamp((px * vy - py * vx) / determinant, PIVOT_MIN, PIVOT_MAX);
      latestY = clamp((ux * py - uy * px) / determinant, PIVOT_MIN, PIVOT_MAX);
      marker.style.left = `${latestX * 100}%`;
      marker.style.top = `${latestY * 100}%`;
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      if (moved) onTransform(object.id, { pivotX: latestX, pivotY: latestY });
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up, { once: true });
  };

  // ---- Several parts selected (lib/partSelection.ts): the box's move, turn and scale become each
  // part's own edit, about the group's pivot (fixed for the whole gesture).
  const multiPivotRef = useRef<{ key: string; pivot: { x: number; y: number } | null } | null>(null);
  /** Several parts selected (Animate): their one registration point, as 0..1 of their box; the middle until it is dragged. */
  const [groupPartPivot, setGroupPartPivot] = useState<{ id: string; key: string; x: number; y: number } | null>(null);
  const groupPartPivotRef = useRef(groupPartPivot);
  groupPartPivotRef.current = groupPartPivot;
  const groupPivotOf = (objectId: string, key: string) => {
    const gp = groupPartPivotRef.current;
    return gp && gp.id === objectId && gp.key === key ? { x: gp.x, y: gp.y } : { x: 0.5, y: 0.5 };
  };
  const multiPartPatches = (object: EditorObject, key: string, patch: Partial<{ offsetX: number; offsetY: number; rotation: number; scale: number }>) => {
    const frame = partFrameOf(object.id);
    const boundsOf = (member: string) => {
      try { return ((frame?.contentWindow as (Window & { cbPartBoundsOf?: (key: string) => { bounds?: { x: number; y: number; width: number; height: number } } | null }) | null)?.cbPartBoundsOf?.(member)?.bounds) || null; } catch { return null; }
    };
    const sourceWidth = object.sourceWidth || 720;
    const sourceHeight = object.sourceHeight || 960;
    if (multiPivotRef.current?.key !== key) {
      const box = boundsOf(key);
      const at = groupPivotOf(object.id, key);
      multiPivotRef.current = { key, pivot: box ? { x: (box.x + box.width * at.x) * sourceWidth, y: (box.y + box.height * at.y) * sourceHeight } : null };
    }
    return memberPatches(object, key, patch, playhead, sourceWidth, sourceHeight, multiPivotRef.current.pivot, boundsOf);
  };
  if (transformAccessRef) transformAccessRef.current = {
    pivot: () => {
      if (groupBox && groupBoxIds.length > 1) return groupPivotNow(groupBox);
      const point = selectedIds.length === 1 ? hostRef.current?.querySelector(`[data-editor-object-id="${CSS.escape(selectedIds[0])}"] .cb-transform-center-point`) : null;
      return point ? worldCentreOf(point) : null;
    },
    partPatches: (object, key, change) => {
      multiPivotRef.current = null;
      const patches = multiPartPatches(object, key, change);
      multiPivotRef.current = null;
      return patches;
    },
  };
  const onTransformCharacterPart = (id: string, partKey: CharacterPartKey, patch: Partial<{ offsetX: number; offsetY: number; rotation: number; scale: number; stretchX: number; stretchY: number; flipX: boolean; skewX: number; skewY: number }>) => {
    if (isMultiPartKey(partKey) && onTransformCharacterParts) {
      const object = objects.find((item) => item.id === id);
      const patches = object ? multiPartPatches(object, partKey, patch) : {};
      multiPivotRef.current = null;
      onTransformCharacterParts(id, patches);
      return;
    }
    onTransformCharacterPartProp?.(id, partKey, patch);
  };

  const previewCharacterPartTransform = useCallback((object: EditorObject, partKey: CharacterPartKey, patch: Partial<{ offsetX: number; offsetY: number; rotation: number; scale: number; stretchX: number; stretchY: number; flipX: boolean; skewX: number; skewY: number; pivotX: number; pivotY: number }>) => {
    const native = partsNativeRef.current(object);
    const frame = frameRefs.current.get(object.id);
    if (!frame && !native) return;
    // The edits drawn while the gesture lasts: by the engine (native) or sent to the player.
    const show = (edits: NonNullable<EditorObject["partOverrides"]>) => {
      if (native) showLiveParts(object.id, edits as Record<string, PartEdit>);
      else if (frame) postCharacterEdits(frame, object, edits);
    };
    if (isMultiPartKey(partKey)) {
      const resolved = resolvePartOverridesAtTime(object, playhead);
      const merged = { ...resolved };
      for (const [member, memberPatch] of Object.entries(multiPartPatches(object, partKey, patch))) merged[member] = { ...(object.partOverrides?.[member] || {}), ...(resolved[member] || {}), ...memberPatch };
      setPreviewPartOverrides((state) => ({ ...state, [object.id]: { ...(state[object.id] || {}), [partKey]: { ...patch } } }));
      show(merged);
      return;
    }
    const resolved = resolvePartOverridesAtTime(object, playhead);
    const current = resolved[partKey] || resolvePartTransformAtTime(object, partKey, playhead);
    const nextOverride = { ...current, ...patch };
    setPreviewPartOverrides((state) => ({
      ...state,
      [object.id]: { ...(state[object.id] || {}), [partKey]: nextOverride },
    }));
    show({
      ...resolved,
      [partKey]: { ...(object.partOverrides?.[partKey] || {}), ...nextOverride },
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playhead, postCharacterEdits]);

  const beginCharacterPartScale = (event: ReactPointerEvent<HTMLButtonElement>, object: EditorObject) => {
    if (renderMode || !activeCharacterPart || !onTransformCharacterPart) return;
    event.preventDefault();
    event.stopPropagation();
    const box = event.currentTarget.closest<HTMLElement>(".cb-character-part-hitbox");
    if (!box) return;
    // The part turns and scales about its registration point, so measure from the pivot dot.
    const rect = (box.querySelector(".cb-part-pivot-point") || box).getBoundingClientRect();
    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;
    const startDistance = Math.max(6, Math.hypot(event.clientX - centerX, event.clientY - centerY));
    const current = resolvePartTransformAtTime(object, activeCharacterPart, playhead);
    const startScale = Math.max(0.02, Number(current.scale || 1));
    let latestScale = startScale;

    const move = (moveEvent: PointerEvent) => {
      const distance = Math.max(3, Math.hypot(moveEvent.clientX - centerX, moveEvent.clientY - centerY));
      latestScale = clamp(startScale * distance / startDistance, 0.05, 20);
      previewCharacterPartTransform(object, activeCharacterPart, { scale: latestScale });
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setPreviewPartOverrides((state) => ({ ...state, [object.id]: { ...(state[object.id] || {}), [activeCharacterPart]: {} } }));
      onTransformCharacterPart(object.id, activeCharacterPart, { scale: latestScale });
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up, { once: true });
  };

  const beginCharacterPartRotation = (event: ReactPointerEvent<HTMLElement>, object: EditorObject) => {
    if (renderMode || !activeCharacterPart || !onTransformCharacterPart) return;
    event.preventDefault();
    event.stopPropagation();
    const box = event.currentTarget.closest<HTMLElement>(".cb-character-part-hitbox");
    if (!box) return;
    // The part turns and scales about its registration point, so measure from the pivot dot.
    const rect = (box.querySelector(".cb-part-pivot-point") || box).getBoundingClientRect();
    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;
    const startPointerAngle = pointerAngle(event.clientX, event.clientY, centerX, centerY);
    const current = resolvePartTransformAtTime(object, activeCharacterPart, playhead);
    const startRotation = Number(current.rotation || 0);
    let latestRotation = startRotation;

    const move = (moveEvent: PointerEvent) => {
      const nowAngle = pointerAngle(moveEvent.clientX, moveEvent.clientY, centerX, centerY);
      const raw = normalizeDegrees(startRotation + (nowAngle - startPointerAngle));
      latestRotation = moveEvent.shiftKey ? Math.round(raw / 45) * 45 : raw;
      previewCharacterPartTransform(object, activeCharacterPart, { rotation: latestRotation });
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setPreviewPartOverrides((state) => ({ ...state, [object.id]: { ...(state[object.id] || {}), [activeCharacterPart]: {} } }));
      onTransformCharacterPart(object.id, activeCharacterPart, { rotation: latestRotation });
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up, { once: true });
  };

  // Registration point: drag the dot to move it (the part stays put, as in Animate); double-click
  // resets it to bottom-centre. The player does the stage-space maths for the current edit.
  type PivotResult = { pivotX: number; pivotY: number; dx: number; dy: number; offsetX: number; offsetY: number };
  const partPivotAt = (object: EditorObject, partKey: string, clientX: number, clientY: number, reset: boolean): PivotResult | null => {
    const frame = partFrameOf(object.id);
    const rect = frameBoxOf(frame);
    if (!frame || !rect || rect.width <= 0 || rect.height <= 0) return null;
    try {
      const fn = (frame.contentWindow as (Window & { cbPartPivotAt?: (key: string, x: number, y: number, reset: boolean, saved: object) => PivotResult | null }) | null)?.cbPartPivotAt;
      // Measured against the saved edit at the playhead (not a drag preview), so the commit's compensation is exact.
      const saved = resolvePartOverridesAtTime(object, playhead)[partKey] || {};
      return typeof fn === "function" ? fn(partKey, (clientX - rect.left) / rect.width, (clientY - rect.top) / rect.height, reset, saved) : null;
    } catch { return null; }
  };
  const beginPartPivotDrag = (event: ReactPointerEvent<HTMLElement>, object: EditorObject) => {
    if (renderMode || !activeCharacterPart) return;
    if (isMultiPartKey(activeCharacterPart)) {
      // Several parts: one point for all of them, kept while they stay selected (nothing is saved, as in Animate).
      event.preventDefault();
      event.stopPropagation();
      const key = activeCharacterPart, box = event.currentTarget.closest<HTMLElement>(".cb-character-part-hitbox")?.getBoundingClientRect();
      if (!box || box.width <= 0 || box.height <= 0) return;
      const move = (moveEvent: PointerEvent) => (multiPivotRef.current = null, setGroupPartPivot({ id: object.id, key, x: (moveEvent.clientX - box.left) / box.width, y: (moveEvent.clientY - box.top) / box.height }));
      const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); };
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", up, { once: true });
      return;
    }
    if (!onSetCharacterPartPivot) return;
    event.preventDefault();
    event.stopPropagation();
    const partKey = activeCharacterPart;
    let latest: PivotResult | null = null;
    const move = (moveEvent: PointerEvent) => {
      latest = partPivotAt(object, partKey, moveEvent.clientX, moveEvent.clientY, false);
      if (latest) previewCharacterPartTransform(object, partKey, { pivotX: latest.pivotX, pivotY: latest.pivotY, offsetX: latest.offsetX, offsetY: latest.offsetY });
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setPreviewPartOverrides((state) => ({ ...state, [object.id]: { ...(state[object.id] || {}), [partKey]: {} } }));
      const result = latest as PivotResult | null;
      if (result) onSetCharacterPartPivot(object.id, partKey, result.pivotX, result.pivotY, result.dx, result.dy);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up, { once: true });
  };
  const resetPartPivot = (event: ReactMouseEvent<HTMLElement>, object: EditorObject) => {
    event.preventDefault();
    event.stopPropagation();
    if (activeCharacterPart && isMultiPartKey(activeCharacterPart)) { multiPivotRef.current = null; setGroupPartPivot(null); return; }
    if (!activeCharacterPart || !onSetCharacterPartPivot) return;
    const result = partPivotAt(object, activeCharacterPart, 0, 0, true);
    if (result) onSetCharacterPartPivot(object.id, activeCharacterPart, result.pivotX, result.pivotY, result.dx, result.dy);
  };

  // Skew: drag an edge of the part box (top/bottom slant sideways, left/right slant up and down),
  // about the registration point. The player turns the drag into skew angles in stage space.
  const beginCharacterPartSkew = (event: ReactPointerEvent<HTMLElement>, object: EditorObject, edge: "top" | "bottom" | "left" | "right") => {
    if (renderMode || !activeCharacterPart || !onTransformCharacterPart) return;
    event.preventDefault();
    event.stopPropagation();
    const partKey = activeCharacterPart;
    const frame = partFrameOf(object.id);
    const rect = frameBoxOf(frame);
    if (!frame || !rect || rect.width <= 0 || rect.height <= 0) return;
    const solve = (frame.contentWindow as (Window & { cbPartSkewAt?: (key: string, edge: string, x0: number, y0: number, x1: number, y1: number, saved: object) => { skewX: number; skewY: number } | null }) | null)?.cbPartSkewAt;
    if (typeof solve !== "function") return;
    const saved = resolvePartOverridesAtTime(object, playhead)[partKey] || {};
    const x0 = (event.clientX - rect.left) / rect.width, y0 = (event.clientY - rect.top) / rect.height;
    let latest: { skewX: number; skewY: number } | null = null;
    const move = (moveEvent: PointerEvent) => {
      try { latest = solve(partKey, edge, x0, y0, (moveEvent.clientX - rect.left) / rect.width, (moveEvent.clientY - rect.top) / rect.height, saved); } catch { latest = null; }
      if (latest) previewCharacterPartTransform(object, partKey, latest);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setPreviewPartOverrides((state) => ({ ...state, [object.id]: { ...(state[object.id] || {}), [partKey]: {} } }));
      if (latest) onTransformCharacterPart(object.id, partKey, latest);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up, { once: true });
  };

  // Stretch (side handles of the part box, like Animate's): top/bottom change the height, left/right
  // the width, about the registration point. Progress is measured along the part's own width (or
  // height) direction on screen, from the opposite side's handle to this one, so the dragged side
  // follows the pointer under any rotation, skew or zoom and wherever the registration point is.
  // Shift scales both ways (uniform scale) instead.
  const beginCharacterPartStretch = (event: ReactPointerEvent<HTMLElement>, object: EditorObject, side: "n" | "e" | "s" | "w") => {
    if (renderMode || !activeCharacterPart || !onTransformCharacterPart) return;
    event.preventDefault();
    event.stopPropagation();
    const partKey = activeCharacterPart;
    const box = event.currentTarget.closest<HTMLElement>(".cb-character-part-hitbox");
    if (!box) return;
    const centre = (element: Element | null) => { const r = (element || box).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; };
    const pivot = centre(box.querySelector(".cb-part-pivot-point"));
    const handle = centre(event.currentTarget);
    const opposite = centre(box.querySelector(`.cb-part-stretch-handle.${{ n: "s", s: "n", e: "w", w: "e" }[side]}`));
    const ax = handle.x - opposite.x, ay = handle.y - opposite.y, axisLength = Math.hypot(ax, ay);
    if (axisLength < 1) return;
    const ux = ax / axisLength, uy = ay / axisLength;
    const startReach = (handle.x - pivot.x) * ux + (handle.y - pivot.y) * uy;
    if (Math.abs(startReach) < 4) return; // the registration point sits on this side: nothing to stretch from
    const current = resolvePartTransformAtTime(object, partKey, playhead);
    const axis = side === "n" || side === "s" ? "stretchY" : "stretchX";
    const startScale = Math.max(0.02, Number(current.scale || 1)), startStretch = Math.max(0.02, Number(current[axis] ?? 1));
    let latest: Partial<Record<"scale" | "stretchX" | "stretchY", number>> | null = null;
    const move = (moveEvent: PointerEvent) => {
      const factor = clamp(((moveEvent.clientX - pivot.x) * ux + (moveEvent.clientY - pivot.y) * uy) / startReach, 0.05, 20);
      latest = moveEvent.shiftKey
        ? { scale: clamp(startScale * factor, 0.05, 20), [axis]: startStretch }
        : { scale: startScale, [axis]: clamp(startStretch * factor, 0.05, 20) };
      previewCharacterPartTransform(object, partKey, latest);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setPreviewPartOverrides((state) => ({ ...state, [object.id]: { ...(state[object.id] || {}), [partKey]: {} } }));
      if (latest) onTransformCharacterPart(object.id, partKey, latest);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up, { once: true });
  };

  // Part editing state for the canvas: the selected character with one of its parts open.
  const partEditing = !renderMode && (Boolean(activeCharacterPart) || characterIsolated) && Boolean(selectedObjectId);
  const selectedObject = partEditing ? data.objects.find((item) => item.id === selectedObjectId) || null : null;
  const isInsideSelectedCharacter = (target: EventTarget | null) => {
    const element = target as HTMLElement | null;
    if (!element?.closest) return false;
    if (element.closest(".cb-character-part-hitbox, .cb-character-part-hitbox-camera, .cb-persistent-part-replacement-camera")) return true;
    return element.closest("[data-editor-object-id]")?.getAttribute("data-editor-object-id") === selectedObjectId;
  };

  // Is any of the character's artwork under the pointer (within ~2 screen px)? Rigs with named parts
  // answer from the player's per-part pixel test; others fall back to the rendered-canvas check.
  const isCharacterArtworkAt = (object: EditorObject, clientX: number, clientY: number) => {
    const frame = partFrameOf(object.id);
    const rect = frameBoxOf(frame);
    if (frame && rect && rect.width > 0 && rect.height > 0) {
      try {
        const anyPart = (frame.contentWindow as (Window & { cbAnyPartAt?: (x: number, y: number, tol: number) => string | null }) | null)?.cbAnyPartAt;
        const found = typeof anyPart === "function" ? anyPart((clientX - rect.left) / rect.width, (clientY - rect.top) / rect.height, 2 / rect.width) : null;
        if (typeof found === "string") return found !== "";
      } catch { /* fall through */ }
    }
    return isCharacterPixelOpaque(object, clientX, clientY);
  };

  // Is there artwork of this part under the pointer? Asks the (same-origin) player; unknown → yes.
  const isPartPixelAt = (object: EditorObject, partKey: string, clientX: number, clientY: number) => {
    const frame = partFrameOf(object.id);
    const rect = frameBoxOf(frame);
    if (!frame || !rect || rect.width <= 0 || rect.height <= 0) return true;
    try {
      const test = (frame.contentWindow as (Window & { cbPartHitTest?: (key: string, x: number, y: number) => boolean | null }) | null)?.cbPartHitTest;
      return typeof test !== "function" || test(partKey, (clientX - rect.left) / rect.width, (clientY - rect.top) / rect.height) !== false;
    } catch { return true; }
  };

  // Like the Selection (V) tool, only the part's own artwork grabs it. A press on blank space in
  // its box picks another part of the character under the pointer, if any.
  const pressPartBox = (event: ReactPointerEvent<HTMLElement>, object: EditorObject) => {
    if (!activeCharacterPart) return;
    if (event.button !== 0) { event.stopPropagation(); return; } // right-click keeps the selection for its menu
    if (object.partReplacements?.[activeCharacterPart]?.assetUrl) { beginReplacementPartDrag(event, object, activeCharacterPart); return; }
    // Shift+click adds the part under the pointer to the selection, or takes it out (Illustrator).
    if (event.shiftKey && togglePartAt(object, event.clientX, event.clientY)) { event.preventDefault(); event.stopPropagation(); return; }
    // Inside an entered part a press picks its piece.
    if (characterPartEntered && pressSubPart(object, event.clientX, event.clientY, false)) { event.preventDefault(); event.stopPropagation(); return; }
    if (isPartPixelAt(object, activeCharacterPart, event.clientX, event.clientY)) { beginCharacterPartDrag(event, object); return; }
    // A selected piece: a press on another piece of the same part selects that one.
    if (activeCharacterPart.includes("/") && pressSubPart(object, event.clientX, event.clientY, false)) { event.preventDefault(); event.stopPropagation(); return; }
    event.preventDefault();
    event.stopPropagation();
    // Blank space does nothing on a single press; part editing closes on a double-click outside.
    if (isCharacterArtworkAt(object, event.clientX, event.clientY)) requestCharacterPartAtPoint(object, event.clientX, event.clientY);
  };

  const renderPartTransformControls = (object: EditorObject) => (
    <>
      {(["nw", "ne", "se", "sw"] as const).map((handle) => (
        <span key={`part-corner-${handle}`} className={`cb-part-corner-control cb-corner-${handle}`}>
          <button
            type="button"
            className="cb-part-scale-handle"
            onPointerDown={(event) => beginCharacterPartScale(event, object)}
            title="Scale selected group"
            aria-label={`Scale selected body-part group ${handle}`}
          />
          <button
            type="button"
            className="cb-rotate-handle cb-part-rotate-handle"
            onPointerDown={(event) => beginCharacterPartRotation(event, object)}
            title="Rotate selected group. Hold Shift to snap 45°"
            aria-label={`Rotate selected body-part group ${handle}`}
          >↻</button>
        </span>
      ))}
      {/* No ⇄ flip button: Reflect (O, then Enter) mirrors a part on any axis. */}
      {!isMultiPartKey(activeCharacterPart) && (["top", "bottom", "left", "right"] as const).map((edge) => (
        <b key={`part-skew-${edge}`} className={`cb-part-skew-edge ${edge}`} onPointerDown={(event) => beginCharacterPartSkew(event, object, edge)}
          style={{ cursor: skewCursorFor(edge, activeCharacterPart ? Number(getLivePartTransform(object, activeCharacterPart).rotation || 0) : 0) }}
          title="Skew: drag along this edge" />
      ))}
      {!isMultiPartKey(activeCharacterPart) && (["n", "e", "s", "w"] as const).map((side) => {
        const live = activeCharacterPart ? getLivePartTransform(object, activeCharacterPart) : null;
        return (
          <button key={`part-stretch-${side}`} type="button" className={`cb-part-stretch-handle ${side}`}
            onPointerDown={(event) => beginCharacterPartStretch(event, object, side)}
            style={{ cursor: handleCursor(side, Number(live?.rotation || 0), Boolean(live?.flipX)) }}
            title={side === "n" || side === "s" ? "Stretch the height (Shift = scale both ways)" : "Stretch the width (Shift = scale both ways)"}
            aria-label={`Stretch selected body-part group ${side === "n" ? "top" : side === "s" ? "bottom" : side === "e" ? "right" : "left"}`} />
        );
      })}
      {/* Registration point, like the V tool's: the part rotates and scales about it. Drag to move, double-click to reset. */}
      {activeCharacterPart && (() => {
        const pivot = livePartPivot(object, activeCharacterPart);
        return (
          <span
            className="cb-part-pivot-point"
            style={{ left: `${pivot.x * 100}%`, top: `${pivot.y * 100}%` }}
            onPointerDown={(event) => beginPartPivotDrag(event, object)}
            onDoubleClick={(event) => resetPartPivot(event, object)}
            title="Registration point: drag to move where this part rotates and scales from. Double-click to reset."
          />
        );
      })()}
    </>
  );

  const renderCharacterTightHitArea = (object: EditorObject, selected: boolean) => {
    if (renderMode || object.type !== "character") return null;
    const partMode = selected && (Boolean(activeCharacterPart) || characterIsolated);
    // Keep an invisible full-character hit area behind the active part. This lets
    // a double-click on a different body part switch groups immediately while the
    // visible whole-character selection box remains closed during part edit mode.
    return (
      <div
        className={`cb-character-tight-hitbox ${selected ? "selected" : ""} ${partMode ? "part-mode" : ""}`}
        style={getWholeCharacterGroupBoxStyle(object)}
        onPointerDown={(event) => {
          if (partMode) {
            event.preventDefault();
            event.stopPropagation();
            if (event.button !== 0) return; // right-click keeps the selection for its menu
            if (event.shiftKey && togglePartAt(object, event.clientX, event.clientY)) return;
            // A press on a see-through spot inside the character starts a drag-select box.
            if (!isCharacterPixelOpaque(object, event.clientX, event.clientY)) { beginMarquee(event); return; }
            if (pressSubPart(object, event.clientX, event.clientY, event.shiftKey)) return;
            requestCharacterPartAtPoint(object, event.clientX, event.clientY);
            return;
          }
          // Animate: a click selects the whole character (symbol); double-click goes inside it
          // to select a body part (handled by onDoubleClick below).
          beginDrag(event, object);
        }}
        onContextMenu={(event) => openCharacterMenu(event, object)}
        onDoubleClick={(event) => {
          // A double-click on a transparent spot does not enter the character; inside it, it steps out one level.
          if (!isCharacterPixelOpaque(object, event.clientX, event.clientY)) return;
          event.preventDefault();
          event.stopPropagation();
          // A character with an Animate timeline: a double-click steps inside it (⌥ Option + double-click edits a body part instead).
          if (!event.altKey && !partMode && onEnterSymbol && canEnterSymbol?.(object.id)) { onEnterSymbol(object.id); return; }
          if (partMode && doubleClickSubPart(object, event.clientX, event.clientY)) return;
          onSelect(object.id);
          requestCharacterPartAtPoint(object, event.clientX, event.clientY, true);
        }}
        title={canEnterSymbol?.(object.id) ? "Drag to move. Double-click to step inside it (⌥ double-click edits a body part)." : selected ? "Drag to move. Double-click a body part to edit just that part." : "Click to select the character. Double-click to edit a body part."}
      />
    );
  };

  const getLivePartTransform = (object: EditorObject, partKey: string): PartTransform => {
    const base = resolvePartTransformAtTime(object, partKey, playhead);
    const preview = previewPartOverrides[object.id]?.[partKey] || {};
    return { ...base, ...preview, scale: Math.max(0.02, Number(preview.scale ?? base.scale ?? 1)), flipX: typeof preview.flipX === "boolean" ? preview.flipX : Boolean(base.flipX) };
  };

  const getPartControlScreenScale = (object: EditorObject, partKey: string, space: "source" | "camera") => {
    const partScale = Math.max(0.02, Math.abs(Number(getLivePartTransform(object, partKey).scale || 1)));
    // Controls inherit every transform above them. In source mode that is:
    //   stage-world zoom × selected-part scale × browser-zoom counter scale.
    // In camera mode the stage-world scale is not inherited, only part scale and
    // the browser-zoom counter scale are. Divide control dimensions by this exact
    // visual scale so buttons stay the same physical screen size at every zoom.
    const inheritedScale = space === "source"
      ? (effectiveScale * partScale) / Math.max(0.001, browserZoomFactor)
      : partScale / Math.max(0.001, browserZoomFactor);
    return Math.max(0.02, inheritedScale);
  };

  // Registration point of a part (fraction of its box), including a pivot drag in progress.
  const livePartPivot = (object: EditorObject, partKey: string) => {
    if (isMultiPartKey(partKey)) return groupPivotOf(object.id, partKey);
    const preview = previewPartOverrides[object.id]?.[partKey] || {};
    const saved = object.partOverrides?.[partKey] || {};
    return { x: Number(preview.pivotX ?? saved.pivotX ?? 0.5), y: Number(preview.pivotY ?? saved.pivotY ?? 1) };
  };
  /** A part's box widened / heightened by its stretch about the registration point. Stretch is the
   *  innermost step of A = R·K·S, so this plus the box's usual transform matches the player exactly,
   *  and the handles inside the box keep their uniform counter-scale. */
  const stretchPartBounds = <B extends { x: number; y: number; width: number; height: number }>(object: EditorObject, partKey: string, bounds: B): B => {
    const live = getLivePartTransform(object, partKey);
    const sx = Math.max(0.02, Number(live.stretchX ?? 1)), sy = Math.max(0.02, Number(live.stretchY ?? 1));
    if (sx === 1 && sy === 1) return bounds;
    const pivot = livePartPivot(object, partKey);
    return { ...bounds, x: bounds.x + pivot.x * bounds.width * (1 - sx), y: bounds.y + pivot.y * bounds.height * (1 - sy), width: bounds.width * sx, height: bounds.height * sy };
  };

  const getReplacementTransformStyle = (object: EditorObject, partKey: string, space: "source" | "camera") => {
    const transform = getLivePartTransform(object, partKey);
    const characterTransform = resolveObjectTransformAtTime(object, playhead);
    const characterScale = Math.max(0.02, Number(characterTransform.scale || 1));
    const translateX = Number(transform.offsetX || 0) * characterScale * (space === "camera" ? effectiveScale : 1);
    const translateY = Number(transform.offsetY || 0) * characterScale * (space === "camera" ? effectiveScale : 1);
    const scale = Math.max(0.02, Number(transform.scale || 1));
    const pivot = livePartPivot(object, partKey);
    return {
      transformOrigin: `${pivot.x * 100}% ${pivot.y * 100}%`,
      // Same order as the player's A = R·K·S: scale (incl. flip), then skew, then rotate.
      transform: `translate(${translateX}px, ${translateY}px) rotate(${Number(transform.rotation || 0)}deg) skew(${Number(transform.skewX || 0)}deg, ${Number(transform.skewY || 0)}deg) scale(${transform.flipX ? -scale : scale}, ${scale})`,
    } as const;
  };

  const resolveEditablePartEntry = (object: EditorObject, partKey: string, desiredSpace: "source" | "camera") => {
    if (object.partReplacements?.[partKey]?.assetUrl) return resolveReplacementEntry(object, partKey, desiredSpace);
    const live = characterPartBounds[object.id];
    if (live && live.space === desiredSpace) return live;
    return null;
  };

  const beginReplacementPartDrag = (event: ReactPointerEvent<HTMLElement>, object: EditorObject, partKey: CharacterPartKey) => {
    if (renderMode || !onTransformCharacterPart || spacePanning) return;
    event.preventDefault();
    event.stopPropagation();
    onSelect(object.id);
    onActiveCharacterPart?.(partKey);

    // First double-click/select establishes part-edit mode. Once active, dragging the
    // replacement moves the replacement itself rather than the hidden source part.
    if (activeCharacterPart !== partKey) return;

    const pointerId = event.pointerId;
    let startClientX = event.clientX;
    let startClientY = event.clientY;
    const hold = holdToMove(event.clientX, event.clientY, event.currentTarget as HTMLElement, (x, y) => { startClientX = x; startClientY = y; });
    const current = getLivePartTransform(object, partKey);
    const startOffsetX = Number(current.offsetX || 0);
    const startOffsetY = Number(current.offsetY || 0);
    const characterTransform = resolveObjectTransformAtTime(object, playhead);
    const renderedScale = Math.max(0.0001, Number(characterTransform.scale || 1) * effectiveScale);
    const characterRotation = Number(characterTransform.rotation || 0) * Math.PI / 180;
    const flip = object.flipX ? -1 : 1;
    let latestX = startOffsetX;
    let latestY = startOffsetY;

    const move = (moveEvent: PointerEvent) => {
      if (moveEvent.pointerId !== pointerId) return;
      if (!hold.move(moveEvent)) return; // not held long enough yet: the part stays put
      const pointerCompensation = renderMode ? 1 : browserZoomFactor;
      const screenDx = (moveEvent.clientX - startClientX) * pointerCompensation;
      const screenDy = (moveEvent.clientY - startClientY) * pointerCompensation;
      // Convert screen delta back into the source-character coordinate system.
      const localDx = (screenDx * Math.cos(characterRotation) + screenDy * Math.sin(characterRotation)) / renderedScale * flip;
      const localDy = (-screenDx * Math.sin(characterRotation) + screenDy * Math.cos(characterRotation)) / renderedScale;
      latestX = startOffsetX + localDx;
      latestY = startOffsetY + localDy;
      setPreviewPartOverrides((state) => ({
        ...state,
        [object.id]: {
          ...(state[object.id] || {}),
          [partKey]: { ...(state[object.id]?.[partKey] || {}), offsetX: latestX, offsetY: latestY },
        },
      }));
    };

    const up = (upEvent: PointerEvent) => {
      if (upEvent.pointerId !== pointerId) return;
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      setPreviewPartOverrides((state) => ({ ...state, [object.id]: { ...(state[object.id] || {}), [partKey]: {} } }));
      if (hold.end() && (latestX !== startOffsetX || latestY !== startOffsetY)) onTransformCharacterPart(object.id, partKey, { offsetX: latestX, offsetY: latestY });
    };

    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  };

  const renderReplacementContent = (object: EditorObject, partKey: string, replacement: NonNullable<EditorObject["partReplacements"]>[string], label: string) => {
    if (replacement.renderKind === "source-symbol") {
      const effectiveAssetUrl = replacement.assetUrl;
      const separator = effectiveAssetUrl.includes("?") ? "&" : "?";
      const src = `${effectiveAssetUrl}${separator}cbv=3&objectId=${encodeURIComponent(object.id)}&partKey=${encodeURIComponent(partKey)}&assetUrl=${encodeURIComponent(replacement.assetUrl)}`;
      return (
        <iframe
          ref={(node) => {
            const key = `${object.id}::${partKey}`;
            if (node) replacementFrameRefs.current.set(key, node);
            else replacementFrameRefs.current.delete(key);
          }}
          src={src}
          title={replacement.name || label}
          className="cb-part-replacement-source-frame"
          tabIndex={-1}
          onLoad={(event) => postReplacementSeek(event.currentTarget)}
        />
      );
    }
    return <img src={replacement.assetUrl} alt={replacement.name || label} className="cb-part-replacement-preview" draggable={false} />;
  };

  const fallbackReplacementBounds = (object: EditorObject, partKey: string): PartBoundsEntry | null => {
    const key = String(partKey || "").toLowerCase();
    if (String(object.characterId || "").startsWith("html5:")) {
      if (key === "head") return { space: "source", bounds: { x: 0.36, y: 0.067, width: 0.28, height: 0.172 } };
      if (key === "torso") return { space: "source", bounds: { x: 0.29, y: 0.25, width: 0.42, height: 0.34 } };
      if (key === "lefthand") return { space: "source", bounds: { x: 0.235, y: 0.50, width: 0.115, height: 0.155 } };
      if (key === "righthand") return { space: "source", bounds: { x: 0.65, y: 0.50, width: 0.115, height: 0.155 } };
      if (key === "leftleg") return { space: "source", bounds: { x: 0.345, y: 0.69, width: 0.145, height: 0.245 } };
      if (key === "rightleg") return { space: "source", bounds: { x: 0.51, y: 0.69, width: 0.145, height: 0.245 } };
    }
    return null;
  };

  const resolveReplacementEntry = (object: EditorObject, partKey: string, desiredSpace: "source" | "camera"): PartBoundsEntry | null => {
    const saved = savedPartBounds[object.id]?.[partKey];
    if (saved && saved.space === desiredSpace && desiredSpace === "camera") return saved;
    if (desiredSpace === "source") {
      // Prefer the exact source-part bounds captured BEFORE the old part is hidden.
      // This makes a replacement occupy the old head/hand/body slot rather than a
      // guessed character-relative rectangle.
      if (saved && saved.space === "source") {
        const b = saved.bounds;
        const sane = b.width > 0.025 && b.width < 0.65 && b.height > 0.025 && b.height < 0.65;
        if (sane) return saved;
      }
      if (activeCharacterPart === partKey && characterPartBounds[object.id]?.space === "source") {
        const live = characterPartBounds[object.id];
        const b = live.bounds;
        const sane = b.width > 0.025 && b.width < 0.65 && b.height > 0.025 && b.height < 0.65;
        if (sane) return live;
      }
      return fallbackReplacementBounds(object, partKey);
    }
    if (saved && saved.space === "source") {
      const b = saved.bounds;
      const sourceWidth = Math.max(1, Number(object.sourceWidth || 420));
      const sourceHeight = Math.max(1, Number(object.sourceHeight || 760));
      const characterTransform = resolveObjectTransformAtTime(object, playhead);
      const characterScale = Math.max(0.02, Number(characterTransform.scale || 1));
      const objectLeft = Number(characterTransform.x || 0) - sourceWidth * characterScale / 2;
      const objectTop = Number(characterTransform.y || 0) - sourceHeight * characterScale / 2;
      const stageX = objectLeft + b.x * sourceWidth * characterScale;
      const stageY = objectTop + b.y * sourceHeight * characterScale;
      const stageW = b.width * sourceWidth * characterScale;
      const stageH = b.height * sourceHeight * characterScale;
      return {
        space: "camera",
        bounds: {
          x: (fit.left + pan.x + stageX * effectiveScale) / Math.max(1, hostSize.width),
          y: (fit.top + pan.y + stageY * effectiveScale) / Math.max(1, hostSize.height),
          width: (stageW * effectiveScale) / Math.max(1, hostSize.width),
          height: (stageH * effectiveScale) / Math.max(1, hostSize.height),
        },
      };
    }
    const fallback = fallbackReplacementBounds(object, partKey);
    if (fallback) {
      const b = fallback.bounds;
      const sourceWidth = Math.max(1, Number(object.sourceWidth || 420));
      const sourceHeight = Math.max(1, Number(object.sourceHeight || 760));
      const characterTransform = resolveObjectTransformAtTime(object, playhead);
      const characterScale = Math.max(0.02, Number(characterTransform.scale || 1));
      const objectLeft = Number(characterTransform.x || 0) - sourceWidth * characterScale / 2;
      const objectTop = Number(characterTransform.y || 0) - sourceHeight * characterScale / 2;
      const stageX = objectLeft + b.x * sourceWidth * characterScale;
      const stageY = objectTop + b.y * sourceHeight * characterScale;
      const stageW = b.width * sourceWidth * characterScale;
      const stageH = b.height * sourceHeight * characterScale;
      return {
        space: "camera",
        bounds: {
          x: (fit.left + pan.x + stageX * effectiveScale) / Math.max(1, hostSize.width),
          y: (fit.top + pan.y + stageY * effectiveScale) / Math.max(1, hostSize.height),
          width: (stageW * effectiveScale) / Math.max(1, hostSize.width),
          height: (stageH * effectiveScale) / Math.max(1, hostSize.height),
        },
      };
    }
    return null;
  };

  const getWholeCharacterGroupBoxStyle = (object: EditorObject) => {
    const sourceWidth = Math.max(1, Number(object.sourceWidth || 1920));
    const sourceHeight = Math.max(1, Number(object.sourceHeight || 1920));
    const visual = getCharacterVisualBounds(object);
    let minX = visual.x / sourceWidth;
    let minY = visual.y / sourceHeight;
    let maxX = (visual.x + visual.width) / sourceWidth;
    let maxY = (visual.y + visual.height) / sourceHeight;

    Object.entries(object.partReplacements || {}).forEach(([partKey, replacement]) => {
      if (!replacement?.assetUrl) return;
      const entry = resolveReplacementEntry(object, partKey, "source");
      if (!entry) return;
      const b = entry.bounds;
      const t = getLivePartTransform(object, partKey);
      const scale = Math.max(0.02, Number(t.scale || 1));
      const sx = t.flipX ? -scale : scale;
      const sy = scale;
      const angle = Number(t.rotation || 0) * Math.PI / 180;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const originX = b.x + b.width / 2;
      const originY = b.y + b.height;
      const dx = Number(t.offsetX || 0) / sourceWidth;
      const dy = Number(t.offsetY || 0) / sourceHeight;
      const corners = [
        [b.x, b.y],
        [b.x + b.width, b.y],
        [b.x + b.width, b.y + b.height],
        [b.x, b.y + b.height],
      ];
      corners.forEach(([x, y]) => {
        const localX = (x - originX) * sx;
        const localY = (y - originY) * sy;
        const tx = originX + localX * cos - localY * sin + dx;
        const ty = originY + localX * sin + localY * cos + dy;
        minX = Math.min(minX, tx);
        minY = Math.min(minY, ty);
        maxX = Math.max(maxX, tx);
        maxY = Math.max(maxY, ty);
      });
    });

    const padX = 8 / sourceWidth;
    const padY = 8 / sourceHeight;
    minX -= padX;
    minY -= padY;
    maxX += padX;
    maxY += padY;

    return {
      left: `${minX * 100}%`,
      top: `${minY * 100}%`,
      width: `${Math.max(0.002, maxX - minX) * 100}%`,
      height: `${Math.max(0.002, maxY - minY) * 100}%`,
      transform: "none",
    };
  };

  // Single click on a replaced part selects the whole character, unless that part is already selected.
  const clickReplacedPart = (event: ReactMouseEvent<HTMLElement>, object: EditorObject, partKey: string) => {
    event.preventDefault();
    event.stopPropagation();
    onSelect(object.id);
    if (!(selectedObjectId === object.id && activeCharacterPart === partKey)) onActiveCharacterPart?.(null);
  };
  // While a part is entered, the character's other replaced parts are dimmed like the rest of it.
  const isDimmedReplacement = (object: EditorObject, partKey: string) =>
    !renderMode && characterPartEntered && selectedObjectId === object.id && activeCharacterPart !== partKey;

  const renderSourcePartReplacements = (object: EditorObject) => Object.entries(object.partReplacements || {}).map(([partKey, replacement]) => {
    if (!replacement?.assetUrl) return null;
    const entry = resolveReplacementEntry(object, partKey, "source");
    if (!entry) return null;
    const bounds = stretchPartBounds(object, partKey, entry.bounds);
    return (
      <div
        key={`replacement-source-${object.id}-${partKey}`}
        className={`cb-persistent-part-replacement ${replacement.renderKind === "source-symbol" ? "source-symbol" : "image"} ${isDimmedReplacement(object, partKey) ? "cb-part-dimmed" : ""}`}
        style={{
          left: `${bounds.x * 100}%`,
          top: `${bounds.y * 100}%`,
          width: `${Math.max(0.001, bounds.width) * 100}%`,
          height: `${Math.max(0.001, bounds.height) * 100}%`,
          ...getReplacementTransformStyle(object, partKey, "source"),
        }}
        onPointerDown={(event) => {
          if (activeCharacterPart === partKey && selectedObjectId === object.id) beginReplacementPartDrag(event, object, partKey);
          else beginDrag(event, object);
        }}
        onClick={(event) => clickReplacedPart(event, object, partKey)}
        onDoubleClick={(event) => { event.preventDefault(); event.stopPropagation(); pickCharacterPart(object.id, partKey, true); }}
        title={`Click to select only replaced ${partKey}.`}
      >
        {renderReplacementContent(object, partKey, replacement, partKey)}
      </div>
    );
  });

  const renderCameraPartReplacements = (object: EditorObject, index: number) => Object.entries(object.partReplacements || {}).map(([partKey, replacement]) => {
    if (!replacement?.assetUrl) return null;
    const entry = resolveReplacementEntry(object, partKey, "camera");
    if (!entry) return null;
    const bounds = stretchPartBounds(object, partKey, entry.bounds);
    return (
      <div
        key={`replacement-camera-${object.id}-${partKey}`}
        className={`cb-persistent-part-replacement cb-persistent-part-replacement-camera ${replacement.renderKind === "source-symbol" ? "source-symbol" : "image"} ${isDimmedReplacement(object, partKey) ? "cb-part-dimmed" : ""}`}
        style={{
          left: `${bounds.x * hostSize.width}px`,
          top: `${bounds.y * hostSize.height}px`,
          width: `${Math.max(1, bounds.width * hostSize.width)}px`,
          height: `${Math.max(1, bounds.height * hostSize.height)}px`,
          zIndex: 430 + index,
          ...getReplacementTransformStyle(object, partKey, "camera"),
        }}
        onPointerDown={(event) => {
          if (activeCharacterPart === partKey && selectedObjectId === object.id) beginReplacementPartDrag(event, object, partKey);
          else beginDrag(event, object);
        }}
        onClick={(event) => clickReplacedPart(event, object, partKey)}
        onDoubleClick={(event) => { event.preventDefault(); event.stopPropagation(); pickCharacterPart(object.id, partKey, true); }}
        title={`Click to select only replaced ${partKey}.`}
      >
        {renderReplacementContent(object, partKey, replacement, partKey)}
      </div>
    );
  });

  const renderCharacterPartHitArea = (object: EditorObject, selected: boolean) => {
    if (renderMode || !selected || !activeCharacterPart || object.type !== "character") return null;
    const entry = resolveEditablePartEntry(object, activeCharacterPart, "source");
    if (!entry) return null;
    // Measured parts: exactly their pixels (the player pivots on fractions of these bounds). Guessed zones keep padding.
    const bounds = stretchPartBounds(object, activeCharacterPart, object.autoDetectedParts ? entry.bounds : expandSourcePartBounds(object, entry.bounds));
    return (
      <div
        className="cb-character-part-hitbox"
        data-part-key={activeCharacterPart || ""}
        data-part-entered={characterPartEntered ? "1" : undefined}
        style={{
          left: `${bounds.x * 100}%`,
          top: `${bounds.y * 100}%`,
          width: `${Math.max(0.001, bounds.width) * 100}%`,
          height: `${Math.max(0.001, bounds.height) * 100}%`,
          ...getReplacementTransformStyle(object, activeCharacterPart, "source"),
          borderWidth: `${1 / getPartControlScreenScale(object, activeCharacterPart, "source")}px`,
          ["--part-control-zoom" as string]: String(getPartControlScreenScale(object, activeCharacterPart, "source")),
        }}
        onPointerDown={(event) => pressPartBox(event, object)}
        onContextMenu={(event) => openCharacterMenu(event, object)}
        onDoubleClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          if (doubleClickSubPart(object, event.clientX, event.clientY)) return;
          requestCharacterPartAtPoint(object, event.clientX, event.clientY, true);
        }}
        title={characterPartEntered ? "Click a piece inside to select it (Shift+click adds shapes). Double-click a piece to go inside it." : "Drag to move, corners scale or rotate, sides stretch, edges skew. Double-click to go inside."}
      >
        {/* Inside an entered part you work on its pieces (as inside a symbol in Animate): no handles. */}
        {!characterPartEntered && renderPartTransformControls(object)}
      </div>
    );
  };

  /** Screen px per layer px of a drawing (its scale and the stage zoom), so outlines and knobs keep their size on screen. */
  const screenPerLayer = (object: EditorObject) => {
    const viewScale = Math.max(0.02, effectiveScale / Math.max(0.001, browserZoomFactor));
    const stretch = stretchNow(object);
    const layerScale = Math.max(0.02, Number(resolveObjectTransformAtTime(object, playhead).scale || 1));
    return viewScale * layerScale * Math.sqrt(Math.abs(stretch.x * stretch.y) || 1);
  };
  /** A selected drawing's path traced in the selection blue over its own stroke (Illustrator), and a Rectangle-tool rectangle's live corners. */
  const renderPathHighlight = (object: EditorObject, paths: DrawPath[]) => {
    const unit = 1 / screenPerLayer(object);
    const rect = object.rect;
    const showCorners = rect && !penMode && selectedIds.length === 1;
    return (
      <g className="cb-path-highlight">
        {paths.map((path, index) => <path key={index} d={pathD(path)} fill="none" stroke={SELECTION_BLUE} strokeWidth={unit} style={{ pointerEvents: "none" }} />)}
        {/* With the Pencil, Brush, Circle or Rectangle: the selected path's points (Illustrator: solid squares, 5px on screen). */}
        {drawTool && paths.map((path, index) => path.anchors.map((a, i) => <rect key={`a${index}-${i}`} className="cb-path-anchor" x={a.x - 2.5 * unit} y={a.y - 2.5 * unit} width={5 * unit} height={5 * unit} fill={SELECTION_BLUE} style={{ pointerEvents: "none" }} />))}
        {showCorners && renderLiveCorners(object, unit)}
      </g>
    );
  };
  /**
   * Live corners (Illustrator): a knob inside each corner of a Rectangle-tool rectangle, at the centre of its rounding (a fixed
   * distance in when the corner is square). Drag one to round all four corners; click one first to change only that corner.
   */
  const renderLiveCorners = (object: EditorObject, unit: number) => {
    const rect = object.rect;
    if (!rect) return null;
    const lx = Math.min(rect.box.x0, rect.box.x1), hx = Math.max(rect.box.x0, rect.box.x1), ly = Math.min(rect.box.y0, rect.box.y1), hy = Math.max(rect.box.y0, rect.box.y1);
    const fitted = rectCornerRadii(rect.box, rect.radii);
    const corners = [{ x: lx, y: ly, dx: 1, dy: 1 }, { x: hx, y: ly, dx: -1, dy: 1 }, { x: hx, y: hy, dx: -1, dy: -1 }, { x: lx, y: hy, dx: 1, dy: -1 }];
    const minimum = 12 * unit, limit = Math.min(hx - lx, hy - ly) / 2;
    return corners.map((corner, index) => {
      const offset = Math.min(limit, Math.max(minimum, Math.abs(fitted[index])));
      const cx = corner.x + corner.dx * offset, cy = corner.y + corner.dy * offset;
      const picked = liveCorner?.id === object.id && liveCorner.index === index;
      return (
        <g key={index} className="cb-live-corner" style={{ pointerEvents: "all", cursor: "default" }}
          onPointerDown={(event) => beginLiveCorner(event, object, index, corner)}>
          <circle cx={cx} cy={cy} r={7 * unit} fill="transparent" />
          <circle cx={cx} cy={cy} r={3.6 * unit} fill={picked ? SELECTION_BLUE : "#fff"} stroke={SELECTION_BLUE} strokeWidth={unit} />
          <circle cx={cx} cy={cy} r={1.3 * unit} fill={picked ? "#fff" : SELECTION_BLUE} />
        </g>
      );
    });
  };
  const beginLiveCorner = (event: ReactPointerEvent<SVGGElement>, object: EditorObject, index: number, corner: { dx: number; dy: number }) => {
    if (event.button !== 0 || !object.rect) return;
    event.preventDefault();
    event.stopPropagation();
    const rect = object.rect;
    const startLocal = worldToDrawing(object, clientToWorld(event.clientX, event.clientY));
    const fitted = rectCornerRadii(rect.box, rect.radii);
    const startRadius = fitted[index];
    const sign = rect.radii[index] < 0 ? -1 : 1;
    const limit = Math.min(Math.abs(rect.box.x1 - rect.box.x0), Math.abs(rect.box.y1 - rect.box.y0)) / 2;
    // A knob clicked first (filled) is the only corner a drag changes; otherwise all four change together.
    const single = liveCorner?.id === object.id && liveCorner.index === index;
    const startX = event.clientX, startY = event.clientY;
    let dragging = false;
    const move = (moveEvent: PointerEvent) => {
      if (!dragging) {
        if (Math.hypot(moveEvent.clientX - startX, moveEvent.clientY - startY) < 3) return;
        dragging = true;
        window.dispatchEvent(new Event(SCRUB_START));
      }
      const local = worldToDrawing(object, clientToWorld(moveEvent.clientX, moveEvent.clientY));
      const inward = ((local.x - startLocal.x) * corner.dx + (local.y - startLocal.y) * corner.dy) / 2;
      const radius = sign * Math.round(Math.max(0, Math.min(limit, Math.abs(startRadius) + inward)));
      const radii = (single ? rect.radii.map((value, i) => (i === index ? radius : value)) : [radius, radius, radius, radius]) as [number, number, number, number];
      onRectCorners?.(object.id, radii, single);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      // Ends the undo group once the drag's last change has been applied (state updates land a moment later).
      if (dragging) window.setTimeout(() => window.dispatchEvent(new Event(SCRUB_END)), 60);
      else setLiveCorner(single ? null : { id: object.id, index });
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const renderSelectionGizmo = (object: EditorObject, selected: boolean, geometryInset?: number) => {
    if (renderMode || !selected) return null;
    // Only the Selection tool boxes a drawing (Illustrator). Scale and Reflect keep its registration point, which they work about.
    const pivotOnly = !selectionBox && object.type === "drawing";
    if (pivotOnly && (!keepsPivot || selectedIds.length > 1)) return null;
    // No bounding box with a drawing tool in hand (Illustrator): a selected drawing shows its own path and points. Nor with
    // Direct Selection on a drawing, nor with the Pen tools on anything.
    if (penFamily || ((directActive || drawTool) && object.type === "drawing")) return null;
    const partMode = object.type === "character" && (Boolean(activeCharacterPart) || characterIsolated);
    if (partMode) return null;
    const pivotX = clamp(object.pivotX ?? 0.5, PIVOT_MIN, PIVOT_MAX);
    const pivotY = clamp(object.pivotY ?? 0.5, PIVOT_MIN, PIVOT_MAX);
    const characterBoxStyle = object.type === "character" ? getWholeCharacterGroupBoxStyle(object) : undefined;
    // Screen px per box px along each axis. Characters are sized in px; other layers are
    // CSS-scaled (scale × stretch), so their gizmo is counter-scaled per axis to stay crisp.
    const viewScale = Math.max(0.02, effectiveScale / Math.max(0.001, browserZoomFactor));
    const stretch = stretchNow(object);
    const layerScale = object.type === "character" ? 1 : Math.max(0.02, Number(resolveObjectTransformAtTime(object, playhead).scale || 1));
    const zoomX = object.type === "character" ? viewScale : viewScale * layerScale * stretch.x;
    const zoomY = object.type === "character" ? viewScale : viewScale * layerScale * stretch.y;
    // One real screen pixel (half a CSS px on Retina), Illustrator's hairline (lib/boxLook).
    const hair = hairline();
    const lineWidths = `${hair / zoomY}px ${hair / zoomX}px`;
    // A drawing's box sits on its path, not round its stroke (Illustrator's geometric bounds): the line is centred on the path.
    const insetStyle = geometryInset != null && object.type !== "character" ? { inset: `${geometryInset - hair / 2 / zoomY}px ${geometryInset - hair / 2 / zoomX}px` } : {};
    // Several selected: a drawn path shows only its blue trace inside the one selection box (Illustrator), no box of its own.
    if (selectedIds.length > 1 && object.type === "drawing") return null;
    if (!pivotOnly && ((toolMode !== "transform" && toolMode !== "scale") || selectedIds.length > 1)) {
      // Selection tool (V) / multi-selection: Animate's thin blue box hugging the artwork.
      return (
        <div
          className={`cb-selection-outline ${object.type === "character" ? "cb-transform-box-character" : ""}`}
          style={{ ...(characterBoxStyle || {}), ...insetStyle, borderWidth: lineWidths }}
        />
      );
    }
    const boxStyle = {
      ...(characterBoxStyle || {}),
      ...insetStyle,
      ["--whole-control-zoom" as string]: String(Math.sqrt(zoomX * zoomY)),
      ["--cb-gz-x" as string]: String(zoomX),
      ["--cb-gz-y" as string]: String(zoomY),
      // Handles stay upright on a skewed box (see the v134 counter-skew CSS).
      ["--cb-skew-x" as string]: `${skewOf(object).x}deg`,
      ["--cb-skew-y" as string]: `${skewOf(object).y}deg`,
      borderWidth: lineWidths,
    };
    const rotation = resolveObjectTransformAtTime(object, playhead).rotation || 0;
    // Illustrator shows no centre point on an open path (only on closed shapes); the registration point still drags there.
    const openPathOnly = object.type === "drawing" && (object.paths || []).length > 0 && (object.paths || []).every((path) => !path.closed);
    const corners = ["nw", "ne", "se", "sw"] as const;
    const sides = ["n", "e", "s", "w"] as const;
    return (
      <div className={`cb-transform-box ${object.type === "character" ? "cb-transform-box-character" : ""} ${rotationToolActive ? "rotation-tool-active" : ""} ${openPathOnly && !pivotOnly ? "cb-no-centre" : ""} ${pivotOnly ? "cb-box-pivot-only" : ""}`} style={boxStyle}>
        {corners.map((handle) => (
          <span key={`whole-corner-${handle}`} className={`cb-whole-corner-control cb-corner-${handle}`}>
            <button
              type="button"
              className="cb-transform-handle cb-corner-scale-handle"
              style={{ cursor: handleCursor(handle, rotation, object.flipX) }}
              onPointerDown={(event) => beginScale(event, object, handle)}
              tabIndex={-1}
              title="Scale. Shift keeps proportions, Option/Alt scales from the registration point."
              aria-label={`Scale ${handle}`}
            />
            <button
              type="button"
              className="cb-rotate-handle cb-corner-rotate-handle"
              onPointerDown={(event) => beginRotation(event, object)}
              title="Rotate. Hold Shift to snap 45°."
              aria-label={`Rotate ${handle}`}
            >↻</button>
          </span>
        ))}
        {(["top", "bottom", "left", "right"] as const).map((edge) => (
          <b key={`skew-${edge}`} className={`cb-skew-edge ${edge}`} style={{ cursor: skewCursorFor(edge, rotation) }}
            onPointerDown={(event) => beginSkew(event, object, edge)} title="Skew: drag along this edge (Option/Alt = around the registration point, Shift = 15° steps)" />
        ))}
        {sides.map((handle) => (
          <button
            key={`side-${handle}`}
            type="button"
            className={`cb-transform-handle cb-transform-handle-${handle}`}
            style={{ cursor: handleCursor(handle, rotation, object.flipX) }}
            onPointerDown={(event) => beginScale(event, object, handle)}
            tabIndex={-1}
            title="Stretch. Option/Alt stretches from the registration point."
            aria-label={`Scale ${handle}`}
          />
        ))}
        <button
          type="button"
          className="cb-transform-center-point"
          style={{ left: `${pivotX * 100}%`, top: `${pivotY * 100}%` }}
          onPointerDown={(event) => beginPivotDrag(event, object)}
          onDoubleClick={(event) => { event.stopPropagation(); onTransform?.(object.id, { pivotX: 0.5, pivotY: 0.5 }); }}
          title="Registration point: rotation and Option-scaling happen around it. Drag to move, double-click to re-centre."
          aria-label="Registration point"
        />
      </div>
    );
  };

  return (
    <div
      ref={hostRef}
      className={`studio-stage-host relative h-full min-h-[360px] w-full overflow-hidden ${colorPickActive ? `color-pick-active pick-${colorPickCursor}` : ""} ${spacePanning ? "space-panning" : ""} ${directSelect && !renderMode ? "cb-direct-select" : ""} ${rotateHeld && !renderMode ? "cb-rotate-held" : ""} ${rotationToolActive ? "rotation-tool-active" : ""} ${toolMode === "scale" && !renderMode ? "scale-tool-active" : ""} ${toolMode === "zoom" && !renderMode ? `zoom-tool-active ${zoomToolOut ? "zoom-out" : ""}` : ""} ${toolMode === "text" && !renderMode ? "text-tool-active" : ""} ${symbolView && !renderMode ? "cb-symbol-viewing" : ""} ${isolating && !renderMode ? "cb-isolating" : ""} ${engineOn ? "cb-engine-paints" : ""} ${engineOn && engineOffArt ? "cb-engine-off-art" : ""}`}
      onWheel={handleWheel}
      // Scale tool (S) takes the drag before objects or the marquee see it.
      onPointerDownCapture={(event) => {
        // The first press of a click/double-click remembers which part was selected before it,
        // so a double-click can tell "select this part" from "enter the already-selected part".
        if (event.detail <= 1) gestureStartPartRef.current = { objectId: selectedObjectId, part: activeCharacterPart };
        // Hand tool (Space held): pan from anywhere on the canvas. Taken here, before any part, handle
        // or object sees the press, so nothing is picked or moved in any mode.
        // Cmd/Ctrl + Space (Illustrator's temporary Zoom tool): drag a rectangle to zoom in, click to step in;
        // add Option/Alt to step out. Plain Space stays the Hand tool.
        if (spacePanning && !renderMode && event.button === 0 && (event.metaKey || event.ctrlKey)) { beginZoomTool(event); return; }
        if (spacePanning) { beginPan(event); return; }
        // Scissors (C): a click on a drawn line cuts it there; anywhere else does nothing (Illustrator). The top-most line within 6 px.
        if (onCutPath && !renderMode && event.button === 0 && event.nativeEvent.isTrusted) {
          event.preventDefault();
          event.stopPropagation();
          const world = clientToWorld(event.clientX, event.clientY), edge = clientToWorld(event.clientX + 6, event.clientY);
          for (const object of [...objects].reverse()) {
            if (object.type !== "drawing" || object.locked || object.hidden || !object.paths?.length || !showsAt(object, playhead) || (isolating && !inFocus(object))) continue;
            const shown = { ...object, ...resolveObjectTransformAtTime(object, playhead) } as EditorObject;
            const local = worldToDrawing(shown, world), localEdge = worldToDrawing(shown, edge);
            const radius = Math.max(Math.hypot(localEdge.x - local.x, localEdge.y - local.y), (Number(object.strokeWidth) || 0) / 2);
            let best: { path: number; index: number; t: number; d: number } | null = null;
            object.paths.forEach((path, p) => { const hit = hitSegment(path, local, radius); if (hit && (!best || hit.d < best.d)) best = { path: p, index: hit.index, t: hit.t, d: hit.d }; });
            const found = best as { path: number; index: number; t: number; d: number } | null;
            if (found) { onCutPath(object.id, found.path, found.index, found.t); return; }
          }
          return;
        }
        // Rotate (R), Scale (S), Reflect (O) with something selected (Illustrator): a click puts the transformation point (the dot) there,
        // Option+click also opens the tool's dialog; a drag of 4 px or more turns (R) or scales (S) about the point. The dot, the box's
        // handles and the rotate zones keep their own drags.
        if (transformPointTool && !renderMode && event.button === 0 && event.nativeEvent.isTrusted && !event.shiftKey) {
          const host = hostRef.current, target = event.target as HTMLElement;
          const onControl = target.closest?.(".cb-transform-center-point, .cb-part-pivot-point, .cb-group-pivot, .cb-symbol-pivot, .cb-transform-handle, .cb-rotate-handle, .cb-skew-edge, .cb-part-corner-control, .cb-part-rotate-handle, .cb-symbol-turn, .cb-group-rotate");
          const dot = host?.querySelector<HTMLElement>(".cb-symbol-pivot.movable") || host?.querySelector<HTMLElement>(".cb-part-pivot-point") || host?.querySelector<HTMLElement>(".cb-group-pivot") || host?.querySelector<HTMLElement>(".cb-transform-center-point");
          if (dot && !onControl) {
            event.preventDefault();
            event.stopPropagation();
            const startX = event.clientX, startY = event.clientY, pointerId = event.pointerId, alt = event.altKey, tool = transformPointTool;
            const pressTarget = event.target;
            let dragging = false;
            const move = (moveEvent: PointerEvent) => {
              if (dragging || Math.hypot(moveEvent.clientX - startX, moveEvent.clientY - startY) < 4) return;
              dragging = true;
              window.removeEventListener("pointermove", move);
              if (tool === "rotate") {
                const rotate = host?.querySelector<HTMLElement>(".cb-symbol-turn") || host?.querySelector<HTMLElement>(".cb-part-rotate-handle") || host?.querySelector<HTMLElement>(".cb-group-rotate") || host?.querySelector<HTMLElement>(".cb-corner-rotate-handle");
                rotate?.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 0, buttons: 1, pointerId, clientX: startX, clientY: startY, shiftKey: moveEvent.shiftKey }));
              } else if (tool === "scale") {
                beginScaleToolDrag({ button: 0, target: pressTarget, clientX: startX, clientY: startY, preventDefault: () => undefined, stopPropagation: () => undefined } as unknown as ReactPointerEvent<HTMLElement>);
              }
              // The drag that was just started sees where the pointer already is.
              if (tool !== "reflect") window.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, button: 0, buttons: 1, pointerId, clientX: moveEvent.clientX, clientY: moveEvent.clientY, shiftKey: moveEvent.shiftKey }));
            };
            const up = (upEvent: PointerEvent) => {
              window.removeEventListener("pointermove", move);
              window.removeEventListener("pointerup", up);
              if (dragging) return;
              // A click: the dot is dragged from where it is to the click, so the object keeps it as it keeps a dragged one.
              const box = dot.getBoundingClientRect(), x = box.left + box.width / 2, y = box.top + box.height / 2;
              dot.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 0, buttons: 1, pointerId, clientX: x, clientY: y }));
              window.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, button: 0, buttons: 1, pointerId, clientX: upEvent.clientX, clientY: upEvent.clientY }));
              window.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, button: 0, pointerId, clientX: upEvent.clientX, clientY: upEvent.clientY }));
              if (alt) window.setTimeout(() => onTransformPointDialog?.(), 80);
            };
            window.addEventListener("pointermove", move);
            window.addEventListener("pointerup", up);
            return;
          }
        }
        // Rotate tool (R): hand the press to the selection's own rotate handle (pose part, character part, then whole object),
        // so the drag turns it exactly as dragging beside a corner does.
        if (rotateHeld && !renderMode && event.button === 0 && event.nativeEvent.isTrusted) {
          const host = hostRef.current;
          const rotate = host?.querySelector<HTMLElement>(".cb-symbol-turn") || host?.querySelector<HTMLElement>(".cb-part-rotate-handle") || host?.querySelector<HTMLElement>(".cb-group-rotate") || host?.querySelector<HTMLElement>(".cb-corner-rotate-handle");
          if (rotate) {
            event.preventDefault();
            event.stopPropagation();
            rotate.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 0, pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY, shiftKey: event.shiftKey }));
            return;
          }
        }
        // A press in the text being typed moves the caret: nothing is selected or dragged.
        if ((event.target as HTMLElement).closest?.(".cb-stage-text-editing")) { event.stopPropagation(); return; }
        // Text tool (T): a press on a text layer types into it; anywhere else starts new text there.
        if (toolMode === "text" && !renderMode && event.button === 0) {
          event.preventDefault();
          event.stopPropagation();
          const id = (event.target as HTMLElement).closest?.<HTMLElement>("[data-editor-object-id]")?.dataset.editorObjectId;
          // What is painted there (the engine), else the element the browser found.
          const hit = engineOn && engineJudges(event.target as HTMLElement) ? enginePick(event.clientX, event.clientY, pickable) ?? undefined : id ? objects.find((item) => item.id === id) : undefined;
          if (hit?.type === "text" && !hit.locked) onEditText?.(hit.id, event.clientX, event.clientY);
          else { const point = clientToWorld(event.clientX, event.clientY); onCreateText?.(point.x, point.y); }
          return;
        }
        // Zoom tool: every press zooms; nothing is selected or moved.
        if (toolMode === "zoom" && !renderMode && event.button === 0) { beginZoomTool(event); return; }
        // Eyedropper (Recolour panel): this press samples a colour and selects nothing.
        if (colorPickActive && onColorPick) {
          event.preventDefault();
          event.stopPropagation();
          onColorPick(event.clientX, event.clientY, { altKey: event.altKey, shiftKey: event.shiftKey });
          return;
        }
        // Inside a character (Illustrator's isolation mode) a press on empty canvas deselects or starts
        // a drag-select box (beginMarquee); other objects are faded and can't be picked.
        if (partEditing) {
          const target = event.target as HTMLElement;
          const emptyCanvas = target === event.currentTarget || Boolean(target.closest?.(".cb-stage-background"))
            || target.classList?.contains("cb-stage-world") || target.classList?.contains("cb-browser-zoom-stable-viewport");
          if (!emptyCanvas && !isInsideSelectedCharacter(event.target)) event.stopPropagation();
          return;
        }
        if (!beginScaleToolDrag(event) && !redirectToPainted(event, "pointerdown")) redirectTransparentPress(event);
      }}
      onContextMenuCapture={(event) => { redirectToPainted(event, "contextmenu"); }}
      onDoubleClickCapture={(event) => {
        // With the Zoom tool a double-click is just two zoom clicks, and with Lighten/Darken or an
        // eyedropper two colour clicks: it never selects or enters a part.
        if (toolMode === "zoom" || blockDoubleClick || colorPickActive) { event.preventDefault(); event.stopPropagation(); return; }
        // What is painted there gets the double-click (Stage C3b); it comes back through here as that element's.
        if (!partEditing && !symbolView && redirectToPainted(event, "dblclick")) return;
        if (!partEditing && !symbolView) {
          const owner = (event.target as HTMLElement | null)?.closest?.<HTMLElement>("[data-editor-object-id]");
          const object = owner ? objects.find((item) => item.id === owner.getAttribute("data-editor-object-id")) : undefined;
          // Animate: a double-click on an object of a group goes inside the group, with that object picked.
          if (object?.group && object.group !== enteredObjectGroup && !object.locked && onEnterObjectGroup
            && (object.type !== "character" || isCharacterPixelOpaque(object, event.clientX, event.clientY))) {
            event.preventDefault();
            event.stopPropagation();
            onEnterObjectGroup(object.group, object.id);
            return;
          }
          // Inside a group, a double-click on empty canvas (or on the faded scene) steps out of it.
          if (enteredObjectGroup && !object && onObjectGroupStepOut) {
            event.preventDefault();
            event.stopPropagation();
            onObjectGroupStepOut();
            return;
          }
        }
        // Double-click outside the part's solid artwork (blank space, canvas, other objects) steps out
        // one level, like double-clicking outside an isolated group in Illustrator.
        if (!partEditing || !selectedObject) return;
        const target = event.target as HTMLElement | null;
        if (target?.closest?.(".cb-part-pivot-point, .cb-part-corner-control, .cb-part-flip-handle, .cb-part-skew-edge, .cb-part-stretch-handle, .cb-persistent-part-replacement")) return;
        if (isInsideSelectedCharacter(event.target) && isCharacterArtworkAt(selectedObject, event.clientX, event.clientY)) return;
        event.preventDefault();
        event.stopPropagation();
        if (onIsolationStepOut) onIsolationStepOut(); else onActiveCharacterPart?.(null);
      }}
      onPointerDown={(event) => {
        if (beginPan(event)) return;
        // The grey area around the stage (host or its zoom viewport layer) counts as empty canvas.
        const target = event.target as HTMLElement;
        if (target === event.currentTarget || target.classList?.contains("cb-browser-zoom-stable-viewport")) beginMarquee(event);
      }}
      onPointerMove={(event) => { movePan(event); hoverAt(event); }}
      onPointerUp={endPan}
      onPointerCancel={endPan}
    >
      {marquee && <div className="cb-selection-marquee" style={marquee} aria-hidden="true" />}
      {showDiagnostics && <RenderDiagnostics read={readDiagnostics} />}
      <div
        className="cb-browser-zoom-stable-viewport"
        style={{
          position: "absolute",
          left: 0,
          top: 0,
          width: `${hostSize.width}px`,
          height: `${hostSize.height}px`,
          transformOrigin: "0 0",
          ...(renderMode ? { transform: "none" }
            : useCssZoom ? { zoom: 1 / Math.max(0.001, browserZoomFactor) }
              : { transform: `scale(${1 / Math.max(0.001, browserZoomFactor)})` }),
        }}
      >
      <div
        className={`cb-stage-world ${renderMode ? "render-mode" : ""} ${renderMode || clipToStage ? "cb-stage-clipped" : ""} ${showTransparencyGrid ? "cb-transparency-grid" : ""}`}
        style={{
          width: `${width}px`,
          height: `${height}px`,
          // With CSS zoom the element's own left/top are zoomed too, so they are given in stage px.
          ...(useCssZoom ? {
            left: `${(fit.left + pan.x) / effectiveScale}px`,
            top: `${(fit.top + pan.y) / effectiveScale}px`,
            zoom: effectiveScale,
          } : {
            left: `${fit.left + pan.x}px`,
            top: `${fit.top + pan.y}px`,
            transform: `scale(${effectiveScale})`,
          }),
          background: data.background || "#ffffff",
          // Grid squares and lines keep a fixed on-screen size at every zoom (world px = screen px / scale).
          ...(showTransparencyGrid ? {
            ["--cb-grid-line" as string]: `${1 / gridScreenScale}px`,
            ["--cb-grid-minor" as string]: `${5 / gridScreenScale}px`,
            ["--cb-grid-major" as string]: `${50 / gridScreenScale}px`,
          } : {}),
        }}
        onPointerDown={(event) => {
          const target = event.target as HTMLElement;
          const clickedStage = event.target === event.currentTarget || Boolean(target.closest?.(".cb-stage-background"));
          if (!clickedStage) return;
          beginMarquee(event);
        }}

      >
        {data.backgroundImage && <img className="cb-stage-background" src={data.backgroundImage} alt="" draggable={false} />}

        {objects.map((object, index) => {
          if (object.type !== "background" || object.assetKind !== "image" || !object.assetUrl || (object.hidden && !renderMode)) return null;
          if (!object.placed) return <img key={object.id} className="cb-stage-background" src={object.assetUrl} alt="" draggable={false} style={{ opacity: object.opacity ?? 1, zIndex: index + 1 }} />;
          // A placed background is a picture (Animate's bitmap): the size that covers the stage, then its layer's move, scale, turn
          // and tween; picked and dragged like one (lib/scene/backgroundBox).
          if (!showsAt(object, playhead)) return null;
          const shown = resolveObjectTransformAtTime(object, playhead), box = backgroundBox(object, { width, height });
          return (
            <div key={object.id} data-editor-object-id={object.id} data-symbol-focus={inFocus(object) ? "" : undefined} data-engine-drawn={enginePaints(object) ? "" : undefined}
              className={`cb-stage-prop cb-stage-background-layer ${object.locked && !renderMode ? "cb-layer-locked" : ""} ${selectedIds.includes(object.id) && !renderMode ? "selected" : ""}`}
              style={{ left: `${shown.x}px`, top: `${shown.y}px`, opacity: object.opacity ?? 1, zIndex: 100 + index, width: `${box.width}px`, height: `${box.height}px`,
                transform: layerTransformCss(object, shown.rotation || 0, shown.scale || 1, stretchNow(object).x, stretchNow(object).y), transformOrigin: "50% 50%" }}
              onPointerDown={(event) => beginDrag(event, object)}>
              <img className="cb-stage-background" src={object.assetUrl} alt="" draggable={false} />
              {renderSelectionGizmo(object, selectedIds.includes(object.id))}
            </div>
          );
        })}

        {/* Stage C3a: the scene engine's picture, covering the visible part of the canvas at the screen's sharpness. */}
        {engineOn && (
          <canvas ref={engineCanvasRef} className="cb-engine-canvas" aria-hidden="true"
            style={{ position: "absolute", left: `${-(fit.left + pan.x) / effectiveScale}px`, top: `${-(fit.top + pan.y) / effectiveScale}px`,
              width: `${hostSize.width / effectiveScale}px`, height: `${hostSize.height / effectiveScale}px`, zIndex: 50, pointerEvents: "none" }} />
        )}

        {objects.map((object, index) => {
          // Empty timeline layers draw nothing; hidden layers only disappear in the editor.
          if (object.type === "background" || object.type === "audio" || object.type === "empty" || (object.hidden && !renderMode)) return null;
          const lockClass = object.locked && !renderMode ? "cb-layer-locked" : "";
          if (!showsAt(object, playhead)) return null;
          const selected = selectedIds.includes(object.id);
          const resolvedTransform = resolveObjectTransformAtTime(object, playhead);
          const baseStyle = {
            left: `${resolvedTransform.x}px`,
            top: `${resolvedTransform.y}px`,
            opacity: object.opacity ?? 1,
            zIndex: 100 + index,
          };

          if (object.type === "character" && object.assetKind === "animate-createjs" && object.assetUrl) {
            const sourceWidth = object.sourceWidth || 1920;
            const sourceHeight = object.sourceHeight || 1920;
            const scale = resolvedTransform.scale || 0.28;
            const hue = object.characterHue ?? 0;
            const saturation = object.characterSaturation ?? 100;
            const brightness = object.characterBrightness ?? 100;
            const isFreePartCharacter = false;

            // Kissan uses a stage-sized CreateJS viewport. The character root is positioned
            // inside that viewport, so detached source body parts are no longer clipped by
            // the original character bounding box and may travel anywhere on the white stage.
            if (isFreePartCharacter && !renderMode && useCameraRendering) {
              const placeholderStyle = {
                left: `${resolvedTransform.x}px`,
                top: `${resolvedTransform.y}px`,
                ...characterBoxCss(sourceWidth * scale, sourceHeight * scale),
                transform: characterTransformCss(object, resolvedTransform.rotation || 0),
                transformOrigin: "50% 50%",
                zIndex: 350 + index,
                pointerEvents: "none" as const,
              };
              return (
                <div key={object.id} className="cb-freepart-character-layer cb-camera-placeholder-layer" style={{ zIndex: 100 + index }}>
                  <div data-editor-object-id={object.id} className="cb-camera-placeholder-object" style={placeholderStyle}>
                    {/* Replacement parts are rendered once in camera space below. Rendering
                        them here as well caused the duplicate-head issue after a part moved. */}
                    {renderCharacterTightHitArea(object, selected)}
                    {renderSelectionGizmo(object, selected)}
                  </div>
                </div>
              );
            }

            if (isFreePartCharacter && renderMode) {
              return (
                <div key={object.id} className="cb-freepart-character-layer" style={{ zIndex: 100 + index }}>
                  <iframe
                    ref={(node) => {
                      if (node) frameRefs.current.set(object.id, node);
                      else frameRefs.current.delete(object.id);
                    }}
                    data-animate-player="1"
                    title={`${object.name} ${object.actionName || "action"}`}
                    src={`${object.assetUrl}?autoplay=0&muted=1&interactive=0&editorStage=1&viewportWidth=${width}&viewportHeight=${height}&bridge=v30-render`}
                    className="cb-character-source-frame cb-character-stage-frame"
                    style={{ filter: `hue-rotate(${hue}deg) saturate(${saturation}%) brightness(${brightness}%)`, pointerEvents: "none" }}
                    tabIndex={-1}
                  />
                </div>
              );
            }

            return (
              <div
                key={object.id}
                data-editor-object-id={object.id}
                data-symbol-focus={inFocus(object) ? "" : undefined}
                data-native-editing={symbolView?.native && symbolView.objectId === object.id && symbolView.nativeState === "drawn" ? "" : undefined}
                data-engine-drawn={enginePaints(object) ? "" : undefined}
                className={`cb-stage-character ${lockClass} ${selected && !renderMode ? "selected" : ""} ${selected && activeCharacterPart && !renderMode ? "part-edit-mode" : ""}`}
                style={{
                  ...baseStyle,
                  ...characterBoxCss(sourceWidth * scale * stretchNow(object).x, sourceHeight * scale * stretchNow(object).y),
                  transform: characterTransformCss(object, resolvedTransform.rotation || 0),
                  transformOrigin: "50% 50%",
                  pointerEvents: "none",
                }}
              >
                {!editsDrawn.has(object.id) && isPictureUrl(object.previewUrl) && !heldForSwaps(object) && !snapshotUrls[object.id] && (snapshotLooked.has(object.id) || !snapshotKeyOf(object)) && (
                  <img
                    src={object.previewUrl}
                    alt=""
                    draggable={false}
                    className="cb-character-preview-fallback"
                    onError={hideBrokenPicture}
                  />
                )}
                {snapshotUrls[object.id] && (snapshotShown.has(object.id) || !snapshotSettled.has(object.id)) && !renderMode && (
                  <img
                    src={snapshotUrls[object.id]}
                    alt=""
                    draggable={false}
                    className="cb-character-preview-fallback"
                    onError={hideBrokenPicture}
                    style={{
                      objectFit: "fill", zIndex: 5, maxWidth: "none", maxHeight: "none", // the picture can be larger than the box (it covers the player's margin too)
                      ...(snapshotViews[object.id] ? { inset: "auto", left: `${snapshotViews[object.id]!.x * 100}%`, top: `${snapshotViews[object.id]!.y * 100}%`, width: `${snapshotViews[object.id]!.width * 100}%`, height: `${snapshotViews[object.id]!.height * 100}%` } : {}),
                      filter: `hue-rotate(${hue}deg) saturate(${saturation}%) brightness(${brightness}%)` }}
                  />
                )}
                {renderCharacterTightHitArea(object, selected)}
                {playerMounted(object) && (
                  <iframe
                    ref={(node) => {
                      if (node) frameRefs.current.set(object.id, node);
                      else frameRefs.current.delete(object.id);
                    }}
                    data-animate-player="1"
                    data-pad={playerPadOf(object.id)}
                    title={`${object.name} ${object.actionName || "action"}`}
                    // Resolution comes from SET_VIEW messages, not the URL, so zooming never reloads the player.
                    src={`${object.assetUrl}?autoplay=0&muted=1&interactive=1&embeddedMode=1&viewportWidth=${sourceWidth}&viewportHeight=${sourceHeight}&bridge=v94`}
                    className="cb-character-source-frame"
                    style={{
                      // A margin of half a box on every side, so a part dragged out of the character's box still draws (the bridge's ?pad=).
                      ...(playerPadOf(object.id) > 0 ? { position: "absolute", left: `${-playerPadOf(object.id) * 100}%`, top: `${-playerPadOf(object.id) * 100}%`, width: `${(1 + 2 * playerPadOf(object.id)) * 100}%`, height: `${(1 + 2 * playerPadOf(object.id)) * 100}%` } : {}),
                      filter: `hue-rotate(${hue}deg) saturate(${saturation}%) brightness(${brightness}%)`,
                      pointerEvents: "none",
                      transition: snapshotUrls[object.id] && !renderMode ? "none" : "opacity 180ms ease-out",
                      opacity: (nativeReady.has(object.id) && !symbolViewHides(object) && !nativeStandsDown(object)) || heldForSwaps(object) || (!renderMode && !swapGateTimedOut && !editsDrawn.has(object.id)) ? 0 : undefined,
                    }}
                    tabIndex={-1}
                  />
                )}
                {drawsNatively(object as CoverageSource) && !symbolViewHides(object) && !enginePaints(object) && (
                  <NativeCharacterCanvas
                    object={object}
                    seekMs={resolveSourceSeekMs(object, playhead)}
                    hueFilter={`hue-rotate(${hue}deg) saturate(${saturation}%) brightness(${brightness}%)`}
                    onCanvas={onNativeCanvas}
                    onHandle={onNativeHandle}
                    onReady={onNativeReady}
                    onViewApi={onNativeViewApi}
                    playerFrame={() => frameRefs.current.get(object.id)}
                    playerReady={readyCharacterIds.has(object.id)}
                    savedFit={object.nativePoseFit}
                    standDown={nativeStandsDown(object)}
                    partEdits={object.partOverrides || object.partKeyframes ? resolvePartOverridesAtTime(object, playhead) : undefined}
                  />
                )}
                {renderSourcePartReplacements(object)}
                {renderCharacterPartHitArea(object, selected)}
                {renderSelectionGizmo(object, selected)}
              </div>
            );
          }

          if (object.type === "prop" && object.assetKind === "image" && object.assetUrl) {
            // FX / image layers from the library keep their original pixel size, scaled by the layer transform.
            return (
              <div
                key={object.id}
                data-editor-object-id={object.id}
                data-symbol-focus={inFocus(object) ? "" : undefined}
                data-engine-drawn={enginePaints(object) ? "" : undefined}
                className={`cb-stage-prop cb-stage-prop-image ${lockClass} ${selected && !renderMode ? "selected" : ""}`}
                style={{
                  ...baseStyle,
                  width: `${object.sourceWidth || 300}px`,
                  height: `${object.sourceHeight || 300}px`,
                  transform: layerTransformCss(object, resolvedTransform.rotation || 0, resolvedTransform.scale || 1, stretchNow(object).x, stretchNow(object).y),
                  transformOrigin: "50% 50%",
                }}
                onPointerDown={(event) => beginDrag(event, object)}
              >
                <img src={object.assetUrl} alt={object.name} draggable={false} />
                {renderSelectionGizmo(object, selected)}
              </div>
            );
          }

          if (object.type === "drawing") {
            const livePaths = penLive?.[object.id];
            const paths = livePaths ?? (object.paths || []);
            const tight = pathsBounds(paths);
            // The layer's box is centred on its origin. Saved paths are centred there (recentre), but paths being dragged
            // (Pen / Direct Selection) are not yet: use a box spread evenly round the origin, so the line is drawn where it is
            // and not shifted until the drag ends.
            const halfW = Math.max(Math.abs(tight.minX), Math.abs(tight.minX + tight.width)), halfH = Math.max(Math.abs(tight.minY), Math.abs(tight.minY + tight.height));
            const box = livePaths ? { ...tight, minX: -halfW, minY: -halfH, width: halfW * 2, height: halfH * 2 } : tight;
            // Fill, line (width shape, Round edge, dashes) and arrowheads: lib/drawStroke, the same shapes the video renderer draws.
            const { shapes, pad } = drawingShapes(object, paths);
            const w = Math.max(1, box.width + pad * 2), h = Math.max(1, box.height + pad * 2);
            return (
              <div
                key={object.id}
                data-editor-object-id={object.id}
                data-symbol-focus={inFocus(object) ? "" : undefined}
                data-engine-drawn={enginePaints(object) ? "" : undefined}
                className={`cb-stage-drawing ${lockClass} ${selected && !renderMode ? "selected" : ""}`}
                style={{ ...baseStyle, width: `${w}px`, height: `${h}px`, transform: layerTransformCss(object, resolvedTransform.rotation || 0, resolvedTransform.scale || 1, stretchNow(object).x, stretchNow(object).y), transformOrigin: "50% 50%" }}
                onPointerDown={(event) => beginDrag(event, object)}
                onContextMenu={(event) => openShapeMenu(event, object)}
              >
                <svg width={w} height={h} viewBox={`${box.minX - pad} ${box.minY - pad} ${w} ${h}`} style={{ overflow: "visible", display: "block", pointerEvents: "none" }}>
                  {shapes.map((shape, index) => (
                    <path key={index} className="cb-drawing-shape" d={shape.d} fill={shape.fill} stroke={shape.stroke} strokeWidth={shape.strokeWidth} strokeDasharray={shape.dash} opacity={shape.opacity}
                      strokeLinecap={shape.cap} strokeLinejoin={shape.join || "round"} strokeMiterlimit={MITER_LIMIT} style={{ pointerEvents: renderMode ? "none" : "visiblePainted" }} />
                  ))}
                  {selected && !renderMode && !penFamily && !directActive && renderPathHighlight(object, paths)}
                </svg>
                {renderSelectionGizmo(object, selected, pad)}
              </div>
            );
          }

          if (object.type === "text") {
            const editing = !renderMode && editingText?.id === object.id;
            return (
              <div
                key={object.id}
                data-editor-object-id={object.id}
                data-symbol-focus={inFocus(object) ? "" : undefined}
                data-engine-drawn={enginePaints(object) ? "" : undefined}
                className={`cb-stage-text ${lockClass} ${selected && !renderMode && !editing ? "selected" : ""} ${editing ? "cb-stage-text-editing" : ""}`}
                style={{ ...baseStyle, ...textCss(object), transform: layerTransformCss(object, resolvedTransform.rotation || 0, resolvedTransform.scale || 1, stretchNow(object).x, stretchNow(object).y), transformOrigin: "50% 50%" }}
                onPointerDown={(event) => { if (!editing) beginDrag(event, object); }}
                onContextMenu={(event) => { if (!editing) openShapeMenu(event, object); }}
                onDoubleClick={(event) => { if (!editing && !object.locked && toolMode !== "zoom") { event.stopPropagation(); onEditText?.(object.id, event.clientX, event.clientY); } }}
              >
                {editing
                  ? <span key={`edit-${editingText?.nonce}`} ref={textEditRef} className="cb-stage-text-input" contentEditable="plaintext-only" suppressContentEditableWarning spellCheck={false}
                      onInput={(event) => onTextInput?.(object.id, event.currentTarget.innerText.replace(/\n$/, ""))}
                      onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); onTextEditEnd?.(); } }} />
                  : <span className="cb-stage-text-content">{object.text ?? object.name}</span>}
                {!editing && (directActive && selected && !renderMode
                  // Direct Selection (A): Illustrator's point-type marks (baselines and the anchor square), not the box.
                  ? (() => {
                      const view = Math.max(0.02, effectiveScale / Math.max(0.001, browserZoomFactor));
                      const layerScale = Math.max(0.02, Number(resolvedTransform.scale || 1)), stretch = stretchNow(object);
                      return <TextBaselines text={String(object.text ?? object.name ?? "")} align={object.textAlign || "center"} zoomX={view * layerScale * stretch.x} zoomY={view * layerScale * stretch.y} />;
                    })()
                  : renderSelectionGizmo(object, selected))}
              </div>
            );
          }

          return (
            <div
              key={object.id}
              data-editor-object-id={object.id}
              data-symbol-focus={inFocus(object) ? "" : undefined}
              data-engine-drawn={enginePaints(object) ? "" : undefined}
              className={`cb-stage-prop ${lockClass} ${selected && !renderMode ? "selected" : ""}`}
              style={{ ...baseStyle, background: object.fillColor || "#17343a", transform: layerTransformCss(object, resolvedTransform.rotation || 0, resolvedTransform.scale || 1, stretchNow(object).x, stretchNow(object).y), transformOrigin: "50% 50%" }}
              onPointerDown={(event) => beginDrag(event, object)}
            >
              <span>◇</span><small>{object.name}</small>{renderSelectionGizmo(object, selected)}
            </div>
          );
        })}
        {penMode && penMode !== "direct" && !renderMode && (
          <PenOverlay mode={penMode} inactive={directActive} width={width} height={height} zoom={effectiveScale} clientToWorld={clientToWorld}
            drawings={objects.filter((item) => item.type === "drawing" && !item.hidden)} selectedId={selectedObjectId ?? null}
            strokeColor={penStyle.strokeColor} strokeWidth={penStyle.strokeWidth} smooth={penStyle.smooth} pencil={penStyle.pencil}
            onSelect={(id) => onSelect?.(id)} onMode={(next) => onPenMode?.(next)} onCreate={(anchors, closed) => onPenCreate?.(anchors, closed)} onEdit={(id, paths) => onPenEdit?.(id, paths)} onLive={(next) => setPenLive(next ? { [next.id]: next.paths } : null)}
            shapePaths={penShape?.paths} onShape={penShape?.onShape} shapeDrag={penShape?.drag} onShapeClick={penShape?.onClick} fillColor={penStyle.fillColor} brush={penStyle.brush} />
        )}
        {directActive && !renderMode && (
          <DirectOverlay width={width} height={height} zoom={effectiveScale} clientToWorld={clientToWorld} covered={engineCovers}
            drawings={objects.filter((item) => item.type === "drawing" && !item.hidden && showsAt(item, playhead))} selectedIds={selectedIds}
            onSelectIds={(ids) => (onSelectionChange ? onSelectionChange(ids) : onSelect?.(ids[0] ?? null))} onEdit={(id, paths) => onPenEdit?.(id, paths)} onLive={setPenLive}
            onRectCorners={onRectCorners} onMoveMany={onMoveMany} onCopy={onCopyDrawings ? (ids) => { onCopyDrawings(ids); } : undefined}
            paintedUnder={(clientX, clientY, found) => {
              if (!engineOn || !engineJudges(found as HTMLElement | null)) return found;
              const picked = enginePick(clientX, clientY, pickable);
              return picked ? pressElementOf(picked) : null;
            }} />
        )}
        {groupBox && groupBoxIds.length > 1 && !directActive && !directSelect && (() => {
          const zoomNow = Math.max(0.02, effectiveScale / Math.max(0.001, browserZoomFactor));
          return (
            <div ref={groupBoxRef} className="cb-group-box"
              style={{ left: groupBox.left, top: groupBox.top, width: groupBox.width, height: groupBox.height, borderWidth: hairline() / zoomNow, ["--cb-gz" as string]: String(zoomNow) }}>
              {(["nw", "ne", "se", "sw"] as const).map((corner) => (
                <span key={corner} className={`cb-group-corner cb-group-${corner}`}>
                  <button type="button" className="cb-group-rotate" tabIndex={-1} aria-label={`Rotate ${corner}`} title="Turn everything about the centre (Shift: 45° steps)"
                    onPointerDown={(event) => beginGroupRotation(event, groupBoxIds, groupBox)}>↻</button>
                  <button type="button" className="cb-group-scale" tabIndex={-1} aria-label={`Scale ${corner}`} title="Resize everything (Option/Alt: from the centre)"
                    style={{ cursor: corner === "nw" || corner === "se" ? "nwse-resize" : "nesw-resize" }}
                    onPointerDown={(event) => beginGroupScale(event, groupBoxIds, groupBox, corner)} />
                </span>
              ))}
              {/* Illustrator's side handles: stretch the selection along one axis. */}
              {(["n", "e", "s", "w"] as const).map((side) => (
                <span key={side} className={`cb-group-corner cb-group-side-${side}`}>
                  <button type="button" className="cb-group-scale" tabIndex={-1} aria-label={`Scale ${side}`} title="Stretch everything along this side (Option/Alt: from the centre)"
                    style={{ cursor: side === "n" || side === "s" ? "ns-resize" : "ew-resize" }}
                    onPointerDown={(event) => beginGroupScale(event, groupBoxIds, groupBox, side)} />
                </span>
              ))}
              {boxGroup && onSetGroupPivot && (() => {
                const pivot = groupPivotNow(groupBox);
                return (
                  <button type="button" className="cb-group-pivot" tabIndex={-1} aria-label="Group registration point"
                    title="Registration point: the group turns and scales about it, also in its motion. Drag to move it; double-click to put it back in the middle."
                    style={{ left: pivot.x - groupBox.left, top: pivot.y - groupBox.top }}
                    onPointerDown={(event) => beginGroupPivotDrag(event, groupBox)}
                    onDoubleClick={(event) => { event.stopPropagation(); onSetGroupPivot(boxGroup.id, groupBox.left + groupBox.width / 2, groupBox.top + groupBox.height / 2); }} />
                );
              })()}
            </div>
          );
        })()}
      </div>

      {!renderMode && useCameraRendering && cameraCharacterObjects.map((object, index) => {
        const selected = selectedObjectId === object.id;
        const hue = object.characterHue ?? 0;
        const saturation = object.characterSaturation ?? 100;
        const brightness = object.characterBrightness ?? 100;
        return (
          <iframe
            key={`camera-${object.id}`}
            ref={(node) => {
              if (node) frameRefs.current.set(object.id, node);
              else frameRefs.current.delete(object.id);
            }}
            data-animate-player="1"
            data-symbol-focus={inFocus(object) ? "" : undefined}
            title={`${object.name} ${object.actionName || "action"}`}
            src={`${object.assetUrl}?autoplay=0&muted=1&interactive=1&editorStage=1&cameraMode=1&viewportWidth=${width}&viewportHeight=${height}&characterBoxWidth=${object.sourceWidth || 420}&characterBoxHeight=${object.sourceHeight || 760}&qualityScale=${getPlayerQualityScale(width, height)}&bridge=v91`}
            className="cb-character-source-frame cb-character-camera-frame"
            style={{
              filter: `hue-rotate(${hue}deg) saturate(${saturation}%) brightness(${brightness}%)`,
              pointerEvents: "none",
              opacity: object.opacity ?? 1,
              zIndex: 300 + index,
            }}
            tabIndex={-1}
          />
        );
      })}

      {!renderMode && useCameraRendering && cameraCharacterObjects.map((object, index) => (
        <div key={`camera-replacements-${object.id}`}>{renderCameraPartReplacements(object, index)}</div>
      ))}

      {!renderMode && useCameraRendering && cameraCharacterObjects.map((object, index) => {
        if (selectedObjectId !== object.id || !activeCharacterPart) return null;
        const entry = resolveEditablePartEntry(object, activeCharacterPart, "camera");
        if (!entry) return null;
        const bounds = stretchPartBounds(object, activeCharacterPart, object.autoDetectedParts ? entry.bounds : expandCameraPartBounds(entry.bounds));
        return (
          <div
            key={`camera-part-hit-${object.id}`}
            className="cb-character-part-hitbox cb-character-part-hitbox-camera"
            style={{
              left: `${bounds.x * hostSize.width}px`,
              top: `${bounds.y * hostSize.height}px`,
              width: `${Math.max(1, bounds.width * hostSize.width)}px`,
              height: `${Math.max(1, bounds.height * hostSize.height)}px`,
              zIndex: 500 + index,
              ...getReplacementTransformStyle(object, activeCharacterPart, "camera"),
              borderWidth: `${1 / getPartControlScreenScale(object, activeCharacterPart, "camera")}px`,
              ["--part-control-zoom" as string]: String(getPartControlScreenScale(object, activeCharacterPart, "camera")),
            }}
            onPointerDown={(event) => pressPartBox(event, object)}
            onContextMenu={(event) => openCharacterMenu(event, object)}
            onDoubleClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
              requestCharacterPartAtPoint(object, event.clientX, event.clientY, true);
            }}
            title={`Selected ${activeCharacterPart}. Drag the box to move, drag a corner to scale, or hover a corner to reveal rotate.`}
          >
            {renderPartTransformControls(object)}
          </div>
        );
      })}
      {/* Inside a character: the stage only answers double-clicks (a part steps in, elsewhere steps out). */}
      {symbolView && !renderMode && <div className="cb-symbol-overlay" onDoubleClick={(event) => { if (colorPickActive) { event.preventDefault(); event.stopPropagation(); return; } doubleClickInsideSymbol(event); }} onContextMenu={openPartMenu} onPointerDown={(event) => {
          if (spacePanning) return;
          event.stopPropagation();
          // A colour tool (Colour Dropper, Light/Dark, a Find/Replace or Fill/Stroke eyedropper) is waiting for this press: it samples, and nothing is picked or moved.
          if (colorPickActive && onColorPick && event.button === 0) { event.preventDefault(); onColorPick(event.clientX, event.clientY, { altKey: event.altKey, shiftKey: event.shiftKey }); return; }
          // Press a part and drag: it moves. A click picks it (handles appear); a click on nothing drops it.
          if (event.button === 0 && onSymbolDragStart) trackSymbolPointer(event, (nx, ny, shift) => onSymbolDragStart(nx, ny, shift), onSymbolDeselect, onSymbolBoxSelect);
        }} title="Drag a part to move it, click it for handles; double-click a part to step inside it; double-click elsewhere (or Esc) to step out" />}
      {poseMarquee && typeof document !== "undefined" && createPortal(<div className="cb-symbol-marquee" style={{ position: "fixed", left: poseMarquee.left, top: poseMarquee.top, width: poseMarquee.width, height: poseMarquee.height }} aria-hidden="true" />, document.body)}
      {symbolView && !renderMode && symbolBox && (
        <div ref={handlesRef} className="cb-symbol-handles">
          {handleFrame && (() => {
            const [c0, c1, c2, c3] = symbolBox.corners;
            const mid = (p: [number, number], q: [number, number]): [number, number] => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
            const sides: Array<[string, [number, number]]> = [["nw", c0], ["n", mid(c0, c1)], ["ne", c1], ["e", mid(c1, c2)], ["se", c2], ["s", mid(c2, c3)], ["sw", c3], ["w", mid(c3, c0)]];
            const centre: [number, number] = [(c0[0] + c2[0]) / 2, (c0[1] + c2[1]) / 2];
                        const press = (name: string) => (event: ReactPointerEvent<HTMLElement>) => {
              if (event.button !== 0 || !onSymbolHandleStart) return;
              event.stopPropagation();
              event.preventDefault();
              trackSymbolPointer(event, (nx, ny) => onSymbolHandleStart(name, nx, ny));
            };
            return (
              <div className="cb-symbol-box" style={{ left: handleFrame.left, top: handleFrame.top, width: handleFrame.width, height: handleFrame.height }}>
                <svg className="cb-symbol-box-lines" viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true">
                  <polygon points={symbolBox.corners.map((p) => p.join(",")).join(" ")} vectorEffect="non-scaling-stroke" />
                </svg>
                {symbolBox.editable && !symbolBox.multi && ([["skew-n", c0, c1], ["skew-e", c1, c2], ["skew-s", c2, c3], ["skew-w", c3, c0]] as Array<[string, [number, number], [number, number]]>).map(([name, from, to]) => {
                  const centre = mid(from, to), dx = (to[0] - from[0]) * handleFrame.width, dy = (to[1] - from[1]) * handleFrame.height;
                  return <i key={name} className={`cb-symbol-edge ${name}`} role="button" aria-label="Skew along this edge" title="Skew: drag along this edge"
                    style={{ left: `${centre[0] * 100}%`, top: `${centre[1] * 100}%`, width: Math.hypot(dx, dy), transform: `translate(-50%, -50%) rotate(${Math.atan2(dy, dx)}rad)`, cursor: name === "skew-n" || name === "skew-s" ? "ew-resize" : "ns-resize" }}
                    onPointerDown={press(name)} />;
                })}
                {symbolBox.editable && sides.map(([name, point]) => <i key={name} className={`cb-symbol-handle ${name}`} style={{ left: `${point[0] * 100}%`, top: `${point[1] * 100}%` }} role="button" aria-label={`Scale ${name}`} onPointerDown={press(name)} />)}
                {!symbolBox.editable && <b className="cb-symbol-box-note" style={{ left: `${c0[0] * 100}%`, top: `${c0[1] * 100}%` }}>View only</b>}
                {symbolBox.editable && ([["nw", c0], ["ne", c1], ["se", c2], ["sw", c3]] as Array<[string, [number, number]]>).map(([name, point]) => {
                  // Animate: press just outside a corner to turn the part; the rotate arrow shows on hover.
                  const ox = (point[0] - centre[0]) * handleFrame.width, oy = (point[1] - centre[1]) * handleFrame.height, ol = Math.hypot(ox, oy) || 1;
                  return <i key={`turn-${name}`} className="cb-symbol-turn" role="button" aria-label="Rotate" title="Rotate (Shift: 15° steps)"
                    style={{ left: `calc(${point[0] * 100}% + ${(ox / ol) * 22}px)`, top: `calc(${point[1] * 100}% + ${(oy / ol) * 22}px)` }}
                    onPointerDown={press("rotate")} />;
                })}
                {symbolBox.pivot && <i className={`cb-symbol-pivot${symbolBox.editable ? " movable" : ""}`} style={{ left: `${symbolBox.pivot[0] * 100}%`, top: `${symbolBox.pivot[1] * 100}%` }} aria-hidden="true" title={symbolBox.editable ? "Registration point: drag to move where this part turns and scales from; double-click to put it back in the middle" : undefined} onPointerDown={symbolBox.editable ? press("pivot") : undefined} onDoubleClick={symbolBox.editable ? onSymbolPivotReset : undefined} />}
              </div>
            );
          })()}
        </div>
      )}
      </div>
      {partMenu && symbolView && (
        <PartMenu x={partMenu.x} y={partMenu.y} hasPart={partMenu.hasPart}
          onAction={(action) => { setPartMenu(null); if (action === "back") onSymbolDoubleClick?.(null); else if (action !== "swap" && action !== "rig" && action !== "moveUp" && action !== "putBack") onSymbolContext?.(action); }} />
      )}
      {shapeMenu && (
        <div className="cb-frame-menu cb-symbol-menu cb-shape-menu" role="menu" style={{ left: shapeMenu.x, top: shapeMenu.y }} onPointerDown={(event) => event.stopPropagation()}>
          <button type="button" role="menuitem" onClick={() => { setShapeMenu(null); onExpand?.(); }}
            title="Expand (Illustrator): lines become filled shapes that look the same, a fill a shape of its own, text the outlines of its letters">Expand…<kbd>⌘E</kbd></button>
          {onDrawnRig && <><span className="cb-frame-menu-sep" aria-hidden="true" />
            <button type="button" role="menuitem" title="A character drawn here: each part on its own layer, and its parts named (select all its drawings first)" onClick={() => { setShapeMenu(null); onDrawnRig(); }}>Auto rig</button></>}
        </div>
      )}
      {symbolMenu && (
        <div className="cb-frame-menu cb-symbol-menu" role="menu" style={{ left: symbolMenu.x, top: symbolMenu.y }} onPointerDown={(event) => event.stopPropagation()}>
          {onEnterSymbol && <button type="button" role="menuitem" onClick={() => { const id = symbolMenu.objectId; setSymbolMenu(null); onEnterSymbol(id); }}>Edit Symbol<kbd>{canEnterSymbol?.(symbolMenu.objectId) ? "double-click" : ""}</kbd></button>}
          {onEnterSymbol && canEnterSymbol?.(symbolMenu.objectId) && (() => {
            const object = objects.find((item) => item.id === symbolMenu.objectId);
            return object ? <button type="button" role="menuitem" onClick={() => { const at = symbolMenu; setSymbolMenu(null); onSelect(object.id); requestCharacterPartAtPoint(object, at.x, at.y, true); }}>Select Parts<kbd>⌥ double-click</kbd></button> : null;
          })()}
          {onAutoRig && canEnterSymbol?.(symbolMenu.objectId) && <button type="button" role="menuitem" title="Name the parts of this pose" onClick={() => { const id = symbolMenu.objectId; setSymbolMenu(null); onAutoRig(id); }}>Auto rig</button>}
          {onDistributeParts && <>
            <span className="cb-frame-menu-sep" aria-hidden="true" />
            <button type="button" role="menuitem" onClick={() => { setSymbolMenu(null); onDistributeParts("animated"); }}
              title="Each body part (or each selected part) on its own layer, still animated">Distribute to Layers<kbd>⇧⌘D</kbd></button>
            <button type="button" role="menuitem" onClick={() => { setSymbolMenu(null); onDistributeParts("still"); }}
              title="Each body part (or each selected part) as a vector picture of how it looks now — light, but not animated">Distribute as Still (vector)</button>
          </>}
        </div>
      )}
    </div>
  );
}
