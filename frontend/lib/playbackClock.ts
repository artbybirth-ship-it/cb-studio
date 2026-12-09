/**
 * The playhead while the scene plays (step 1 of the multi-core plan): a small clock outside React. Playing moves only this clock; the
 * stage engine and the timeline head follow it directly, so the editor's screens are not rebuilt for every frame. When playback stops,
 * the editor's own playhead takes the clock's time again (EditorShell).
 */
export type PlaybackClock = {
  /** The time shown now, in seconds. */
  get(): number;
  /** Move the clock; listeners hear only a real change. */
  set(seconds: number): void;
  /** Hear every change (the time it changed to). Returns the unsubscribe. */
  subscribe(listener: (seconds: number) => void): () => void;
  /** Whether the clock (not the editor's playhead) is what playback shows now. */
  live(): boolean;
  setLive(live: boolean): void;
  /** The scene's last frame (at the project's frame rate) and whether playback loops: which frames come next (lib/scene/framePool). */
  span(): PlaySpan;
  setSpan(span: PlaySpan): void;
};
export type PlaySpan = { last: number; loop: boolean };

export function createPlaybackClock(start = 0): PlaybackClock {
  let time = start, isLive = false, playSpan: PlaySpan = { last: 0, loop: false };
  const listeners = new Set<(seconds: number) => void>();
  return {
    get: () => time,
    set(seconds) {
      if (seconds === time) return;
      time = seconds;
      listeners.forEach((listener) => listener(seconds));
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    live: () => isLive,
    setLive(live) { isLive = live; },
    span: () => playSpan,
    setSpan(span) { playSpan = span; },
  };
}
