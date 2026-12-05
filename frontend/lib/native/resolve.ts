/**
 * Finds what a placed character is made of, from the player page it already points at: the pose's
 * published class (SYMBOL), the .fla beside its script, the pose's library name (from the
 * character's cb-fla-timeline index) and the frame rate the player runs at. Nothing about the
 * character has to be passed in, so the scene editor and the render page resolve it the same way.
 */
/** `width` / `height`: the player's stage size (its data-width / data-height), the units the part tools' offsets are in. */
export type PoseSource = { flaUrl: string; js: string; item: string; fps: number; width?: number; height?: number };

const cache = new Map<string, Promise<PoseSource | null>>();

async function resolve(assetUrl: string): Promise<PoseSource | null> {
  const page = await fetch(assetUrl);
  if (!page.ok) return null;
  const html = await page.text();
  const js = html.match(/SYMBOL="([^"]+)"/)?.[1];
  const script = [...html.matchAll(/<script[^>]+src="([^"]+\.js)(?:\?[^"]*)?"/gi)].map((m) => m[1]).find((src) => !/\/vendor\/|cb-animate-bridge/.test(src));
  const fps = Number(html.match(/data-fps="([\d.]+)"/)?.[1]) || 30;
  const where = assetUrl.match(/^(.*?\/)cb-isolated-symbols\/([^/]+)\//);
  if (!js || !script || !where) return null;
  const flaUrl = script.replace(/\.js$/i, ".fla");
  // The timeline index is kept under the pose folder's name; some uploads keep it under the export file's own name instead
  // ("Murali Character_HTML5 Canvas.js" → cb-fla-timeline/murali-character-html5-canvas/).
  const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  const fileBase = (() => { try { return decodeURIComponent(script.split("/").pop() || "").replace(/\.js$/i, ""); } catch { return ""; } })();
  let index = await fetch(`${where[1]}cb-fla-timeline/${where[2]}/index.json`);
  if (!index.ok && fileBase && slug(fileBase) !== where[2]) index = await fetch(`${where[1]}cb-fla-timeline/${slug(fileBase)}/index.json`);
  if (!index.ok) return null;
  const item = ((await index.json()) as { symbols?: Record<string, { name: string }> }).symbols?.[js]?.name;
  if (!item) return null;
  // The .fla has to be there to draw from.
  try { if (!(await fetch(flaUrl, { method: "HEAD" })).ok) return null; } catch { return null; }
  const width = Number(html.match(/data-width="(\d+)"/)?.[1]) || undefined, height = Number(html.match(/data-height="(\d+)"/)?.[1]) || undefined;
  return { flaUrl, js, item, fps, width, height };
}

export function resolvePoseSource(assetUrl: string): Promise<PoseSource | null> {
  let found = cache.get(assetUrl.split("?")[0]);
  if (!found) {
    found = resolve(assetUrl.split("?")[0]).catch(() => null);
    cache.set(assetUrl.split("?")[0], found);
  }
  return found;
}
