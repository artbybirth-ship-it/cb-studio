"use client";

import { useEffect, useRef, useState } from "react";
import PanelClose from "@/components/PanelClose";

/** Where the Paint Bucket's colour goes inside a symbol (a pose, a part): the symbol itself, so every use of it changes (Animate), or only
 *  this use of it (the part picked, or the character clicked on the scene). */
export type BucketWithin = "symbol" | "selection";

/**
 * Paint Bucket options (the user's design, Desktop/Paint bucket.svg): "Fill colour within symbol" (the default: the symbol changes everywhere
 * it is used, as in Animate) or "Fill in current selection" (only this use of it). Return is OK, Escape cancels.
 */
export default function PaintBucketDialog({ initial, onDone, onCancel }: { initial: BucketWithin; onDone: (within: BucketWithin) => void; onCancel: () => void }) {
  const [within, setWithin] = useState<BucketWithin>(initial);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => { root.current?.querySelector<HTMLButtonElement>("button.cb-bucket-ok")?.focus(); }, []);
  const rows: { key: BucketWithin; label: string; title: string }[] = [
    { key: "symbol", label: "Fill colour within symbol", title: "The colour goes into the symbol itself: every place it is used changes (Animate)" },
    { key: "selection", label: "Fill in current selection", title: "The colour goes only to this use of it: the part picked, or the character clicked" },
  ];
  return (
    <div className="cb-cp-modal" onPointerDown={(event) => { if (event.target === event.currentTarget) onCancel(); }}>
      <div ref={root} tabIndex={-1} className="cb-light-dark cb-pencil-stroke cb-circle-size cb-bucket-dialog" role="dialog" aria-modal="true" aria-label="Paint Bucket"
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === "Escape") { event.preventDefault(); onCancel(); }
          else if (event.key === "Enter") { event.preventDefault(); onDone(within); }
        }}>
        <header><PanelClose onClose={onCancel} label="Cancel" />Paint Bucket</header>
        <div className="cb-bucket-body" role="radiogroup" aria-label="Fill">
          {rows.map((row) => (
            <button key={row.key} type="button" role="radio" aria-checked={within === row.key} className="cb-bucket-row" title={row.title} onClick={() => setWithin(row.key)}>
              <span className="cb-bucket-radio" aria-hidden="true" />
              <span>{row.label}</span>
            </button>
          ))}
        </div>
        <div className="cb-cp-foot">
          <button type="button" className="cb-cp-reset" onClick={onCancel}>Cancel</button>
          <button type="button" className="cb-cp-reset cb-cp-ok cb-bucket-ok" onClick={() => onDone(within)}>OK</button>
        </div>
      </div>
    </div>
  );
}
