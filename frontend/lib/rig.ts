/**
 * Auto rig: naming a character's parts. Each character has a name code ("SR"); each part's name ends with its pose's number and the code
 * ("Left Shoulder 01SR"), so no two parts anywhere share a name. Only the name itself is saved ("Left Shoulder", on the character, by pose,
 * by the part's place: CharacterRig); the ending is worked out, so a changed code changes every name.
 *
 * The symbols in the Animate file keep their own names underneath (colours, edits and saved scenes refer to those).
 */
import type { CharacterRig, Html5CharacterLibraryCharacter, RigNames } from "./html5CharacterCatalog";
import type { Layer, Timeline } from "./fla/xfl";
import { layerKey } from "./native/names";
import { layerStateAt } from "./native/evaluate";

// ---------- the code
export const cleanCode = (text: string) => text.replace(/[^a-z]/gi, "").toUpperCase().slice(0, 4);
export const validCode = (code: string) => /^[A-Z]{2,4}$/.test(code);

/** A code from the name that no other character has: its first letter and a consonant after it (Sardar SR, Rajkumar RJ, Murali MR). */
export function autoCode(name: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  const words = name.toUpperCase().split(/[^A-Z]+/).filter(Boolean);
  const all = words.join("");
  const first = all[0] || "C", rest = (words[0] || "").slice(1), later = all.slice(1);
  const consonants = (text: string) => [...text].filter((c) => !"AEIOU".includes(c));
  const second = [...consonants(rest), ...consonants(later), ...rest, ...later, ..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"];
  for (const b of second) if (!used.has(first + b)) return first + b;
  for (const b of second) for (const c of second) if (!used.has(first + b + c)) return first + b + c;
  return `${first}XXX`;
}

const pad = (n: number) => String(n).padStart(2, "0");
/** What a pose's name starts with: no "copy", no number (the code brings one). */
const poseStem = (plain: string) => plain.replace(/_/g, " ").replace(/(?:\s*copy)?\s*\d*\s*$/i, "").trim().replace(/(^|\s)([a-z])/g, (_, gap: string, c: string) => gap + c.toUpperCase()) || "Pose";

export type CodeChange = { characterId: string; rigCode: string; name: string; plainName: string; poses: Array<{ id: string; no: number; plain: string; name: string }> };
/** What the character, its poses and their folders are called with this code. */
export function withCode(character: Html5CharacterLibraryCharacter, code: string): CodeChange {
  const rig = character.rig;
  const plainName = rig?.plainName || character.name;
  return {
    characterId: character.id, rigCode: code, plainName, name: `${plainName} ${code}`,
    poses: character.actions.map((action, index) => {
      const saved = rig?.poses?.[action.id];
      const no = saved?.no || index + 1, plain = (rig?.code && saved?.plain) || action.actionName;
      return { id: action.id, no, plain, name: `${poseStem(plain)} ${pad(no)}${code}` };
    }),
  };
}
/** The ending of every part name of a pose: "01SR" ("" when the character has no code). */
export const endingOf = (rig: CharacterRig | undefined, actionId: string | undefined): string => {
  const pose = actionId ? rig?.poses?.[actionId] : undefined;
  return rig?.code && pose ? `${pad(pose.no)}${rig.code}` : "";
};

/** A name without a code ending (its own, or another character's it came from). */
export const withoutEnding = (name: string) => name.replace(/[\s_]*\b\d{2,3}[A-Z]{2,4}$/, "").replace(/\s+/g, " ").trim();
export const withEnding = (name: string, ending: string) => (ending ? `${name} ${ending}` : name);

// ---------- left and right
/** "Left Shoulder" → "Right Shoulder" (and back); null when the name has no side. */
export function oppositeName(name: string): string | null {
  const found = /\b(left|right)/i.exec(name);
  if (!found) return null;
  const word = found[1], other = word.toLowerCase() === "left" ? "right" : "left";
  const spelled = word === word.toUpperCase() ? other.toUpperCase() : word[0] === word[0].toUpperCase() ? other[0].toUpperCase() + other.slice(1) : other;
  return name.slice(0, found.index) + spelled + name.slice(found.index + word.length);
}

export type PartBox = { x0: number; y0: number; x1: number; y1: number };
/**
 * The part on the other side of the body: the pairs are matched by height on the body and by size, the most alike first, each part once.
 * `sure`: they are alike and clearly apart; otherwise (a side view, crossed legs) the user is asked.
 */
export function pairsOf(boxes: PartBox[]): Map<number, { other: number; sure: boolean }> {
  const out = new Map<number, { other: number; sure: boolean }>();
  if (boxes.length < 2) return out;
  const x0 = Math.min(...boxes.map((b) => b.x0)), x1 = Math.max(...boxes.map((b) => b.x1));
  const y0 = Math.min(...boxes.map((b) => b.y0)), y1 = Math.max(...boxes.map((b) => b.y1));
  const W = Math.max(1, x1 - x0), H = Math.max(1, y1 - y0);
  const size = (b: PartBox) => ({ x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2, w: Math.max(1, b.x1 - b.x0), h: Math.max(1, b.y1 - b.y0) });
  const parts = boxes.map(size);
  const all: Array<{ cost: number; a: number; b: number; apart: number }> = [];
  for (let a = 0; a < parts.length; a += 1) for (let b = a + 1; b < parts.length; b += 1) {
    const p = parts[a], q = parts[b], apart = Math.abs(p.x - q.x) / W;
    const cost = (Math.abs(p.y - q.y) / H) * 4 + Math.abs(p.h - q.h) / Math.max(p.h, q.h) + (Math.abs(p.w - q.w) / Math.max(p.w, q.w)) * 0.5 + (apart < 0.06 ? 1 : 0);
    all.push({ cost, a, b, apart });
  }
  all.sort((m, n) => m.cost - n.cost);
  for (const { cost, a, b, apart } of all) {
    if (cost > 0.95) break;
    if (out.has(a) || out.has(b)) continue;
    const sure = cost <= 0.75 && apart >= 0.12;
    out.set(a, { other: b, sure });
    out.set(b, { other: a, sure });
  }
  return out;
}

// ---------- the parts and their names
/** What Illustrator leaves when artwork is pasted in ("<Path>", "<Group>", "<Compound Path>", "<Clip Group>"): drawing, not parts. */
export const isPathItem = (item: string) => /^<(path|group|compound path|clip group)>/i.test((item.split("/").pop() || item).trim());

/** The one symbol `item` holds when it holds nothing else (no drawing, no other symbol: a wrapper, like Sardar's legs); else null. */
export function wrappedOf(timelineOf: (item: string) => Timeline | undefined, item: string): string | null {
  const timeline = timelineOf(item);
  if (!timeline) return null;
  let inner: string | null = null;
  for (const layer of timeline.layers) {
    if (layer.type === "folder" || layer.type === "guide") continue;
    for (const key of layer.frames) for (const el of key.elements) {
      if (el.k === "instance" && el.movedUp) continue;
      if (el.k !== "instance" || isPathItem(el.item) || (inner && el.item !== inner)) return null;
      inner = el.item;
    }
  }
  return inner;
}
/** The symbol a part really is: through every wrapper. */
export function unwrap(timelineOf: (item: string) => Timeline | undefined, item: string): string {
  const seen = new Set([item]);
  let at = item;
  for (let next = wrappedOf(timelineOf, at); next && !seen.has(next); next = wrappedOf(timelineOf, at)) { seen.add(next); at = next; }
  return at;
}

/** The parts inside the pose's parts, however deep ("micro symbols"): each place once, each symbol looked into once; no wrappers, no paths. */
export function microCount(timelineOf: (item: string) => Timeline | undefined, pose: string): number {
  const places = (item: string) => {
    const timeline = timelineOf(item), out = new Map<string, string>();
    timeline?.layers.forEach((layer, li) => {
      if (layer.type === "folder" || layer.type === "guide") return;
      for (const key of layer.frames) key.elements.forEach((el, e) => { if (el.k === "instance" && isPartHere(el)) { const place = placeKey(timeline.layers, li, e); if (!out.has(place)) out.set(place, el.item); } });
    });
    return out;
  };
  const seen = new Set<string>([pose]);
  const todo = [...new Set(places(pose).values())].map((item) => unwrap(timelineOf, item));
  let count = 0;
  for (let item = todo.pop(); item !== undefined; item = todo.pop()) {
    if (seen.has(item)) continue;
    seen.add(item);
    for (const inner of places(item).values()) { count += 1; todo.push(unwrap(timelineOf, inner)); }
  }
  return count;
}

// ---------- Auto name: what a part is called by the file, by another pose, or by where it is
/** The names Auto name gives (the user's list, 2026-12-09). */
const BODY_WORDS: Array<[RegExp, string]> = [
  [/^head$/, "Head"], [/^neck$/, "Neck"], [/^(torso|body|trunk)$/, "Torso"],
  [/^(shoulder|arm|upper arm|biceps?)$/, "Shoulder"], [/^(wrist|forearm|fore arm|forehand|fore hand|lower arm)$/, "Wrist"], [/^(hand|palm|fist)$/, "Hand"],
  [/^(thigh|upper leg)$/, "Thigh"], [/^(leg|calf|shin|lower leg)$/, "Leg"], [/^(feet|foot|shoe|shoes|boot|boots)$/, "Feet"],
  [/^(hair|hairs)$/, "Hair"], [/^(eyebrow|eye brow|brow|eyebrows|brows)$/, "Eyebrow"], [/^eye$/, "Eye"], [/^nose$/, "Nose"],
  [/^(mouth|lip|lips|lipsync|lip sync)$/, "Mouth"], [/^ears?$/, "Ear"], [/^beard$/, "Beard"], [/^(moustache|mustache)$/, "Moustache"],
];
const KNOWN = ["head", "neck", "torso", "shoulder", "wrist", "forearm", "forehand", "hand", "thigh", "calf", "foot", "feet", "hair", "hairs", "eyebrow", "nose", "mouth", "lips", "beard", "moustache", "left", "right"];
/** One letter wrong, missing or swapped ("nexk", "lef", "rigth"): the word meant. */
function spelled(word: string): string {
  if (word.length < 3 || KNOWN.includes(word)) return word;
  const near = (a: string, b: string) => {
    if (Math.abs(a.length - b.length) > 1) return false;
    if (a.length === b.length) { const diff = [...a].map((c, i) => (c !== b[i] ? i : -1)).filter((i) => i >= 0); return diff.length === 1 || (diff.length === 2 && diff[1] === diff[0] + 1 && a[diff[0]] === b[diff[1]] && a[diff[1]] === b[diff[0]]); }
    const [short, long] = a.length < b.length ? [a, b] : [b, a];
    for (let i = 0; i < long.length; i += 1) if (long.slice(0, i) + long.slice(i + 1) === short) return true;
    return false;
  };
  return KNOWN.find((known) => known.length >= 4 && near(word, known)) || word;
}
const MEANINGLESS = /^(symbol|layer|path|group|flashaicb|isolation mode|tween|instance|shape|clip|untitled|duplicate items folder|graphic|movie ?clip|mc|g)\b|^\d*$/;
/**
 * What a file's own name says a part is: "Left_hand" → "Left Hand", "Lef_Calf" → "Left Leg", "Nexk" → "Neck"; a name that is not a body
 * word but means something ("Shoulder_cloth_front") is kept as it is written. null: "Symbol 14", "Layer_2", "<Path>".
 */
export function nameFromFile(raw: string, asWritten = false): string | null {
  const text = decode(raw.split("/").pop() || raw).replace(/[_\-.]+/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").replace(/(?:\s*copy(?:\s*\d+)?)+\s*$/i, "").replace(/\s+\d+$/, "").replace(/\s+/g, " ").trim().toLowerCase();
  if (!text || MEANINGLESS.test(text) || text.startsWith("<")) return null;
  let words = text.split(" ").map(spelled), side = "";
  const first = words[0], last = words[words.length - 1];
  if (words.length > 1 && (first === "left" || first === "l")) { side = "Left"; words = words.slice(1); }
  else if (words.length > 1 && (first === "right" || first === "r")) { side = "Right"; words = words.slice(1); }
  else if (words.length > 1 && (last === "left" || last === "l")) { side = "Left"; words = words.slice(0, -1); }
  else if (words.length > 1 && (last === "right" || last === "r")) { side = "Right"; words = words.slice(0, -1); }
  const phrase = words.join(" ");
  if (!phrase || MEANINGLESS.test(phrase)) return null;
  const known = asWritten ? undefined : BODY_WORDS.find(([pattern]) => pattern.test(phrase))?.[1];
  const name = known || phrase.replace(/(^|\s)([a-z])/g, (_, gap: string, c: string) => gap + c.toUpperCase());
  return side ? `${side} ${name}` : name;
}

type Box = { x0: number; y0: number; x1: number; y1: number };
const sideByPlace = (box: Box, other: Box) => ((box.x0 + box.x1) > (other.x0 + other.x1) ? "Left" : "Right"); // the character's left is on the viewer's right
/**
 * A standing body's parts by where they are (for files whose parts are all "Symbol 14"): the head on top, the torso in the middle, the
 * arms' parts beside it from the shoulder down, the legs' parts below it from the thigh down. Parts it is not sure about stay null.
 */
export function bodyByPlace(boxes: Box[]): Array<string | null> {
  const out: Array<string | null> = boxes.map(() => null);
  if (boxes.length < 3) return out;
  const X0 = Math.min(...boxes.map((b) => b.x0)), X1 = Math.max(...boxes.map((b) => b.x1)), Y0 = Math.min(...boxes.map((b) => b.y0)), Y1 = Math.max(...boxes.map((b) => b.y1));
  const W = Math.max(1, X1 - X0), H = Math.max(1, Y1 - Y0), mid = (X0 + X1) / 2;
  const p = boxes.map((b) => ({ cx: ((b.x0 + b.x1) / 2 - X0) / W, cy: ((b.y0 + b.y1) / 2 - Y0) / H, top: (b.y0 - Y0) / H, bottom: (b.y1 - Y0) / H, w: (b.x1 - b.x0) / W, h: (b.y1 - b.y0) / H }));
  const area = (i: number) => p[i].w * p[i].h;
  const all = boxes.map((_, i) => i);
  // A standing figure: taller than wide.
  if (H < W * 1.2) return out;
  const head = all.filter((i) => p[i].top < 0.1 && p[i].cy < 0.22 && Math.abs(p[i].cx - 0.5) < 0.22).sort((a, b) => area(b) - area(a))[0];
  if (head === undefined) return out;
  out[head] = "Head";
  const torso = all.filter((i) => i !== head && p[i].cy > 0.2 && p[i].cy < 0.55 && Math.abs(p[i].cx - 0.5) < 0.15 && p[i].h > 0.15).sort((a, b) => area(b) - area(a))[0];
  if (torso === undefined) return out;
  out[torso] = "Torso";
  const T = boxes[torso], tx0 = (T.x0 - X0) / W, tx1 = (T.x1 - X0) / W;
  const neck = all.filter((i) => out[i] === null && Math.abs(p[i].cx - 0.5) < 0.1 && p[i].cy > p[head].cy && p[i].cy < p[torso].top + 0.06 && area(i) < area(torso) * 0.3);
  if (neck.length === 1) out[neck[0]] = "Neck";
  const pairs = pairsOf(boxes);
  const seen = new Set<number>(), arms: Array<[number, number]> = [], legs: Array<[number, number]> = [];
  for (const [a, { other: b, sure }] of pairs) {
    if (seen.has(a) || seen.has(b) || out[a] || out[b] || !sure) continue;
    seen.add(a); seen.add(b);
    // Arms hang beside the torso (their middles outside its inner part); legs are below it, under its middle.
    const outside = (i: number) => p[i].cx < tx0 + (tx1 - tx0) * 0.2 || p[i].cx > tx1 - (tx1 - tx0) * 0.2;
    const pairMid = ((p[a].cx + p[b].cx) / 2);
    if (Math.abs(pairMid - 0.5) > 0.12) continue;
    if (p[a].cy > p[torso].bottom - 0.04 && p[b].cy > p[torso].bottom - 0.04 && !(outside(a) && outside(b) && p[a].top < p[torso].bottom)) legs.push([a, b]);
    else if (outside(a) && outside(b) && p[a].cy < 0.65) arms.push([a, b]);
  }
  const name = (chain: Array<[number, number]>, words: string[]) => {
    chain.sort((m, n) => (p[m[0]].cy + p[m[1]].cy) - (p[n[0]].cy + p[n[1]].cy));
    if (chain.length !== words.length) {
      // Not the whole chain: only its ends are sure (the hands and the feet are the lowest).
      if (!chain.length) return;
      const lowest = chain[chain.length - 1], small = Math.max(area(lowest[0]), area(lowest[1])) < Math.min(...chain.slice(0, -1).flatMap(([a, b]) => [area(a), area(b)]), Infinity);
      if (chain.length > words.length || !small) return;
      chain = [lowest]; words = [words[words.length - 1]];
    }
    chain.forEach(([a, b], k) => { out[a] = `${sideByPlace(boxes[a], boxes[b])} ${words[k]}`; out[b] = `${sideByPlace(boxes[b], boxes[a])} ${words[k]}`; });
  };
  name(arms, ["Shoulder", "Wrist", "Hand"]);
  name(legs, ["Thigh", "Leg", "Feet"]);
  void mid;
  return out;
}

/** A face's parts by where they are: hair on top, eyebrows over the eyes, ears at the sides, nose, mouth and beard down the middle. */
export function headByPlace(boxes: Box[]): Array<string | null> {
  const out: Array<string | null> = boxes.map(() => null);
  if (boxes.length < 2) return out;
  const X0 = Math.min(...boxes.map((b) => b.x0)), X1 = Math.max(...boxes.map((b) => b.x1)), Y0 = Math.min(...boxes.map((b) => b.y0)), Y1 = Math.max(...boxes.map((b) => b.y1));
  const W = Math.max(1, X1 - X0), H = Math.max(1, Y1 - Y0);
  const p = boxes.map((b) => ({ cx: ((b.x0 + b.x1) / 2 - X0) / W, cy: ((b.y0 + b.y1) / 2 - Y0) / H, top: (b.y0 - Y0) / H, bottom: (b.y1 - Y0) / H, w: (b.x1 - b.x0) / W, h: (b.y1 - b.y0) / H }));
  const pairs = pairsOf(boxes), seen = new Set<number>();
  const facePairs: Array<[number, number]> = [];
  for (const [a, { other: b, sure }] of pairs) {
    if (seen.has(a) || seen.has(b) || !sure) continue;
    seen.add(a); seen.add(b);
    if (p[a].w > 0.4 || p[b].w > 0.4) continue;
    facePairs.push([a, b]);
  }
  // Ears are the pair furthest apart; of the others, the lower is the eyes, the one just above the eyebrows.
  const apart = (pair: [number, number]) => Math.abs(p[pair[0]].cx - p[pair[1]].cx);
  facePairs.sort((m, n) => apart(n) - apart(m));
  const give = (pair: [number, number], word: string) => { const [a, b] = pair; out[a] = `${sideByPlace(boxes[a], boxes[b])} ${word}`; out[b] = `${sideByPlace(boxes[b], boxes[a])} ${word}`; };
  let rest = facePairs;
  if (facePairs.length >= 1 && apart(facePairs[0]) > 0.55 && p[facePairs[0][0]].cy > 0.3) { give(facePairs[0], "Ear"); rest = facePairs.slice(1); }
  const eyeLevel = rest.filter((pair) => p[pair[0]].cy > 0.2 && p[pair[0]].cy < 0.7).sort((m, n) => p[n[0]].cy - p[m[0]].cy);
  // Eyebrows are thin; eyes are rounder (when the eyes are one symbol, behind glasses, the eyebrows are the only pair there).
  const thin = (pair: [number, number]) => pair.every((i) => p[i].h / Math.max(1e-6, p[i].w) < 0.45);
  if (eyeLevel.length === 1) give(eyeLevel[0], thin(eyeLevel[0]) ? "Eyebrow" : "Eye");
  else if (eyeLevel.length === 2) { give(eyeLevel[0], "Eye"); give(eyeLevel[1], "Eyebrow"); }
  // One ear showing (a head turned a little): a small part at the side, halfway down.
  if (!out.some((name) => name?.endsWith("Ear"))) {
    const ears = boxes.map((_, i) => i).filter((i) => out[i] === null && !seen.has(i) && (p[i].cx > 0.72 || p[i].cx < 0.28) && p[i].cy > 0.3 && p[i].cy < 0.75 && p[i].w < 0.3 && p[i].h < 0.4);
    if (ears.length === 1) out[ears[0]] = `${p[ears[0]].cx > 0.5 ? "Left" : "Right"} Ear`;
  }
  const centred = boxes.map((_, i) => i).filter((i) => out[i] === null && Math.abs(p[i].cx - 0.5) < 0.15);
  const wide = (i: number) => p[i].w > 0.5;
  const hair = centred.filter((i) => p[i].top < 0.08 && wide(i) && p[i].cy < 0.45).sort((a, b) => p[b].w * p[b].h - p[a].w * p[a].h)[0];
  if (hair !== undefined) out[hair] = "Hair";
  const eyeY = eyeLevel[0] ? p[eyeLevel[0][0]].cy : 0.45;
  const small = centred.filter((i) => out[i] === null && !wide(i) && p[i].cy > eyeY).sort((a, b) => p[a].cy - p[b].cy);
  if (small.length >= 1 && small.length <= 3) {
    const words = small.length === 1 ? ["Mouth"] : small.length === 2 ? ["Nose", "Mouth"] : ["Nose", "Moustache", "Mouth"];
    small.forEach((i, k) => { out[i] = words[k]; });
  }
  const beard = centred.filter((i) => out[i] === null && p[i].bottom > 0.85 && p[i].w > 0.3)[0];
  if (beard !== undefined) out[beard] = "Beard";
  return out;
}
/** A part's place in its symbol: its layer as the file names it (and which of that name) and which of the layer's parts it is. */
export const placeKey = (layers: Layer[], layer: number, el: number) => {
  // A layer a character fix made (lib/native/fixes) has no name in the file: it goes by its fix.
  const moved = layers[layer]?.moved;
  if (moved) return `moved:${moved}|${layers.slice(0, layer).filter((l) => l.moved === moved).length}|${el}`;
  return `${layerKey(layers, layer).replace("\u0000", "|")}|${el}`;
};
/** Part of the drawing here: not a part moved up out of it (lib/native/fixes), not Illustrator's paths. */
const isPartHere = (el: { k: string; item?: string; movedUp?: string }) => el.k === "instance" && !el.movedUp && !isPathItem(el.item || "");

const decode = (name: string) => name.replace(/&#0*(\d+);?/g, (_, code: string) => String.fromCharCode(Number(code))).replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
/** A library symbol's own name as a part is called by it: no folder, no "copy 3". */
export const plainSymbolName = (item: string) => withoutEnding(decode(item.split("/").pop() || item).replace(/(?:\s*copy(?:\s*\d+)?)+\s*$/i, "").replace(/_/g, " ")) || "Symbol";

export type PoseNames = {
  /** The name of the part at `place` in `symbol`, without the code. */
  part: (symbol: string, place: string, item: string) => string;
  /** Every library symbol the pose uses: its name, without the code. */
  items: Map<string, string>;
  /** Where each library symbol is placed in the pose. */
  places: Map<string, Array<{ symbol: string; place: string }>>;
  /** A name some other part of the pose has (the part at `symbol` / `place` itself does not count). */
  taken: (name: string, symbol: string, place: string) => boolean;
};

/** The names of everything in a pose. */
export function namesOfPose(timelineOf: (item: string) => Timeline | undefined, pose: string, names: RigNames): PoseNames {
  const places: PoseNames["places"] = new Map();
  const order: string[] = [];
  // The pose's own parts first, then what is inside them: an outer part keeps the plain name when two would be called the same.
  const todo = [pose], seen = new Set(todo);
  for (let symbol = todo.shift(); symbol !== undefined; symbol = todo.shift()) {
    const here = symbol, timeline = timelineOf(here);
    timeline?.layers.forEach((layer, li) => {
      if (layer.type === "folder") return;
      for (const key of layer.frames) key.elements.forEach((el, e) => {
        if (el.k !== "instance" || !isPartHere(el)) return;
        const place = placeKey(timeline.layers, li, e), list = places.get(el.item);
        if (!list) { places.set(el.item, [{ symbol: here, place }]); order.push(el.item); }
        else if (!list.some((at) => at.symbol === here && at.place === place)) list.push({ symbol: here, place });
        if (!seen.has(el.item)) { seen.add(el.item); todo.push(el.item); }
      });
    });
  }
  const given = (symbol: string, place: string) => names[symbol]?.[place];
  const key = (name: string) => name.toLowerCase();
  const items = new Map<string, string>(), used = new Set<string>();
  // A layer that swaps one symbol for another as it plays (mouths): the name is the first one's.
  const claimed = new Set<string>();
  for (const item of order) {
    const own = [...new Set(places.get(item)!.filter((at) => !claimed.has(`${at.symbol}\n${at.place}`)).map((at) => given(at.symbol, at.place)).filter((n): n is string => Boolean(n)))];
    if (!own.length) continue;
    for (const at of places.get(item)!) claimed.add(`${at.symbol}\n${at.place}`);
    items.set(item, own.join(" / "));
    own.forEach((name) => used.add(key(name)));
  }
  const unique = (base: string) => {
    let name = base;
    for (let n = 2; used.has(key(name)); n += 1) name = `${base} ${n}`;
    used.add(key(name));
    return name;
  };
  // What is not named yet goes by its symbol's own name; a symbol that is in several places gets a number in each.
  const own = new Map<string, string>();
  for (const item of order) {
    const base = plainSymbolName(item);
    for (const at of places.get(item)!) {
      if (given(at.symbol, at.place)) continue;
      const name = unique(base);
      own.set(`${at.symbol}\n${at.place}\n${item}`, name);
      if (!items.has(item)) items.set(item, name);
    }
    if (!items.has(item)) items.set(item, unique(base));
  }
  return {
    items, places,
    part: (symbol, place, item) => given(symbol, place) ?? own.get(`${symbol}\n${place}\n${item}`) ?? items.get(item) ?? plainSymbolName(item),
    taken: (name, symbol, place) => {
      const wanted = key(name);
      for (const list of places.values()) for (const at of list) if (!(at.symbol === symbol && at.place === place) && key(given(at.symbol, at.place) || "") === wanted) return true;
      for (const [where, n] of own) if (key(n) === wanted && !where.startsWith(`${symbol}\n${place}\n`)) return true;
      return false;
    },
  };
}

/** The parts (symbols) showing in `timeline` at `frame`, top first. */
export function partsAt(timeline: Timeline, frame: number): Array<{ layer: number; el: number; item: string; place: string }> {
  const out: Array<{ layer: number; el: number; item: string; place: string }> = [];
  const off = (layer: Layer): boolean => Boolean(layer.off) || (layer.parent != null && timeline.layers[layer.parent]?.type === "folder" && off(timeline.layers[layer.parent]));
  timeline.layers.forEach((layer, li) => {
    if (layer.type === "folder" || layer.type === "guide" || layer.type === "mask" || off(layer)) return;
    const elements = layerStateAt(layer, frame)?.key.elements || [];
    for (let e = elements.length - 1; e >= 0; e -= 1) {
      const el = elements[e];
      if (el.k === "instance" && isPartHere(el)) out.push({ layer: li, el: e, item: el.item, place: placeKey(timeline.layers, li, e) });
    }
  });
  return out;
}

export const withName = (names: RigNames, symbol: string, place: string, name: string): RigNames => ({ ...names, [symbol]: { ...names[symbol], [place]: name } });

// ---------- step 2: what the pose does not use, and parts on the wrong side
/** Every library symbol the pose uses (at any frame, however deep), and the pose itself. */
export function usedByPose(timelineOf: (item: string) => Timeline | undefined, pose: string): Set<string> {
  const used = new Set([pose]), todo = [pose];
  for (let item = todo.pop(); item !== undefined; item = todo.pop()) {
    for (const layer of timelineOf(item)?.layers || []) for (const key of layer.frames) for (const el of key.elements) {
      if (el.k === "instance" && !used.has(el.item)) { used.add(el.item); todo.push(el.item); }
    }
  }
  return used;
}

/** "left" / "right" when the name says a side. */
export const sideOf = (name: string): "left" | "right" | null => { const found = /\b(left|right)/i.exec(name); return found ? (found[1].toLowerCase() as "left" | "right") : null; };
/** A name without the number added to tell two alike apart ("Left Hand 2" → "Left Hand"). */
const withoutNumber = (name: string) => name.replace(/\s+\d+$/, "");

export type SidedPart = { box: PartBox; name: string; /** The name was given in Auto rig (not the symbol's own). */ given: boolean; /** The symbol is a "copy". */ copy: boolean };
/**
 * Two parts that are a pair (left and right) but whose names say the same side ("Left Hand" and "Left Hand copy" on the other side):
 * which one is on the wrong side, and the name it should have ("Right Hand"). The one whose name was given in Auto rig is kept; else the
 * copy is the wrong one; else it goes by where it is (the character's left is on the viewer's right). Asked about, never done alone.
 */
export function wrongSides(parts: SidedPart[]): Array<{ index: number; name: string }> {
  const pairs = pairsOf(parts.map((part) => part.box));
  const out: Array<{ index: number; name: string }> = [];
  const done = new Set<number>();
  for (const [a, { other: b }] of pairs) {
    if (done.has(a) || done.has(b)) continue;
    done.add(a); done.add(b);
    const p = parts[a], q = parts[b], side = sideOf(p.name);
    if (!side || sideOf(q.name) !== side || withoutNumber(p.name).toLowerCase() !== withoutNumber(q.name).toLowerCase()) continue;
    if (p.given && q.given) continue;
    let wrong: number;
    if (p.given !== q.given) wrong = p.given ? b : a;
    else if (p.copy !== q.copy) wrong = p.copy ? a : b;
    else {
      const right = (p.box.x0 + p.box.x1) > (q.box.x0 + q.box.x1) ? a : b, left = right === a ? b : a;
      wrong = side === "left" ? left : right;
    }
    const name = oppositeName(withoutNumber(parts[wrong].name));
    if (name) out.push({ index: wrong, name });
  }
  return out;
}

// ---------- scenes saved before a character's folders were renamed
const plainPath = (url: string) => { const path = url.split(/[?#]/)[0]; try { return decodeURIComponent(path); } catch { return path; } };
/**
 * Placed characters whose folders have been renamed since: their present addresses and pose names. `data` itself when there are none.
 * (The old addresses still work; this keeps the scene and the library speaking of the same pose.)
 */
export function withMovedPoses<T>(data: T, characters: Html5CharacterLibraryCharacter[]): T {
  const now = new Map<string, Html5CharacterLibraryCharacter["actions"][number]>();
  const moved = characters.filter((character) => character.rig?.moves?.length && character.packageId);
  if (!moved.length) return data;
  for (const character of moved) for (const action of character.actions) now.set(plainPath(action.assetUrl), action);
  const bases = moved.map((character) => ({ prefix: `/media/character_libraries/${character.packageId!.replace(/-/g, "")}/`, batches: character.rig!.moves! }));
  const present = (url: string) => {
    const path = plainPath(url);
    if (now.has(path)) return now.get(path);
    const base = bases.find((item) => path.startsWith(item.prefix));
    if (!base) return undefined;
    let inside = path.slice(base.prefix.length);
    for (const batch of base.batches) { const found = batch.find(([from]) => inside === from || inside.startsWith(`${from}/`)); if (found) inside = found[1] + inside.slice(found[0].length); }
    return now.get(base.prefix + inside);
  };
  const fix = (value: unknown): unknown => {
    if (Array.isArray(value)) { let changed = false; const next = value.map((item) => { const done = fix(item); if (done !== item) changed = true; return done; }); return changed ? next : value; }
    if (!value || typeof value !== "object") return value;
    const item = value as Record<string, unknown>;
    let next: Record<string, unknown> | null = null;
    if (typeof item.assetUrl === "string" && "actionName" in item) {
      const action = present(item.assetUrl);
      if (action && (action.assetUrl !== item.assetUrl || action.actionName !== item.actionName)) next = { ...item, assetUrl: action.assetUrl, actionName: action.actionName, ...(item.previewUrl ? { previewUrl: action.thumbUrl } : {}) };
    }
    // (Only where placed characters are kept: the scene's objects and its library's symbols.)
    for (const key of ["objects", "library", "symbols"]) if (item[key] && typeof item[key] === "object") { const done = fix(item[key]); if (done !== item[key]) next = { ...(next || item), [key]: done }; }
    return next || value;
  };
  return fix(data) as T;
}

// ---------- Auto name: the whole pose at once
/** Each part's place in `symbol` and what it holds (at any frame; the first one when a layer swaps symbols), with its layer's name in the file. */
function placesIn(timelineOf: (item: string) => Timeline | undefined, symbol: string): Array<{ place: string; item: string; layerName: string }> {
  const timeline = timelineOf(symbol), out = new Map<string, { place: string; item: string; layerName: string }>();
  timeline?.layers.forEach((layer, li) => {
    if (layer.type === "folder" || layer.type === "guide") return;
    for (const key of layer.frames) key.elements.forEach((el, e) => {
      if (el.k !== "instance" || !isPartHere(el)) return;
      const place = placeKey(timeline.layers, li, e);
      if (!out.has(place)) out.set(place, { place, item: el.item, layerName: layer.fileName ?? layer.name });
    });
  });
  return [...out.values()];
}
export const sideless = (name: string) => name.replace(/\b(left|right)\s*/i, "").trim();
const sameWord = (a: string, b: string) => sideless(a).toLowerCase() === sideless(b).toLowerCase();

export type AutoNameLevel = {
  /** The symbol whose parts these are. */
  symbol: string;
  /** Its parts where they show (as Auto rig found them). */
  parts: Array<{ place: string; box: Box }>;
  /** Named by where they are: a standing body (the pose) or a face (the head); null: by names only. */
  kind: "body" | "head" | null;
};
/**
 * Auto name: every part of the pose without a name gets one when it can be told what it is, in this order: the name its symbol has in
 * another pose of the character ("Symbol 14" is "Right Leg" in pose 01, so "Symbol 14 copy 3" is too); the name the file gives its layer or
 * symbol ("Left_hand", "Nexk"); where it is on the body or the face. Left and right go by place (the character's left is on the viewer's
 * right) when the names don't tell them apart. A name given by hand is never changed; a name is never given twice.
 */
export function autoNamePose(timelineOf: (item: string) => Timeline | undefined, pose: string, names: RigNames, learned: RigNames[], levels: AutoNameLevel[]):
  { names: RigNames; named: number; left: number } {
  // Every place of the pose (not inside a wrapper: the wrapper is the part).
  const all: Array<{ symbol: string; place: string; item: string; layerName: string }> = [];
  const todo = [pose], seen = new Set(todo);
  for (let symbol = todo.shift(); symbol !== undefined; symbol = todo.shift()) {
    for (const at of placesIn(timelineOf, symbol)) {
      all.push({ symbol, ...at });
      const inner = unwrap(timelineOf, at.item);
      if (!seen.has(inner)) { seen.add(inner); todo.push(inner); }
    }
  }
  const given = (symbol: string, place: string) => names[symbol]?.[place];
  // What the other poses call a symbol: by its plain name ("Symbol 14 copy 3" → "Symbol 14"). (Not this pose: one symbol may be on both sides.)
  const known = new Map<string, Set<string>>();
  for (const set of learned) for (const [symbol, parts] of Object.entries(set || {})) {
    const items = new Map(placesIn(timelineOf, symbol).map((at) => [at.place, at.item]));
    for (const [place, name] of Object.entries(parts)) {
      const item = items.get(place);
      if (!item) continue;
      const key = plainSymbolName(unwrap(timelineOf, item)).toLowerCase();
      if (!known.has(key)) known.set(key, new Set());
      known.get(key)!.add(name);
    }
  }
  const id = (symbol: string, place: string) => `${symbol}\n${place}`;
  const wanted = new Map<string, string>();
  /** Named from other poses where the symbol is on both sides: the side still has to come from its place. */
  const needsSide = new Set<string>();
  const asWritten = new Map<string, string>();
  const want = (key: string, name: string) => { wanted.set(key, name); needsSide.delete(key); };
  for (const at of all) {
    if (given(at.symbol, at.place)) continue;
    const list = [...(known.get(plainSymbolName(unwrap(timelineOf, at.item)).toLowerCase()) || [])];
    if (list.length && list.every((name) => sameWord(name, list[0]))) {
      if (list.length === 1) want(id(at.symbol, at.place), list[0]);
      else { wanted.set(id(at.symbol, at.place), sideless(list[0])); needsSide.add(id(at.symbol, at.place)); }
      continue;
    }
    const source = [at.layerName, unwrap(timelineOf, at.item), at.item].find((raw) => nameFromFile(raw));
    if (source) {
      want(id(at.symbol, at.place), nameFromFile(source)!);
      // When that word is taken ("Calf" and "Leg" both say "Leg"), the file's own word.
      const written = nameFromFile(source, true)!;
      if (written !== nameFromFile(source)) asWritten.set(id(at.symbol, at.place), written);
    }
  }
  // Where the parts are; then left and right by place.
  for (const level of levels) {
    const boxes = level.parts.map((part) => part.box);
    const byPlace = level.kind === "body" ? bodyByPlace(boxes) : level.kind === "head" ? headByPlace(boxes) : boxes.map(() => null);
    // (Not a word the level has already: "Eyes" from the file, then no "Left Eye" by place.)
    const words = new Set(level.parts.map((part) => given(level.symbol, part.place) || wanted.get(id(level.symbol, part.place))).filter((n): n is string => Boolean(n)).map((n) => sideless(n).toLowerCase().replace(/s$/, "")));
    level.parts.forEach((part, i) => {
      const key = id(level.symbol, part.place), name = byPlace[i];
      if (name && !given(level.symbol, part.place) && !wanted.has(key) && !words.has(sideless(name).toLowerCase().replace(/s$/, ""))) want(key, name);
    });
    const now = (i: number) => given(level.symbol, level.parts[i].place) || wanted.get(id(level.symbol, level.parts[i].place));
    const free = (i: number) => !given(level.symbol, level.parts[i].place);
    const done = new Set<number>();
    for (const [a, { other: b, sure }] of pairsOf(boxes)) {
      if (done.has(a) || done.has(b) || !sure) continue;
      done.add(a); done.add(b);
      const na = now(a), nb = now(b);
      if (na && nb && sameWord(na, nb) && sideOf(na) === sideOf(nb) && (free(a) || free(b))) {
        if (!free(a)) { const other = oppositeName(na); if (other) want(id(level.symbol, level.parts[b].place), other); }
        else if (!free(b)) { const other = oppositeName(nb); if (other) want(id(level.symbol, level.parts[a].place), other); }
        else {
          const word = sideless(na);
          want(id(level.symbol, level.parts[a].place), `${sideByPlace(boxes[a], boxes[b])} ${word}`);
          want(id(level.symbol, level.parts[b].place), `${sideByPlace(boxes[b], boxes[a])} ${word}`);
        }
      } else if (na && !nb && free(b) && sideOf(na)) want(id(level.symbol, level.parts[b].place), oppositeName(na)!);
      else if (nb && !na && free(a) && sideOf(nb)) want(id(level.symbol, level.parts[a].place), oppositeName(nb)!);
    }
  }
  // Each name once: what is already given wins, then the pose's own parts before those inside them.
  const taken = new Set<string>();
  for (const parts of Object.values(names)) for (const name of Object.values(parts)) taken.add(name.toLowerCase());
  let out = names, named = 0, left = 0;
  // The parts showing first (a file may have two layers of one name, one of them never seen).
  const showing = new Set(levels.flatMap((level) => level.parts.map((part) => id(level.symbol, part.place))));
  // …and a part whose file says the word itself before one whose word only means it ("Leg" before "Calf").
  all.sort((a, b) => Number(showing.has(id(b.symbol, b.place))) - Number(showing.has(id(a.symbol, a.place)))
    || Number(asWritten.has(id(a.symbol, a.place))) - Number(asWritten.has(id(b.symbol, b.place))));
  for (const at of all) {
    if (given(at.symbol, at.place)) continue;
    let name = wanted.get(id(at.symbol, at.place));
    if (name && taken.has(name.toLowerCase()) && asWritten.has(id(at.symbol, at.place))) name = asWritten.get(id(at.symbol, at.place));
    // A part that needs a side but has none (inside a part, not seen): left for the user.
    if (!name || needsSide.has(id(at.symbol, at.place)) || taken.has(name.toLowerCase())) { left += 1; continue; }
    taken.add(name.toLowerCase());
    out = withName(out, at.symbol, at.place, name);
    named += 1;
  }
  return { names: out, named, left };
}

// ---------- step 3: a character drawn in CB Studio (scene drawings, not an Animate file)
const BODY_NAMES = new Set(BODY_WORDS.map(([, word]) => word.toLowerCase()));
/** A drawing's own name, when it says a body part ("left hand", "Eye 2"); null for "Drawing", "Brush", "Circle"… */
export function bodyNameOf(name: string): string | null {
  const found = nameFromFile(name);
  return found && BODY_NAMES.has(sideless(found).toLowerCase()) ? found : null;
}

/** Which piece holds which: a piece mostly (¾) inside a bigger one is part of it (an eye drawn on the face); -1: a part of the body. */
export function drawnTree(boxes: Box[]): number[] {
  const area = (b: Box) => Math.max(1e-6, (b.x1 - b.x0) * (b.y1 - b.y0));
  const inside = (a: Box, b: Box) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0)) / area(a);
  return boxes.map((a, i) => {
    let best = -1;
    boxes.forEach((b, j) => { if (j !== i && area(b) > area(a) * 1.5 && inside(a, b) >= 0.75 && (best < 0 || area(b) < area(boxes[best]))) best = j; });
    return best;
  });
}

/**
 * Names for a drawn character's pieces (Auto Name): a body word the piece is already called by, else where it is: the body's parts among
 * the pieces that hold nothing above them (bodyByPlace), the face's among those drawn on the head (headByPlace). Left and right by place
 * when two alike say the same side; no name twice. null: not recognised.
 */
export function nameDrawn(units: Array<{ box: Box; name: string }>, parent: number[]): Array<string | null> {
  const out: Array<string | null> = units.map((unit) => bodyNameOf(unit.name));
  const fromName = out.map(Boolean);
  const tops = units.map((_, i) => i).filter((i) => parent[i] < 0);
  const byBody = bodyByPlace(tops.map((i) => units[i].box));
  tops.forEach((i, k) => { if (!out[i] && byBody[k]) out[i] = byBody[k]; });
  for (const head of tops.filter((i) => out[i] && /^head$/i.test(out[i]!))) {
    const kids = units.map((_, i) => i).filter((i) => parent[i] === head);
    const byFace = headByPlace([units[head].box, ...kids.map((i) => units[i].box)]).slice(1);
    kids.forEach((i, k) => { if (!out[i] && byFace[k]) out[i] = byFace[k]; });
  }
  // Two alike saying the same side (or none): by place; a name the piece was given keeps its side.
  for (const group of [tops, ...units.map((_, p) => units.map((__, i) => i).filter((i) => parent[i] === p))]) {
    if (group.length < 2) continue;
    const done = new Set<number>();
    for (const [a, { other: b, sure }] of pairsOf(group.map((i) => units[i].box))) {
      const ia = group[a], ib = group[b];
      if (done.has(a) || done.has(b) || !sure) continue;
      done.add(a); done.add(b);
      const na = out[ia], nb = out[ib];
      if (na && nb && sameWord(na, nb) && (sideOf(na) === sideOf(nb) || !sideOf(na) || !sideOf(nb))) {
        const word = sideless(na);
        // A side the piece was named with stays; the other is the opposite; else both by place.
        const keepA = fromName[ia] && sideOf(na) && !(fromName[ib] && sideOf(nb) === sideOf(na)), keepB = !keepA && fromName[ib] && sideOf(nb);
        if (keepA) out[ib] = oppositeName(na);
        else if (keepB) out[ia] = oppositeName(nb!);
        else { out[ia] = `${sideByPlace(units[ia].box, units[ib].box)} ${word}`; out[ib] = `${sideByPlace(units[ib].box, units[ia].box)} ${word}`; }
      } else if (na && !nb && sideOf(na)) out[ib] = oppositeName(na);
      else if (nb && !na && sideOf(nb)) out[ia] = oppositeName(nb);
    }
  }
  const seen = new Set<string>();
  return out.map((name) => { if (!name) return null; const key = name.toLowerCase(); if (seen.has(key)) return null; seen.add(key); return name; });
}
