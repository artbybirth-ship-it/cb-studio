/**
 * Loads a character's .fla into the native model: reads the document, decodes its pictures and
 * art brushes, and returns a renderer. One load per URL (a .fla is several MB).
 */
import { FLA_READER_STAMP, readFla, type FlaDocument } from "../fla/xfl";
import { decodeBitmap } from "../fla/bitmaps";
import { NativeRenderer } from "./render";
import { FIXES_FILE, fixDocument, parseFixes } from "./fixes";

export type NativeLoaded = { doc: FlaDocument; renderer: NativeRenderer };

const cache = new Map<string, Promise<NativeLoaded>>();

export async function loadNativeFromBlob(blob: Blob, name: string, onProgress?: (fraction: number) => void): Promise<NativeLoaded> {
  return loadedFrom(await readFla(blob, name, onProgress));
}

/** A read document's renderer: its pictures decoded, its art brushes loaded. */
async function loadedFrom(doc: FlaDocument): Promise<NativeLoaded> {
  const images = new Map<string, ImageBitmap>();
  for (const [bitmapName, item] of doc.bitmaps) {
    const decoded = await decodeBitmap(item.data);
    if (decoded) images.set(bitmapName, await createImageBitmap(new Blob([decoded.bytes as BlobPart])));
  }
  const renderer = new NativeRenderer(doc, { images: images as never });
  await renderer.loadBrushes();
  return { doc, renderer };
}

// ---- Read documents kept in the browser (IndexedDB), so a page opened again does not read the .fla again (reading Sardar.fla, 5.5 MB,
// takes about half a second). A kept document is used only for the same file (its size and date) read by the same code
// (FLA_READER_STAMP); otherwise the file is read and kept again. Nothing is sent anywhere: this is the browser's own storage.
const STORE = "docs";
let dbPromise: Promise<IDBDatabase | null> | null = null;
function keptDocs(): Promise<IDBDatabase | null> {
  if (!dbPromise) dbPromise = new Promise((resolve) => {
    try {
      const open = indexedDB.open("cb-native-fla", 1);
      open.onupgradeneeded = () => { open.result.createObjectStore(STORE); };
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => resolve(null);
      open.onblocked = () => resolve(null);
    } catch { resolve(null); }
  });
  return dbPromise;
}
async function keptDoc(url: string, key: string): Promise<FlaDocument | null> {
  const db = await keptDocs();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const request = db.transaction(STORE, "readonly").objectStore(STORE).get(url);
      request.onsuccess = () => { const kept = request.result as { key: string; doc: FlaDocument } | undefined; resolve(kept && kept.key === key ? kept.doc : null); };
      request.onerror = () => resolve(null);
    } catch { resolve(null); }
  });
}
function keepDoc(url: string, key: string, doc: FlaDocument) {
  // After the character is on screen, when the page is idle: the symbols not read yet are read a few at a time (readFla reads a
  // symbol when it is first used), then the whole document is stored (as a plain Map: the browser stores a Map's entries as they are).
  const idle = (then: (left: () => number) => void) => {
    if (typeof requestIdleCallback === "function") requestIdleCallback((deadline) => then(() => deadline.timeRemaining()), { timeout: 4000 });
    else setTimeout(() => { const until = performance.now() + 8; then(() => until - performance.now()); }, 200);
  };
  const store = () => void keptDocs().then((db) => {
    try { db?.transaction(STORE, "readwrite").objectStore(STORE).put({ key, doc: { ...doc, symbols: new Map(doc.symbols) } }, url); } catch { /* full or closed: read again next time */ }
  });
  const symbols = doc.symbols as Map<string, unknown> & { readMore?: (more: () => boolean) => boolean };
  const step = () => idle((left) => {
    let first = true; // at least one each time, so a page that is never idle still gets there
    if (!symbols.readMore || symbols.readMore(() => { const go = first || left() > 3; first = false; return go; })) store(); else step();
  });
  step();
}
/** For checks (tools/stage-c): how each .fla was loaded this page, and how long it took. */
const noteLoad = (url: string, kept: boolean, ms: number, doc: FlaDocument) => {
  const w = globalThis as unknown as { __CBS_FLA_LOADS__?: Array<{ url: string; kept: boolean; ms: number }>; __CBS_FLA_UNREAD__?: Record<string, () => number> };
  (w.__CBS_FLA_LOADS__ ||= []).push({ url, kept, ms: Math.round(ms) });
  // How many library symbols are still not read (readFla reads them when first used; keepDoc reads the rest when idle).
  (w.__CBS_FLA_UNREAD__ ||= {})[url] = () => Number((doc.symbols as { unreadCount?: number }).unreadCount ?? 0);
};

/** The fixes file next to a .fla ("" when there is none). */
async function fixesTextOf(flaUrl: string): Promise<string> {
  try {
    const response = await fetch(`${flaUrl.slice(0, flaUrl.lastIndexOf("/") + 1)}${FIXES_FILE}`, { cache: "no-store" });
    return response.ok ? await response.text() : "";
  } catch { return ""; }
}
const hashOf = (text: string) => { let h = 2166136261; for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 16777619); return (h >>> 0).toString(36); };

/** After a character's fixes changed: the next load reads the .fla again (the kept document had the old ones). */
export async function forgetKeptDoc(url: string): Promise<void> {
  const db = await keptDocs();
  try { db?.transaction(STORE, "readwrite").objectStore(STORE).delete(url); } catch { /* read again next time anyway (the key has the fixes) */ }
}

/** A frame worker (lib/scene/frameWorker.ts): the document the page read, used as this page's own for `url` (a worker cannot read the .fla). */
export function primeNativeDoc(url: string, loaded: NativeLoaded) {
  cache.set(url, Promise.resolve(loaded));
}

/** The addresses of the documents this page has read or is reading (for frame workers). */
export const nativeDocUrls = (): string[] => [...cache.keys()];

/** The page's read document of `url` when it has one (for frame workers: lib/scene/framePool.ts), else null. Its symbols are all read first. */
export async function readNativeDoc(url: string): Promise<NativeLoaded | null> {
  const found = cache.get(url);
  if (!found) return null;
  const loaded = await found.catch(() => null);
  if (!loaded) return null;
  (loaded.doc.symbols as Map<string, unknown> & { readMore?: () => boolean }).readMore?.(); // every symbol not read yet
  return loaded;
}

export function loadNativeDoc(url: string, onProgress?: (fraction: number) => void): Promise<NativeLoaded> {
  let found = cache.get(url);
  if (!found) {
    found = (async () => {
      const started = performance.now();
      const response = await fetch(url);
      if (!response.ok) throw new Error(`The character's Animate file could not be loaded (${response.status}).`);
      const file = url.split("/").pop() || "character.fla";
      let name = file;
      try { name = decodeURIComponent(file); } catch { /* keep the raw name */ }
      // The character's fixes (Auto rig "Move up", lib/native/fixes), kept next to its .fla.
      const fixesText = await fixesTextOf(url);
      const fixes = parseFixes(fixesText || "{}");
      // The same file (size and date) read by the same code, with the same fixes: the kept document.
      const size = response.headers.get("content-length"), date = response.headers.get("last-modified") || response.headers.get("etag");
      const key = size && date ? `${FLA_READER_STAMP}|${size}|${date}|${hashOf(fixesText || "")}` : "";
      const kept = key ? await keptDoc(url, key) : null;
      if (kept) {
        response.body?.cancel().catch(() => undefined);
        fixDocument(kept, fixes);
        const loaded = await loadedFrom(kept);
        noteLoad(url, true, performance.now() - started, kept);
        return loaded;
      }
      const doc = await readFla(await response.blob(), name, onProgress);
      fixDocument(doc, fixes);
      if (key) keepDoc(url, key, doc);
      const loaded = await loadedFrom(doc);
      noteLoad(url, false, performance.now() - started, doc);
      return loaded;
    })();
    found.catch(() => cache.delete(url)); // a failed load can be tried again
    cache.set(url, found);
  }
  return found;
}

/** Where a character package keeps its .fla: next to its export, in the folder the upload came in. */
export async function findFlaUrl(timelineBase: string, documentName: string, sourceFolder?: string): Promise<string | null> {
  const root = timelineBase.replace(/cb-fla-timeline\/.*$/, "");
  const file = `${documentName}.fla`;
  const candidates = [...(sourceFolder ? [`${root}${encodeURIComponent(sourceFolder)}/${encodeURIComponent(file)}`] : []), `${root}${encodeURIComponent(documentName)}/${encodeURIComponent(file)}`, `${root}${encodeURIComponent(file)}`];
  for (const url of candidates) {
    try { if ((await fetch(url, { method: "HEAD" })).ok) return url; } catch { /* try the next place */ }
  }
  return null;
}
