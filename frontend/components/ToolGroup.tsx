"use client";

import { useEffect, useRef, useState, type MouseEvent, type ReactNode, type RefObject } from "react";
import Popover from "@/components/Popover";
import PanelClose from "@/components/PanelClose";

/**
 * A tool rail group (Illustrator): a labelled button whose corner mark shows it holds more tools.
 * A plain click runs `onPrimary` (the group's current tool), or opens the panel when there is none;
 * a double-click, a half-second press, or a click on the corner mark, opens the panel beside the rail.
 */
export type ToolGroupItem = {
  id: string;
  label: string;
  /** Shown after the label, e.g. "V" → "Select (V)". */
  shortcut?: string;
  icon: ReactNode;
  onSelect?: () => void;
  active?: boolean;
  disabled?: boolean;
  title?: string;
  /** The panel stays open after this item (Align: several clicks in a row). */
  keepOpen?: boolean;
  /** A list that opens beside the panel (Animate's File › Import). */
  submenu?: ToolGroupSubItem[];
  /** A double-click on the item (Illustrator: double-click a tool for its options). The first click still picks it. */
  onDoubleClick?: () => void;
};
export type ToolGroupSubItem = {
  id: string;
  label: string;
  shortcut?: string;
  disabled?: boolean;
  /** Shown instead of the shortcut, e.g. "Coming soon". */
  note?: string;
  title?: string;
  onSelect: () => void;
};

type Props = {
  label: string;
  icon: ReactNode;
  title: string;
  active?: boolean;
  /** A plain click (gets the click, so the icon can tell which part was hit: Fill / Stroke). */
  onPrimary?: (event?: MouseEvent<HTMLButtonElement>) => void;
  items?: ToolGroupItem[];
  /** Extra panel content below the items (Align options). */
  children?: ReactNode;
  panelTitle?: string;
  panelClassName?: string;
  /** Lets the editor anchor other popovers (Open Project's recent list) to this button. */
  buttonRef?: RefObject<HTMLButtonElement | null>;
  /** Any press on the button (click, hold or the corner mark): the rail highlights this group. */
  onPress?: () => void;
  /** The group's panel is the editor's own (Text panel): hold or the corner mark call this instead. */
  onOpenPanel?: () => void;
  panelOpen?: boolean;
  /** A single click both runs onPrimary and toggles the panel (Edit). */
  openOnClick?: boolean;
  /** Double-clicks go to onPrimary too (Fill / Stroke: double-click a box for its colour picker); hold or the corner mark open the panel. */
  primaryDoubleClick?: boolean;
  /** Extra class on the rail button (the bigger Fill / Stroke button). */
  buttonClassName?: string;
  /** Replaces the "double-click, hold, or click the corner mark, for more" tooltip ending. */
  moreHint?: string;
};

const LONG_PRESS_MS = 500;

export default function ToolGroup({ label, icon, title, active = false, onPrimary, items = [], children, panelTitle, panelClassName = "", buttonRef, onPress, onOpenPanel, panelOpen = false, openOnClick = false, primaryDoubleClick = false, buttonClassName = "", moreHint }: Props) {
  const ownRef = useRef<HTMLButtonElement>(null);
  const anchorRef = buttonRef || ownRef;
  const [open, setOpen] = useState(false);
  // The open submenu (File › Import) and its top inside the panel; it closes with the panel.
  const [submenu, setSubmenu] = useState<{ id: string; top: number } | null>(null);
  useEffect(() => { if (!open) setSubmenu(null); }, [open]);
  const pressTimer = useRef(0);
  const longPressed = useRef(false);
  // An item with a double-click: after its first click the panel stays open a moment for the second.
  const itemClick = useRef<{ id: string; timer: number } | null>(null);
  useEffect(() => () => { if (itemClick.current) window.clearTimeout(itemClick.current.timer); }, []);
  const hasPanel = items.length > 1 || Boolean(children) || Boolean(onOpenPanel);
  const openPanel = () => (onOpenPanel ? onOpenPanel() : setOpen(true));

  const cancelPress = () => window.clearTimeout(pressTimer.current);
  return (
    <div className={`cb-tool-group ${active ? "active" : ""}`}>
      <span className="cb-tool-group-label" aria-hidden="true">{label}</span>
      <button
        type="button"
        ref={anchorRef}
        className={`cb-tool-group-button ${buttonClassName} ${active ? "active" : ""} ${open || panelOpen ? "open" : ""}`}
        aria-label={label}
        aria-haspopup={hasPanel ? "menu" : undefined}
        aria-expanded={hasPanel ? open || panelOpen : undefined}
        aria-pressed={onPrimary ? active : undefined}
        title={hasPanel ? `${title} · ${moreHint || "double-click, hold, or click the corner mark, for more"}` : title}
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          onPress?.();
          if (!hasPanel) return;
          longPressed.current = false;
          cancelPress();
          pressTimer.current = window.setTimeout(() => { longPressed.current = true; openPanel(); }, LONG_PRESS_MS);
        }}
        onPointerUp={cancelPress}
        onPointerLeave={cancelPress}
        onClick={(event) => {
          cancelPress();
          if (event.detail === 0) onPress?.(); // keyboard: Enter / Space
          if (longPressed.current) { longPressed.current = false; return; }
          // The second click of a double-click opens the panel (never closes it); the first one has
          // already done its usual job (the group's tool, or opening the panel).
          const onMark = (event.target as HTMLElement).closest?.(".cb-tool-group-mark");
          if (primaryDoubleClick && !onMark && onPrimary) { onPrimary(event); return; }
          if (hasPanel && event.detail >= 2) { if (onOpenPanel) { if (!panelOpen) onOpenPanel(); } else setOpen(true); return; }
          if (hasPanel && (onMark || !onPrimary)) { if (onOpenPanel) onOpenPanel(); else setOpen((value) => !value); return; }
          if (hasPanel && openOnClick && !onOpenPanel) { onPrimary?.(event); setOpen((value) => !value); return; }
          onPrimary?.(event);
        }}
      >
        {icon}
        {hasPanel && <span className="cb-tool-group-mark" aria-hidden="true" />}
      </button>
      {hasPanel && !onOpenPanel && (
        <Popover open={open} anchorRef={anchorRef} onClose={() => setOpen(false)} placement="right" offset={11} className={`cb-tool-flyout ${panelClassName}`} aria-label={panelTitle || label}>
          <div className="cb-tool-flyout-head"><PanelClose onClose={() => setOpen(false)} label={`Close ${panelTitle || label}`} />{panelTitle || label}</div>
          {items.length > 0 && (
            <div className="cb-tool-flyout-grid">
              {items.map((item) => (
                <button key={item.id} type="button" role="menuitem" className={`cb-tool-flyout-item ${item.active || submenu?.id === item.id ? "active" : ""}`} disabled={item.disabled} title={item.title}
                  aria-haspopup={item.submenu ? "menu" : undefined} aria-expanded={item.submenu ? submenu?.id === item.id : undefined}
                  onClick={(event) => {
                    if (item.submenu) {
                      const top = event.currentTarget.offsetTop;
                      setSubmenu((current) => (current?.id === item.id ? null : { id: item.id, top }));
                      return;
                    }
                    if (item.onDoubleClick) {
                      const pending = itemClick.current;
                      if (pending) window.clearTimeout(pending.timer);
                      itemClick.current = null;
                      if (pending?.id === item.id) { setOpen(false); item.onDoubleClick(); return; }
                      item.onSelect?.();
                      if (!item.keepOpen) itemClick.current = { id: item.id, timer: window.setTimeout(() => { itemClick.current = null; setOpen(false); }, 350) };
                      return;
                    }
                    if (!item.keepOpen) setOpen(false);
                    item.onSelect?.();
                  }}>
                  {item.icon}
                  <span>{item.label}{item.shortcut ? ` (${item.shortcut})` : ""}</span>
                </button>
              ))}
            </div>
          )}
          {submenu && (() => {
            const parent = items.find((item) => item.id === submenu.id);
            return parent?.submenu ? (
              <div className="cb-tool-submenu" role="menu" aria-label={parent.label} style={{ top: submenu.top }}>
                {parent.submenu.map((entry) => (
                  <button key={entry.id} type="button" role="menuitem" disabled={entry.disabled} title={entry.title || entry.note}
                    onClick={() => { setOpen(false); entry.onSelect(); }}>
                    <span>{entry.label}</span>
                    {(entry.note || entry.shortcut) && <kbd>{entry.note || entry.shortcut}</kbd>}
                  </button>
                ))}
              </div>
            ) : null;
          })()}
          {children}
        </Popover>
      )}
    </div>
  );
}
