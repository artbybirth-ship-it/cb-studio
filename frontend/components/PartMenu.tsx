"use client";

/**
 * The right-click menu of a part inside a pose (the older pose view's, now shared with the native pose editor: one menu UI for every pose).
 * A click on a part offers Cut … Delete Layer; on empty stage only the pastes. "Back to Scene" steps out. `canSwap` adds Swap with
 * copied part (the native editor has it).
 */
export type PartAction = "cut" | "copy" | "paste" | "pasteFront" | "pasteBack" | "toFront" | "forward" | "backward" | "toBack" | "duplicate"
  | "flipH" | "flipV" | "pivot" | "group" | "ungroup" | "hide" | "lock" | "delete" | "swap" | "rig" | "moveUp" | "putBack" | "back";

export default function PartMenu({ x, y, hasPart, canSwap, canRig, moveUpFrom, putBackInto, onAction }: { x: number; y: number; hasPart: boolean; canSwap?: boolean; canRig?: boolean;
  /** The part holding the picked part (Move up takes it out, to be a part of its own one level up: Auto rig, saved with the character). */
  moveUpFrom?: string;
  /** The part a moved-up part came out of (Put back). */
  putBackInto?: string;
  onAction: (action: PartAction) => void; }) {
  const item = (action: PartAction, label: string, keys?: string, title?: string) => (
    <button type="button" role="menuitem" data-action={action} title={title} onClick={() => onAction(action)}>{label}{keys && <kbd>{keys}</kbd>}</button>
  );
  return (
    <div className="cb-frame-menu cb-symbol-menu" role="menu" style={{ left: x, top: y, maxHeight: "calc(100vh - 16px)", overflowY: "auto" }} onPointerDown={(event) => event.stopPropagation()}
      ref={(element) => {
        // A long menu opened low on the screen slides up so that all of it can be reached.
        if (!element) return;
        const box = element.getBoundingClientRect();
        if (box.bottom > window.innerHeight - 8) element.style.top = `${Math.max(8, window.innerHeight - 8 - box.height)}px`;
        if (box.right > window.innerWidth - 8) element.style.left = `${Math.max(8, window.innerWidth - 8 - box.width)}px`;
      }}>
      {hasPart ? <>
        {item("cut", "Cut", "⌘X")}
        {item("copy", "Copy", "⌘C")}
        {item("paste", "Paste", "⌘V")}
        {item("pasteFront", "Paste in Front", "⌘F")}
        {item("pasteBack", "Paste in Back", "⌘B")}
        {canSwap && item("swap", "Swap with Copied Part", undefined, "The picked part becomes the copied part, in the same place and with the same animation, on every keyframe of its layer")}
        <span className="cb-frame-menu-sep" aria-hidden="true" />
        {item("toFront", "Bring to Front", "⇧⌘↑")}
        {item("forward", "Bring Forward", "⌘↑")}
        {item("backward", "Send Backward", "⌘↓")}
        {item("toBack", "Send to Back", "⇧⌘↓")}
        <span className="cb-frame-menu-sep" aria-hidden="true" />
        {item("duplicate", "Duplicate Layer", "⌘D")}
        {item("flipH", "Flip Horizontal", "H")}
        {item("flipV", "Flip Vertical", "⇧H")}
        {item("pivot", "Reset Registration Point")}
        {item("group", "Group in Folder", "⌘G")}
        {item("ungroup", "Ungroup", "⇧⌘G")}
        {item("hide", "Hide Layer")}
        {item("lock", "Lock Layer")}
        {item("delete", "Delete Layer", "⌫")}
      </> : <>
        {item("paste", "Paste", "⌘V")}
        {item("pasteFront", "Paste in Front", "⌘F")}
        {item("pasteBack", "Paste in Back", "⌘B")}
      </>}
      {(canRig || moveUpFrom || putBackInto) && <span className="cb-frame-menu-sep" aria-hidden="true" />}
      {canRig && item("rig", "Auto rig", undefined, "Name the parts of this pose")}
      {moveUpFrom && item("moveUp", `Move up out of ${moveUpFrom}`, undefined, "Takes this part (with everything drawn in it) out of the part holding it, to be a part of its own; the animation stays the same. Saved with the character, for every project")}
      {putBackInto && item("putBack", `Put back into ${putBackInto}`, undefined, "Puts this moved-up part back inside the part it came out of")}
      {item("back", "Back to Scene", "Esc")}
    </div>
  );
}
