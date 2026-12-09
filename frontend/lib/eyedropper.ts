/**
 * Colour Dropper (i), Illustrator's Eyedropper: what an object looks like ("appearance"), read from the object itself (never from
 * pixels), and put onto other objects without touching their shape, place, size, turn, points, name, layer or words.
 *
 * - readAppearance: the look of a drawing or a text layer, only the parts ticked under "Eyedropper Picks Up".
 * - applyAppearance: that look onto a drawing, text layer or picture, only the parts ticked under "Eyedropper Applies".
 *   mode "replace" (click, Option+click) sets every part the look has; mode "add" (Shift+Option+click) only gives the target
 *   what it has none of (a fill where it has no fill, a stroke where it has no stroke, an outline / shadow on text without one),
 *   since a CB object has one fill and one stroke (Illustrator would stack a second one).
 * - applyColour: Shift+click, one colour into the Fill or the Stroke only.
 *
 * Everything is copied by value (a fresh object for each target), so no two objects share an editable part.
 */
import { capOf, joinOf, plainEnds } from "./drawStroke";
import type { ArrowHead, BrushKind, BrushTip, EditorObject, StrokeProfile } from "../types";

/** The parts of a look the Eyedropper Options dialog can tick on or off, the same list for Picks Up and for Applies. */
export const DROPPER_KEYS = [
  "opacity", "fill",
  "strokeColour", "strokeWeight", "strokeCap", "strokeJoin", "strokeDash", "strokeShape", "arrows", "brush",
  "font", "size", "tracking", "leading", "shadow",
  "align",
] as const;
export type DropperKey = typeof DROPPER_KEYS[number];
export type DropperFilter = Record<DropperKey, boolean>;
/** Raster sample: the colour of one screen pixel, or the average of 3 × 3 / 5 × 5 pixels around it. */
export type DropperSample = 1 | 3 | 5;
export type DropperPrefs = { picks: DropperFilter; applies: DropperFilter; sample: DropperSample };

/** The dialog's tree: groups and what is under each (a group's box ticks or clears all of its own). */
export const DROPPER_TREE: Array<{ label: string; children: Array<{ label: string; keys?: DropperKey[]; children?: Array<{ label: string; keys: DropperKey[] }> }> }> = [
  { label: "Appearance", children: [
    { label: "Transparency", children: [{ label: "Opacity", keys: ["opacity"] }] },
    { label: "Fill", children: [{ label: "Colour", keys: ["fill"] }] },
    { label: "Stroke", children: [
      { label: "Colour", keys: ["strokeColour"] }, { label: "Weight", keys: ["strokeWeight"] }, { label: "Cap", keys: ["strokeCap"] },
      { label: "Corner", keys: ["strokeJoin"] }, { label: "Dashed Line", keys: ["strokeDash"] }, { label: "Stroke shape", keys: ["strokeShape"] },
      { label: "Arrowheads", keys: ["arrows"] }, { label: "Brush", keys: ["brush"] },
    ] },
  ] },
  { label: "Character", children: [
    { label: "Font", keys: ["font"] }, { label: "Size", keys: ["size"] }, { label: "Tracking", keys: ["tracking"] },
    { label: "Leading", keys: ["leading"] }, { label: "Shadow", keys: ["shadow"] },
  ] },
  { label: "Paragraph", children: [{ label: "Alignment", keys: ["align"] }] },
];

const allOn = (): DropperFilter => Object.fromEntries(DROPPER_KEYS.map((key) => [key, true])) as DropperFilter;
export const DROPPER_DEFAULTS: DropperPrefs = { picks: allOn(), applies: allOn(), sample: 1 };

/** Saved preferences, filled in with the defaults for anything missing (an older save, a new key). */
export function normalizeDropperPrefs(raw: unknown): DropperPrefs {
  const value = (raw && typeof raw === "object" ? raw : {}) as Partial<DropperPrefs>;
  const filter = (input: unknown): DropperFilter => {
    const given = (input && typeof input === "object" ? input : {}) as Partial<DropperFilter>;
    return Object.fromEntries(DROPPER_KEYS.map((key) => [key, typeof given[key] === "boolean" ? given[key] : true])) as DropperFilter;
  };
  const sample = value.sample === 3 || value.sample === 5 ? value.sample : 1;
  return { picks: filter(value.picks), applies: filter(value.applies), sample };
}

/**
 * A look, in CB's terms. A key that is present was picked up; `null` means "none" / "not set" on the source (no fill, no stroke,
 * no dashes, a plain stroke shape, no brush), which the target then also gets.
 */
export type Appearance = {
  /** What it was read from: a drawing, a text layer, or only a colour (a picture, a character, a pixel). */
  from: "drawing" | "text" | "colour";
  opacity?: number | null;
  fill?: string | null;
  stroke?: string | null;
  strokeWidth?: number | null;
  strokeCap?: EditorObject["strokeCap"] | null;
  strokeJoin?: EditorObject["strokeJoin"] | null;
  dash?: { dash: number; gap: number | null; dash2: number | null; gap2: number | null } | null;
  shape?: { profile: StrokeProfile; round: number | null } | null;
  arrows?: { start: ArrowHead | null; end: ArrowHead | null };
  brush?: { kind: BrushKind; tip: BrushTip | null } | null;
  font?: { family: EditorObject["fontFamily"] | null; url: EditorObject["fontUrl"] | null; weight: EditorObject["fontWeight"] | null; style: EditorObject["fontStyle"] | null };
  size?: number | null;
  tracking?: number | null;
  leading?: number | null;
  shadow?: { on: boolean; colour: string | null };
  align?: string | null;
};

const num = (value: unknown): number | null => (value == null || value === "" || !Number.isFinite(Number(value)) ? null : Number(value));
const str = (value: unknown): string | null => (value == null || value === "" ? null : String(value));
/** A drawing's stroke colour (unset or "none": no stroke). */
const drawingStroke = (object: EditorObject) => (!object.strokeColor || object.strokeColor === "none" ? null : object.strokeColor);
/** Text has an outline when it has an outline colour (lib/scene/render: width 2 when unset). */
const textOutline = (object: EditorObject) => str(object.textStrokeColor);

/** Whether the Eyedropper can read a full look from this object (else only the colour under the pointer counts). */
export const readsAppearance = (object: EditorObject | null | undefined) => object?.type === "drawing" || object?.type === "text";
/** Whether the Eyedropper can put a look onto this object. */
export const takesAppearance = (object: EditorObject | null | undefined) => object?.type === "drawing" || object?.type === "text" || object?.type === "prop";

/** The look of a drawing or a text layer: only the parts ticked under Picks Up. */
export function readAppearance(object: EditorObject, picks: DropperFilter = DROPPER_DEFAULTS.picks): Appearance | null {
  if (!readsAppearance(object)) return null;
  const look: Appearance = { from: object.type === "text" ? "text" : "drawing" };
  if (picks.opacity) look.opacity = num(object.opacity);
  if (object.type === "drawing") {
    if (picks.fill) look.fill = str(object.fillColor);
    if (picks.strokeColour) look.stroke = drawingStroke(object);
    if (picks.strokeWeight) look.strokeWidth = num(object.strokeWidth);
    if (picks.strokeCap) look.strokeCap = capOf(object) ?? object.strokeCap ?? null;
    if (picks.strokeJoin) look.strokeJoin = object.strokeRound == null ? object.strokeJoin ?? null : joinOf(object);
    if (picks.strokeDash) look.dash = object.strokeDash != null ? { dash: Number(object.strokeDash), gap: num(object.strokeGap), dash2: num(object.strokeDash2), gap2: num(object.strokeGap2) } : null;
    // An older drawing's Round edge comes over as it is only when no cap looks like it.
    const round = capOf(object) ? null : num(object.strokeRound);
    if (picks.strokeShape) look.shape = (object.strokeProfile && object.strokeProfile !== "uniform") || round != null ? { profile: object.strokeProfile || "uniform", round } : null;
    if (picks.arrows) look.arrows = { start: object.arrowStart && object.arrowStart !== "none" ? object.arrowStart : null, end: object.arrowEnd && object.arrowEnd !== "none" ? object.arrowEnd : null };
    if (picks.brush) look.brush = object.brushKind ? { kind: object.brushKind, tip: object.brushTip ?? null } : null;
    return look;
  }
  // Text: its colour is its fill, its outline its stroke.
  if (picks.fill) look.fill = str(object.fillColor) ?? "#ffffff";
  if (picks.strokeColour) look.stroke = textOutline(object);
  if (picks.strokeWeight && textOutline(object)) look.strokeWidth = num(object.textStrokeWidth) ?? 2;
  if (picks.font) look.font = { family: object.fontFamily ?? null, url: object.fontUrl ?? null, weight: object.fontWeight ?? null, style: object.fontStyle ?? null };
  if (picks.size) look.size = num(object.fontSize);
  if (picks.tracking) look.tracking = num(object.letterSpacing);
  if (picks.leading) look.leading = num(object.lineHeight);
  if (picks.shadow) look.shadow = { on: object.textShadow !== false, colour: str(object.textShadowColor) };
  if (picks.align) look.align = str(object.textAlign);
  return look;
}

/** Only a colour (a picture, a character, the colour seen on the canvas): it is the fill. */
export const colourAppearance = (hex: string, picks: DropperFilter = DROPPER_DEFAULTS.picks): Appearance => (picks.fill ? { from: "colour", fill: hex } : { from: "colour" });

type Bag = Record<string, unknown>;
const set = (item: Bag, key: string, value: unknown) => { if (value == null) delete item[key]; else item[key] = value; };
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * Puts a look onto one object, in place (only the parts both picked up and ticked under Applies). Answers whether anything changed.
 * `mode` "add": only what the target has none of (Shift+Option+click).
 */
export function applyAppearance(target: EditorObject, look: Appearance, applies: DropperFilter = DROPPER_DEFAULTS.applies, mode: "replace" | "add" = "replace"): boolean {
  if (!takesAppearance(target)) return false;
  const before = JSON.stringify(target);
  const item = target as unknown as Bag;
  const has = (key: keyof Appearance) => key in look;
  const add = mode === "add";

  if (target.type === "prop") {
    // A picture or prop takes only a fill colour.
    if (has("fill") && applies.fill && look.fill && !(add && target.fillColor)) set(item, "fillColor", look.fill);
    return JSON.stringify(target) !== before;
  }

  if (!add && has("opacity") && applies.opacity) set(item, "opacity", look.opacity == null || look.opacity === 1 ? undefined : look.opacity);

  if (target.type === "drawing") {
    const hadFill = Boolean(target.fillColor), hadStroke = Boolean(drawingStroke(target));
    if (has("fill") && applies.fill && !(add && (hadFill || !look.fill))) set(item, "fillColor", look.fill || undefined);
    // "add": the whole stroke comes over only onto a drawing without one; a source without a stroke gives nothing.
    const strokeOk = !add || (!hadStroke && Boolean(look.stroke));
    if (strokeOk) {
      if (has("stroke") && applies.strokeColour) item.strokeColor = look.stroke || "none";
      if (has("strokeWidth") && applies.strokeWeight && look.strokeWidth != null) item.strokeWidth = look.strokeWidth;
      // An older Round edge on this drawing gives way to the cap and corner, unless it is the very one that comes over.
      if (((has("strokeCap") && applies.strokeCap) || (has("strokeJoin") && applies.strokeJoin)) && (look.shape?.round == null || look.shape.round !== item.strokeRound)) plainEnds(item);
      if (has("strokeCap") && applies.strokeCap) set(item, "strokeCap", look.strokeCap);
      if (has("strokeJoin") && applies.strokeJoin) set(item, "strokeJoin", look.strokeJoin);
      if (has("dash") && applies.strokeDash) {
        set(item, "strokeDash", look.dash?.dash); set(item, "strokeGap", look.dash?.gap || undefined);
        set(item, "strokeDash2", look.dash?.dash2 || undefined); set(item, "strokeGap2", look.dash?.gap2 || undefined);
      }
      if (has("shape") && applies.strokeShape) {
        set(item, "strokeProfile", look.shape && look.shape.profile !== "uniform" ? look.shape.profile : undefined);
        set(item, "strokeRound", look.shape?.round ?? undefined);
      }
      if (has("arrows") && applies.arrows) { set(item, "arrowStart", look.arrows?.start); set(item, "arrowEnd", look.arrows?.end); }
      if (has("brush") && applies.brush) {
        if (look.brush) { item.brushKind = look.brush.kind; set(item, "brushTip", look.brush.tip); }
        else if (look.from === "drawing") { delete item.brushKind; delete item.brushTip; }
      }
    }
    return JSON.stringify(target) !== before;
  }

  // Text.
  if (has("fill") && applies.fill && look.fill && !add) set(item, "fillColor", look.fill);
  const hadOutline = Boolean(textOutline(target));
  if (has("stroke") && applies.strokeColour && !(add && (hadOutline || !look.stroke))) {
    if (look.stroke) item.textStrokeColor = look.stroke;
    else { delete item.textStrokeColor; delete item.textStrokeWidth; }
  }
  if (has("strokeWidth") && applies.strokeWeight && look.strokeWidth != null && textOutline(target) && !(add && hadOutline)) item.textStrokeWidth = look.strokeWidth;
  // Character and paragraph formatting come only from text (a drawing has none); "add" leaves them as they are.
  if (look.from === "text" && !add) {
    if (look.font && applies.font) { set(item, "fontFamily", look.font.family); set(item, "fontUrl", look.font.url); set(item, "fontWeight", look.font.weight); set(item, "fontStyle", look.font.style); }
    if (has("size") && applies.size) set(item, "fontSize", look.size);
    if (has("tracking") && applies.tracking) set(item, "letterSpacing", look.tracking);
    if (has("leading") && applies.leading) set(item, "lineHeight", look.leading);
    if (look.shadow && applies.shadow) { set(item, "textShadow", look.shadow.on ? undefined : false); set(item, "textShadowColor", look.shadow.colour); }
    if (has("align") && applies.align) set(item, "textAlign", look.align);
  }
  if (look.from === "text" && add && look.shadow?.on && applies.shadow && target.textShadow === false) {
    delete item.textShadow; set(item, "textShadowColor", look.shadow.colour);
  }
  return JSON.stringify(target) !== before;
}

/** Shift+click: one colour into the Fill or the Stroke of the target, nothing else (a stroke made from none gets weight 1 / 2). */
export function applyColour(target: EditorObject, hex: string, box: "fill" | "stroke", applies: DropperFilter = DROPPER_DEFAULTS.applies): boolean {
  const item = target as unknown as Bag;
  const before = JSON.stringify(target);
  if (box === "fill") {
    if (!applies.fill || !takesAppearance(target)) return false;
    item.fillColor = hex;
  } else {
    if (!applies.strokeColour) return false;
    if (target.type === "drawing") { item.strokeColor = hex; if (!num(target.strokeWidth)) item.strokeWidth = 1; }
    else if (target.type === "text") item.textStrokeColor = hex;
    else return false;
  }
  return JSON.stringify(target) !== before;
}

/** Whether two looks are the same (nothing would change). */
export const sameAppearance = (a: Appearance | null, b: Appearance | null) => same(a, b);
