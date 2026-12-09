"use client";

import { useEffect, useRef, useState } from "react";
import PanelClose from "@/components/PanelClose";
import { useEscClose } from "@/lib/escClose";
import type { Html5CharacterLibraryCharacter } from "@/lib/html5CharacterCatalog";
import { autoCode, cleanCode, validCode, withCode, type CodeChange } from "@/lib/rig";

// While it is open the keys are its own: none reaches the editor's shortcuts. Added when this module loads, before the editor's listeners.
let open: { box: () => HTMLElement | null; ok: () => void; cancel: () => void } | null = null;
if (typeof window !== "undefined") window.addEventListener("keydown", (event) => {
  if (!open) return;
  event.stopImmediatePropagation();
  const target = event.target as HTMLElement | null, inside = Boolean(target && open.box()?.contains(target));
  if (event.key === "Escape") { event.preventDefault(); open.cancel(); }
  else if (event.key === "Enter") { if (inside && target?.closest(".cb-td-cancel,.cb-panel-close")) return; event.preventDefault(); if (!event.repeat) open.ok(); }
  else if (!(inside && target instanceof HTMLInputElement) && event.key !== "Tab" && !(inside && event.key === " ")) event.preventDefault();
}, true);

/** Auto rig, the first time on a character (or a click on its name in rigging mode): the letters every name of it ends with. */
export default function RigCodeDialog({ character, characters, onSave, onCancel }: {
  character: Html5CharacterLibraryCharacter; characters: Html5CharacterLibraryCharacter[];
  /** Renames the character; a message when it could not be done. */
  onSave: (change: CodeChange) => Promise<string | null>;
  onCancel: () => void;
}) {
  const others = characters.filter((item) => item.id !== character.id && item.rig?.code);
  const current = character.rig?.code || "";
  const [auto] = useState(() => autoCode(character.rig?.plainName || character.name, others.map((item) => item.rig!.code)));
  const [own, setOwn] = useState(Boolean(current) && current !== auto);
  const [typed, setTyped] = useState(current || "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const box = useRef<HTMLDivElement>(null), input = useRef<HTMLInputElement>(null);
  const code = own ? typed : auto;
  const owner = own ? others.find((item) => item.rig!.code === typed) : undefined;
  const valid = validCode(code) && !owner;
  const change = withCode(character, validCode(code) ? code : auto);
  const cancel = () => { if (!busy) onCancel(); };
  const ok = async () => {
    if (busy) return;
    if (!valid) { setError(owner ? `${owner.name} already has the code ${typed}.` : "Type 2 to 4 letters."); input.current?.focus(); return; }
    if (code === current) { onCancel(); return; }
    setBusy(true); setError("");
    const problem = await onSave(change);
    if (problem) { setError(problem); setBusy(false); }
  };
  const actions = useRef({ ok, cancel });
  actions.current = { ok, cancel };
  useEscClose(true, cancel);
  useEffect(() => {
    const mine = { box: () => box.current, ok: () => void actions.current.ok(), cancel: () => actions.current.cancel() };
    open = mine;
    box.current?.focus();
    return () => { if (open === mine) open = null; };
  }, []);
  const radio = (mine: boolean, label: string) => (
    <button type="button" role="radio" aria-checked={own === mine} className="cb-td-radio" disabled={busy}
      onClick={() => { setOwn(mine); setError(""); if (mine) requestAnimationFrame(() => { input.current?.focus(); input.current?.select(); }); }}><span aria-hidden="true" />{label}</button>
  );
  return (
    <div className="cb-td-backdrop cb-rig-code-backdrop">
      <div ref={box} tabIndex={-1} className="cb-td-dialog cb-rig-code" role="dialog" aria-modal="true" aria-label="Name code" onKeyDown={(event) => event.stopPropagation()}>
        <header><PanelClose onClose={cancel} label="Cancel" />Name code for {character.rig?.plainName || character.name}</header>
        <div className="cb-rig-code-body">
          <div role="radiogroup" aria-label="Name code">
            <div className="cb-rig-code-row">{radio(true, "Name code")}
              <input ref={input} className="cb-td-box" value={typed} maxLength={4} placeholder={auto} spellCheck={false} autoComplete="off" aria-label="Name code" disabled={busy}
                onFocus={() => { setOwn(true); setError(""); }} onChange={(event) => { setTyped(cleanCode(event.target.value)); setOwn(true); setError(""); }} /></div>
            <div className="cb-rig-code-row">{radio(false, "Auto code")}<b>{auto}</b></div>
          </div>
          <p>Every name will end with it: <b>{change.name}</b>, <b>{change.poses[0]?.name}</b>, <b>Left Hand {change.poses[0]?.name.split(" ").pop()}</b>. The real folders are renamed too.</p>
          {(error || owner) && <p className="cb-rig-code-error" role="alert">{error || `${owner!.name} already has the code ${typed}.`}</p>}
        </div>
        <div className="cb-rig-code-foot">
          <button type="button" className="cb-td-button cb-td-cancel" disabled={busy} onClick={cancel}>Cancel</button>
          <button type="button" className="cb-td-button cb-td-ok" disabled={busy || !valid} onClick={() => void ok()}>{busy ? "Renaming…" : "OK"}</button>
        </div>
      </div>
    </div>
  );
}
