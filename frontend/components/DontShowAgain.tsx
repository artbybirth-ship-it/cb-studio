"use client";

import { useSyncExternalStore } from "react";
import { isDontShow, setDontShow, subscribeDontShow, type DontShowId } from "@/lib/dontShow";

/**
 * The "Don't show again" tick box at the bottom left of every dialog a shortcut opens (user's Stroke sample): a rounded
 * square with a white tick, grey words. See lib/dontShow.ts for what ticking it does.
 */
export default function DontShowAgain({ id, className = "" }: { id: DontShowId; className?: string }) {
  const on = useSyncExternalStore(subscribeDontShow, () => isDontShow(id), () => false);
  return (
    <button type="button" role="checkbox" aria-checked={on} className={`cb-dont-show ${on ? "on" : ""} ${className}`}
      title="Ticked, the shortcut no longer opens this dialog; open it from its menu to untick"
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => { event.stopPropagation(); setDontShow(id, !on); }}>
      <span className="cb-dont-show-box" aria-hidden="true">
        {on && <svg viewBox="0 0 12 9"><polyline points="1 4.6 4.3 7.9 11 1.1" fill="none" stroke="#fff" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" /></svg>}
      </span>
      <span className="cb-dont-show-label">Don’t show again</span>
    </button>
  );
}
