"use client";

/**
 * A placed character drawn natively: its pose's own layers and keyframes, with the edits made in
 * the native editor (object.nativePose) laid over them, on a canvas that covers the character's
 * box exactly as its Animate player does. The scene editor uses this; the video renderer uses the
 * same drawing (lib/native/character.ts) from its own page, so a pasted head, retimed frames or a
 * moved part shows in playback and in the exported video.
 *
 * The character's colour rules (Recolour panel), the part tools' edits, part layers and variant swaps are drawn here too. A character
 * with no native edits is drawn here by default when its Animate file is available and nothing on it is drawn only by the player
 * (lib/native/character.ts drawsNatively / covers); otherwise its player stays.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import type { EditorObject } from "@/types";
import type { PartEdit } from "@/lib/native/render";
import { createNativeCharacter, hasNativePose, playerFitOf, type CoverageSource, type Fit, type NativeCharacter, type NativeView } from "@/lib/native/character";

/** How many native characters are still loading: the render page waits for zero before it starts. */
const pending = (delta: number) => {
  const w = window as unknown as { __CBS_NATIVE_PENDING__?: number };
  w.__CBS_NATIVE_PENDING__ = Math.max(0, (w.__CBS_NATIVE_PENDING__ || 0) + delta);
};

export default function NativeCharacterCanvas({ object, seekMs, hueFilter, onCanvas, onHandle, onReady, playerFrame, playerReady, savedFit, partEdits, standDown, onViewApi }: {
  object: EditorObject;
  /** The part tools' edits at the playhead (lib/partKeyframes.ts resolvePartOverridesAtTime): drawn over the pose. */
  partEdits?: Record<string, PartEdit>;
  /** Source time to show, in ms (the same number the player is sent). */
  seekMs: number;
  hueFilter?: string;
  onCanvas?: (id: string, canvas: HTMLCanvasElement | null) => void;
  /** The drawing itself once it is ready: the colour tools ask it for colours (what the Animate player's colour finder does for a player). */
  onHandle?: (id: string, handle: NativeCharacter | null) => void;
  /** Told when the native drawing is ready to replace the player's. */
  onReady?: (id: string, ready: boolean) => void;
  /** The character's Animate player: the pose is placed exactly where the player placed it. */
  playerFrame?: () => HTMLIFrameElement | null | undefined;
  /** True once that player is running (draws again then, with its placement). */
  playerReady?: boolean;
  /** The placement saved with the edits, used until (or without) the player. */
  savedFit?: Fit | null;
  /** The player is shown instead for now (part editing on a character with no native edits: the player draws the drag and the picked part). */
  standDown?: boolean;
  /** Gives the stage a way to say which part of the character's box is on screen (and how many pixels per box pixel): the canvas then covers
   *  and draws just that part, so a zoomed-in character stays sharp at a cost set by the screen. Called with null when the box is drawn whole. */
  onViewApi?: (id: string, setView: ((view: { view: NativeView; scale: number } | null) => void) | null) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [character, setCharacter] = useState<NativeCharacter | null>(null);
  const nativePose = object.nativePose;
  const assetUrl = object.assetUrl;
  const loopMode = object.loopMode;
  const made = useMemo(() => createNativeCharacter({ assetUrl, loopMode, nativePose }), [assetUrl, loopMode, nativePose]);

  useEffect(() => {
    let alive = true;
    pending(1);
    made.load().then((ok) => { if (alive && ok) setCharacter(made); }).catch(() => { /* the player's own drawing stays */ }).finally(() => pending(-1));
    // The drawing on screen stays until the new one is ready, so an edit never flashes the player's original.
    return () => { alive = false; };
  }, [made]);

  // A character with no native edits is drawn natively only while the drawing shows it as its player does (Phase 6: drawn natively by
  // default), and only once the player's own placement is known, so switching over never moves it. Native edits are always drawn.
  const ownPose = hasNativePose(object);
  const covered = Boolean(character && character.covers(object as CoverageSource));
  const fitNow = playerFitOf(playerFrame?.()) ?? savedFit ?? null;
  const placed = ownPose || Boolean(fitNow);
  const ready = covered && placed;
  useEffect(() => {
    onReady?.(object.id, ready);
    return () => onReady?.(object.id, false);
  }, [ready, object.id, onReady]);
  useEffect(() => {
    onHandle?.(object.id, character);
    return () => onHandle?.(object.id, null);
  }, [character, object.id, onHandle]);
  useEffect(() => {
    onCanvas?.(object.id, canvas.current);
    return () => onCanvas?.(object.id, null);
  }, [character, object.id, onCanvas]);

  const rulesKey = JSON.stringify(object.colorReplacements || []);
  const partsKey = JSON.stringify(partEdits || {}) + JSON.stringify(object.onlyParts || []);
  // The part of the box on screen, when the stage has said (see onViewApi); the whole box otherwise.
  const viewRef = useRef<{ view: NativeView; scale: number } | null>(null);
  const drawNow = () => {
    const el = canvas.current;
    if (!el || !character || !ready) return;
    const fit = playerFitOf(playerFrame?.()) ?? savedFit ?? null;
    const shown = viewRef.current;
    if (shown) {
      // The stage sends the part of the box on screen; where that reaches the box's edge, art drawn past the edge is drawn too.
      const ink = character.extent(seekMs, fit), v0 = shown.view;
      const x0 = ink && v0.x <= 0.001 ? Math.min(v0.x, ink.x0 - 0.01) : v0.x, y0 = ink && v0.y <= 0.001 ? Math.min(v0.y, ink.y0 - 0.01) : v0.y;
      const x1 = ink && v0.x + v0.width >= 0.999 ? Math.max(v0.x + v0.width, ink.x1 + 0.01) : v0.x + v0.width, y1 = ink && v0.y + v0.height >= 0.999 ? Math.max(v0.y + v0.height, ink.y1 + 0.01) : v0.y + v0.height;
      const view = { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
      el.style.left = `${view.x * 100}%`; el.style.top = `${view.y * 100}%`; el.style.width = `${view.width * 100}%`; el.style.height = `${view.height * 100}%`;
      character.draw(el, seekMs, shown.scale, fit, view);
    } else {
      // Art drawn inside the character past its box (the drawing tools): the canvas covers the box and that art too, so nothing is cut off.
      const ink = character.extent(seekMs, fit);
      if (ink && (ink.x0 < -0.001 || ink.y0 < -0.001 || ink.x1 > 1.001 || ink.y1 > 1.001)) {
        const x0 = Math.min(0, ink.x0 - 0.01), y0 = Math.min(0, ink.y0 - 0.01), x1 = Math.max(1, ink.x1 + 0.01), y1 = Math.max(1, ink.y1 + 0.01);
        const view = { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
        el.style.left = `${view.x * 100}%`; el.style.top = `${view.y * 100}%`; el.style.width = `${view.width * 100}%`; el.style.height = `${view.height * 100}%`;
        character.draw(el, seekMs, Math.min(2, window.devicePixelRatio || 1), fit, view);
        return;
      }
      el.style.left = el.style.top = el.style.width = el.style.height = "";
      character.draw(el, seekMs, Math.min(2, window.devicePixelRatio || 1), fit);
    }
  };
  const drawNowRef = useRef(drawNow);
  drawNowRef.current = drawNow;
  useEffect(() => {
    onViewApi?.(object.id, (next) => { viewRef.current = next; drawNowRef.current(); });
    return () => onViewApi?.(object.id, null);
  }, [object.id, onViewApi]);
  // The colour rules and part edits only when they change: setting the part edits drops the ink-extent cache (one extra
  // render and pixel scan per frame), so it must not happen on every playhead move.
  useEffect(() => {
    const el = canvas.current;
    if (!el || !character) return;
    character.setColourRules(object.colorReplacements);
    character.setPartEdits(partEdits);
    character.setOnlyParts(object.onlyParts);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [character, ready, rulesKey, partsKey]);
  useEffect(() => {
    drawNowRef.current();
  }, [character, ready, seekMs, playerReady, rulesKey, partsKey]);

  return (
    <canvas ref={canvas} width={720} height={960} data-native-character={object.id} className="cb-native-character-canvas"
      style={{ filter: hueFilter, visibility: ready && !standDown ? "visible" : "hidden" }} />
  );
}
