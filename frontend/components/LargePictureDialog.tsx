"use client";

import { useEffect, useRef } from "react";
import PanelClose from "@/components/PanelClose";
import { useEscClose } from "@/lib/escClose";
import { LARGE_PICTURE_BYTES, MAX_PICTURE_BYTES, megabytes } from "@/lib/pictureFiles";

// While it is open the keys are its own, wherever the focus is: none reaches the editor's shortcuts (Delete, Space…). Added when this
// module loads, before the editor's listeners (as TransformDialogs does).
let open: { box: () => HTMLElement | null; answer: (add: boolean) => void } | null = null;
if (typeof window !== "undefined") window.addEventListener("keydown", (event) => {
  if (!open) return;
  event.stopImmediatePropagation();
  if (event.key === "Escape") { event.preventDefault(); open.answer(false); return; }
  // Return and Space press the button that has the focus; anywhere else Return is Import.
  const onButton = event.target instanceof HTMLButtonElement && open.box()?.contains(event.target);
  if (onButton && (event.key === "Enter" || event.key === " ")) return;
  if (event.key !== "Tab") event.preventDefault();
  if (event.key === "Enter") open.answer(true);
}, true);

/** Asked before pictures over 50 MB come in (up to 200 MB). Return is Import, Escape cancels; Cancel leaves out only these. */
export default function LargePictureDialog({ files, onAnswer }: { files: File[]; onAnswer: (add: boolean) => void }) {
  const root = useRef<HTMLDivElement>(null);
  const answerRef = useRef(onAnswer);
  answerRef.current = onAnswer;
  useEscClose(true, () => onAnswer(false));
  useEffect(() => {
    const mine = { box: () => root.current, answer: (add: boolean) => answerRef.current(add) };
    open = mine;
    root.current?.querySelector<HTMLButtonElement>("button.cb-cp-ok")?.focus();
    return () => { if (open === mine) open = null; };
  }, []);
  const one = files.length === 1;
  return (
    <div className="cb-cp-modal">
      <div ref={root} tabIndex={-1} className="cb-light-dark cb-pencil-stroke cb-circle-size cb-large-picture" role="alertdialog" aria-modal="true" aria-label="Large picture">
        <header><PanelClose onClose={() => onAnswer(false)} label="Cancel" />{one ? "Large picture" : "Large pictures"}</header>
        <div className="cb-large-picture-body">
          {one
            ? <p>“{files[0].name}” is {megabytes(files[0].size)}.</p>
            : <ul>{files.map((file, index) => <li key={index}><span>{file.name}</span><b>{megabytes(file.size)}</b></li>)}</ul>}
          <p>Pictures over {megabytes(LARGE_PICTURE_BYTES)} can slow down editing, saving and export. The maximum size is {megabytes(MAX_PICTURE_BYTES)}.</p>
        </div>
        <div className="cb-cp-foot">
          <button type="button" className="cb-cp-reset" onClick={() => onAnswer(false)}>Cancel</button>
          <button type="button" className="cb-cp-reset cb-cp-ok" onClick={() => onAnswer(true)}>Import</button>
        </div>
      </div>
    </div>
  );
}
