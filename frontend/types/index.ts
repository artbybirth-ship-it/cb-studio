/** "empty" = a timeline layer with only a blank keyframe (nothing placed yet; never rendered). */
export type EditorObjectType = "character" | "text" | "background" | "audio" | "prop" | "empty" | "drawing";

/** One anchor of a drawn path (Pen tool): its position and its two Bezier handles, all relative to the drawing layer's centre (before the layer's scale and rotation). A handle equal to the anchor is no handle (a corner). */
export type DrawAnchor = { x: number; y: number; inX: number; inY: number; outX: number; outY: number };
export type DrawPath = { anchors: DrawAnchor[]; closed: boolean };
/** Circle panel (Animate's Oval options): start / end angle in degrees (equal = a whole oval), inner radius 0–99 % (a ring), close path (a pie, not an arc). */
export type OvalOptions = { start: number; end: number; inner: number; close: boolean };
export type OvalShape = OvalOptions & { box: { x0: number; y0: number; x1: number; y1: number } };
/** Rectangle panel: the corner radii (top-left, top-right, bottom-right, bottom-left; negative scoops the corner inwards, Animate) and whether they move together. */
export type RectOptions = { radii: [number, number, number, number]; locked: boolean };
export type RectShape = RectOptions & { box: { x0: number; y0: number; x1: number; y1: number } };
/** Polygon tool: how many sides (3–100); the polygon fills its box (a flat edge at the bottom, Illustrator). */
export type PolygonOptions = { sides: number };
export type PolygonShape = PolygonOptions & { box: { x0: number; y0: number; x1: number; y1: number } };
/** Star tool: how many points (3–100) and how far in the inner points sit (% of the outer radius, 1–99). */
export type StarOptions = { points: number; inner: number };
export type StarShape = StarOptions & { box: { x0: number; y0: number; x1: number; y1: number } };
/** Rectangle Grid tool (Illustrator's Rectangular Grid): the dividers across (rows) and down (cols) inside the frame. */
export type GridOptions = { rows: number; cols: number };
export type GridShape = GridOptions & { box: { x0: number; y0: number; x1: number; y1: number } };
/** Pencil Stroke panel: the width shape along a drawing's line. */
export type StrokeProfile = "uniform" | "taperBoth" | "taperStart" | "taperEnd";
/** Pencil Stroke panel: the shape at a line's start or end (Illustrator's arrowheads). */
export type ArrowHead = "none" | "arrow" | "open" | "barbed" | "half" | "circle" | "ring" | "square" | "diamond" | "bar";
/** Brush Stroke panel: how a brushed line is painted (lib/brushes.ts). */
export type BrushKind = "scribble" | "watercolour" | "blurry" | "ink" | "chalk" | "marker";
/** Brush Stroke panel: the brush tip (small round, large round, flat calligraphic, tapered round). */
export type BrushTip = "round" | "roundLarge" | "flat" | "tapered";
export type EditorAssetKind = "placeholder" | "animate-createjs" | "image" | "audio";

/** Character-part keys come from each source character manifest. */
export type CharacterPartKey = string;

/**
 * One recolour rule on a character's vector artwork. Colours are matched on the ORIGINAL artwork, so
 * rules never chain; for a colour the last matching rule wins, and part rules beat whole-character ones.
 * "shades" moves the whole colour family (its lighter/darker shades keep their offset).
 */
/** One classic tween's ease edited inside a character: the objects its layer creates, its keyframe and length, and the ease (−100 ease in … 100 ease out). */
export type SymbolEaseEdit = { props: string[]; frame: number; frames: number; value: number };

/** A layer's keyframes inside a character after editing: [frame in the file, frame now] for each one (an added keyframe has no frame in the file: it takes the one it was added at). */
/** `cut`: the layer ends at this frame (Remove Frames at its end): it has no frames from there on.
 *  `blanks`: blank keyframes made in the editor (F7), as the file frame of the keyframe: the layer shows nothing from there to its next keyframe.
 *  `tweens`: classic tweens made in the editor on spans that hold still in the file, as [file frame of the keyframe it starts at, ease −100…100]; each runs to the next keyframe. */
export type SymbolKeyEdit = { props: string[]; anchors: Array<[number, number]>; tweens?: Array<[number, number]>; blanks?: number[]; cut?: number };

/** The values edited on one keyframe inside a character (x, y, scale, skew in degrees, alpha 0–1), by layer and file frame. */
export type SymbolValueKey = "x" | "y" | "scaleX" | "scaleY" | "skewX" | "skewY" | "alpha" | "regX" | "regY";
export type SymbolValueEdit = { props: string[]; frame: number; v: Partial<Record<SymbolValueKey, number>> };

/** A part copied from another character: its symbol (named in the clone), the export file that holds it, and how it stood. */
export type PoseForeign = { lib: string; scale: number; frame: number; mode?: number; loop?: boolean };

/** How the layers of a symbol inside a character were arranged (step inside): see lib/symbolLayers.ts. */
export type SymbolLayerEdit = {
  order?: number[];
  names?: Record<string, string>;
  hidden?: number[];
  locked?: number[];
  deleted?: number[];
  /** Single objects (drawn shapes, instances) taken out of a layer that still has others: the layer stays, these are hidden. */
  deletedProps?: string[];
  parents?: Record<string, number | null>;
  /** keys: the frames (0-based) where an empty layer has a blank keyframe, besides frame 0 (Animate: F7 on an empty layer's timeline). */
  extras?: Array<{ id: number; name: string; type: "normal" | "folder"; keys?: number[] }>;
  /** Layers made by Duplicate Layer: a new copy (named `prop` in the player) of the layer `of` (its index, a duplicate's index follows the file's layers). */
  clones?: Array<{ of: number; prop: string; symbol?: string; image?: { url: string; w: number; h: number; name: string; keep?: boolean }; foreign?: PoseForeign; end?: number; name?: string }>;
  /** What the player gets (made from the above): the objects of each layer top to bottom, and the objects to hide. */
  spec?: { order?: string[][]; hidden: string[]; clones?: Array<{ of: string; prop: string; symbol?: string; image?: { url: string; w: number; h: number; name: string; keep?: boolean }; foreign?: PoseForeign; end?: number; name?: string }> };
};

export type ColorReplacement = {
  id: string;
  from: string;
  to: string;
  target: "fill" | "stroke" | "both";
  /** "*" = whole character, otherwise a part key (e.g. "head", "lungi"). */
  scope: string;
  match: "exact" | "shades";
};

export type CharacterPartOverride = {
  visible?: boolean;
  /** Extra edit transform layered on top of the original source timeline. */
  offsetX?: number;
  offsetY?: number;
  rotation?: number;
  /** Extra uniform scale applied to the selected body-part group. 1 = original size. */
  scale?: number;
  /** Horizontal mirror applied only to this body-part group. */
  flipX?: boolean;
  /** Skew of this body-part group in degrees (applied after scale, before rotation), about its registration point. */
  skewX?: number;
  skewY?: number;
  /** Width / height stretch on top of `scale`, along the part's own axes (the part box's side handles). 1 = none. */
  stretchX?: number;
  stretchY?: number;
  /** Whether this source part follows its original Animate timeline. False freezes only this part. */
  animate?: boolean;
  /** Same-character variant drawn in place of this part, by library symbol name (e.g. "Headcopy5"). */
  swapSymbol?: string;
  /** Registration point as a fraction of the part's box (0..1, may lie outside); default 0.5 / 1 = bottom-centre. */
  pivotX?: number;
  pivotY?: number;
};

export type CharacterPartKeyframe = {
  id: string;
  /** Seconds from the start of the scene. */
  time: number;
  offsetX: number;
  offsetY: number;
  rotation: number;
  scale?: number;
  flipX?: boolean;
  /** Skew in degrees, relative to the part's base edit like the other keyframe values. */
  skewX?: number;
  skewY?: number;
  /** Width / height stretch, relative to the part's base edit like `scale`. */
  stretchX?: number;
  stretchY?: number;
  easing?: "linear" | "easeIn" | "easeOut" | "easeInOut";
  generatedBy?: "ai" | "manual";
};

export type CharacterPartDescriptor = {
  key: CharacterPartKey;
  label: string;
  thumb: string;
};

export type CharacterColorOverrides = Record<string, string>;

export type CharacterPartReplacement = {
  assetUrl: string;
  name?: string;
  renderKind?: "image" | "source-symbol";
};

export type CharacterKeyframe = {
  id: string;
  /** Seconds from the start of the scene. */
  time: number;
  x: number;
  y: number;
  scale?: number;
  rotation?: number;
  /** Stretch (non-uniform size) of a keyframe that has its own look. */
  stretchX?: number;
  stretchY?: number;
  /** Set: scale, rotation and stretch are this keyframe's own and tween to the next (Animate's classic tween: size and turn too).
   *  Unset (older keyframes): only x / y are the keyframe's; size and turn are the object's (the scale / rotation saved on such
   *  keyframes are stale and not used). */
  look?: true;
  generatedBy?: "ai" | "manual";
  /** Animate tween from this keyframe to the next: an ease object = tween (ease in 0..100 slows
   *  the start, ease out 0..100 slows the end); false = no tween, the position holds until the
   *  next keyframe. Unset (older projects, AI motion) behaves as a tween without easing. */
  tween?: { easeIn: number; easeOut: number } | false;
};

/** A keyframe of a ⌘G group's motion: its move (x, y in stage px), turn (degrees) and size,
 *  relative to where its objects themselves are; tween as on CharacterKeyframe. */
export type GroupKeyframe = {
  id: string;
  /** Seconds from the start of the scene. */
  time: number;
  x: number;
  y: number;
  rotation: number;
  scale: number;
  tween?: { easeIn: number; easeOut: number } | false;
};

/** A ⌘G group's registration point (stage px, with no motion applied) and its keyframes. */
export type GroupMotion = {
  pivotX?: number;
  pivotY?: number;
  keyframes?: GroupKeyframe[];
};

export type AnimationClip = {
  id: string;
  type: "gesture" | "move" | "talk";
  label: string;
  preset?: string;
  start: number;
  duration: number;
  generatedBy?: "ai" | "manual";
  targetCharacterId?: string | null;
};

export type SourceAnimationClip = {
  id: string;
  mode: "talk";
  start: number;
  duration: number;
};

export type ManualMotionRange = {
  id: string;
  start: number;
  end: number;
};

export type AnimationPlanAction = {
  type: "gesture" | "move" | "talk";
  characterId: string;
  preset?: string | null;
  targetCharacterId?: string | null;
  start: number;
  duration: number;
};

export type AnimationPlan = {
  duration: number;
  actions: AnimationPlanAction[];
  unsupported: string[];
};

export type AnimationPlanResponse = {
  provider: string;
  prompt: string;
  plan: AnimationPlan;
};

export type EditorObject = {
  id: string;
  type: EditorObjectType;
  name: string;
  x: number;
  y: number;
  /** A background placed like a picture (it moves, scales, turns and tweens; Animate's bitmap). Backgrounds without it are
   *  from before 2026-12-11: drawn covering the stage, their x / y unused, until the editor opens them and places them. */
  placed?: true;
  scale?: number;
  rotation?: number;
  /** Registration (transformation) point, normalized to the selection box: 0..1 is inside,
   *  values outside are allowed (Animate lets it sit off the object). Defaults to the centre. */
  pivotX?: number;
  pivotY?: number;
  /** Animate's symbol looping for animated layers: "loop" repeats the source animation for the
   *  whole clip; "once" (the default when unset) plays it once and holds the last frame. */
  loopMode?: "loop" | "once";
  /** Timeline eye toggle: hidden in the editor (still exported, like Animate's default). */
  hidden?: boolean;
  /** Timeline lock: can't be selected or moved on the canvas. */
  locked?: boolean;
  /** Skew in degrees (Animate: drag a bounding-box edge). X slants sideways, Y up and down. */
  skewX?: number;
  skewY?: number;
  /** Non-uniform stretch in the object's own axes, on top of the uniform `scale`. Default 1. */
  stretchX?: number;
  stretchY?: number;
  /** Outline thickness factor on top of the character's size (Transform panel with "Scale Strokes
   *  & Effects" off keeps the outlines as thick as before scaling). Default 1. */
  strokeScale?: number;
  flipX?: boolean;
  text?: string;
  fillColor?: string;
  /** Text layers: font name from lib/fonts (default Arial) and size in stage px (default 52). */
  fontFamily?: string;
  fontSize?: number;
  /** Text panel (Illustrator): weight 100–900 (older text layers: 800), italic, an uploaded font file
   *  for a font from someone's computer, paragraph alignment (older layers: centre), leading in px
   *  (none = Auto, 120%), tracking in 1/1000 em, and the old drop shadow (older layers keep it). */
  fontWeight?: number;
  fontStyle?: "normal" | "italic";
  fontUrl?: string;
  textAlign?: "left" | "center" | "right";
  lineHeight?: number;
  letterSpacing?: number;
  textShadow?: boolean;
  /** Fill/Stroke (Include Stroke / Include Shadow): an outline of textStrokeWidth px (default 2)
   *  outside the letters, and a soft shadow, in these colours. */
  textStrokeColor?: string;
  textStrokeWidth?: number;
  textShadowColor?: string;
  /** Drawing layers (Draw tools): the paths, drawn with `fillColor` (none when unset) and `strokeColor` / `strokeWidth` px. */
  paths?: DrawPath[];
  /** Create Shape Tween on a drawing layer (Animate): over its frames this drawing turns into the next drawing on its layer
   *  (the keyframe after it): outline, colours, line weight and place (lib/drawTween). */
  shapeTween?: true;
  /** That shape tween's Ease (0..100 each, as a classic tween's): slow at the start, slow at the end. */
  shapeEase?: { easeIn: number; easeOut: number };
  strokeColor?: string;
  strokeWidth?: number;
  /** Stroke panel's Cap: how the line (and each dash) ends; unset round. An older drawing's strokeRound goes before it (lib/drawStroke capOf). */
  strokeCap?: "butt" | "round" | "square";
  /** Stroke panel's Corner: "miter" a sharp point, "bevel" cut off, unset round. */
  strokeJoin?: "miter" | "round" | "bevel";
  /** Dashed stroke (Dashed Line): dash and gap lengths in px, then an optional second dash / gap pair.
   *  Unset strokeDash: solid. A gap of 0 / unset is as long as its dash; dash 0 with a gap draws dots. */
  strokeDash?: number;
  strokeGap?: number;
  strokeDash2?: number;
  strokeGap2?: number;
  /** Pencil Stroke panel: width shape (unset: uniform), the Round edge of drawings from before Cap and Corner (0–50 % of the weight) and arrowheads. */
  strokeProfile?: StrokeProfile;
  strokeRound?: number;
  arrowStart?: ArrowHead;
  arrowEnd?: ArrowHead;
  /** Brush tool: a brushed line is painted by this brush with this tip instead of a plain stroke (unset: plain). */
  brushKind?: BrushKind;
  brushTip?: BrushTip;
  /** Circle tool: the oval this drawing still is (its box in the layer's own units and the Circle panel's options), so the panel can change it.
   *  Any edit of its points makes it an ordinary drawing (unset). */
  oval?: OvalShape;
  /** Rectangle tool: the rectangle this drawing still is (its box in the layer's own units and its corner radii); unset once its points are edited. */
  rect?: RectShape;
  /** Polygon, Star and Rectangle Grid tools: the shape this drawing still is (its box and options); unset once its points are edited. */
  polygon?: PolygonShape;
  star?: StarShape;
  grid?: GridShape;
  /** An Illustrator group inside one layer (⌘G on shapes that share a layer): a click selects the whole group; the timeline keeps the layer's row. */
  shapeGroup?: string;
  /** Library: this drawing is part of an instance (its ⌘G group) of this symbol: which of the symbol's drawings it is, and where the instance
   *  stands. Editing it changes the symbol and every other instance; moving the whole instance changes only `symbolTf`. */
  symbolId?: string;
  symbolChild?: string;
  symbolTf?: SymbolPlacement;
  assetKind?: EditorAssetKind;
  assetUrl?: string;
  /** Static library thumbnail for source actions. */
  previewUrl?: string;
  actionName?: string;
  characterId?: string;
  sourceFormat?: "vector-createjs" | "sprite-createjs";
  sourceWidth?: number;
  sourceHeight?: number;
  actionDurationMs?: number;
  startTime?: number;
  opacity?: number;
  volume?: number;
  mimeType?: string;
  prompt?: string;
  /** Legacy whole-character visual controls retained for old characters. */
  characterHue?: number;
  characterSaturation?: number;
  characterBrightness?: number;
  /** Whole-character position keyframes. Source body animation continues independently. */
  keyframes?: CharacterKeyframe[];
  /** Static per-source-part offsets, layered below animated part keyframes. */
  partOverrides?: Record<CharacterPartKey, CharacterPartOverride>;
  /** Timeline layer this object is on (Merge Layers): objects with the same tag share one layer
   *  row, kept next to each other in the stacking order. No tag = a layer of its own. */
  layer?: string;
  /** A merged timeline layer's own name (same on every object of the layer). Unset = the row shows
   *  its objects' names; a one-object layer shows its object's `name`. */
  layerName?: string;
  /** ⌘G group of objects on the canvas: a click on any member selects them all. On the timeline
   *  the group is one row (named groupName, same on every member) until it is entered. */
  group?: string;
  groupName?: string;
  /** The group's registration point and motion (same on every member; lib/groupMotion.ts). */
  groupMotion?: GroupMotion;
  /** A part layer (Distribute to Layers, pasted parts): the character draws only these parts. */
  onlyParts?: CharacterPartKey[];
  /** ⌘G groups of parts (Illustrator): a click on any member selects them all, until the group is
   *  entered (double-click). Saved with this character in this scene. */
  partGroups?: Array<{ id: string; name: string; members: CharacterPartKey[] }>;
  /** Prompt/manual body-part animation keyframes layered over the source Animate timeline. */
  partKeyframes?: Record<CharacterPartKey, CharacterPartKeyframe[]>;
  /** Visual/action metadata used by the timeline and AI planner. */
  animationClips?: AnimationClip[];
  /** When present, the source talking timeline only advances inside these windows. */
  sourceAnimationClips?: SourceAnimationClip[];
  /** Where in its own animation the layer starts playing (ms): a piece split off by dragging
   *  frames to another layer keeps showing the animation those frames showed. */
  sourceOffsetMs?: number;
  /** Explicit motion range created only by the Create Motion command. */
  manualMotionRange?: ManualMotionRange | null;
  /** Timeline rows only (lib/layerRows timelineRows): where a layer's keyframes start (one per object on it), and which are blank (Stage C3c). */
  rowKeys?: Array<{ frame: number; blank: boolean }>;
  /** Timeline rows only: the layer's shape tweens (a drawing turning into the next keyframe's drawing), first to last frame. */
  rowShapeTweens?: Array<{ from: number; to: number; id: string; ease: number }>;
  /** Source-aware colour edits. Keys are character-defined regions such as skin, shirt, hair, selectedPart. */
  colorOverrides?: CharacterColorOverrides;
  /** Vector recolour rules (Recolour panel: palette + find & replace), applied in order by the player. */
  colorReplacements?: ColorReplacement[];
  /** Tween eases edited inside this character (step inside), by symbol class, then "<layer>:<frame>". */
  symbolEases?: Record<string, Record<string, SymbolEaseEdit>>;
  /** Keyframes moved or added inside this character, by symbol class, then layer index. */
  symbolKeys?: Record<string, Record<string, SymbolKeyEdit>>;
  /** Values edited on keyframes inside this character, by symbol class, then "<layer>:<file frame>". */
  symbolValues?: Record<string, Record<string, SymbolValueEdit>>;
  /** Layers arranged inside this character (reordered, hidden, locked, renamed, deleted, folders), by symbol class. */
  symbolLayers?: Record<string, SymbolLayerEdit>;
  /** Native pose editor (beta): edited timelines of the character's Animate file, by the stepped-into symbol's class. */
  nativePose?: Record<string, import("@/lib/native/store").NativeEdits>;
  /** Where the character's pose stands in its 720 × 960 box (its Animate player's own placement), read when native edits are saved: lets the video renderer draw it without starting the player. */
  nativePoseFit?: { s: number; tx: number; ty: number };
  /** Runtime-detected source body parts for Archive/CreateJS actions. */
  sourceParts?: CharacterPartDescriptor[];
  /** User-supplied image replacements for selected body parts. */
  partReplacements?: Record<CharacterPartKey, CharacterPartReplacement>;
  /** True when parts were discovered automatically from the original Animate display tree. */
  autoDetectedParts?: boolean;
};

/** Library (⌘L): the placement of a symbol instance on the stage (a move, uniform scale, turn and flip of the symbol's own drawing). */
export type SymbolPlacement = { x: number; y: number; scale: number; rotation: number; flipX: boolean };
/** Library (⌘L, Animate's Library): a symbol made with Convert to Symbol (F8); its drawings are kept in the symbol's own space. */
/** A Library symbol. Locked: it can't be edited, renamed or deleted (its instances can still be placed and moved). */
export type LibrarySymbol = { id: string; name: string; folder?: string; locked?: boolean; children: EditorObject[] };
export type ProjectLibrary = { symbols: LibrarySymbol[]; folders?: string[] };

export type EditorData = {
  background: string;
  /** The project's Library (⌘L): symbols made with Convert to Symbol (F8). Instances are ⌘G groups whose drawings point at a symbol. */
  library?: ProjectLibrary;
  /** Legacy pre-layer background support. New backgrounds are stored in objects as type=background. */
  backgroundImage?: string | null;
  objects: EditorObject[];
};

export type Scene = {
  id: string;
  project: string;
  name: string;
  order: number;
  duration_seconds: number;
  editor_data: EditorData;
  created_at: string;
  updated_at: string;
};

export type Project = {
  id: string;
  title: string;
  width: number;
  height: number;
  /** Frames a second (lib/frameRate.ts); missing on projects from before it was asked for: 30. */
  fps?: number;
  status: "draft" | "rendering" | "complete";
  thumbnail_url: string;
  scenes: Scene[];
  created_at: string;
  updated_at: string;
};

export type RenderJob = {
  id: string;
  project: string;
  status: "queued" | "running" | "complete" | "failed";
  progress: number;
  output_url: string;
  error: string;
};

export type Asset = {
  id: string;
  project: string | null;
  kind: "character" | "background" | "prop" | "audio" | "font";
  name: string;
  url: string;
  metadata: Record<string, unknown>;
  created_at: string;
};
