/** Icons for the tool rail groups and their panels (24×24 line art, currentColor). */

const line = { fill: "none", stroke: "currentColor", strokeWidth: 1.4, strokeLinecap: "round", strokeLinejoin: "round" } as const;

export const SelectIcon = () => (
  <svg viewBox="31.86 37.09 32 32" aria-hidden="true"><path d="M55.58,56.94l-5.3-.88c-.65-.11-1.58-.07-1.88.51l-2.22,5.03c-.72,1.37-2.79.92-2.87-.63l-.88-15.6c-.08-1.34,1.49-2.12,2.52-1.25l11.88,10.15c1.18,1,.28,2.92-1.24,2.67Z" fill="none" stroke="currentColor" strokeMiterlimit="10" /></svg>
);
export const DirectSelectIcon = () => (
  <svg viewBox="31.86 37.09 32 32" aria-hidden="true"><path d="M55.58,56.94l-5.3-.88c-.65-.11-1.58-.07-1.88.51l-2.22,5.03c-.72,1.37-2.79.92-2.87-.63l-.88-15.6c-.08-1.34,1.49-2.12,2.52-1.25l11.88,10.15c1.18,1,.28,2.92-1.24,2.67Z" fill="currentColor" stroke="currentColor" strokeMiterlimit="10" /></svg>
);
export const ScaleIcon = () => (
  <svg viewBox="0 0 32 32" aria-hidden="true"><g fill="none" stroke="currentColor" strokeMiterlimit="10"><rect x="7.5" y="13.5" width="11" height="11" /><path d="M12.5 8.5h11v11" strokeDasharray="2 1.6" /><path d="M15.5 16.5l9-9M19.5 7.5h5v5" /></g></svg>
);
export const RotateIcon = () => (
  <svg viewBox="0 0 32 32" aria-hidden="true"><g fill="none" stroke="currentColor" strokeMiterlimit="10"><path d="M23.6 12.6A8.5 8.5 0 1 0 24.5 16.5" /><path d="M24.5 7.5v5.5h-5.5" /></g></svg>
);
export const ReflectIcon = () => (
  <svg viewBox="0 0 32 32" aria-hidden="true"><path d="M16 6v20" stroke="currentColor" strokeWidth="1.1" strokeDasharray="2 1.8" /><path d="M14 10l-7 12h7z" fill="currentColor" /><path d="M18 10l7 12h-7z" fill="none" stroke="currentColor" strokeWidth="1.1" strokeLinejoin="round" /></svg>
);
// A selection frame: 8 hollow handles joined by lines, and the filled centre (as the Transform panel).
const FRAME = [8, 16, 24];
const HANDLE = 1.9;
const frameSegments = FRAME.slice(0, 2).flatMap((from, index) => {
  const a = from + HANDLE, b = FRAME[index + 1] - HANDLE;
  return [`M${a} 8H${b}`, `M${a} 24H${b}`, `M8 ${a}V${b}`, `M24 ${a}V${b}`];
}).join("");
export const TransformIcon = () => (
  <svg viewBox="0 0 32 32" aria-hidden="true">
    <path d={frameSegments} fill="none" stroke="currentColor" strokeWidth="1" />
    {FRAME.map((x) => FRAME.map((y) => (x === 16 && y === 16
      ? <rect key="centre" x={16 - HANDLE} y={16 - HANDLE} width={HANDLE * 2} height={HANDLE * 2} fill="currentColor" />
      : <rect key={`${x}-${y}`} x={x - HANDLE} y={y - HANDLE} width={HANDLE * 2} height={HANDLE * 2} fill="none" stroke="currentColor" strokeWidth="1" />)))}
  </svg>
);
export const TextIcon = () => (
  <svg viewBox="31.86 152.09 32 32" aria-hidden="true"><path d="M47.86,160.92v14.34M55.49,160.92h-15.25M55.49,160.92v1.8M40.24,160.92v1.8M49.66,175.26h-3.6" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" /></svg>
);
export const FileIcon = () => <SaveAsIcon />;
// File menu (as the mockup): Save, Import, Export / Save As, Open file, New file.
export const SaveIcon = () => (<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M10 8h10.5L24 11.5V22a2 2 0 0 1-2 2H10a2 2 0 0 1-2-2V10a2 2 0 0 1 2-2z" {...line} /><path d="M12 8v5h7V8M11.5 24v-6.5h9V24" {...line} /></svg>);
export const ImportIcon = () => (<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M15 8.5h9v15h-9M15 8.5v3M15 23.5v-3" {...line} /><path d="M10 8.5v8.5h10.5M17.5 14l3 3-3 3" {...line} /></svg>);
export const ExportIcon = () => (<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M16 9H8.5v15h15v-7" {...line} /><path d="M13.5 19.5v-3.5a4.5 4.5 0 0 1 4.5-4.5h6M21 8.5l3 3-3 3" {...line} /></svg>);
// Save As / the File group (mockup): a floppy disk in the middle, two arrows round it, clockwise, with
// solid tips (top → right, pointing down; bottom → left, pointing up).
export const SaveAsIcon = () => (
  <svg viewBox="0 0 32 32" aria-hidden="true">
    <g fill="none" stroke="currentColor" strokeWidth="1" strokeLinejoin="round">
      <path d="M11 10h8.8l2.2 2.2V21a1 1 0 0 1-1 1H11a1 1 0 0 1-1-1V11a1 1 0 0 1 1-1z" />
      <path d="M12.6 10v3.4h6V10M12.6 22v-4.6h6.8V22" />
    </g>
    <path d="M16 4.5A11.5 11.5 0 0 1 27.25 13.6M16 27.5A11.5 11.5 0 0 1 4.75 18.4" fill="none" stroke="currentColor" strokeWidth="1.15" strokeLinecap="round" />
    <path d="M28.8 13.25L25.7 13.95L27.8 16.15zM3.2 18.75L6.3 18.05L4.2 15.85z" fill="currentColor" />
  </svg>
);
export const OpenFileIcon = () => (
  <svg viewBox="0 0 32 32" aria-hidden="true"><path d="M8 15l8-4 8 4v8.5l-8 4-8-4z" {...line} /><path d="M8 15l8 4 8-4M16 19v8.5" {...line} /><path d="M8 15l-2.5-3 8-4 2.5 3M24 15l2.5-3-8-4-2.5 3" {...line} /><path d="M16 11V4.5M13.5 7L16 4.5 18.5 7" {...line} strokeDasharray="0" /></svg>
);
export const NewFileIcon = () => (
  <svg viewBox="0 0 32 32" aria-hidden="true"><path d="M14 12.5h10.5V24H8V17" {...line} /><path d="M11 18h10.5M11 21h10.5" {...line} /><path d="M10.5 6.5v8M6.5 10.5h8" {...line} /></svg>
);
/** The Colour group on the rail shows the Fill / Stroke boxes (mockup). */
/** Colour on the rail: the user's vector ("tool palet.svg"), 20% larger than the other rail icons. */
export const ColourIcon = () => (
  <svg viewBox="21.6 287.3 24 24" aria-hidden="true" style={{ width: 38.4, height: 38.4 }}>
    <defs>
      <mask id="cb-colour-icon-knock" maskUnits="userSpaceOnUse" x="20" y="286" width="28" height="26">
        <rect x="20" y="286" width="28" height="26" fill="#fff" />
        <rect x="22.68" y="289.12" width="14.25" height="14.25" rx="2.54" ry="2.54" fill="#000" />
      </mask>
    </defs>
    <path mask="url(#cb-colour-icon-knock)" fill="currentColor" d="M39.95,308.88h-6.55c-1.92,0-3.47-1.56-3.47-3.47v-6.55c0-1.92,1.56-3.47,3.47-3.47h6.55c1.92,0,3.47,1.56,3.47,3.47v6.55c0,1.92-1.56,3.47-3.47,3.47ZM33.39,297.34c-.83,0-1.51.68-1.51,1.51v6.55c0,.83.68,1.51,1.51,1.51h6.55c.83,0,1.51-.68,1.51-1.51v-6.55c0-.83-.68-1.51-1.51-1.51h-6.55Z" />
    <rect x="22.68" y="289.12" width="14.25" height="14.25" rx="2.54" ry="2.54" fill="currentColor" />
    <path fill="#3a3a3a" d="M34.44,303.49h-9.26c-1.44,0-2.62-1.17-2.62-2.62v-9.26c0-1.44,1.17-2.62,2.62-2.62h9.26c1.44,0,2.62,1.17,2.62,2.62v9.26c0,1.44-1.17,2.62-2.62,2.62ZM25.17,289.24c-1.31,0-2.37,1.06-2.37,2.37v9.26c0,1.31,1.06,2.37,2.37,2.37h9.26c1.31,0,2.37-1.06,2.37-2.37v-9.26c0-1.31-1.06-2.37-2.37-2.37h-9.26Z" />
    <path d="M40.85,289.94h.24c1.53,0,2.78,1.24,2.78,2.78v.17" fill="none" stroke="currentColor" strokeWidth=".25" strokeMiterlimit="10" />
    <polygon points="41.07 290.68 39.78 289.94 41.07 289.19 41.07 290.68" fill="currentColor" />
    <polygon points="43.12 292.66 43.87 293.96 44.62 292.66 43.12 292.66" fill="currentColor" />
  </svg>
);

/** Draw on the rail: the user's vector ("tool palet.svg") - a drawing tablet and pen. */
export const DrawIcon = () => (
  <svg viewBox="17.27 359.86 31.6 31.6" aria-hidden="true">
    <rect x="21.97" y="369.15" width="22.21" height="12.79" rx="2.59" ry="2.59" fill="none" stroke="currentColor" strokeMiterlimit="10" />
    <g fill="none" stroke="currentColor" strokeWidth=".5" strokeMiterlimit="10">
      <line x1="25.87" y1="369.15" x2="25.87" y2="381.28" />
      <line x1="21.97" y1="371.78" x2="25.87" y2="371.78" />
      <line x1="21.97" y1="379.12" x2="25.87" y2="379.12" />
      <line x1="21.97" y1="375.55" x2="25.87" y2="375.55" />
    </g>
    <path fill="currentColor" transform="translate(205.05 38.19) rotate(32.72)" d="M37.48,362.17h0c.49,0,.89.4.89.89v11.42h-1.78v-11.42c0-.49.4-.89.89-.89Z" />
    <polyline fill="currentColor" points="34.91 373.98 32.29 376.41 33.41 373.02" />
    <path fill="currentColor" d="M38.34,377.32c-.08,0-.14.06-.14.14,0,.42-1.75.99-4.61.99s-4.61-.58-4.61-.99c0-.38,1.49-.94,3.96-1.02,0-.02,0,0,0-.02v-.02c-2.26.02-4.23.26-4.23,1.05s2.52,1.27,4.88,1.27,4.88-.45,4.88-1.27c0-.08-.06-.14-.14-.14Z" />
  </svg>
);

// Colour palette tiles: the user's vectors ("colour tools icons.svg"), exact. Each viewBox is the
// tile (#3a3a3a, drawn by the flyout), so the icons keep the mockup's size inside it.
/** Light/Dark: a circle, dark on the left and light on the right. */
export const LightDarkIcon = () => (
  <svg viewBox="361.83 424.71 31.6 31.6" aria-hidden="true">
    <circle cx="377.6" cy="440.11" r="9.31" fill="#000" stroke="currentColor" strokeMiterlimit="10" />
    <path d="M386.91,440.11c0,5.15-4.17,9.32-9.32,9.32v-18.62c5.15,0,9.32,4.17,9.32,9.31Z" fill="currentColor" />
    <line x1="377.6" y1="430.8" x2="377.6" y2="449.43" stroke="currentColor" strokeMiterlimit="10" />
  </svg>
);
/** Adjust colour: three sliders. */
export const AdjustColourIcon = () => (
  <svg viewBox="361.83 482.71 31.6 31.6" aria-hidden="true">
    {[491.61, 498.11, 504.61].map((y) => <line key={y} x1="368.31" y1={y} x2="386.94" y2={y} stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" />)}
    <circle cx="382.29" cy="491.61" r="1.46" fill="currentColor" />
    <circle cx="371.84" cy="498.11" r="1.46" fill="currentColor" />
    <circle cx="378.26" cy="504.61" r="1.46" fill="currentColor" />
  </svg>
);
/** Find/Replace: "F → R". */
export const FindReplaceIcon = () => {
  const stroke = { fill: "none", stroke: "currentColor", strokeLinecap: "round", strokeLinejoin: "round" } as const;
  return (
    <svg viewBox="491.65 424.71 31.6 31.6" aria-hidden="true">
      <line x1="504.2" y1="440.16" x2="510.07" y2="440.16" {...stroke} strokeWidth=".5" />
      <polygon points="509.37 441.7 511.58 440.16 509.37 438.62 509.37 441.7" fill="currentColor" />
      <line x1="513.7" y1="436.29" x2="513.7" y2="444.71" {...stroke} />
      <path d="M516.31,440.53c.93,0,1.68.94,1.68,2.09s.44,2.28.44,2.09" {...stroke} />
      <path d="M516.31,440.53c1.17,0,2.12-.95,2.12-2.12s-.95-2.12-2.12-2.12" {...stroke} />
      <line x1="513.79" y1="436.29" x2="516.31" y2="436.29" {...stroke} />
      <line x1="516.31" y1="440.53" x2="513.79" y2="440.53" {...stroke} />
      <line x1="497.79" y1="436.29" x2="497.79" y2="444.71" {...stroke} />
      <line x1="497.79" y1="436.29" x2="502.32" y2="436.29" {...stroke} />
      <line x1="497.79" y1="440.16" x2="501.32" y2="440.16" {...stroke} />
    </svg>
  );
};
export const FillIcon = () => (<svg viewBox="0 0 32 32" aria-hidden="true"><rect x="9" y="9" width="14" height="14" fill="currentColor" stroke="currentColor" strokeWidth="1" /></svg>);
export const StrokeIcon = () => (<svg viewBox="0 0 32 32" aria-hidden="true"><rect x="10" y="10" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="3" /></svg>);
export const SwapIcon = () => (<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M8 12h14l-3.5-3.5M24 20H10l3.5 3.5" {...line} /></svg>);
/** Align on the rail: the user's design - a short and a tall rounded bar on a thin baseline (same 18px width as before). */
export const AlignIcon = () => (<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M7.24 25.5h17.52" fill="none" stroke="currentColor" strokeWidth="0.47" strokeLinecap="round" /><rect x="9.1" y="14.76" width="5.93" height="9.32" rx="0.82" fill="currentColor" /><rect x="16.96" y="8.01" width="5.91" height="16.07" rx="0.82" fill="currentColor" /></svg>);

/** Align panel icons: a line on the aligned edge or centre, two boxes. */
const AlignGlyph = ({ axis, at }: { axis: "x" | "y"; at: "start" | "center" | "end" }) => {
  const pos = at === "start" ? 7 : at === "center" ? 16 : 25;
  const boxes = axis === "x"
    ? [{ w: 12, h: 5, y: 9 }, { w: 7, h: 5, y: 18 }].map((b) => ({ ...b, x: at === "start" ? 7 : at === "center" ? 16 - b.w / 2 : 25 - b.w }))
    : [{ w: 5, h: 12, x: 9 }, { w: 5, h: 7, x: 18 }].map((b) => ({ ...b, y: at === "start" ? 7 : at === "center" ? 16 - b.h / 2 : 25 - b.h }));
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true">
      {axis === "x" ? <path d={`M${pos} 5v22`} {...line} /> : <path d={`M5 ${pos}h22`} {...line} />}
      {boxes.map((b, i) => <rect key={i} x={b.x} y={b.y} width={b.w} height={b.h} fill={i === 0 ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.2" />)}
    </svg>
  );
};
export const AlignLeftIcon = () => <AlignGlyph axis="x" at="start" />;
export const AlignHCenterIcon = () => <AlignGlyph axis="x" at="center" />;
export const AlignRightIcon = () => <AlignGlyph axis="x" at="end" />;
export const AlignTopIcon = () => <AlignGlyph axis="y" at="start" />;
export const AlignVCenterIcon = () => <AlignGlyph axis="y" at="center" />;
export const AlignBottomIcon = () => <AlignGlyph axis="y" at="end" />;
export const DistributeHIcon = () => (
  <svg viewBox="0 0 32 32" aria-hidden="true">{[8, 16, 24].map((x) => <g key={x}><rect x={x - 2.5} y="10" width="5" height="12" fill="none" stroke="currentColor" strokeWidth="1.2" /><path d={`M${x} 6v20`} stroke="currentColor" strokeWidth="1" strokeDasharray="1.5 1.5" /></g>)}</svg>
);
export const DistributeVIcon = () => (
  <svg viewBox="0 0 32 32" aria-hidden="true">{[8, 16, 24].map((y) => <g key={y}><rect x="10" y={y - 2.5} width="12" height="5" fill="none" stroke="currentColor" strokeWidth="1.2" /><path d={`M6 ${y}h20`} stroke="currentColor" strokeWidth="1" strokeDasharray="1.5 1.5" /></g>)}</svg>
);

/** Eyedropper (mockup): a solid dropper — bulb, collar and body — with an outlined tube, tip down-left. */
// Eyedropper and Fill / Stroke: the user's vectors ("Colour picker and fill and Stroke.svg"), exact.
// Their grey rounded tile (#838383) is the button's own background, so each viewBox is that tile.
export const EyedropperIcon = () => (
  <svg viewBox="0 0 18.95 18.95" aria-hidden="true">
    <rect x="9.24" y="6.56" width="3.45" height="2.88" transform="translate(8.87 -5.41) rotate(45)" fill="currentColor" />
    <path d="M12.78,7.78l1.38-1.4c.44-.44.44-1.16,0-1.6h0c-.44-.44-1.16-.44-1.6,0l-1.38,1.4" fill="currentColor" />
    <path d="M9.32,8.4l-4.6,4.6c-.34.34-.34.9,0,1.24h0c.34.34.9.34,1.24,0l4.6-4.6" fill="none" stroke="currentColor" strokeWidth=".5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const FillStrokeIcon = () => (
  <svg viewBox="0 24.18 18.95 18.95" aria-hidden="true">
    <path d="M14.03,39.94h-4.15c-1.21,0-2.2-.99-2.2-2.2v-4.15c0-1.21.99-2.2,2.2-2.2h4.15c1.21,0,2.2.99,2.2,2.2v4.15c0,1.21-.99,2.2-2.2,2.2ZM9.89,32.64c-.53,0-.96.43-.96.96v4.15c0,.53.43.96.96.96h4.15c.53,0,.96-.43.96-.96v-4.15c0-.53-.43-.96-.96-.96h-4.15Z" fill="currentColor" />
    <rect x="3.11" y="27.44" width="9.02" height="9.02" rx="1.61" ry="1.61" fill="#fff" />
    <path d="M10.55,36.53h-5.86c-.91,0-1.66-.74-1.66-1.66v-5.86c0-.91.74-1.66,1.66-1.66h5.86c.91,0,1.66.74,1.66,1.66v5.86c0,.91-.74,1.66-1.66,1.66ZM4.68,27.52c-.83,0-1.5.67-1.5,1.5v5.86c0,.83.67,1.5,1.5,1.5h5.86c.83,0,1.5-.67,1.5-1.5v-5.86c0-.83-.67-1.5-1.5-1.5h-5.86Z" fill="#000" />
    <path d="M14.61,27.96h.15c.97,0,1.76.79,1.76,1.76v.11" fill="none" stroke="currentColor" strokeWidth=".25" strokeMiterlimit="10" />
    <polygon points="14.75 28.43 13.93 27.96 14.75 27.48 14.75 28.43" fill="currentColor" />
    <polygon points="16.04 29.68 16.52 30.5 16.99 29.68 16.04 29.68" fill="currentColor" />
  </svg>
);

/** Paint Bucket (K): the bucket, its drop and the pointer, from the user's design (Desktop/Paint bucket.svg). */
export const PaintBucketIcon = () => (
  <svg viewBox="24.4 49.6 17.6 16.2" aria-hidden="true">
    <path d="M37.74,56.34c-1.46-1.46-2.77-2.52-2.93-2.37l-.34.34-.44-.46c-.52-.55-1.39-.58-1.94-.06l-2.640,2.51c-.54.52-.56,1.39-.04,1.94l.55.58-.76.76c-.16.16-.21.41-.13.62.25.59.79,1.76,1.92,2.88.9.91,1.81,1.36,2.37,1.58.32.12.69.04.94-.21l4.63-4.63,1.12-.54.05-.02C40.26,59.11,39.2,57.8,37.74,56.34ZM30.55,58.23l-.54-.57c-.2-.21-.19-.55.02-.75l2.64-2.51c.21-.21.55-.2.76.02l.45.48L30.55,58.23Z" fill="currentColor" />
    <path d="M41.34,63.26v.09c0,.69-.54,1.27-1.240,1.31h-.09c-.69,0-1.27-.54-1.32-1.24-.04-.73,1.41-4.16,1.41-4.16,0,0,.3.82.61,1.73C41.01,61.89,41.32,62.890,41.34,63.26Z" fill="currentColor" />
    <path d="M28.68,53.4l-1.39-.24c-.17-.02-.41-.01-.49.14l-.59,1.32c-.19.36-.73.24-.75-.17l-.23-4.09c-.02-.35.39-.56.66-.33l3.12,2.67C29.31,52.96,29.08,53.46,28.68,53.4Z" fill="currentColor" />
  </svg>
);

/** Scissors (C): Illustrator's Scissors tool. */
export const ScissorsIcon = () => (
  <svg viewBox="0 0 18 18" aria-hidden="true">
    <circle cx="5" cy="13.2" r="2.3" fill="none" stroke="currentColor" strokeWidth="1.2" />
    <circle cx="13" cy="13.2" r="2.3" fill="none" stroke="currentColor" strokeWidth="1.2" />
    <path d="M6.6 11.5 13.4 2.6M11.4 11.5 4.6 2.6" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
  </svg>
);
