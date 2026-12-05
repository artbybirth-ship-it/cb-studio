/**
 * Stage C3a: the one engine (lib/scene/render.ts) as the editor's canvas.
 *
 * The export prepares a scene once (prepareScene); the editor's scene changes with every edit. A LiveScene keeps what is loaded
 * between edits and loads again only what an edit changed:
 * - pictures and fonts once each;
 * - a character again only when something its drawing is made from changed (its file, its pose edits, old pose-view edits,
 *   its placement, or what decides whether the engine can draw it at all). Until the new drawing is ready the old one keeps
 *   drawing, so an edit never flashes. Moving, turning, retiming, colour rules and part edits need no new drawing.
 *
 * `drawn` tells the editor which elements the engine draws now; the editor keeps showing its own picture of the rest (a character
 * only its Animate player can draw, a picture still loading).
 */
import type { EditorData, EditorObject } from "@/types";
import { toScene } from "./document";
import { loadCharacter, type PreparedScene } from "./render";
import { fontCss } from "../fonts";
import { partKeysUsed, type CoverageSource } from "../native/character";

/** What a character's drawing is made from (compared by reference: the editor replaces what it changes). Of its part edits only which
 *  parts they name counts (whether the drawing knows them decides whether the engine draws it); the edits themselves are drawn as they are. */
const madeFrom = (o: EditorObject) => {
  const x = o as EditorObject & Record<string, unknown>;
  return [o.assetUrl, o.assetKind, o.loopMode, o.nativePose, x.symbolKeys, x.symbolEases, x.symbolValues, x.symbolLayers, o.nativePoseFit,
    x.partReplacements, x.colorOverrides, x.strokeScale, partKeysUsed(o as CoverageSource).sort().join("|")];
};
/** Same by reference, else by content (an undo or a reload hands back equal copies: no need to load the drawing again). */
const same = (a: unknown[] | undefined, b: unknown[]) => Boolean(a) && a!.length === b.length && a!.every((v, i) => v === b[i] || (typeof v === "object" && v !== null && typeof b[i] === "object" && b[i] !== null && JSON.stringify(v) === JSON.stringify(b[i])));

export class LiveScene {
  readonly prepared: PreparedScene;
  /** Elements the engine draws now (the editor hides its own picture of these). */
  drawn: ReadonlySet<string> = new Set();
  /** Characters the engine cannot draw (prepared.notDrawn), as a set that is replaced when it changes. */
  blocked: ReadonlySet<string> = new Set();
  private made = new Map<string, unknown[]>();
  private token = new Map<string, number>();
  private fonts = new Set<string>();
  private pending = 0;
  private alive = true;

  constructor(private changed: () => void) {
    this.prepared = { doc: toScene({ background: "#ffffff", objects: [] }), images: new Map(), characters: new Map(), notDrawn: new Map(), textBoxes: new Map() };
  }

  /** How many characters and pictures are still loading. */
  get loading() { return this.pending; }

  dispose() { this.alive = false; }

  setData(data: EditorData) {
    const prepared = this.prepared;
    const doc = toScene(data);
    prepared.doc = doc;
    const picture = (url: string | null | undefined) => {
      if (!url || prepared.images.has(url)) return;
      prepared.images.set(url, null as unknown as HTMLImageElement);
      this.track(new Promise<void>((done) => {
        const img = new Image();
        img.crossOrigin = "anonymous";
        img.onload = () => { prepared.images.set(url, img); done(); };
        img.onerror = () => { prepared.images.delete(url); done(); };
        img.src = url;
      }));
    };
    picture(doc.backgroundImage);
    const present = new Set<string>();
    for (const layer of doc.layers) for (const span of layer.spans) for (const element of span.elements) {
      const o = element.source;
      present.add(element.id);
      if (element.k === "bitmap") picture(o.assetUrl);
      else if (element.k === "text") this.font(o);
      else if (element.k === "character") this.character(element.id, o);
    }
    // Elements gone from the scene.
    for (const id of [...this.made.keys()]) if (!present.has(id)) {
      this.made.delete(id); this.token.delete(id);
      prepared.characters.delete(id); prepared.notDrawn.delete(id);
    }
    this.recount();
  }

  private track(job: Promise<unknown>) {
    this.pending++;
    job.finally(() => {
      this.pending--;
      if (!this.alive) return;
      this.recount();
      this.changed();
    });
  }

  private font(o: EditorObject) {
    const weight = o.fontWeight ?? 800, style = o.fontStyle || "normal";
    const key = `${style} ${weight} ${Number(o.fontSize || 52)}px ${fontCss(o.fontFamily)}|${o.fontUrl || ""}`;
    if (this.fonts.has(key)) return;
    this.fonts.add(key);
    const jobs: Promise<unknown>[] = [document.fonts.load(key.split("|")[0]).catch(() => undefined)];
    if (o.fontUrl && o.fontFamily && typeof FontFace !== "undefined") {
      const face = new FontFace(o.fontFamily, `url(${JSON.stringify(new URL(o.fontUrl, location.origin).toString())})`, { weight: String(o.fontWeight ?? 400), style });
      document.fonts.add(face);
      jobs.push(face.load().catch(() => undefined));
    }
    this.track(Promise.all(jobs));
  }

  private character(id: string, o: EditorObject) {
    const now = madeFrom(o);
    if (same(this.made.get(id), now)) {
      // Colour rules and "only these parts" are set on the drawing as they are.
      const entry = this.prepared.characters.get(id);
      if (entry) { entry.handle.setColourRules(o.colorReplacements); entry.handle.setOnlyParts(o.onlyParts); }
      return;
    }
    this.made.set(id, now);
    const token = (this.token.get(id) || 0) + 1;
    this.token.set(id, token);
    this.track(loadCharacter(o).then((made) => {
      if (this.token.get(id) !== token) return;
      if (typeof made === "string") { this.prepared.characters.delete(id); this.prepared.notDrawn.set(id, made); }
      else { this.prepared.characters.set(id, made); this.prepared.notDrawn.delete(id); }
    }).catch(() => {
      if (this.token.get(id) !== token) return;
      this.prepared.characters.delete(id);
      this.prepared.notDrawn.set(id, "the engine could not load it");
    }));
  }

  private recount() {
    const prepared = this.prepared, drawn = new Set<string>();
    for (const layer of prepared.doc.layers) for (const span of layer.spans) for (const element of span.elements) {
      if (element.k === "character") { if (prepared.characters.has(element.id)) drawn.add(element.id); }
      else if (element.k === "bitmap") { const url = element.source.assetUrl; if (url && prepared.images.get(url)) drawn.add(element.id); }
      else if (element.k !== "audio" && element.k !== "empty") drawn.add(element.id);
    }
    const differs = (a: ReadonlySet<string>, b: ReadonlySet<string>) => a.size !== b.size || [...b].some((id) => !a.has(id));
    if (differs(this.drawn, drawn)) this.drawn = drawn;
    const blocked = new Set(prepared.notDrawn.keys());
    if (differs(this.blocked, blocked)) this.blocked = blocked;
  }
}
