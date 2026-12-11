/**
 * A background is a picture like any other (Animate's bitmap): it moves, scales, turns and tweens. Its own size is
 * the size that covers the stage (object-fit: cover), so at scale 1 in the stage's middle it fills the stage as it
 * always has; the layer's transform works from there.
 */
import type { EditorObject } from "@/types";

export function backgroundBox(object: Pick<EditorObject, "sourceWidth" | "sourceHeight">, stage: { width: number; height: number }, natural?: { width: number; height: number } | null) {
  const iw = Math.max(1, Number(object.sourceWidth || natural?.width || stage.width)), ih = Math.max(1, Number(object.sourceHeight || natural?.height || stage.height));
  const s = Math.max(stage.width / iw, stage.height / ih);
  return { width: iw * s, height: ih * s };
}
