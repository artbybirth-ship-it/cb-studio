"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { AI_BLUE } from "@/lib/drawCursors";
import { hairline } from "@/lib/boxLook";

type Mark = { x0: number; x1: number; y: number };

/**
 * Direct Selection (A) on a text layer (Illustrator's point type, user's sample 6 Dec 2026): no box, a blue hairline on the baseline
 * of every line, as wide as the line, and a small solid blue square on the first line's baseline at the alignment point (left end,
 * middle or right end). Sits inside the text layer's element, so it follows its place, rotation, scale and flip. The baselines are
 * measured, not guessed: an invisible copy of the text with a zero-size mark at each line's start and end (vertical-align baseline,
 * so its top is the baseline) is laid out exactly as the text is, and the marks are read back in the layer's own pixels.
 */
export default function TextBaselines({ text, align, zoomX, zoomY }: { text: string; align: "left" | "center" | "right"; zoomX: number; zoomY: number }) {
  const copy = useRef<HTMLSpanElement>(null);
  const [marks, setMarks] = useState<Mark[]>([]);
  const lines = text.split("\n");
  const measure = () => {
    const root = copy.current;
    if (!root) return;
    const next: Mark[] = lines.map((_, i) => {
      const start = root.querySelector<HTMLElement>(`[data-l="${i}s"]`), end = root.querySelector<HTMLElement>(`[data-l="${i}e"]`);
      return start && end ? { x0: start.offsetLeft, x1: end.offsetLeft, y: start.offsetTop } : { x0: 0, x1: 0, y: 0 };
    });
    setMarks((before) => (JSON.stringify(before) === JSON.stringify(next) ? before : next));
  };
  // After every render (the text, its font or its size may have changed), and again when a font finishes loading.
  useLayoutEffect(measure);
  useLayoutEffect(() => {
    const again = () => measure();
    document.fonts?.addEventListener?.("loadingdone", again);
    void document.fonts?.ready.then(again);
    const watch = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(again);
    if (copy.current && watch) watch.observe(copy.current);
    return () => { document.fonts?.removeEventListener?.("loadingdone", again); watch?.disconnect(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const hair = hairline();
  const lineH = hair / Math.max(0.02, zoomY);
  // Illustrator's anchor square: 5px on screen, whatever the zoom.
  const sqW = 5 / Math.max(0.02, zoomX), sqH = 5 / Math.max(0.02, zoomY);
  const first = marks[0];
  const anchorX = first ? (align === "left" ? first.x0 : align === "right" ? first.x1 : (first.x0 + first.x1) / 2) : 0;
  return (
    <span className="cb-text-baselines" aria-hidden="true">
      <span ref={copy} className="cb-text-baselines-copy">
        {lines.map((line, i) => (
          <span key={i}><i data-l={`${i}s`} />{line}<i data-l={`${i}e`} />{i < lines.length - 1 ? "\n" : null}</span>
        ))}
      </span>
      {marks.map((mark, i) => (mark.x1 - mark.x0 > 0.5
        ? <span key={i} className="cb-text-baseline" style={{ left: mark.x0, top: mark.y - lineH / 2, width: mark.x1 - mark.x0, height: lineH, background: AI_BLUE }} />
        : null))}
      {first && <span className="cb-text-anchor" style={{ left: anchorX - sqW / 2, top: first.y - sqH / 2, width: sqW, height: sqH, background: AI_BLUE }} />}
    </span>
  );
}
