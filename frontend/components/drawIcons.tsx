"use client";

import { useId } from "react";

// The Draw tools' icons: the user's vectors ("all draw.svg"), each in its own 31.6 tile.

export const PenToolIcon = () => (
  <svg viewBox="54.86 297.69 31.6 31.6" aria-hidden="true"><g><g><path fill="none" stroke="currentColor" strokeWidth=".5" strokeLinecap="round" strokeLinejoin="round" d="M63.2,319.97l10.74-15c.4-.55.92-.95,1.44-1.09.38-.1.74-.05.99.14.65.47.59,1.62-.12,2.62l-10.74,15L63.2,319.97Z" /><polygon fill="currentColor" stroke="currentColor" strokeWidth=".5" strokeLinecap="round" strokeLinejoin="round" points="61.64 324.72 63.2 319.96 65.54 321.61 61.64 324.72" /><path fill="none" stroke="currentColor" strokeWidth=".5" strokeLinecap="round" strokeLinejoin="round" d="M75.76,303.78l.86-1.22c.27-.38.73-.5,1.03-.29h0c.31.22.34.69.08,1.07l-.87,1.22" /></g><path fill="none" stroke="currentColor" strokeWidth=".5" strokeLinecap="round" strokeLinejoin="round" d="M73.96,304.1h0c-.37-.26-.89-.18-1.16.2l-4,5.66c-.27.38-.18.9.2,1.16h0" /><line fill="none" stroke="currentColor" strokeWidth=".5" strokeLinecap="round" strokeLinejoin="round" x1="69" y1="311.12" x2="69.3" y2="311.34" /><line fill="none" stroke="currentColor" strokeWidth=".5" strokeLinecap="round" strokeLinejoin="round" x1="73.96" y1="304.1" x2="74.43" y2="304.43" /></g></svg>
);

export const PencilToolIcon = () => (
  <svg viewBox="120.8 297.69 31.6 31.6" aria-hidden="true"><g><g><path fill="currentColor" d="M138.99,320.09c1.31,1.36,5.77,4.98,5.8,4.98.08.09-1.73-5.25-2.58-7.08-.07.23-.2.49-.45.69-.15.12-.32.2-.52.25-.2.04-.42.04-.67.02-.03.26-.17.62-.49.87-.15.12-.32.21-.52.25Q139.31,320.13,138.99,320.09Z" /><path fill="currentColor" d="M129.39,306.44l9.06,12.97c.2.03.39.02.55-.02.21-.04.39-.14.56-.26.09-.07.16-.16.23-.25l-8.84-12.67c-.18-.27.78-.94.97-.67l8.81,12.64s.03,0,.06,0c.2-.05.39-.14.55-.27.23-.2.37-.43.45-.67l-9.15-13.09C131.32,304.4,129.88,305.28,129.39,306.44Z" /><path fill="currentColor" d="M128.31,304.89l.34.48c.71-1.09,1.97-1.9,3.27-2.26l-.34-.48C130.95,301.73,127.68,304,128.31,304.89Z" /><path fill="currentColor" d="M131.58,302.63c-.63-.9-3.9,1.37-3.27,2.26L131.58,302.63Z" /></g><path fill="none" d="M138.45,319.41s-.03,0-.06,0" /><path fill="none" d="M141.81,317.18s-.01.04-.02.06" /><path fill="none" d="M139.79,318.88c.18-.23.25-.49.28-.69.24.03.46.03.66-.01" /></g></svg>
);

export const BrushToolIcon = () => (
  <svg viewBox="184.37 297.69 31.6 31.6" aria-hidden="true"><g><path fill="none" stroke="currentColor" strokeWidth=".5" strokeMiterlimit="10" d="M196.66,319.7c.48-.42,1.05-1.01,1.7-1.74,1.19-1.36,2.63-3.19,4.08-5.26,3.3-4.68,5.48-8.82,4.87-9.25s-3.77,3.02-7.06,7.7c-1.46,2.07-2.7,4.04-3.58,5.62-.47.85-.84,1.59-1.08,2.19" /><line fill="none" stroke="currentColor" strokeWidth=".5" strokeLinecap="round" strokeLinejoin="round" x1="195.59" y1="318.96" x2="196.66" y2="319.7" /><path fill="currentColor" d="M195.1,319.66l1.06.75s-.04,2.04-1.43,3.08c-1.39,1.03-3.23.76-2.83.45C193.17,322.99,193.07,320.05,195.1,319.66Z" /></g></svg>
);

export const CircleToolIcon = () => (
  <svg viewBox="54.86 355.69 31.6 31.6" aria-hidden="true"><circle fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" cx="70.66" cy="371.49" r="8.91" /></svg>
);

export const RectangleToolIcon = () => (
  <svg viewBox="120.8 355.69 31.6 31.6" aria-hidden="true"><rect fill="none" stroke="currentColor" strokeMiterlimit="10" x="126.3" y="364.09" width="20.6" height="14.81" /></svg>
);

/** Shapes ("Draw flyout.svg"): a square tucked under a circle; the circle cuts a small gap in the square's lines, so it reads on any tile colour. */
export function ShapesToolIcon() {
  const id = `cb-shapes-gap-${useId().replace(/:/g, "")}`;
  return (
    <svg viewBox="69.2 136.95 31.6 31.6" aria-hidden="true">
      <mask id={id} maskUnits="userSpaceOnUse" x="69.2" y="136.95" width="31.6" height="31.6">
        <rect x="69.2" y="136.95" width="31.6" height="31.6" fill="#fff" />
        <circle cx="82.56" cy="150.3" r="6.3" fill="none" stroke="#000" strokeWidth="1.5" />
      </mask>
      <rect x="82.56" y="150.3" width="11.2" height="11.2" fill="none" stroke="currentColor" strokeWidth=".5" mask={`url(#${id})`} />
      <circle cx="82.56" cy="150.3" r="6.305" fill="none" stroke="currentColor" strokeWidth=".5" />
    </svg>
  );
}

/** Stroke ("Draw flyout.svg"): three lines, thin to thick. */
export const StrokeToolIcon = () => (
  <svg viewBox="134.91 137.08 31.6 31.6" aria-hidden="true"><rect fill="currentColor" x="140.4" y="144.98" width="20.6" height="1" /><rect fill="currentColor" x="140.4" y="151.88" width="20.6" height="2" /><rect fill="currentColor" x="140.4" y="158.79" width="20.6" height="3" /></svg>
);

export const LibraryToolIcon = () => (
  <svg viewBox="184.05 355.69 31.6 31.6" aria-hidden="true"><g><rect x="208.68" y="395.73" width="1.42" height="1.42" /><path d="M208.68,394.96H208.68c0-.42-.34-.77-.76-.77h0c-.43,0-.77.35-.77.77h0c0,.42.34.77.77.77h0" /><line x1="208.68" y1="394.96" x2="208.68" y2="395.85" /><line x1="207.92" y1="395.73" x2="209.39" y2="395.73" /><path d="M210.07,394.96H210.07c0-.42.34-.77.77-.77h0c.42,0,.77.35.77.77h0c0,.42-.35.77-.77.77h0" /><line x1="210.07" y1="394.96" x2="210.07" y2="395.85" /><line x1="210.84" y1="395.73" x2="209.36" y2="395.73" /><path d="M210.07,397.91H210.07c0,.43.34.77.77.77h0c.42,0,.77-.34.77-.77h0c0-.42-.35-.77-.77-.77h0" /><line x1="210.07" y1="397.91" x2="210.07" y2="397.03" /><line x1="210.84" y1="397.14" x2="209.36" y2="397.14" /><path d="M208.68,397.91H208.68c0,.43-.34.77-.76.77h0c-.43,0-.77-.34-.77-.77h0c0-.42.34-.77.77-.77h0" /><line x1="208.68" y1="397.91" x2="208.68" y2="397.03" /><line x1="207.92" y1="397.14" x2="209.39" y2="397.14" /></g><g><g><rect fill="none" stroke="currentColor" strokeWidth=".5" strokeMiterlimit="10" x="196.47" y="364.09" width="6.22" height="14.04" rx=".71" ry=".71" /><rect fill="currentColor" x="197.71" y="365.59" width="3.85" height="5.52" /><rect fill="none" stroke="currentColor" strokeWidth=".5" strokeMiterlimit="10" x="189.77" y="365.54" width="4.6" height="12.53" rx=".9" ry=".9" /><rect fill="none" stroke="currentColor" strokeWidth=".5" strokeMiterlimit="10" x="204.85" y="365.59" width="4.6" height="12.53" rx=".91" ry=".91" transform="translate(-66.3 45.64) rotate(-10.85)" /></g><line fill="none" stroke="currentColor" strokeWidth=".5" strokeMiterlimit="10" x1="189.77" y1="375.4" x2="194.37" y2="375.4" /><line fill="none" stroke="currentColor" strokeWidth=".5" strokeMiterlimit="10" x1="189.77" y1="374.13" x2="194.37" y2="374.13" /></g></svg>
);

// The Pen panel's icons, copied from "pen.svg" (updated 1 Dec): each one in its own 31.6 cell of the 2×2 grid.
const W = { fill: "none", stroke: "currentColor", strokeWidth: ".5", strokeLinecap: "round", strokeLinejoin: "round" } as const;
const PLUS = { fill: "none", stroke: "currentColor", strokeMiterlimit: 10 } as const;

export const PenPanelIcon = () => (
  <svg viewBox="60.75 81.81 31.6 31.6" aria-hidden="true"><g><g><path {...W} d="M69.09,104.09l10.74-15c.4-.55.92-.95,1.44-1.09.38-.1.74-.04.99.14.65.47.59,1.62-.12,2.62l-10.74,15L69.09,104.09Z" /><polygon {...W} fill="currentColor" points="67.53 108.84 69.09 104.08 71.43 105.74 67.53 108.84" /><path {...W} d="M81.65,87.9l.86-1.22c.27-.38.73-.5,1.03-.29h0c.31.22.34.7.08,1.07l-.87,1.22" /></g><path {...W} d="M79.86,88.22h0c-.38-.26-.9-.17-1.17.2l-4,5.66c-.27.38-.18.9.2,1.17h0" /><line {...W} x1="74.89" y1="95.25" x2="75.19" y2="95.46" /><line {...W} x1="79.86" y1="88.22" x2="80.32" y2="88.55" /></g></svg>
);

export const AddAnchorIcon = () => (
  <svg viewBox="145.65 81.81 31.6 31.6" aria-hidden="true"><g><line {...PLUS} x1="156.09" y1="86.96" x2="156.09" y2="95.95" /><line {...PLUS} x1="160.58" y1="91.45" x2="151.6" y2="91.45" /></g><g><g><path {...W} d="M156.09,105.09l10.74-15c.4-.55.92-.95,1.44-1.09.38-.1.74-.04.99.14.65.47.59,1.62-.12,2.62l-10.74,15L156.09,105.09Z" /><polygon {...W} fill="currentColor" points="154.53 109.84 156.09 105.08 158.43 106.74 154.53 109.84" /><path {...W} d="M168.65,88.9l.86-1.22c.27-.38.73-.5,1.03-.29h0c.31.22.34.7.08,1.07l-.87,1.22" /></g><path {...W} d="M166.86,89.22h0c-.38-.26-.9-.17-1.17.2l-4,5.66c-.27.38-.18.9.2,1.17h0" /><line {...W} x1="161.89" y1="96.25" x2="162.19" y2="96.46" /><line {...W} x1="166.86" y1="89.22" x2="167.32" y2="89.55" /></g></svg>
);

export const ConvertAnchorIcon = () => (
  <svg viewBox="60.75 152.51 31.6 31.6" aria-hidden="true"><g><path {...W} d="M88.53,162.66c-8.17,0-14.8,6.63-14.8,14.8" /><line {...W} x1="67.73" y1="177.7" x2="67.73" y2="158.53" /><line fill="none" stroke="#007bff" strokeWidth=".25" strokeLinecap="round" strokeLinejoin="round" x1="69.95" y1="174.83" x2="85.54" y2="159.3" /><g><path {...W} d="M79.13,162.06q-4.85-3.69-9.7-1.75" /><polygon fill="currentColor" points="79.57 161.1 80.22 163.01 78.24 162.62 79.57 161.1" /></g></g><rect fill="#007bff" x="85.21" y="158.97" width=".67" height=".67" transform="translate(137.7 -13.83) rotate(45)" /><rect fill="#007bff" x="69.61" y="174.56" width=".67" height=".67" transform="translate(144.16 1.76) rotate(45)" /></svg>
);

export const DeleteAnchorIcon = () => (
  <svg viewBox="145.65 152.51 31.6 31.6" aria-hidden="true"><line {...PLUS} x1="161.41" y1="161.95" x2="152.42" y2="161.95" /><g><g><path {...W} d="M156.92,175.59l10.74-15c.39-.55.92-.95,1.43-1.09.38-.1.74-.04,1,.14.64.47.59,1.62-.12,2.62l-10.75,15L156.92,175.59Z" /><polygon {...W} fill="currentColor" points="155.35 180.34 156.92 175.58 159.25 177.24 155.35 180.34" /><path {...W} d="M169.47,159.4l.87-1.22c.26-.38.72-.5,1.03-.29h0c.3.22.34.7.07,1.07l-.86,1.22" /></g><path {...W} d="M167.68,159.72h0c-.37-.26-.9-.17-1.16.2l-4.01,5.66c-.26.38-.17.9.2,1.17h0" /><line {...W} x1="162.71" y1="166.75" x2="163.02" y2="166.96" /><line {...W} x1="167.68" y1="159.72" x2="168.14" y2="160.05" /></g></svg>
);

/** The slim outlined ⇧ from "pen.svg" (the system font's ⇧ is wider); sits on the text baseline. */
export const ShiftGlyph = () => (
  <svg className="cb-shift-glyph" viewBox="89.54 190.43 3.64 5.58" aria-label="Shift" role="img"><path fill="currentColor" fillRule="evenodd" d="M93.18,192.25h-.98v3.76h-1.68v-3.76h-.98l1.82-1.82L93.18,192.25ZM90.41,191.87h.45v3.8h.99v-3.8h.46l-.95-.95L90.41,191.87Z" /></svg>
);
