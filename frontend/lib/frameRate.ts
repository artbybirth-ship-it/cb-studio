/**
 * The open project's frame rate (Create new project › FPS): the frames a second of the scene's timeline, its keyframes, playback
 * and export. One project is open at a time, so it is one value for the whole app, set when the project is loaded
 * (store/editor.ts; the export pages set it themselves). Modules import it as a live binding: read it when it is needed, never
 * copy it into a module-level constant.
 *
 * Times are saved in seconds, so nothing in a scene is stored in frames. A character keeps its own speed (its .fla's frame rate)
 * whatever the project's is, so its lip-sync stays with the sound.
 */
export const DEFAULT_FPS = 30;
export const MIN_FPS = 1;
export const MAX_FPS = 60;

/** A whole frame rate the app can use; projects from before FPS was asked for have none and are 30. */
export const cleanFps = (value: unknown): number => {
  const fps = Math.round(Number(value));
  return Number.isFinite(fps) && fps > 0 ? Math.max(MIN_FPS, Math.min(MAX_FPS, fps)) : DEFAULT_FPS;
};

export let sceneFps = DEFAULT_FPS;
export const setSceneFps = (value: unknown) => { sceneFps = cleanFps(value); };
