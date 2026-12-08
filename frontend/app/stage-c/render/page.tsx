"use client";

/**
 * Stage C2 check page: the scene drawn by the one engine (lib/scene/render.ts) on one canvas, driven like the MP4 page
 * (public/render-harness.html): /stage-c/render?scene=<id>&width=<px>&height=<px>&scale=<capture scale>, then
 * window.__CBS_RENDER_READY__ / __CBS_RENDER_ERROR__ and await window.__CBS_SET_TIME__(seconds). tools/stage-c/c0_baseline.py
 * films it and compares it with today's editor and MP4 frames. Not used by the app.
 */
import { useEffect, useRef } from "react";
import { setSceneFps } from "@/lib/frameRate";
import type { EditorData } from "@/types";
import { toScene } from "@/lib/scene/document";
import { drawScene, prepareScene } from "@/lib/scene/render";
import { exportFitOf } from "@/lib/native/exportFit";
import { resolvePoseSource } from "@/lib/native/resolve";
import { loadNativeDoc } from "@/lib/native/loadDoc";

type Hooks = {
  __CBS_RENDER_READY__?: boolean; __CBS_RENDER_ERROR__?: string; __CBS_SET_TIME__?: (seconds: number) => Promise<void>;
  __CBS_NOT_DRAWN__?: Record<string, string>; __CBS_DRAW_MS__?: number[]; __CBS_PREPARE_MS__?: number;
};

export default function StageCRenderPage() {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const w = window as unknown as Hooks;
    // For the check scripts: where the engine places a pose (a player page URL), without the player.
    (w as unknown as { __CBS_FIT__?: unknown }).__CBS_FIT__ = async (assetUrl: string) => {
      const source = await resolvePoseSource(assetUrl);
      return exportFitOf(assetUrl, source ? { doc: (await loadNativeDoc(source.flaUrl)).doc, item: source.item } : undefined);
    };
    w.__CBS_RENDER_READY__ = false; w.__CBS_RENDER_ERROR__ = ""; w.__CBS_DRAW_MS__ = [];
    const params = new URLSearchParams(location.search);
    (async () => {
      const sceneId = params.get("scene");
      if (!sceneId) throw new Error("Missing scene id");
      const scene = await (await fetch(`/api/scenes/${encodeURIComponent(sceneId)}`, { cache: "no-store" })).json() as { project: string; duration_seconds: number; editor_data: EditorData };
      const project = await (await fetch(`/api/projects/${encodeURIComponent(scene.project)}`, { cache: "no-store" })).json() as { width: number; height: number; fps?: number };
      setSceneFps(project.fps);
      const width = Number(params.get("width")) || project.width || 1920, height = Number(params.get("height")) || project.height || 1080;
      const scale = Number(params.get("scale")) || 1;
      const el = canvas.current!;
      el.width = Math.round(width * scale); el.height = Math.round(height * scale);
      el.style.width = `${width}px`; el.style.height = `${height}px`;
      const started = performance.now();
      const doc = toScene(scene.editor_data || { background: "#ffffff", objects: [] }, scene.duration_seconds);
      const prepared = await prepareScene(doc);
      w.__CBS_PREPARE_MS__ = Math.round(performance.now() - started);
      w.__CBS_NOT_DRAWN__ = Object.fromEntries(prepared.notDrawn);
      (w as unknown as { __CBS_PREPARED__?: unknown }).__CBS_PREPARED__ = prepared;   // for the check scripts
      (w as unknown as { __CBS_DRAW_ONLY__?: unknown }).__CBS_DRAW_ONLY__ = (kinds: string[], frame: number) => {   // timing one kind of element
        const only = { ...prepared, doc: { ...doc, layers: doc.layers.map((l) => ({ ...l, spans: l.spans.map((sp) => ({ ...sp, elements: sp.elements.filter((e) => kinds.includes(e.k)) })) })) } };
        const t0 = performance.now(); drawScene(ctx, only, frame, { width, height }, scale); return performance.now() - t0;
      };
      const ctx = el.getContext("2d")!;
      const draw = (seconds: number) => {
        const t0 = performance.now();
        drawScene(ctx, prepared, Math.floor(seconds * doc.fps + 1e-4), { width, height }, scale);
        w.__CBS_DRAW_MS__!.push(Math.round((performance.now() - t0) * 10) / 10);
      };
      w.__CBS_SET_TIME__ = (seconds: number) => new Promise((done) => { draw(Math.max(0, Number(seconds) || 0)); requestAnimationFrame(() => requestAnimationFrame(() => done())); });
      draw(0);
      w.__CBS_RENDER_READY__ = true;
    })().catch((error: unknown) => { w.__CBS_RENDER_ERROR__ = error instanceof Error ? error.message : String(error); });
  }, []);
  return (
    <main style={{ position: "fixed", inset: 0, margin: 0, background: "#fff", overflow: "hidden" }}>
      <canvas ref={canvas} style={{ position: "absolute", left: 0, top: 0, display: "block" }} />
    </main>
  );
}
